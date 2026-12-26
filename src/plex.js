// Plex as a source of TV and films, beside Jellyfin / Emby (they share one API) and Navidrome.
// Items are stored as  ms://<sourceId>/<part key>  and turned into a playable URL only at the moment ffmpeg needs it,
// so the account token is never kept in an item path and never sent to the browser.
//
// Plex differs from Jellyfin in three ways that matter here:
//  - the token travels as an X-Plex-Token header (so this module owns its own request helper),
//  - durations are milliseconds, and the Part key is a path ("/library/parts/141/1699999999/file.mkv"),
//  - the API answers JSON when asked, so no XML parser is needed.
// The Part key is what gets stored: playback then costs no API call at all, which matters because resolveMedia()
// runs inside the broadcaster at the moment a programme starts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cfg } from './config.js';
import { tx, getSettings } from './db.js';
import { syncPlexChannels } from './channels.js';

const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const covers = () => path.join(cfg.configDir, 'covers');
const coverFile = (srcId, id) => path.join(covers(), `plex_${srcId}_${String(id).replace(/[^\w-]/g, '')}.jpg`);
/** A short signature of the metadata, so a scan can tell an edited item from an unchanged one without keeping it all. */
const sig = (o) => parseInt(crypto.createHash('md5').update(JSON.stringify(o)).digest('hex').slice(0, 7), 16);

// Every request is signed as a device. One identifier shared by every install would make two Videodyne boxes on
// one Plex account the same device, and revoking it in Plex would revoke them both, so the identifier is minted
// once per install and kept in the settings table. `plex_client_id` is deliberately not a `DEFAULTS` key: it is
// internal, read here and handed to `HEADERS`, and `GET`/`PUT /api/settings` must be able to neither show it nor
// overwrite it — the same shape as the `auth` row and the scanner cursors.
const CLIENT_KEY = 'plex_client_id';
/** What a caller with no database signs as, so a request never goes out with an empty identifier (a test builds such a src). */
const LEGACY_CLIENT_ID = 'videodyne';

/** The identifier this install signs as, created on first use. Stable across restarts and upgrades. */
export function plexClientId(db) {
  const stored = String(db.prepare('SELECT value FROM settings WHERE key=?').get(CLIENT_KEY)?.value ?? '');
  const id = stored.replace(/[^A-Za-z0-9-]/g, ''); // Plex documents the header as alphanumerics and dashes
  if (id) return id;
  const minted = crypto.randomUUID();
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(CLIENT_KEY, minted);
  return minted;
}

/** One source row, signed: every `src` that reaches this module carries the identifier, so no request helper needs an argument. */
export const withClientId = (db, src) => (src?.kind === 'plex' ? { ...src, clientId: plexClientId(db) } : src);

const HEADERS = (src) => ({
  'X-Plex-Token': src.token || '',
  'X-Plex-Client-Identifier': src.clientId || LEGACY_CLIENT_ID,
  'X-Plex-Product': 'Videodyne',
  'X-Plex-Version': '1',
});

const RETRY_DELAYS = [250, 750]; // ms between attempts: a relay hiccup or one 502 must not cost a whole scan (#31)
const BASE_TTL = 10 * 60 * 1000; // how long the address that answered is kept first, so a page-by-page scan learns the walk once
const bases = new Map(); // source id or url -> { at, url, link, sig }
const baseKey = (src) => (src?.id != null ? `s${src.id}` : String(src?.url || ''));
const health = new Map(); // source id -> { at, sig, value }: the last probe `/api/status` reported
const HEALTH_TTL = 15000;

/** `sources.conns` is JSON text (or an array a caller hands over): [{uri, local, relay}], and a bad row is no list, not a throw. */
export function parseConns(c) {
  let a = c;
  if (typeof c === 'string') { try { a = JSON.parse(c); } catch { return []; } }
  return arr(a).filter((x) => x && x.uri).map((x) => ({ uri: String(x.uri), local: !!x.local, relay: !!x.relay }));
}

/** Local first, then a remote address, then a relay: the order a server should be asked in. */
export const rank = (c) => (c.local ? 0 : c.relay ? 2 : 1);

/** A private address or a name that only resolves on the LAN, for an address a caller typed rather than `plex.tv` listed. */
export const looksLocal = (uri) => {
  let host = '';
  try { host = new URL(/^https?:\/\//i.test(String(uri || '')) ? uri : `http://${uri}`).hostname; } catch { return false; }
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[::1\])/i.test(host) || /\.local$/i.test(host);
};

const sigOf = (src) => { const l = parseConns(src?.conns); return l.length ? l.map((c) => c.uri).sort().join('|') : `url:${String(src?.url || '')}`; };

/**
 * The addresses to try for one source: local, then remote, then relay, with the one that answered last time
 * first for ten minutes. Plex lists every address its server offers, and the LAN one is dead the moment the
 * owner is away from home (#31): walking the list is what makes a scan work from anywhere. A source with no
 * `conns` - a token pasted in, which is what an install from before the sign-in has - has one address, and its
 * link is `direct`, because nothing told us where it is. `now` is the tests' seam for the ten minutes.
 */
export function plexBase(src, now = Date.now) {
  const list = parseConns(src?.conns);
  const ranked = list.length
    ? [...list].sort((a, b) => rank(a) - rank(b)).map((c) => ({ url: c.uri, link: c.local ? 'local' : c.relay ? 'relay' : 'remote' }))
    : [{ url: String(src?.url || ''), link: 'direct' }];
  const hit = bases.get(baseKey(src));
  if (!hit || hit.sig !== sigOf(src) || now() - hit.at >= BASE_TTL) return ranked;
  const at = ranked.findIndex((c) => c.url === hit.url);
  return at > 0 ? [ranked[at], ...ranked.slice(0, at), ...ranked.slice(at + 1)] : ranked;
}

/** The address and link the last request used, or null before one was answered - what the check route reports. */
export function plexLink(src, now = Date.now) {
  const hit = bases.get(baseKey(src));
  return hit && hit.sig === sigOf(src) && now() - hit.at < BASE_TTL ? { url: hit.url, link: hit.link } : null;
}

/**
 * One request to a Plex server. `doFetch` is injected so the tests can answer without a server.
 * 401/403 is the token; everything else is the address or the network, and the messages say which.
 *
 * The request goes to `plexBase`'s first address, and a network error or a 5xx moves on to the next one: a
 * dead LAN URI costs the walk instead of the scan, which used to abort with every attempt spent on the one
 * address (#31). One address on its own is asked again twice with a backoff - a relay hiccup or one 502
 * should not lose a scan. A 401 is never retried and never moves on: a wrong token stays wrong, and the
 * sentence is what the caller shows the owner. `wait` is injected so a case can assert the backoff without
 * sleeping through it, and `now` is the seam for the ten-minute cache.
 */
export async function plexGet(src, pathAndQuery, { doFetch = fetch, headers = {}, timeout = 30000, binary = false, attempts = RETRY_DELAYS.length + 1, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  // `retry` travels on the error: it is the one thing the loop below has to know, and a message would be a
  // string a caller could change by accident.
  const fail = (message, retry) => Object.assign(new Error(message), { retry });
  const once = async (base) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await doFetch(`${base.url}${pathAndQuery}`, {
        headers: { ...HEADERS(src), Accept: binary ? '*/*' : 'application/json', ...headers },
        signal: ctl.signal,
      });
      if (r.status === 401 || r.status === 403) throw fail('the server rejected the token', false);
      if (!r.ok) throw fail(`the server answered ${r.status}`, r.status >= 500);
      return binary ? Buffer.from(await r.arrayBuffer()) : r.json();
    } catch (e) {
      if (e?.retry !== undefined) throw e;
      if (e?.name === 'AbortError') throw fail('the server did not answer in time', true);
      throw fail(`could not reach ${base.url} (${e?.cause?.code || e?.message || e})`, true);
    } finally { clearTimeout(t); }
  };
  const list = plexBase(src, now);
  const tries = list.length > 1 ? list : list.flatMap((c) => Array(attempts).fill(c));
  let last;
  for (let n = 0; n < tries.length; n += 1) {
    try {
      const body = await once(tries[n]);
      bases.set(baseKey(src), { at: now(), url: tries[n].url, link: tries[n].link, sig: sigOf(src) });
      return body;
    } catch (e) {
      last = e;
      if (!e?.retry) throw e;
      if (tries[n + 1]?.url === tries[n].url) await wait(RETRY_DELAYS[Math.min(n + 1, RETRY_DELAYS.length) - 1]);
    }
  }
  throw last;
}

/** What ffmpeg should read for a stored item path: ms://<sourceId>/<part key> -> the part's URL, token in the query. */
export const plexPartUrl = (src, ref) =>
  `${src.url}/library/parts/${String(ref).split('/').map(encodeURIComponent).join('/')}?X-Plex-Token=${encodeURIComponent(src.token || '')}`;

/** "/library/parts/141/1699999999/file.mkv" -> "141/1699999999/file.mkv"; null when Plex did not give one. */
export function partRef(part) {
  const m = /^\/library\/parts\/(.+)$/.exec(String(part?.key || ''));
  if (m) return m[1];
  if (part?.id && part?.file) return `${part.id}/${path.basename(String(part.file))}`; // no key: the documented shape, rebuilt
  return null;
}

const SECTION_TYPE = { movie: 'movies', show: 'tv', artist: 'radio' };

/**
 * Check a server and its token; returns what can be added. `views` has the same shape as the Jellyfin answer
 * ({id, name, type}), so Setup needs no Plex branch: its film, TV and music sections are all offered - music as a
 * radio library, the same shape Navidrome produces - and a server with none of them says so.
 */
export async function discoverPlex(url, token, { doFetch = fetch, clientId, conns } = {}) {
  const src = { url, token: String(token || '').trim(), kind: 'plex', clientId, ...(conns ? { conns } : {}) };
  if (!src.url) throw new Error('enter the server address, for example 192.168.1.111:32400');
  if (!src.token) throw new Error('enter a Plex token (Plex: Account settings, or the X-Plex-Token in any media URL)');
  const who = (await plexGet(src, '/', { doFetch }))?.MediaContainer || {};
  const all = arr((await plexGet(src, '/library/sections', { doFetch }))?.MediaContainer?.Directory);
  if (!all.length) throw new Error('the server has no libraries');
  const views = all
    .filter((d) => ['movies', 'tv', 'radio'].includes(SECTION_TYPE[d.type]))
    .map((d) => ({ id: String(d.key), name: d.title || '', type: SECTION_TYPE[d.type] }));
  if (!views.length) throw new Error('this Plex server has no film, TV or music libraries');
  return {
    kind: 'plex', url: src.url,
    name: who.friendlyName || 'Plex', product: 'Plex', version: who.version || '',
    userId: who.machineIdentifier || null, views,
    link: plexLink(src)?.link || 'direct',
  };
}

/**
 * Can this server be reached now, over which link, and how long the answer took: `{reachable, link, ms}`, plus
 * the reason when it cannot. It walks the same list `plexGet` does, so the address Setup reports is the one a
 * scan would use. The budget per address is short on purpose - a check that hangs for the 30 s a scan may
 * afford is worse than one that answers.
 */
export async function plexCheck(src, o = {}) {
  const started = Date.now();
  try {
    await plexGet(src, '/', { ...o, timeout: o.timeout ?? 10000 });
    return { reachable: true, link: plexLink(src, o.now)?.link ?? null, ms: Date.now() - started };
  } catch (e) {
    const error = /rejected the token/.test(e?.message || '') ? 'the token was rejected; sign in to Plex again' : e?.message || String(e);
    return { reachable: false, link: null, ms: Date.now() - started, error };
  }
}

/**
 * The health of each Plex source, which is what `/api/status` carries and the Setup row renders: whether the
 * server answers and over which link, whether its token is still good, when its libraries were last read, how
 * many items they hold and how many sections are installed here. The counts are the database's and cost no
 * request; the three that describe the server are a probe, and a stopped server is `reachable: false` with the
 * reason rather than a thrown route.
 *
 * The probe is short and its answer is kept for fifteen seconds, because `/api/status` is read on a six-second
 * timeout by the desktop shell (`desktop/main.js`): a health row is read from a screen, never waited on. `now`,
 * `ttl` and `doFetch` are the tests' seams.
 */
export async function plexHealth(db, { doFetch = fetch, now = Date.now, timeout = 1500, ttl = HEALTH_TTL } = {}) {
  const out = [];
  for (const src of db.prepare("SELECT * FROM sources WHERE kind='plex' ORDER BY id").all()) {
    const prefix = `ms://${src.id}/`;
    const libs = db.prepare('SELECT id, last_scan FROM libraries WHERE substr(path,1,length(?))=?')
      .all(prefix, prefix);
    const ids = libs.map((l) => l.id);
    const items = ids.length
      ? Number(db.prepare(`SELECT COUNT(*) AS n FROM items WHERE library_id IN (${ids.map(() => '?').join(',')})`).get(...ids).n) || 0
      : 0;
    const sig = sigOf(src);
    const hit = health.get(src.id);
    let chk = hit && hit.sig === sig && now() - hit.at < ttl ? hit.value : null;
    if (!chk) {
      chk = await plexCheck(src, { doFetch, now, timeout });
      health.set(src.id, { at: now(), sig, value: chk });
    }
    const token = !/rejected the token|sign in to Plex again/i.test(String(chk.error || ''));
    out.push({
      id: src.id, name: src.name,
      reachable: !!chk.reachable, link: chk.link ?? null, token,
      lastScan: libs.reduce((t, l) => Math.max(t, Number(l.last_scan) || 0), 0) || null,
      items, sections: libs.length,
      ...(chk.reachable ? {} : { error: chk.error || 'the server did not answer' }),
    });
  }
  return out;
}

/**
 * Ask Plex to rescan the sections this source has installed here - one `/library/sections/{key}/refresh` per
 * key. Plex answers before it walks its own disk, so this returns while that walk is still going. A server that
 * does not answer throws, and the caller turns that into the sentence the button shows.
 */
export async function plexRefresh(src, keys, { doFetch = fetch, timeout = 15000 } = {}) {
  const asked = [];
  for (const key of arr(keys).filter((k) => k !== '' && k != null)) {
    await plexGet(src, `/library/sections/${encodeURIComponent(key)}/refresh`, { doFetch, timeout });
    asked.push(String(key));
  }
  return asked;
}

const PAGE = 500;

/** Every item in a section, 500 at a time, until Plex says we have them all. */
async function pages(src, query, doFetch) {
  const out = [];
  for (let start = 0; ; start += PAGE) {
    const q = `${query}${query.includes('?') ? '&' : '?'}X-Plex-Container-Start=${start}&X-Plex-Container-Size=${PAGE}`;
    const mc = (await plexGet(src, q, { doFetch, timeout: 90000 }))?.MediaContainer || {};
    const items = arr(mc.Metadata || mc.Video);
    out.push(...items);
    // totalSize is the truth; without it, a short page is the end
    const total = Number(mc.totalSize ?? mc.size ?? 0);
    if (!items.length || (total ? out.length >= total : items.length < PAGE)) break;
  }
  return out;
}

const genresOf = (it) => arr(it.Genre).map((g) => g.tag).filter(Boolean);
// The cast map Plex hands over, with the two credits a film page shows above the cast: a director and a writer
// are not roles an actor was given, so they carry the credit as their role (PLEX2/P7).
const rolesOf = (it) => [
  ...arr(it.Director).map((d) => ({ name: d.tag || '', role: 'Director' })),
  ...arr(it.Writer).map((w) => ({ name: w.tag || '', role: 'Writer' })),
  ...arr(it.Role).map((r) => ({ name: r.tag || '', role: r.role || '' })),
].filter((r) => r.name).slice(0, 15);
const jsonArr = (a) => JSON.stringify(a || []);

/**
 * Which of an item's `Media` entries the scan stores. An optimized version sits beside the original as another
 * entry, and a relay link can keep up with it where the original is too big, so the owner can ask for it (D10);
 * with the setting off, and for an item Plex has not optimized, the first entry is what Plex would play.
 */
const pickMedia = (list, preferOptimized) => (preferOptimized
  ? list.find((m) => m.optimizedForStreaming || m.proxyType || /optimized/i.test(String(m.title || m.version || ''))) || list[0]
  : list[0]);

/** Plex `Media[].Part[].Stream[]` -> the facts `media.probe` answers, stored on `items.streams`; null when absent. */
function plexStreams(media, part) {
  const streams = arr(part?.Stream);
  if (!streams.length) return null;
  const kind = (s) => Number(s.streamType) || ({ video: 1, audio: 2, subtitle: 3 }[String(s.streamType || s.type || '').toLowerCase()] || 0);
  const pick = (t) => streams.filter((s) => kind(s) === t).map((s) => ({
    index: Number(s.index) || 0, // Plex's own stream index, kept so a remote subtitle names the same stream Plex does
    lang: s.language || '', title: s.title || '', default: !!s.default, forced: !!s.forced, codec: s.codec || '',
    ...(t === 3 && s.key ? { key: String(s.key) } : {}),
  }));
  const audio = pick(2), video = streams.find((s) => kind(s) === 1);
  const facts = { audio, subs: pick(3), hasAudio: audio.length > 0, hasVideo: !!video,
    vcodec: video?.codec || media?.videoCodec || '', acodec: audio[0]?.codec || media?.audioCodec || '' };
  const bitrate = Number(media?.bitrate) || 0;
  if (bitrate) facts.bitrate = bitrate;
  if (media?.videoResolution) facts.videoResolution = String(media.videoResolution);
  return JSON.stringify(facts);
}

/**
 * Scan one Plex section into shows and items. Throws — leaving everything exactly as it was — when the server cannot
 * be read, so a server that is switched off never looks like a library that was emptied.
 */
export async function scanPlex(db, lib, src, sectionKey, progress = {}, { safeRemovals, fetch: doFetch = fetch } = {}) {
  const tv = lib.type === 'tv';
  const radio = lib.type === 'radio'; // a music section: tracks, in the shape Navidrome already stores (PLEX2/P8)
  const preferOptimized = !!getSettings(db).plexPreferOptimized;
  const all = await pages(src, `/library/sections/${encodeURIComponent(sectionKey)}/all`, doFetch);
  const items = all.filter((it) => it.type === (tv ? 'episode' : radio ? 'track' : 'movie'));
  progress.files = items.length;

  const existing = new Map(db.prepare('SELECT path,mtime,size FROM items WHERE library_id=?').all(lib.id).map((r) => [r.path, r]));
  const showIds = new Map();
  const selShow = db.prepare('SELECT id FROM shows WHERE path=?');
  const insShow = db.prepare('INSERT INTO shows(library_id,path,title,plot,year,rating,mpaa,studios,genres,poster) VALUES(?,?,?,?,?,?,?,?,?,?)');
  const updShow = db.prepare('UPDATE shows SET title=?,plot=?,year=?,rating=?,mpaa=?,studios=?,genres=?,poster=? WHERE id=?');
  const want = []; // art still to download, as show:<id> or item:<id>

  // A show row comes from its episodes: Plex puts the series title and year on every episode, so the series itself
  // never has to be listed (one request fewer, and it works for a library Plex is still scanning).
  if (tv) {
    const shows = new Map();
    for (const ep of items) {
      const key = String(ep.grandparentRatingKey || '');
      if (key && !shows.has(key)) shows.set(key, ep);
    }
    tx(db, () => {
      for (const [key, ep] of shows) {
        const p = `ms://${src.id}/show/${key}`; // never an item path: a show has no stream of its own
        const row = [ep.grandparentTitle || '', '', ep.grandparentYear ?? null, null, '', '[]', '[]', null];
        const ex = selShow.get(p);
        if (ex) { updShow.run(...row, ex.id); showIds.set(key, ex.id); }
        else { showIds.set(key, Number(insShow.run(lib.id, p, ...row).lastInsertRowid)); progress.changed = (progress.changed || 0) + 1; }
        if (ep.grandparentThumb) want.push({ ns: 'show', id: key, thumb: ep.grandparentThumb, path: p });
      }
    });
  }

  const seen = new Set();
  const trailers = []; // the film items whose extras this scan will read, capped below so a library of thousands is not thousands of requests
  const upsert = db.prepare(`INSERT INTO items
    (library_id,show_id,kind,path,title,plot,year,season,episode,aired,rating,mpaa,runtime,probed,studios,genres,actors,poster,mtime,size,nfo_mtime,artist,album,streams)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,NULL,?,?,?)
    ON CONFLICT(path) DO UPDATE SET show_id=excluded.show_id,kind=excluded.kind,title=excluded.title,plot=excluded.plot,year=excluded.year,
      season=excluded.season,episode=excluded.episode,aired=excluded.aired,rating=excluded.rating,mpaa=excluded.mpaa,runtime=excluded.runtime,
      probed=1,studios=excluded.studios,genres=excluded.genres,actors=excluded.actors,poster=excluded.poster,mtime=excluded.mtime,size=excluded.size,streams=excluded.streams`);
  const setPoster = db.prepare('UPDATE items SET poster=? WHERE path=?');

  tx(db, () => {
    for (const it of items) {
      const media = pickMedia(arr(it.Media), preferOptimized);
      const part = arr(media?.Part)[0];
      const ref = partRef(part);
      const runtime = Math.round(Number(it.duration) / 1000) || 0;
      if (!ref || !(runtime > 0)) continue; // nothing to play, or nothing to schedule
      const p = `ms://${src.id}/${ref}`;
      seen.add(p);
      const show = tv ? showIds.get(String(it.grandparentRatingKey || '')) ?? null : null;
      if (tv && show == null) continue; // an episode whose series could not be read
      const meta = {
        title: it.title || '', plot: it.summary || '', year: it.year ?? null,
        season: tv ? it.parentIndex ?? null : null, episode: tv ? it.index ?? null : null,
        aired: String(it.originallyAvailableAt || '').slice(0, 10) || null,
        rating: it.audienceRating ?? it.rating ?? null, mpaa: it.contentRating || '',
        studios: it.studio ? [it.studio] : [], genres: genresOf(it), actors: rolesOf(it),
        // a track's artist and album are the two facts `songKey` and the radio families read; an album artist
        // outranks a track artist, which is what a compilation's songs are filed under
        artist: radio ? (it.grandparentTitle || it.originalTitle || '') : null,
        album: radio ? (it.parentTitle || '') : null,
      };
      const streams = plexStreams(media, part);
      const size = sig([meta, runtime, streams]);
      const mtime = Number(it.updatedAt) || Number(it.addedAt) || 0;
      const ex = existing.get(p);
      const art = coverFile(src.id, it.ratingKey);
      const hasArt = fs.existsSync(art);
      if (!tv && it.ratingKey && trailers.length < 25) trailers.push({ ratingKey: String(it.ratingKey), title: it.title || '', year: it.year ?? null });
      if (!hasArt && it.thumb) want.push({ ns: 'item', id: it.ratingKey, thumb: it.thumb, path: p });
      if (ex && ex.mtime === mtime && ex.size === size) { if (hasArt) setPoster.run(art, p); continue; } // unchanged since the last scan
      progress.changed = (progress.changed || 0) + 1;
      upsert.run(lib.id, show, tv ? 'episode' : radio ? 'track' : 'movie', p, meta.title, meta.plot, meta.year, meta.season, meta.episode, meta.aired,
        meta.rating, meta.mpaa, runtime, jsonArr(meta.studios), jsonArr(meta.genres), JSON.stringify(meta.actors), hasArt ? art : null, mtime, size, meta.artist, meta.album, streams);
    }
  });

  // A section that returns nothing (or a page that stopped early) is not evidence of deletion: the same two-scan rule
  // that protects an offline NFS share protects a Plex server that is rebooting.
  const gone = safeRemovals(db, lib, [...existing.keys()].filter((p) => !seen.has(p)), existing.size, seen.size, []);
  if (gone.length) {
    const del = db.prepare('DELETE FROM items WHERE path=?');
    tx(db, () => { for (const p of gone) del.run(p); });
    progress.removed = (progress.removed || 0) + gone.length;
  }
  db.prepare('DELETE FROM shows WHERE library_id=? AND id NOT IN (SELECT DISTINCT show_id FROM items WHERE show_id IS NOT NULL)').run(lib.id);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
  if (trailers.length) progress.ads = (progress.ads || 0) + await plexTrailers(db, src, trailers, doFetch);
  await plexChannels(db, src, lib, sectionKey, tv, doFetch, progress, preferOptimized);
  await fetchArt(db, src, lib, want, doFetch);
  progress.link = plexLink(src)?.link ?? null; // which of the server's addresses the scan used, for the owner and the report
}

/** The `ms://` path a collection or playlist member would have been stored under, resolved to its item id. */
const memberId = (src, member, pathId, preferOptimized) => {
  const ref = partRef(arr(pickMedia(arr(member?.Media), preferOptimized)?.Part)[0]);
  return ref ? pathId.get(`ms://${src.id}/${ref}`) ?? null : null;
};

/**
 * Trailers and featurettes a Plex film carries become adverts (PLEX2/P9). The extra's own part is the ad's
 * `file`, addressed `ms://<source>/<part>` exactly as an item is: nothing is downloaded, the token stays in the
 * sources row, the scheduler resolves it when the spot airs, and `removeAd` has no file to unlink. The year rides
 * in the title, which is the only place `daypart.js` `guessAdYear` reads it, so an advert matches the decade of the
 * programme beside it. Re-reading an item inserts nothing new: `ads.source` is UNIQUE.
 */
async function plexTrailers(db, src, films, doFetch) {
  const ins = db.prepare("INSERT OR IGNORE INTO ads(title, source, file, duration, status, kind) VALUES(?,?,?,?,'ready','movie')");
  let added = 0;
  for (const f of films) {
    let extras = [];
    try {
      extras = arr((await plexGet(src, `/library/metadata/${encodeURIComponent(f.ratingKey)}/extras`, { doFetch, timeout: 60000 }))?.MediaContainer?.Metadata);
    } catch { continue; } // a server that does not answer extras still scans its films
    for (const x of extras) {
      const ref = partRef(arr(pickMedia(arr(x.Media), false)?.Part)[0]);
      const duration = Math.round(Number(x.duration) / 1000) || 0;
      if (!ref || !(duration > 0) || !x.ratingKey) continue;
      const year = f.year || x.year || null;
      added += Number(ins.run(`${f.title} trailer${year ? ` (${year})` : ''}`, `plexextra://${src.id}/${x.ratingKey}`, `ms://${src.id}/${ref}`, duration).changes);
    }
  }
  return added;
}

/**
 * Collections and playlists as channels (PLEX2/P6). A server that does not answer the endpoint, or answers 404,
 * leaves no channel and does not fail the scan: the films are already stored, and the next scan asks again. A
 * collection that cannot be read this time is still created, so its number and name are the same after it fills.
 */
async function plexChannels(db, src, lib, sectionKey, tv, doFetch, progress = {}, preferOptimized = false) {
  const pathId = new Map(db.prepare('SELECT path, id FROM items WHERE library_id=?').all(lib.id).map((r) => [r.path, r.id]));
  const defs = [];
  try {
    const mc = (await plexGet(src, `/library/sections/${encodeURIComponent(sectionKey)}/collections`, { doFetch, timeout: 60000 }))?.MediaContainer || {};
    for (const c of arr(mc.Metadata).slice(0, 200)) {
      const key = String(c.ratingKey || '');
      if (!key) continue;
      let members = [];
      try {
        members = arr((await plexGet(src, `/library/sections/${encodeURIComponent(sectionKey)}/collections/${encodeURIComponent(key)}/children`, { doFetch, timeout: 60000 }))?.MediaContainer?.Metadata);
      } catch { /* still a channel, filled on a later scan */ }
      defs.push({ key: `plex:collection:${key}`, name: c.title || 'Collection', kind: lib.type === 'radio' ? 'radio' : tv ? 'tv' : 'movie', ids: members.map((m) => memberId(src, m, pathId, preferOptimized)).filter((id) => id != null) });
    }
  } catch { /* no collections on this server, or none this account can read */ }
  try {
    const mc = (await plexGet(src, '/playlists', { doFetch, timeout: 60000 }))?.MediaContainer || {};
    for (const p of arr(mc.Metadata).slice(0, 200)) {
      const key = String(p.ratingKey || '');
      if (!key || /audio/i.test(String(p.playlistType || p.type || ''))) continue;
      let members = [];
      try {
        members = arr((await plexGet(src, `/playlists/${encodeURIComponent(key)}/items`, { doFetch, timeout: 60000 }))?.MediaContainer?.Metadata);
      } catch { /* filled on a later scan */ }
      const ids = members.map((m) => memberId(src, m, pathId, preferOptimized)).filter((id) => id != null);
      if (ids.length) defs.push({ key: `plex:playlist:${key}`, name: p.title || 'Playlist', kind: lib.type === 'radio' ? 'radio' : tv ? 'tv' : 'movie', ids });
    }
  } catch { /* no playlists endpoint */ }
  if (defs.length) progress.channels = (progress.channels || 0) + syncPlexChannels(db, src.id, defs);
}

/** Pictures, downloaded once into the config folder — bounded per scan, so a big library fills in over a few scans. */
async function fetchArt(db, src, lib, want, doFetch, max = 300) {
  const todo = want.slice(0, max);
  if (!todo.length) return;
  fs.mkdirSync(covers(), { recursive: true });
  const setItem = db.prepare('UPDATE items SET poster=? WHERE path=? AND library_id=?');
  const setShow = db.prepare('UPDATE shows SET poster=? WHERE path=? AND library_id=?');
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < todo.length) {
      const w = todo[i++];
      try {
        const buf = await plexGet(src, String(w.thumb), { doFetch, binary: true, timeout: 20000 });
        if (!buf.length) continue;
        const f = coverFile(src.id, w.id);
        fs.writeFileSync(f, buf);
        (w.ns === 'show' ? setShow : setItem).run(f, w.path, lib.id);
      } catch { /* no picture for this one; tried again on a later scan */ }
    }
  }));
}
