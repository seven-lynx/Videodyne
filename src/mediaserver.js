// Jellyfin and Emby as a source of TV and films (they share one API), so Videodyne can read a library that lives in a media server
// instead of (or as well as) folders. Items are stored as  ms://<sourceId>/<itemId>  and turned into a stream URL (with the API key)
// only at the moment ffmpeg needs it, so no key is ever kept in an item path or sent to the browser.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cfg } from './config.js';
import { tx } from './db.js';
import { scanNavidrome, streamUrl as navStream, fetchLyrics as navLyrics } from './navidrome.js';
import { scanPlex, plexPartUrl, withClientId, parseConns, looksLocal } from './plex.js';

export const isRemote = (p) => typeof p === 'string' && p.startsWith('ms://');
export const parseRemote = (p) => { const m = /^ms:\/\/(\d+)\/(.+)$/.exec(String(p || '')); return m ? { source: Number(m[1]), ref: m[2] } : null; };

/** "192.168.1.111:8096", "http://host:8096/web/index.html" -> "http://host:8096" */
export function normalizeUrl(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try { const x = new URL(s); return `${x.protocol}//${x.host}`; } catch { return ''; }
}

/** Jellyfin 12 removed X-Emby-Token and ?api_key=; it wants  Authorization: MediaBrowser Token="..."  (and ?ApiKey= in a URL). Emby still uses the old ones. */
const isEmby = (src) => src.kind === 'emby';
const authHeaders = (src) => (isEmby(src) ? { 'X-Emby-Token': src.token || '' } : { Authorization: `MediaBrowser Client="Videodyne", Device="Videodyne", DeviceId="videodyne", Version="1", Token="${String(src.token || '').replace(/[^\w.-]/g, '')}"` });
/** ffmpeg cannot be given a header per request here, so a stream URL carries the key in the query: both spellings for Jellyfin (older and 12+), api_key for Emby. */
const keyQuery = (src) => (isEmby(src) ? `api_key=${encodeURIComponent(src.token || '')}` : `ApiKey=${encodeURIComponent(src.token || '')}&api_key=${encodeURIComponent(src.token || '')}`);

async function api(src, pathAndQuery, { timeout = 30000, binary = false } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let r;
  try {
    r = await fetch(src.url + pathAndQuery, { headers: { ...authHeaders(src), Accept: binary ? '*/*' : 'application/json' }, signal: ctl.signal });
  } catch (e) {
    throw new Error(e?.name === 'AbortError' ? 'the server did not answer in time' : `could not reach ${src.url} (${e?.cause?.code || e?.message || e})`);
  } finally { clearTimeout(t); }
  if (r.status === 401 || r.status === 403) throw new Error('the server rejected the API key');
  if (!r.ok) throw new Error(`the server answered ${r.status}`);
  return binary ? Buffer.from(await r.arrayBuffer()) : r.json();
}

/** Check a URL and key; returns what can be added. */
export async function discover(url, token, userId) {
  const src = { url: normalizeUrl(url), token: String(token || '').trim() };
  if (!src.url) throw new Error('enter the server address, for example 192.168.1.111:8096');
  const info = await api(src, '/System/Info/Public');
  src.kind = /emby/i.test(info.ProductName || '') ? 'emby' : 'jellyfin';
  if (!src.token) throw new Error('enter an API key (Jellyfin: Dashboard > API Keys)');
  const users = (await api(src, '/Users')).map((u) => ({ id: u.Id, name: u.Name, admin: !!u.Policy?.IsAdministrator }));
  if (!users.length) throw new Error('the server has no users');
  const uid = users.find((u) => u.id === userId)?.id || users[0].id;
  const views = (await api(src, `/Users/${uid}/Views`)).Items || [];
  return {
    url: src.url, name: info.ServerName || 'Media server', product: info.ProductName || 'Media server', version: info.Version || '', users, userId: uid,
    views: views.filter((v) => ['movies', 'tvshows', 'musicvideos'].includes(v.CollectionType)).map((v) => ({ id: v.Id, name: v.Name, type: v.CollectionType === 'tvshows' ? 'tv' : v.CollectionType === 'musicvideos' ? 'music' : 'movies' })),
  };
}

// ---- sources ------------------------------------------------------------------------------------------------------------------
const cache = new Map(); // id -> { at, src }
export function getSource(db, id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 60000) return hit.src;
  const row = db.prepare('SELECT * FROM sources WHERE id=?').get(id) || null;
  // signed before it is cached: the identifier never changes for an install, so the cached copy carries it too
  const src = row?.kind === 'plex' ? withClientId(db, row) : row;
  cache.set(id, { at: Date.now(), src });
  return src;
}
export const forgetSource = (id) => cache.delete(id);

/** Lyrics held by a media server for an item path (Navidrome): { synced } | { text } | null. */
export async function remoteLyrics(db, p) {
  const r = parseRemote(p);
  const src = r && getSource(db, r.source);
  return src?.kind === 'navidrome' ? navLyrics(src, r.ref) : null;
}

/** The URL ffmpeg should read for an item path (a plain file path is returned as is). */
export function resolveMedia(db, p) {
  const r = parseRemote(p);
  if (!r) return p;
  const src = getSource(db, r.source);
  if (!src) return p; // the source was removed: ffmpeg will fail on it and the broadcaster shows the test card
  if (src.kind === 'plex') return plexPartUrl(src, r.ref);
  if (src.kind === 'navidrome') return navStream(src, r.ref);
  return `${src.url}/Videos/${encodeURIComponent(r.ref)}/stream?static=true&MediaSourceId=${encodeURIComponent(r.ref)}&${keyQuery(src)}`;
}

// ---- scanning -----------------------------------------------------------------------------------------------------------------
const FIELDS = 'Overview,Genres,Studios,People,OfficialRating,CommunityRating,ProductionYear,PremiereDate,RunTimeTicks,DateLastSaved,SeriesId,SeriesName,ParentIndexNumber,IndexNumber,Artists,AlbumArtist,Album,MediaSources';
const covers = () => path.join(cfg.configDir, 'covers');
// A cover is named by its source and its bare id, which is what every file already in covers/ is called; only an id the
// server hands out in both namespaces gets the namespace in the name, because `~` cannot survive the sanitiser and so a
// split name can never be mistaken for a bare one.
const coverFile = (srcId, id, ns) => path.join(covers(), ns ? `ms_${srcId}_${ns}~${String(id).replace(/[^\w-]/g, '')}.jpg` : `ms_${srcId}_${String(id).replace(/[^\w-]/g, '')}.jpg`);
const jsonArr = (a) => JSON.stringify(a || []);
const secs = (ticks) => (Number(ticks) > 0 ? Number(ticks) / 1e7 : 0);
const hash = (o) => parseInt(crypto.createHash('md5').update(JSON.stringify(o)).digest('hex').slice(0, 7), 16);

/** Jellyfin/Emby `MediaStreams` -> the facts `media.probe` answers, stored on `items.streams`; null when absent. */
function jellyStreams(it) {
  const source = (it.MediaSources || [])[0] || {};
  const streams = source.MediaStreams || it.MediaStreams || [];
  if (!streams.length) return null;
  const type = (s) => String(s.Type || '').toLowerCase();
  const pick = (t) => streams.filter((s) => type(s) === t).map((s) => ({
    lang: s.Language || '', title: s.Title || '', default: !!s.IsDefault, forced: !!s.IsForced, codec: s.Codec || '',
  }));
  const audio = pick('audio');
  const video = streams.find((s) => type(s) === 'video');
  const facts = { audio, subs: pick('subtitle'), hasAudio: audio.length > 0, hasVideo: !!video,
    vcodec: video?.Codec || '', acodec: audio[0]?.codec || '' };
  const bitrate = Number(source.Bitrate ?? it.Bitrate) || 0;
  if (bitrate) facts.bitrate = bitrate;
  if (video?.Height) facts.videoResolution = `${video.Height}p`;
  return JSON.stringify(facts);
}

/** The facts a scan stored for an `ms://` item, shaped like `media.probe`; null when the row has none. */
export function storedStreamInfo(db, stored) {
  let row;
  try { row = db.prepare('SELECT streams, runtime FROM items WHERE path=?').get(stored); } catch { return null; }
  if (!row?.streams) return null;
  try {
    const f = JSON.parse(row.streams);
    if (!f || !Array.isArray(f.audio)) return null;
    const info = {
      duration: Number(row.runtime) || 0, size: 0,
      hasVideo: f.hasVideo ?? true, hasAudio: f.hasAudio ?? f.audio.length > 0,
      vcodec: f.vcodec || '', acodec: f.acodec || '',
      audio: f.audio, subs: Array.isArray(f.subs) ? f.subs : [],
    };
    if (f.bitrate) info.bitrate = f.bitrate;
    if (f.videoResolution) info.videoResolution = f.videoResolution;
    return info;
  } catch { return null; }
}

async function pages(src, query) {
  const out = [];
  for (let start = 0; ; start += 500) {
    const r = await api(src, `${query}&StartIndex=${start}&Limit=500`, { timeout: 90000 });
    out.push(...(r.Items || []));
    if (!r.Items?.length || out.length >= (r.TotalRecordCount || 0)) break;
  }
  return out;
}

/** Scan one view of a media server into items/shows. Throws (leaving everything as it was) when the server cannot be read. */
export async function scanMediaServer(db, lib, progress, { safeRemovals }) {
  const m = /^ms:\/\/(\d+)\/(.+)$/.exec(lib.path);
  const src = m && db.prepare('SELECT * FROM sources WHERE id=?').get(Number(m[1]));
  if (!src) throw new Error('the media server for this library was removed');
  const view = m[2];
  if (src.kind === 'navidrome') return scanNavidrome(db, lib, src, view, progress, { safeRemovals });
  if (src.kind === 'plex') return scanPlex(db, lib, withClientId(db, src), view, progress, { safeRemovals });
  const uid = src.user_id;
  const base = `/Users/${uid}/Items?ParentId=${encodeURIComponent(view)}&Recursive=true&Fields=${FIELDS}`;
  const tv = lib.type === 'tv', mv = lib.type === 'music'; // mv: a "Music Videos" library
  // read everything first: a server that is down must not look like a library that was emptied
  const series = tv ? await pages(src, base + '&IncludeItemTypes=Series') : [];
  const items = await pages(src, base + `&IncludeItemTypes=${tv ? 'Episode' : mv ? 'MusicVideo' : 'Movie'}`);
  progress.files = items.length;
  // the two id namespaces are separate on the server, but both are opaque strings, so an id cannot be trusted to belong to
  // one: an id the server uses for a series and for an item is named with its namespace, and every other id keeps its name
  const itemIds = new Set(items.map((it) => it.Id));
  const doubled = new Set(series.filter((s) => itemIds.has(s.Id)).map((s) => s.Id));

  const existing = new Map(db.prepare('SELECT path,mtime,size FROM items WHERE library_id=?').all(lib.id).map((r) => [r.path, r]));
  const showIds = new Map();
  const selShow = db.prepare('SELECT id,title,plot,year,rating,mpaa,studios,genres,poster FROM shows WHERE path=?');
  const insShow = db.prepare('INSERT INTO shows(library_id,path,title,plot,year,rating,mpaa,studios,genres,poster) VALUES(?,?,?,?,?,?,?,?,?,?)');
  const updShow = db.prepare('UPDATE shows SET title=?,plot=?,year=?,rating=?,mpaa=?,studios=?,genres=?,poster=? WHERE id=?');
  const poster = (ns, id) => { const f = coverFile(src.id, id, doubled.has(id) ? ns : null); return fs.existsSync(f) ? f : null; };
  const want = []; // art still to download, as series:<id> or item:<id>

  tx(db, () => {
    for (const s of series) {
      const p = `ms://${src.id}/${s.Id}`;
      const row = [s.Name || '', s.Overview || '', s.ProductionYear ?? null, s.CommunityRating ?? null, s.OfficialRating || '', jsonArr((s.Studios || []).map((x) => x.Name)), jsonArr(s.Genres), poster('series', s.Id)];
      const ex = selShow.get(p);
      if (ex) {
        const now = [ex.title, ex.plot, ex.year, ex.rating, ex.mpaa, ex.studios, ex.genres, ex.poster];
        if (row.some((v, i) => (v ?? null) !== (now[i] ?? null))) progress.changed++;
        updShow.run(...row, ex.id); showIds.set(s.Id, ex.id);
      } else { progress.changed++; showIds.set(s.Id, Number(insShow.run(lib.id, p, ...row).lastInsertRowid)); }
      if (!poster('series', s.Id)) want.push(`series:${s.Id}`);
    }
  });

  const seen = new Set();
  const upsert = db.prepare(`INSERT INTO items
    (library_id,show_id,kind,path,title,plot,year,season,episode,aired,rating,mpaa,runtime,probed,studios,genres,actors,poster,mtime,size,nfo_mtime,artist,album,streams)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,NULL,?,?,?)
    ON CONFLICT(path) DO UPDATE SET show_id=excluded.show_id,kind=excluded.kind,title=excluded.title,plot=excluded.plot,year=excluded.year,season=excluded.season,
      episode=excluded.episode,aired=excluded.aired,rating=excluded.rating,mpaa=excluded.mpaa,runtime=excluded.runtime,probed=1,studios=excluded.studios,
      genres=excluded.genres,actors=excluded.actors,poster=excluded.poster,mtime=excluded.mtime,size=excluded.size,artist=excluded.artist,album=excluded.album,streams=excluded.streams`);
  const setPoster = db.prepare('UPDATE items SET poster=? WHERE path=?');
  tx(db, () => {
    for (const it of items) {
      const runtime = secs(it.RunTimeTicks);
      if (!(runtime > 0)) continue; // nothing to schedule
      const p = `ms://${src.id}/${it.Id}`;
      seen.add(p);
      const show = tv ? showIds.get(it.SeriesId) ?? null : null;
      if (tv && show == null) continue; // an episode whose series we could not read
      const meta = {
        title: it.Name || '', plot: it.Overview || '', year: it.ProductionYear ?? null, season: tv ? it.ParentIndexNumber ?? null : null, episode: tv ? it.IndexNumber ?? null : null,
        aired: (it.PremiereDate || '').slice(0, 10) || null, rating: it.CommunityRating ?? null, mpaa: it.OfficialRating || '', studios: (it.Studios || []).map((x) => x.Name), genres: it.Genres || [],
        actors: (it.People || []).filter((x) => !x.Type || x.Type === 'Actor').slice(0, 15).map((x) => ({ name: x.Name, role: x.Role || '' })),
      };
      const artist = mv ? (it.Artists?.[0] || it.AlbumArtist || '') : null, album = mv ? it.Album || '' : null;
      const streams = jellyStreams(it);
      const sig = hash([meta, runtime, artist, album, streams]);
      const mtime = Date.parse(it.DateLastSaved || '') || 0;
      const ex = existing.get(p);
      const art = poster('item', it.Id);
      if (!art) want.push(`item:${it.Id}`);
      if (ex && ex.mtime === mtime && ex.size === sig) { if (art) setPoster.run(art, p); continue; }
      progress.changed++;
      upsert.run(lib.id, show, tv ? 'episode' : mv ? 'musicvideo' : 'movie', p, meta.title, meta.plot, meta.year, meta.season, meta.episode, meta.aired, meta.rating, meta.mpaa, runtime,
        jsonArr(meta.studios), jsonArr(meta.genres), JSON.stringify(meta.actors), art, mtime, sig, artist, album, streams);
    }
  });

  const gone = safeRemovals(db, lib, [...existing.keys()].filter((p) => !seen.has(p)), existing.size, seen.size, []);
  if (gone.length) { const del = db.prepare('DELETE FROM items WHERE path=?'); tx(db, () => { for (const p of gone) del.run(p); }); progress.removed = (progress.removed || 0) + gone.length; }
  db.prepare('DELETE FROM shows WHERE library_id=? AND id NOT IN (SELECT DISTINCT show_id FROM items WHERE show_id IS NOT NULL)').run(lib.id);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
  await fetchArt(db, src, lib, want, doubled); // bounded: a big library fills in over a few scans
}

/** Pictures: downloaded once into the config folder (a few hundred per scan, so a big library fills in without a burst of requests). */
async function fetchArt(db, src, lib, keys, doubled, max = 300) {
  fs.mkdirSync(covers(), { recursive: true });
  const todo = [...new Set(keys)].slice(0, max);
  const setItem = db.prepare('UPDATE items SET poster=? WHERE path=? AND library_id=?');
  const setShow = db.prepare('UPDATE shows SET poster=? WHERE path=? AND library_id=?');
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < todo.length) {
      const key = todo[i++];
      const cut = key.indexOf(':');
      const ns = key.slice(0, cut), id = key.slice(cut + 1); // the key says which row the picture belongs to
      try {
        const buf = await api(src, `/Items/${encodeURIComponent(id)}/Images/Primary?maxHeight=450&quality=85`, { binary: true, timeout: 20000 });
        if (!buf.length) continue;
        const f = coverFile(src.id, id, doubled.has(id) ? ns : null);
        fs.writeFileSync(f, buf);
        (ns === 'series' ? setShow : setItem).run(f, `ms://${src.id}/${id}`, lib.id);
      } catch { /* no picture for this one; try again on a later scan */ }
    }
  }));
}

/**
 * The source a discovery answer is already stored as, or null.
 *
 * A media server answers at several addresses: Plex has a LAN IP, a `*.plex.direct` name and a relay URI,
 * and `sources` is UNIQUE on the URL - so adding one server twice, once by address and once by name, inserts
 * two rows, lists the same libraries twice and duplicates every item and channel (#28). The identity that
 * survives an address change is the one discovery already reports: Plex's `machineIdentifier`, Jellyfin's
 * server id, stored as `user_id`. Null when discovery reported none - Navidrome does not - and then the URL
 * is still the only identity there is, which is what the UNIQUE constraint already enforces.
 */
export function sameServer(db, kind, userId) {
  if (!userId) return null;
  return db.prepare('SELECT id, name, url, conns FROM sources WHERE kind=? AND user_id=?').get(kind, String(userId)) || null;
}

/**
 * Store one server as one source, and answer its id. `sources.url` is UNIQUE and one server answers at several
 * addresses - a LAN IP, a `*.plex.direct` name, a relay URI - so the row is found by the identity discovery
 * reports (`user_id`) before the address is considered (#28): a server already stored at another address is
 * updated in place, and the address just checked becomes its `url`. A Plex row keeps every address it has been
 * seen at in `conns`, which is the list `plexBase` walks, so a dead LAN URI falls through to the remote one.
 * `conns` from `plex.tv` is the account's own list and is stored as it stands; a token pasted in has no list,
 * so the addresses already stored plus this one are kept and a re-post at the same address never loses them.
 */
export function upsertSource(db, { kind, name, url, token, userId = null, salt = null, conns = null }) {
  const twin = sameServer(db, kind, userId);
  if (!twin) {
    db.prepare(`INSERT INTO sources(kind,name,url,token,user_id,salt,conns) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(url) DO UPDATE SET kind=excluded.kind,name=excluded.name,token=excluded.token,user_id=excluded.user_id,salt=excluded.salt,
        conns=COALESCE(excluded.conns, conns)`)
      .run(kind, name, url, token, userId, salt, conns != null ? JSON.stringify(parseConns(conns)) : null);
    return db.prepare('SELECT id FROM sources WHERE url=?').get(url).id;
  }
  // an address a second row already holds cannot become this row's `url` without breaking UNIQUE: that row is
  // left alone and this address still joins the connection list, so the source stays reachable either way
  const held = db.prepare('SELECT id FROM sources WHERE url=?').get(url);
  const keep = !held || held.id === twin.id ? url : twin.url;
  const next = conns != null ? parseConns(conns) : parseConns(twin.conns);
  if (kind === 'plex') for (const uri of [twin.url, url]) {
    const norm = normalizeUrl(uri);
    if (uri && !next.some((c) => normalizeUrl(c.uri) === norm)) next.push({ uri, local: looksLocal(uri), relay: false });
  }
  db.prepare('UPDATE sources SET kind=?,name=?,url=?,token=?,user_id=?,salt=?,conns=? WHERE id=?')
    .run(kind, name, keep, token, userId, salt, kind === 'plex' ? JSON.stringify(next) : null, twin.id);
  return twin.id;
}
