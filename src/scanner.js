// Walking a library and writing down what it finds: `walkDirs` hands every directory to `onDir`,
// `scanLibrary` reads each file's `.nfo`, name and ffprobe tags and upserts the item, and `safeRemovals`
// deletes only what a complete walk has proved gone, because a scan that errors must never empty a
// channel. `TALK` is the vocabulary a music video's title is read with, `yearFromTags` finds a release
// year, and `insertAd` is the one-way door an advert takes into the table. File I/O goes through `DIR_IO`
// so a test can hand it entries a Windows session cannot make, such as a symlink.

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseNfo } from './nfo.js';
import { tx } from './db.js';
import { cfg } from './config.js';
import crypto from 'node:crypto';
import { probe, probeTags, run } from './media.js';
import { syncIptvLibrary } from './iptv.js';
import { isRemote, scanMediaServer } from './mediaserver.js';
import { syncStarterLibrary } from './starter.js';
import { scanYoutubeLibrary, libraryGenres } from './youtube.js';

const VIDEO = new Set(['.mkv', '.mp4', '.avi', '.m4v', '.mov', '.wmv', '.ts', '.m2ts', '.mpg', '.mpeg', '.flv', '.webm', '.divx', '.vob', '.ogm']);
const EXTRA_FILE = /(^|[-_. ])(trailer|sample|featurette|behindthescenes|deleted|interview|clip)\.[^.]+$/i;
const EXTRA_DIR = /^(extras?|featurettes?|trailers?|samples?|behind the scenes|deleted scenes|interviews|scenes|@eadir|#recycle|\..*)$/i;
const SEASON_DIR = /^(season|series|specials?|s)\s*\d*/i;
// Plex's per-season art at a show's root: `season01-poster.jpg`, and `season01-specials-poster.jpg` beside it.
const SEASON_ART = /^season(\d+)(?:-specials)?-poster\.(?:jpg|jpeg|png|webp)$/i;
const IMG = ['.jpg', '.jpeg', '.png', '.webp'];

/**
 * Which of the files that were not seen this scan should really be removed from the database?
 * An offline share (or an empty mount point) looks exactly like "every file was deleted", and believing it wipes the library and its
 * schedule. So: nothing under a folder we failed to read is ever removed, and when nearly everything seems to have vanished we keep it all
 * until a second scan agrees. Returns the paths that are safe to remove.
 */
export function safeRemovals(db, lib, gone, total, seenCount, unreadable) {
  const under = (p) => unreadable.some((d) => p === d || p.startsWith(d + path.sep) || p.startsWith(d + '/'));
  const candidates = gone.filter((p) => !under(p));
  const key = `scanguard_${lib.id}`;
  const suspicious = total > 0 && (seenCount === 0 || (total >= 20 && candidates.length > total * 0.5));
  if (!suspicious) { db.prepare('DELETE FROM settings WHERE key=?').run(key); return candidates; }
  const prev = Number(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value) || 0;
  if (prev && Date.now() - prev < 6 * 3600 * 1000) { db.prepare('DELETE FROM settings WHERE key=?').run(key); return candidates; } // two scans in a row agree
  db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(key, String(Date.now()));
  console.error(`[scan] "${lib.name}": ${candidates.length} of ${total} known files look gone (is the share offline?); keeping them until the next scan confirms`);
  return [];
}

class Pool {
  constructor(n) { this.n = n; this.active = 0; this.q = []; }
  run(fn) {
    return new Promise((res, rej) => { this.q.push({ fn, res, rej }); this.pump(); });
  }
  pump() {
    while (this.active < this.n && this.q.length) {
      const { fn, res, rej } = this.q.shift();
      this.active++;
      fn().then(res, rej).finally(() => { this.active--; this.pump(); });
    }
  }
}

/**
 * The filesystem the folder walks read, and the seam that lets a test hand them a tree instead.
 * `stat` answers null rather than throwing, because a symbolic link is the one entry whose very nature
 * has to be asked for and a link whose target is gone must not fail a scan.
 */
const DIR_IO = {
  readdir: (d) => fs.readdir(d, { withFileTypes: true }),
  stat: (p) => fs.stat(p).catch(() => null),
  realpath: (p) => fs.realpath(p).catch(() => p),
};

/**
 * One folder's entries, with a symbolic link resolved to what it points at. `readdir` answers a link as
 * neither a file nor a folder, so a library a user assembled from links - the normal shape on a NAS or
 * Unraid, and the only way to use one media tree twice - scanned as empty and reported success (issue
 * #35). A link is followed by one `stat`; a broken one keeps the answer `readdir` gave, so it is ignored
 * exactly as before. `real` is the path the link resolves to: the walk's loop guard keys on it.
 */
export async function listEntries(dir, io = DIR_IO) {
  const entries = await io.readdir(dir);
  return Promise.all(entries.map(async (e) => {
    if (!e.isSymbolicLink()) return e;
    const full = path.join(dir, e.name);
    const st = await io.stat(full);
    if (!st) return e;
    return { name: e.name, real: await io.realpath(full), isFile: () => st.isFile(), isDirectory: () => st.isDirectory() };
  }));
}

/**
 * Every folder under `root`, depth first with siblings in parallel: the walk the two library scans and
 * the ad scan share. A folder is entered once, keyed on the path a link resolves to, so a link that
 * points back up ends the walk instead of running for ever. `onDir` gets the folder, its entries and
 * what its children inherit, and returns what they inherit in turn - which is how a `tvshow.nfo` found
 * in one folder still describes the folders below it. Returns the folders that could not be listed:
 * what is under them is unknown, not gone (`safeRemovals`).
 */
export async function walkDirs(root, { io = DIR_IO, skip = () => false, onDir = () => {} } = {}) {
  const unreadable = [];
  const entered = new Set();
  const walk = async (dir, through, inherit) => {
    const key = path.resolve(through ?? dir);
    if (entered.has(key)) return inherit; // a link pointing back into a folder already walked
    entered.add(key);
    let entries;
    try { entries = await listEntries(dir, io); } catch { unreadable.push(dir); return inherit; }
    const next = (await onDir(dir, entries, inherit)) ?? inherit;
    const subs = entries.filter((e) => e.isDirectory() && !skip(e.name));
    await Promise.all(subs.map((d) => walk(path.join(dir, d.name), d.real, next)));
    return next;
  };
  await walk(root, null, null);
  return unreadable;
}

const PROVIDER_TAG = /\s*[\[({]\s*(?:tmdb(?:id)?|imdb(?:id)?|tvdb(?:id)?)\s*[-_:=\s]\s*(?:tt\d+|\d+)\s*[\]})]/gi;
const PROVIDER_ID = /\b(tmdbid|tmdb|imdbid|imdb|tvdbid|tvdb)\s*[-_:=\s]\s*(tt\d+|\d+)\b/gi;
const stripProviderIds = (s) => String(s || '').replace(PROVIDER_TAG, '').trim();
const cleanName = (s) => stripProviderIds(s).replace(/\s*[[(]\d{4}[\])]\s*$/, '').replace(/[._]+/g, ' ').trim();
const yearOf = (s) => { const m = stripProviderIds(s).match(/[[(](\d{4})[\])]\s*$/); return m ? Number(m[1]) : null; };

/** Plex/Jellyfin provider tags in a file or folder name -> `{tmdb, imdb, tvdb}` ids, lower-cased. */
export function parseProviderIds(name) {
  const out = {};
  for (const m of String(name || '').matchAll(PROVIDER_ID)) {
    const key = m[1].toLowerCase().replace(/id$/, '');
    const id = m[2].toLowerCase();
    if (key === 'imdb' ? /^tt\d+$/.test(id) : /^\d+$/.test(id)) out[key] = id;
  }
  return out;
}

/** The same ids as an NFO carries them: `<uniqueid type="...">` and `<tmdbid>`-style elements. */
export function nfoProviderIds(text) {
  const out = {};
  const hay = String(text || '');
  const put = (key, id) => {
    key = String(key || '').toLowerCase().replace(/id$/, '');
    id = String(id || '').trim().toLowerCase();
    if (!['tmdb', 'imdb', 'tvdb'].includes(key)) return;
    if (key === 'imdb' ? /^tt\d+$/.test(id) : /^\d+$/.test(id)) out[key] = id;
  };
  for (const m of hay.matchAll(/<uniqueid\b[^>]*\btype\s*=\s*["']([^"']+)["'][^>]*>([^<]+)<\/uniqueid>/gi)) put(m[1], m[2]);
  for (const m of hay.matchAll(/<(tmdbid|imdbid|tvdbid)\b[^>]*>([^<]+)<\/\1>/gi)) put(m[1], m[2]);
  return out;
}

/**
 * Cheap identity fingerprint: size plus the first and last 64 KiB, never the whole video.
 * Unchanged files never reach this read; a new path or a touched file of the same size does.
 */
export async function contentHash(file, size) {
  const total = Number(size) || 0;
  const len = Math.min(total, 64 * 1024);
  const head = Buffer.alloc(len), tail = Buffer.alloc(len);
  try {
    const fh = await fs.open(file, 'r');
    try {
      if (len) {
        await fh.read(head, 0, len, 0);
        await fh.read(tail, 0, len, Math.max(0, total - len));
      }
    } finally {
      await fh.close();
    }
    return crypto.createHash('sha1').update(String(total)).update(head).update(tail).digest('hex');
  } catch { return null; }
}

const j = (v) => JSON.stringify(v || []);

function pickArt(names, base, kind) {
  // names: Map(lowercase -> actual)
  const tries = kind === 'episode'
    ? IMG.flatMap((e) => [`${base}-thumb${e}`, `${base}${e}`])
    : IMG.flatMap((e) => [`${base}-poster${e}`, `poster${e}`, `folder${e}`, `${base}${e}`, `cover${e}`]);
  for (const t of tries) { const hit = names.get(t.toLowerCase()); if (hit) return hit; }
  return null;
}

/**
 * Plex keeps a show's art beside its episodes as `seasonNN-poster.*` and never writes a `poster.jpg`, so a
 * Plex-shaped folder - the shape most of this library's series arrived in - carried no show art at all.
 * The lowest season's file stands in for the show: it is the first thing a viewer opening the series sees,
 * and every later season file is one click away on the same page.
 */
function seasonArt(names) {
  let best = null, lowest = Infinity;
  for (const lower of names.keys()) {
    const m = SEASON_ART.exec(lower);
    if (m && Number(m[1]) < lowest) { lowest = Number(m[1]); best = names.get(lower); }
  }
  return best;
}

/**
 * The `tvshow.nfo` `<thumb>` as a file name in the show's own folder, or null. A remote thumb is left alone
 * on purpose: the NFOs measured in this library carry a thetvdb **person** portrait there, and a series tile
 * showing a stranger's face is worse than the season poster that sits beside it. A local name is a picture
 * someone put in the folder, so it is believed; it is checked for existence by the caller, which is where
 * the walk's filesystem lives.
 */
function nfoArtName(nfo) {
  for (const t of nfo?.thumbs || []) {
    const name = String(t || '').trim().replace(/^\.\//, '');
    if (!name || /^[a-z][a-z0-9+.-]*:/i.test(name)) continue; // http(s):, file: and any other URL
    if (name.includes('/') || name.includes('\\')) continue; // this folder's files only
    if (IMG.includes(path.extname(name).toLowerCase())) return name;
  }
  return null;
}

export async function scanLibrary(db, lib, progress) {
  if (isRemote(lib.path)) return scanMediaServer(db, lib, progress, { safeRemovals }); // a library that lives in Jellyfin / Emby
  if (lib.type.startsWith('ads')) return scanAdsLibrary(db, lib, progress);
  if (lib.type === 'iptv') return syncIptvLibrary(db, lib, progress);
  if (lib.type === 'radio' || TALK[lib.type]) return scanRadio(db, lib, progress);
  if (lib.type === 'starter') return syncStarterLibrary(db, lib, progress); // a catalog pack: its manifest is the library, so there is no folder to walk
  if (lib.type === 'youtube') return scanYoutubeLibrary(db, lib, progress); // a channel URL, listed by yt-dlp into `yt:` videos
  // A music channel: the same listing, but every upload is a music video filed under the genres its source
  // carries (`libraries.genres`), so `src/channels.js` places it on that genre's channel in the 5xx band.
  // The artist comes out of the upload title and no year is invented from the upload date.
  if (lib.type === 'youtube_music') return scanYoutubeLibrary(db, lib, progress, { kind: 'musicvideo', genres: libraryGenres(lib), splitArtist: true });
  // A replay channel: the same listings, but only full-length uploads, stored as films so they schedule
  // like a movie channel rather than a shuffled clip feed (a highlights upload is not a game).
  if (lib.type === 'youtube_games') return scanYoutubeLibrary(db, lib, progress, { minRuntime: 40 * 60, kind: 'movie' });
  const io = new Pool(cfg.scanConcurrency);
  const readdir = (d) => io.run(() => fs.readdir(d, { withFileTypes: true }));
  const stat = (p) => io.run(() => fs.stat(p)).catch(() => null);
  const read = (p) => io.run(() => fs.readFile(p, 'utf8')).catch(() => null);
  const dirs = { readdir, stat, realpath: (p) => io.run(() => fs.realpath(p)).catch(() => p) }; // the walk's filesystem, under the same pool

  const existing = new Map();
  for (const r of db.prepare('SELECT path,mtime,size,nfo_mtime,content_hash,missing_since FROM items WHERE library_id=?').all(lib.id)) existing.set(r.path, r);
  const seen = new Set();
  let batch = [];
  const pendingNew = [];

  const upsertItem = db.prepare(`INSERT INTO items
    (library_id,show_id,kind,path,title,plot,year,season,episode,aired,rating,mpaa,runtime,probed,studios,genres,actors,poster,mtime,size,nfo_mtime,artist,album,provider_ids,content_hash,missing_since)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(path) DO UPDATE SET show_id=excluded.show_id,kind=excluded.kind,title=excluded.title,plot=excluded.plot,year=excluded.year,
      season=excluded.season,episode=excluded.episode,aired=excluded.aired,rating=excluded.rating,mpaa=excluded.mpaa,
      runtime=excluded.runtime,probed=excluded.probed,studios=excluded.studios,genres=excluded.genres,actors=excluded.actors,
      poster=excluded.poster,mtime=excluded.mtime,size=excluded.size,nfo_mtime=excluded.nfo_mtime,artist=excluded.artist,album=excluded.album,provider_ids=excluded.provider_ids,
      content_hash=excluded.content_hash,missing_since=excluded.missing_since`);
  const flush = () => {
    if (!batch.length) return;
    const b = batch; batch = [];
    tx(db, () => { for (const r of b) upsertItem.run(...r); });
  };
  const queue = (r) => { batch.push(r.map((v) => (v === undefined ? null : v))); progress.changed++; if (batch.length >= 400) flush(); };

  const selShow = db.prepare('SELECT id,title,plot,year,rating,mpaa,studios,genres,poster FROM shows WHERE path=?');
  const insShow = db.prepare('INSERT INTO shows(library_id,path,title,plot,year,rating,mpaa,studios,genres,poster) VALUES(?,?,?,?,?,?,?,?,?,?)');
  const updShow = db.prepare('UPDATE shows SET title=?,plot=?,year=?,rating=?,mpaa=?,studios=?,genres=?,poster=? WHERE id=?');

  async function loadShow(dir, names) {
    const nfoName = names.get('tvshow.nfo');
    const nfoText = nfoName ? (await read(path.join(dir, nfoName))) || '' : '';
    const nfo = nfoText ? parseNfo(nfoText) : null;
    const providerIds = { ...parseProviderIds(path.basename(dir)), ...nfoProviderIds(nfoText) };
    // A named poster in the folder wins, then the per-season art Plex writes, then a `<thumb>` the NFO points
    // at beside itself. Without the last two, a Plex-shaped series showed no picture anywhere: the tile fell
    // back to an episode row that has no poster, and `/api/art/` answered 404.
    let poster = pickArt(names, 'poster', 'show') || seasonArt(names);
    if (!poster) {
      const named = nfoArtName(nfo);
      if (named && (await stat(path.join(dir, named)))) poster = named;
    }
    const row = [
      nfo?.title || cleanName(path.basename(dir)), nfo?.plot || '', nfo?.year ?? yearOf(path.basename(dir)),
      nfo?.rating ?? null, nfo?.mpaa || '', j(nfo?.studios), j(nfo?.genres), poster ? path.join(dir, poster) : null,
    ];
    const ex = selShow.get(dir);
    if (ex) {
      // a changed tvshow.nfo (studio, genre...) alters the channels even when no episode file changed, so it counts as a change
      const now = [ex.title, ex.plot, ex.year, ex.rating, ex.mpaa, ex.studios, ex.genres, ex.poster];
      if (row.some((v, i) => (v ?? null) !== (now[i] ?? null))) progress.changed++;
      updShow.run(...row, ex.id);
      return { id: ex.id, nfo, providerIds };
    }
    progress.changed++;
    const r = insShow.run(lib.id, dir, ...row);
    return { id: Number(r.lastInsertRowid), nfo, providerIds };
  }

  async function handleVideo(dir, file, names, ctx) {
    const full = path.join(dir, file);
    progress.files++;
    seen.add(full);
    const base = path.parse(file).name;
    let nfoName = names.get(`${base}.nfo`.toLowerCase());
    if (!nfoName && lib.type === 'movies' && ctx.videoCount === 1) nfoName = names.get('movie.nfo');
    const [st, nst] = await Promise.all([stat(full), nfoName ? stat(path.join(dir, nfoName)) : null]);
    if (!st) return;
    const ex = existing.get(full);
    if (ex && !ex.missing_since && ex.mtime === st.mtimeMs && ex.size === st.size && (ex.nfo_mtime || null) === (nst ? nst.mtimeMs : null)) return;

    const nfoText = nfoName ? (await read(path.join(dir, nfoName))) || '' : '';
    const nfo = nfoText ? parseNfo(nfoText) : null;
    const providerIds = {
      ...parseProviderIds(path.basename(dir)),
      ...parseProviderIds(base),
      ...(ctx.show?.providerIds || {}),
      ...nfoProviderIds(nfoText),
    };
    const providerIdsJson = Object.keys(providerIds).length ? JSON.stringify(providerIds) : null;
    const hash = !ex
      ? await contentHash(full, st.size)
      : ex.mtime !== st.mtimeMs && ex.size === st.size
        ? await contentHash(full, st.size)
        : ex.size === st.size ? (ex.content_hash ?? null) : null;
    const emit = (row) => {
      const fullRow = [...row, hash, null];
      if (ex) queue(fullRow);
      else pendingNew.push(fullRow);
    };
    const art = pickArt(names, base, lib.type === 'tv' ? 'episode' : 'movie');
    const poster = art ? path.join(dir, art) : null;
    let runtime = nfo?.durationSec || 0, probed = runtime ? 1 : 0;
    if (!runtime && nfo?.runtimeSec) runtime = nfo.runtimeSec; // provisional, ffprobe will correct it

    if (lib.type === 'clips') {
      // clips and interviews: short videos of every kind, one channel, shuffled; the file name is the title
      emit([lib.id, null, 'clip', full, nfo?.title || cleanName(base), nfo?.plot || '', nfo?.year, null, null, nfo?.aired || '', null, '',
        runtime, probed, j([]), j(nfo?.genres), j([]), poster, st.mtimeMs, st.size, nst ? nst.mtimeMs : null, '', '', providerIdsJson]);
    } else if (lib.type === 'music') {
      // music video: NFO first, else "Artist - Title" from the file name
      const m = base.match(/^(.+?)\s+-\s+(.+)$/);
      const artist = nfo?.artist || (m ? m[1].trim() : path.basename(dir));
      const title = nfo?.title || (m ? m[2].trim() : cleanName(base));
      emit([lib.id, null, 'musicvideo', full, title, nfo?.plot || '', nfo?.year, null, null, nfo?.aired || '', nfo?.rating ?? null, nfo?.mpaa || '',
        runtime, probed, j(nfo?.studios), j(nfo?.genres), j([]), poster, st.mtimeMs, st.size, nst ? nst.mtimeMs : null, artist, nfo?.album || '', providerIdsJson]);
    } else if (lib.type === 'movies') {
      const folder = ctx.videoCount === 1 ? path.basename(dir) : base;
      emit([lib.id, null, 'movie', full, nfo?.title || cleanName(folder), nfo?.plot || '', nfo?.year ?? yearOf(folder), null, null,
        nfo?.aired || '', nfo?.rating ?? null, nfo?.mpaa || '', runtime, probed, j(nfo?.studios), j(nfo?.genres), j(nfo?.actors),
        poster, st.mtimeMs, st.size, nst ? nst.mtimeMs : null, null, null, providerIdsJson]);
    } else {
      let season = nfo?.season, episode = nfo?.episode;
      const m = base.match(/S(\d{1,3})\s*E(\d{1,3})/i) || base.match(/\b(\d{1,2})x(\d{2,3})\b/i);
      if (m && (season == null || season < 0)) { season = Number(m[1]); episode = Number(m[2]); }
      let title = nfo?.title;
      if (!title) title = base.replace(/^.*?S\d+\s*E\d+\s*[-. ]*/i, '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/[._]+/g, ' ').trim() || base;
      emit([lib.id, ctx.show.id, 'episode', full, title, nfo?.plot || '', nfo?.year, season ?? null, episode ?? null,
        nfo?.aired || '', nfo?.rating ?? null, nfo?.mpaa || '', runtime, probed, j(nfo?.studios), j(nfo?.genres), j(nfo?.actors),
        poster, st.mtimeMs, st.size, nst ? nst.mtimeMs : null, null, null, providerIdsJson]);
    }
  }

  const unreadable = await walkDirs(lib.path, {
    io: dirs,
    skip: (name) => EXTRA_DIR.test(name),
    onDir: async (dir, entries, show) => {
      progress.dirs++;
      const names = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]));
      if (lib.type === 'tv' && names.has('tvshow.nfo')) show = await loadShow(dir, names);

      const videos = entries.filter((e) => e.isFile() && VIDEO.has(path.extname(e.name).toLowerCase()) && !EXTRA_FILE.test(e.name));
      if (videos.length) {
        let ctx = { videoCount: videos.length, show };
        if (lib.type === 'tv' && !show) {
          const root = SEASON_DIR.test(path.basename(dir)) ? path.dirname(dir) : dir;
          const rootNames = root === dir ? names : new Map((await listEntries(root, dirs).catch(() => [])).filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]));
          ctx = { videoCount: videos.length, show: await loadShow(root, rootNames) };
        }
        await Promise.all(videos.map((v) => handleVideo(dir, v.name, names, ctx)));
      }
      return show; // the show a folder settles on is what the folders below it inherit
    },
  });
  flush();

  // mark vanished rows missing before reconciling a move or confirming a deletion
  const now = Date.now();
  const gone = safeRemovals(db, lib, [...existing.keys()].filter((p) => !seen.has(p)), existing.size, seen.size, unreadable);
  if (gone.length) {
    const mark = db.prepare('UPDATE items SET missing_since=? WHERE path=? AND missing_since IS NULL');
    tx(db, () => { for (const p of gone) mark.run(now, p); });
  }

  // a new path with the same cheap hash as a missing row is that row moved, not a new item
  const findMissing = db.prepare('SELECT id FROM items WHERE library_id=? AND content_hash=? AND size=? AND missing_since IS NOT NULL ORDER BY missing_since LIMIT 1');
  const relink = db.prepare(`UPDATE items SET library_id=?,show_id=?,kind=?,path=?,title=?,plot=?,year=?,season=?,episode=?,aired=?,rating=?,mpaa=?,runtime=?,probed=?,studios=?,genres=?,actors=?,poster=?,mtime=?,size=?,nfo_mtime=?,artist=?,album=?,provider_ids=?,content_hash=?,missing_since=NULL WHERE id=?`);
  const used = new Set();
  const relinks = [];
  for (const r of pendingNew) {
    const row = r.map((v) => (v === undefined ? null : v));
    const hash = row[24];
    const match = hash ? findMissing.get(row[0], hash, row[19]) : null;
    if (match && !used.has(match.id)) {
      used.add(match.id);
      relinks.push([...row.slice(0, 25), match.id]);
      progress.changed++;
      progress.moved = (progress.moved || 0) + 1;
    } else queue(row);
  }
  if (relinks.length) tx(db, () => { for (const r of relinks) relink.run(...r); });
  flush();

  // a row missing since an earlier scan is confirmed gone only after reconciliation
  if (gone.length) {
    const confirm = db.prepare('DELETE FROM items WHERE path=? AND missing_since IS NOT NULL AND missing_since < ?');
    let removed = 0;
    tx(db, () => { for (const p of gone) removed += confirm.run(p, now).changes; });
    progress.removed = (progress.removed || 0) + removed;
  }
  db.prepare('DELETE FROM shows WHERE library_id=? AND id NOT IN (SELECT DISTINCT show_id FROM items WHERE show_id IS NOT NULL)').run(lib.id);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
}

const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.wma', '.m4b']);
const COVERS = ['cover', 'folder', 'front', 'album', 'albumart'];

/** What a spoken-word library holds: the label shown on screen, and the genre we give its items. */
export const TALK = {
  talk_interviews: { label: 'Interview', channel: 'Radio Interviews' },
  talk_podcasts: { label: 'Podcast', channel: 'Podcasts' },
  talk_audiobooks: { label: 'Audiobook', channel: 'Audiobooks' },
};

/** Audiobooks and many music files carry their cover inside the file: pull it out once (cached by file identity). */
async function embeddedCover(file, st, key = `${file}|${st.size}|${st.mtimeMs}`) {
  const dir = path.join(cfg.configDir, 'covers');
  const out = path.join(dir, crypto.createHash('md5').update(key).digest('hex') + '.jpg');
  try { await fs.access(out); return out; } catch { /* not extracted yet */ }
  await fs.mkdir(dir, { recursive: true });
  const r = await run(cfg.ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', file, '-an', '-map', '0:v:0?', '-frames:v', '1', '-vf', 'scale=-2:600', out], { timeout: 30000 });
  if (r.code !== 0) return null;
  return fs.access(out).then(() => out, () => null);
}

/** A sane year from the tags (some files carry DATE=0001-01-01), falling back to a "[1985] Album" folder name. */
export function yearFromTags(t, dir = '') {
  for (const k of [t.date, t.year, t.originalyear, t.originaldate, t.creation_time]) {
    const y = parseInt(String(k || '').slice(0, 4), 10);
    if (y >= 1900 && y <= 2100) return y;
  }
  const m = path.basename(dir).match(/^[[(](\d{4})[\])]/);
  return m && m[1] >= 1900 ? Number(m[1]) : null;
}

const tidy = (s) => String(s || '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
const num = (s) => { const n = parseInt(String(s || '').split('/')[0], 10); return Number.isFinite(n) ? n : null; };

/**
 * Radio libraries: audio files, tags read with ffprobe (only for new/changed files, 8 at a time).
 * Music radio items are 'track'. Spoken-word libraries (interviews, podcasts, audiobooks) produce 'talk' items:
 * the show or book is the album, the host or author is the artist, and the track number keeps chapters in order.
 */
async function scanRadio(db, lib, progress) {
  // self-heal: an earlier parser took the track number of "14 - Artist. Title" for the artist; re-read those few rows
  // (once per library: an artist that really is a number, such as "311", would otherwise be re-read from disk on every scan)
  const healKey = `heal_numeric_artist_${lib.id}`;
  if (!db.prepare('SELECT 1 FROM settings WHERE key=?').get(healKey)) {
    db.prepare("UPDATE items SET mtime=0 WHERE library_id=? AND kind='track' AND artist GLOB '[0-9]*' AND artist NOT GLOB '*[^0-9]*'").run(lib.id);
    db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(healKey, '1');
  }
  db.prepare("UPDATE items SET mtime=0 WHERE library_id=? AND kind IN ('track','talk') AND year IS NOT NULL AND year<1900").run(lib.id); // junk dates such as 0001-01-01
  const talk = TALK[lib.type] || null;
  const kind = talk ? 'talk' : 'track';
  const existing = new Map(db.prepare('SELECT path,mtime,size FROM items WHERE library_id=?').all(lib.id).map((r) => [r.path, r]));
  const seen = new Set();
  const probes = new Pool(8);
  const ins = db.prepare(`INSERT INTO items (library_id,kind,path,title,year,runtime,probed,genres,actors,poster,mtime,size,artist,album,studios,plot,season,episode,aired)
    VALUES (?,?,?,?,?,?,1,?,'[]',?,?,?,?,?,'[]',?,?,?,?) ON CONFLICT(path) DO UPDATE SET kind=excluded.kind,title=excluded.title,year=excluded.year,runtime=excluded.runtime,
    genres=excluded.genres,poster=excluded.poster,mtime=excluded.mtime,size=excluded.size,artist=excluded.artist,album=excluded.album,plot=excluded.plot,
    season=excluded.season,episode=excluded.episode,aired=excluded.aired`);
  let batch = [];
  const flush = () => { if (!batch.length) return; const b = batch; batch = []; tx(db, () => { for (const r of b) ins.run(...r); }); };
  const albumArt = new Map();
  const skipDir = talk ? /^(@eadir|#recycle|\..*)$/i : EXTRA_DIR; // an "Interviews" folder is exactly what a talk library is made of

  async function visit(dir, entries) {
    progress.dirs++;
    const names = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]));
    const cover = COVERS.flatMap((c) => IMG.map((x) => c + x)).map((n) => names.get(n)).find(Boolean);
    await Promise.all(entries.filter((e) => e.isFile() && AUDIO.has(path.extname(e.name).toLowerCase())).map(async (e) => {
      const full = path.join(dir, e.name);
      seen.add(full); progress.files++;
      const st = await fs.stat(full).catch(() => null);
      if (!st) return;
      const ex = existing.get(full);
      if (ex && ex.mtime === st.mtimeMs && ex.size === st.size) return;
      const info = await probes.run(() => probeTags(full));
      if (!info || !(info.duration > 0)) return;
      const t = info.tags;
      const base = path.parse(e.name).name;
      const m = base.match(/^(?:\d+[\s.-]+)?(.+?)\s+-\s+(.+)$/);
      const year = yearFromTags(t, dir) ?? NaN;
      progress.changed++;
      // music: one extraction per album folder (its tracks share the picture); talk: per file (episodes and books differ)
      let cov = cover ? path.join(dir, cover) : null;
      if (!cov && talk) cov = await probes.run(() => embeddedCover(full, st));
      else if (!cov) { if (!albumArt.has(dir)) albumArt.set(dir, probes.run(() => embeddedCover(full, st, 'album|' + dir))); cov = await albumArt.get(dir); }
      if (!talk) {
        batch.push([lib.id, kind, full, t.title || (m ? m[2].trim() : base.replace(/^\d+[\s.-]+/, '')), Number.isFinite(year) ? year : null, info.duration,
          j(t.genre ? t.genre.split(/[;/]/).map((g) => g.trim()).filter(Boolean) : []), cov, st.mtimeMs, st.size,
          t.artist || t.album_artist || (m && !/^\d+$/.test(m[1].trim()) ? m[1].trim() : ''), t.album || '', '', null, null, null]);
      } else {
        // the folder names are the fallback for the show / book / host / author
        const parent = tidy(path.basename(dir)), grand = tidy(path.basename(path.dirname(dir)));
        const atRoot = path.resolve(dir) === path.resolve(lib.path);
        const book = t.album || (atRoot ? '' : parent);
        const who = t.artist || t.album_artist || t.author || t.composer || (lib.type === 'talk_audiobooks' && !atRoot && path.resolve(path.dirname(dir)) !== path.resolve(lib.path) ? grand : '');
        const plain = tidy(base.replace(/^\d+[\s.-]+/, '').replace(/^\d{4}-\d{2}-\d{2}[\s.-]*/, ''));
        const aired = (t.date || t.creation_time || '').slice(0, 10) || (/^\d{4}-\d{2}-\d{2}/.exec(base) || [''])[0];
        const plot = String(t.description || t.comment || t.synopsis || t.lyrics || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
        batch.push([lib.id, kind, full, t.title || plain || base, Number.isFinite(year) ? year : null, info.duration,
          j([talk.label]), cov, st.mtimeMs, st.size, who, book, plot, num(t.disc), num(t.track), aired || null]);
      }
      if (batch.length >= 300) flush();
    }));
  }
  const unreadable = await walkDirs(lib.path, { skip: (name) => skipDir.test(name), onDir: visit });
  flush();
  const gone = safeRemovals(db, lib, [...existing.keys()].filter((p) => !seen.has(p)), existing.size, seen.size, unreadable);
  if (gone.length) { const del = db.prepare('DELETE FROM items WHERE path=?'); tx(db, () => { for (const p of gone) del.run(p); }); progress.removed = (progress.removed || 0) + gone.length; }
  if (!talk) await backfillCovers(db, lib);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
}

/**
 * Tracks scanned before covers were read have no picture. Look once per album folder (for up to ~25 seconds per scan, four folders at a time): the first track's embedded art goes to every track of that folder.
 * A folder with no art is marked with '' so it is not tried again.
 */
async function backfillCovers(db, lib, budgetMs = 25000) {
  const rows = db.prepare('SELECT id,path FROM items WHERE library_id=? AND poster IS NULL ORDER BY path').all(lib.id);
  if (!rows.length) return;
  const byDir = new Map();
  for (const r of rows) { const d = path.dirname(r.path); (byDir.get(d) || byDir.set(d, []).get(d)).push(r); }
  const set = db.prepare('UPDATE items SET poster=? WHERE id=?');
  const queue = [...byDir], deadline = Date.now() + budgetMs;
  const worker = async () => { // four at a time, for up to ~25 seconds per scan: a big library is covered in a few scans, not a few days
    for (let job = queue.shift(); job && Date.now() < deadline; job = queue.shift()) {
      const [dir, list] = job;
      const st = await fs.stat(list[0].path).catch(() => null);
      const cov = st ? await embeddedCover(list[0].path, st, 'album|' + dir).catch(() => null) : null;
      tx(db, () => { for (const r of list) set.run(cov || '', r.id); });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/**
 * One advert row, and the only error that may be swallowed is the one that means "we already have this
 * file". A bare catch here also hid a read-only disk, a missing column and a full temporary directory,
 * and the scan then finished as if every advert had been added. The duplicate is matched on SQLite's
 * message, which names the unique column; `errcode` would discriminate just as cleanly but appears in
 * neither the v22.13.0 nor the v24.18.1 `node:sqlite` documentation, and `engines` allows 22.13.
 * Takes the prepared statement rather than the database, so the scan prepares once and a test can
 * drive this without a database at all. Returns true when the row was added.
 */
export function insertAd(ins, title, source, file, duration, status, libraryId, kind) {
  try { ins.run(title, source, file, duration, status, libraryId, kind); return true; } catch (e) {
    if (/^UNIQUE constraint failed: ads\.source$/.test(String(e?.message))) return false;
    throw e;
  }
}

async function scanAdsLibrary(db, lib, progress) {
  const kind = { ads_tv: 'tv', ads_movies: 'movie', ads_idents: 'ident' }[lib.type] || 'all';
  db.prepare('UPDATE ads SET kind=? WHERE library_id=?').run(kind, lib.id);
  const files = [];
  const unreadable = await walkDirs(lib.path, {
    onDir: (dir, entries) => {
      for (const e of entries) if (e.isFile() && VIDEO.has(path.extname(e.name).toLowerCase())) files.push(path.join(dir, e.name));
    },
  });
  progress.files = files.length;
  const known = new Map(db.prepare('SELECT source,id FROM ads WHERE library_id=?').all(lib.id).map((r) => [r.source, r.id]));
  const knownTotal = known.size;
  const ins = db.prepare("INSERT INTO ads(title,source,file,duration,status,library_id,kind) VALUES(?,?,?,?,?,?,?)");
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < files.length) {
      const f = files[i++];
      if (known.has(f)) { known.delete(f); continue; }
      const p = await probe(f);
      if (insertAd(ins, path.parse(f).name, f, f, p?.duration || 0, p ? 'ready' : 'error', lib.id, kind)) progress.changed++;
    }
  }));
  const removable = new Set(safeRemovals(db, lib, [...known.keys()], knownTotal, files.length, unreadable));
  for (const [source, id] of known) {
    if (!removable.has(source)) continue;
    db.prepare('UPDATE blocks SET ad_id=NULL WHERE ad_id=?').run(id);
    db.prepare('DELETE FROM ads WHERE id=?').run(id);
  }
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
}
