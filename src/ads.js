import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.js';
import { run, probe, detectCuts } from './media.js';
import { archiveDetailsUrl, downloadUrl, parseArchiveUrl, resolveItem } from './archive.js';
import { AD_PACKS, packSources } from './adpacks/index.js';

/**
 * Ads can be added as URLs (YouTube, archive.org/Wayback, direct links...). Two ways in:
 *  - an archive.org item is resolved once (`archive.js`) and then streamed from archive.org as it airs, so nothing is
 *    ever written to disk;
 *  - anything else is downloaded by yt-dlp into /config/ads, so playback only ever touches local files.
 */
let working = false;

export function addAdUrls(db, urls, kind = 'all') {
  if (!['all', 'tv', 'movie'].includes(kind)) kind = 'all';
  const ins = db.prepare("INSERT OR IGNORE INTO ads(title, source, status, kind) VALUES(?, ?, 'pending', ?)");
  const insStreamed = db.prepare("INSERT OR IGNORE INTO ads(title, source, status, kind) VALUES(?, ?, 'resolving', ?)"); // archive.org: streamed, never downloaded
  let added = 0;
  for (const u of urls) {
    const url = u.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    added += Number((parseArchiveUrl(url) ? insStreamed : ins).run(url, url, kind).changes);
  }
  return added;
}

/** An archive.org ad: one metadata read, then the row is ready to air from archive.org itself. */
async function resolveStreamed(db, ad, doFetch) {
  try {
    const a = parseArchiveUrl(ad.source);
    if (!a) throw new Error('not an archive.org address');
    const r = await resolveItem(a.identifier, { prefer: a.file, doFetch });
    db.prepare("UPDATE ads SET status='ready', file=?, title=?, duration=?, error=NULL WHERE id=?").run(r.url, r.title, r.seconds, ad.id);
  } catch (e) {
    db.prepare("UPDATE ads SET status='error', error=? WHERE id=?").run(String(e?.message || e).slice(-300), ad.id);
  }
}

/**
 * The adverts a recorded break holds, stored on the row (`ads.cuts`) so one 40-minute file stops airing as
 * one block (`scheduler.js` `adSpots` reads the list back). The scan runs once, at import, over a file that
 * is already on disk; a streamed archive.org item is never read here - `archive.js` resolves metadata only -
 * so its reel keeps the random-chunk behaviour. A file with no cut inside it stores nothing, which is every
 * ordinary spot, and a scan that cannot run is not an import failure. Answers how many spots were stored.
 */
export async function storeCuts(db, id, file, duration, { scan = detectCuts } = {}) {
  let cuts = [];
  try { cuts = await scan(file, { duration }); } catch { cuts = []; }
  if (!Array.isArray(cuts) || cuts.length < 2) return 0; // one spot is the whole file: no cut list, no change
  db.prepare('UPDATE ads SET cuts=? WHERE id=?').run(JSON.stringify(cuts), id);
  return cuts.length;
}

export async function processAds(db, onDone, { doFetch = fetch, scan = detectCuts } = {}) {
  if (working) return;
  working = true;
  try {
    const dir = path.join(cfg.configDir, 'ads');
    fs.mkdirSync(dir, { recursive: true });
    for (;;) {
      const ad = db.prepare("SELECT * FROM ads WHERE status IN ('pending','resolving') AND library_id IS NULL ORDER BY id LIMIT 1").get();
      if (!ad) break;
      if (ad.status === 'resolving') { await resolveStreamed(db, ad, doFetch); continue; }
      db.prepare("UPDATE ads SET status='downloading', error=NULL WHERE id=?").run(ad.id);
      const tmpl = path.join(dir, `${ad.id}.%(ext)s`);
      const r = await run(cfg.ytdlp, ['--no-playlist', '--no-warnings', '--js-runtimes', 'node', '-f', 'bv*[height<=720]+ba/b[height<=720]/b',
        '--merge-output-format', 'mp4', '--no-simulate', '--dump-single-json', '-o', tmpl, ad.source], { timeout: 10 * 60 * 1000 });
      let file = fs.readdirSync(dir).find((f) => f.startsWith(`${ad.id}.`) && !f.endsWith('.part') && !f.endsWith('.json'));
      if (r.code !== 0 || !file) {
        db.prepare("UPDATE ads SET status='error', error=? WHERE id=?").run((r.err || 'download failed').slice(-300), ad.id);
        continue;
      }
      file = path.join(dir, file);
      let title = ad.source;
      try { title = JSON.parse(r.out).title || title; } catch { /* keep url */ }
      const p = await probe(file);
      if (!p) db.prepare("UPDATE ads SET status='error', error='unreadable media' WHERE id=?").run(ad.id);
      else {
        // a recorded break is cut into its own adverts before the row goes ready, so the pool never sees a
        // 40-minute file as one spot
        await storeCuts(db, ad.id, file, p.duration, { scan });
        db.prepare("UPDATE ads SET status='ready', file=?, title=?, duration=? WHERE id=?").run(file, title, p.duration, ad.id);
      }
    }
  } finally {
    working = false;
    onDone?.();
  }
}

// ---- screening a spot from Setup > Diagnostics (`src/adreview.js`) ------------------------------
// Two things a listener can do to a spot the moment it airs and they do not want it: make it quieter,
// or take it out of the pool for good. Both are recorded in `ad_actions`, because a removal deletes the
// `ads` row - the record is then the only thing left that says which spot it was.

export const AD_GAIN_STEP = 3;    // one press of Quieter
export const AD_GAIN_FLOOR = -24; // eight presses down: quiet enough that the spot is effectively gone

/** The gain a press may land on: never louder than the file, never below the floor. */
export function clampGain(gain) {
  const g = Number(gain);
  if (!Number.isFinite(g)) return 0;
  return Math.max(AD_GAIN_FLOOR, Math.min(0, Math.round(g * 100) / 100));
}

/**
 * One row of the screening record. Nothing here is a foreign key: a removed spot leaves the record as
 * the only account of itself, so the title and the source are copied in, and the channel is the one
 * the action was taken on (a spot can air on several). `detail` is the one thing a reader would
 * otherwise have to guess - the level it moved between.
 */
export function recordAdAction(db, { action, ad = null, channel = null, detail = null, at = new Date().toISOString() }) {
  db.prepare('INSERT INTO ad_actions(at, action, ad_id, title, source, channel_id, detail) VALUES(?,?,?,?,?,?,?)')
    .run(String(at), String(action), ad?.id ?? null, ad?.title ?? null, ad?.source ?? null,
      channel == null ? null : String(channel), detail == null ? null : String(detail));
}

/**
 * Take one step off a spot's level, for every future airing of it, and record the press. The gain is
 * the pool's - the copy already encoded carries the level it was made with - so nothing is downloaded
 * again, nothing is re-encoded, and the next break airs it quieter (`runContent`, src/broadcaster.js).
 * Answers the level it now sits at, or null when the spot is no longer in the pool. A press already at
 * the floor changes nothing and records nothing: the record is for what changed.
 */
export function lowerGain(db, id, { channel = null } = {}) {
  const ad = db.prepare('SELECT id, title, source, gain FROM ads WHERE id=?').get(id);
  if (!ad) return null;
  const was = clampGain(ad.gain);
  const gain = clampGain(was - AD_GAIN_STEP);
  if (gain === was) return gain;
  db.prepare('UPDATE ads SET gain=? WHERE id=?').run(gain, ad.id);
  recordAdAction(db, { action: 'quieter', ad, channel, detail: `${was} dB -> ${gain} dB` });
  return gain;
}

/** The screening record, newest first - what Setup > Diagnostics has done to the pool. */
export function adActions(db, limit = 50) {
  const n = Math.max(1, Math.min(500, Math.floor(Number(limit)) || 50));
  return db.prepare('SELECT * FROM ad_actions ORDER BY id DESC LIMIT ?').all(n);
}

/**
 * Take a spot out of the pool for good: the block keeps its slot (the broadcaster fills it with another
 * advert) and the file goes with the row. The unlink retries instead of vanishing - `fs.rm(file, () => {})`
 * dropped a removal that failed while the file was on air on Windows, leaving an orphan nobody could see.
 * `rm` is the seam a test reads the options through; it is `fs.rm` everywhere else.
 */
export function removeAd(db, id, { channel = null, rm = fs.rm } = {}) {
  const ad = db.prepare('SELECT * FROM ads WHERE id=?').get(id);
  if (!ad) return;
  recordAdAction(db, { action: 'removed', ad, channel });
  if (!ad.library_id && ad.file && !/^(https?|ms):\/\//i.test(ad.file)) rm(ad.file, { maxRetries: 5, retryDelay: 100 }, () => {}); // a streamed or media-server ad has no file of ours to remove
  db.prepare('UPDATE blocks SET ad_id=NULL WHERE ad_id=?').run(id); // keep the slot; the broadcaster fills it with another ad
  db.prepare('DELETE FROM ads WHERE id=?').run(id);
}

// ---- ad packs ----------------------------------------------------------------------------------
// A pack (`src/adpacks/`) is a manifest of archive.org spots, and adding one writes `ads` rows that are
// ready on arrival: every URL is pinned, so nothing is downloaded, nothing is resolved, and
// `processAds` never sees them. A row's `source` is its item's own page, which is what makes membership
// derivable rather than stored - `ads.source` is UNIQUE, so the rows a pack owns are exact, and
// removing it needs no marker of its own and no migration.

/** The pack named `id` out of the catalog given (the real one by default), or null. */
const findPack = (id, catalog) => (catalog || AD_PACKS).find((p) => p.id === id) || null;

/**
 * Add every spot of a pack as a `ready` ad, and say how many were new. `OR IGNORE` against the UNIQUE
 * `source` is what makes re-adding a partly removed pack whole again without duplicating the rest.
 */
export function addAdPack(db, id, catalog) {
  const pack = findPack(id, catalog);
  if (!pack) return 0;
  const ins = db.prepare("INSERT OR IGNORE INTO ads(title, source, file, duration, status, kind) VALUES(?, ?, ?, ?, 'ready', ?)");
  let added = 0;
  for (const it of pack.items) {
    // The year is folded into the title exactly as `archive.js` does it for a single URL, because that
    // is the only thing the scheduler dates an ad by (`daypart.js` guessAdYear).
    const title = it.year ? `${it.title} (${it.year})` : it.title;
    added += Number(ins.run(title, archiveDetailsUrl(it.ia), downloadUrl(it.ia, it.file), it.runtime, pack.kind).changes);
  }
  return added;
}

/**
 * Remove every row a pack owns, and say how many went. A block that had already been placed keeps its
 * slot with no ad (`ad_id` NULL) rather than being deleted with the row - `blocks.ad_id` cascades, so
 * deleting first would delete airtime - and nothing is unlinked, because a streamed ad has no file of
 * ours. A pack is 30-150 rows, so this stays far below SQLite's parameter limit.
 */
export function removeAdPack(db, id, catalog) {
  const pack = findPack(id, catalog);
  if (!pack) return 0;
  const marks = pack.items.map(() => '?').join(',');
  const ids = db.prepare(`SELECT id FROM ads WHERE source IN (${marks})`).all(...packSources(pack)).map((r) => r.id);
  if (!ids.length) return 0;
  const im = ids.map(() => '?').join(',');
  db.prepare(`UPDATE blocks SET ad_id=NULL WHERE ad_id IN (${im})`).run(...ids);
  return Number(db.prepare(`DELETE FROM ads WHERE id IN (${im})`).run(...ids).changes);
}

/**
 * What each pack would put in the pool, and how much of it is already there - one read of every source,
 * intersected in JS. Naming a pack's rows as SQL placeholders instead would cap a pack at the parameter
 * limit, which is the sort of ceiling a catalog only discovers a year later.
 */
export function adPackStatus(db, catalog) {
  const held = new Set(db.prepare('SELECT source FROM ads').all().map((r) => r.source));
  return (catalog || AD_PACKS).map((p) => {
    const sources = packSources(p);
    return {
      id: p.id,
      name: p.name,
      era: p.era,
      kind: p.kind,
      // The claim the pack rests on, carried to the reader: the catalog cannot make that claim for the
      // material, so the UI shows whose it is rather than a rights-free silence.
      basis: p.basis,
      spots: sources.length,
      added: sources.filter((s) => held.has(s)).length,
      seconds: p.items.reduce((n, it) => n + it.runtime, 0),
    };
  });
}

/**
 * Can this ad actually air? A streamed one is an `http(s)` URL and needs no file at all; a downloaded
 * one is a path that has to still be on disk. `pickFiller` asks this of every candidate before it fills
 * a gap, so an ad whose file was deleted outside the app cannot break a break.
 */
export function adPlayable(file) {
  if (typeof file !== 'string' || !file) return false;
  // `ms://<source>/<part>` is a media-server spot: its bytes live on that server, resolved when it airs (PLEX2/P9)
  return /^(https?|ms):\/\//i.test(file) ? true : fs.existsSync(file);
}
