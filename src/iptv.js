import fs from 'node:fs';
import { cfg } from './config.js';
import { run } from './media.js';
import { playlistUrl } from './places.js';

/**
 * Live sources: M3U/M3U8 channel lists (IPTV), single HLS streams and YouTube live links.
 * Each stream becomes a "live" channel with no schedule - you simply join it.
 */

export const isUrl = (s) => /^https?:\/\//i.test(String(s || '').trim());
export const isYoutube = (u) => /^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(String(u || ''));
/** A Twitch channel page. The live stream itself is resolved by `resolveTwitch`, like a YouTube link. */
export const isTwitch = (u) => /^https?:\/\/(www\.|m\.)?twitch\.tv\/[A-Za-z0-9_]/i.test(String(u || '').trim());

/** 'list' = a channel list (#EXTINF entries); 'stream' = a single HLS stream playlist. */
export function classifyPlaylist(text) {
  if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/.test(text)) return 'stream';
  return 'list';
}

/** Parse an extended M3U channel list. */
export function parseM3u(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      for (const m of line.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2];
      const rest = line.replace(/([\w-]+)="[^"]*"/g, '');
      const comma = rest.indexOf(',');
      const name = (comma >= 0 ? rest.slice(comma + 1) : '').trim() || attrs['tvg-name'] || '';
      cur = { name, group: attrs['group-title'] || '', logo: attrs['tvg-logo'] || '', tvgId: attrs['tvg-id'] || '' };
    } else if (line.startsWith('#')) {
      continue; // #EXTVLCOPT, #EXTGRP, comments...
    } else if (cur && /^(https?|rtmp|rtsp|udp|rtp):/i.test(line)) {
      out.push({ ...cur, url: line });
      cur = null;
    }
  }
  return out;
}

/** Read a playlist, or any of the source shapes, from its URL or from a file on disk. */
export async function readSource(src, doFetch = fetch) {
  if (isUrl(src)) {
    const r = await doFetch(src, { signal: AbortSignal.timeout(45000), headers: { 'User-Agent': 'Videodyne/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} fetching playlist`);
    return await r.text();
  }
  return fs.readFileSync(src, 'utf8');
}

/** Fetch/parse the library's source and mirror it into live_streams. */
export async function syncIptvLibrary(db, lib, progress, { doFetch = fetch } = {}) {
  let entries;
  if (isYoutube(lib.path)) {
    entries = [{ name: lib.name, url: lib.path, group: 'YouTube', logo: '', tvgId: '', kind: 'youtube' }];
  } else if (isTwitch(lib.path)) {
    // A Twitch channel is one live page, not a playlist: fetching its HTML would only be rejected as
    // "no channels found". `resolveTwitch` turns the page into a playable HLS URL at tune-in.
    entries = [{ name: lib.name, url: lib.path, group: 'Twitch', logo: '', tvgId: '', kind: 'twitch' }];
  } else {
    const text = await readSource(lib.path, doFetch);
    if (isUrl(lib.path) && classifyPlaylist(text) === 'stream') entries = [{ name: lib.name, url: lib.path, group: '', logo: '', tvgId: '', kind: 'hls' }];
    else entries = parseM3u(text).map((e) => ({ ...e, kind: isYoutube(e.url) ? 'youtube' : 'hls' }));
  }
  // a library added as a custom channel keeps only the streams that channel picked (`live_pick`); a
  // playlist with no pick mirrors every entry, which is what the Live TV tab has always done
  const picked = parsePick(lib.live_pick);
  if (picked) entries = entries.filter((e) => picked.includes(e.url));
  if (!entries.length) throw new Error(picked ? 'none of the streams this channel picked are in that playlist any more' : 'no channels found in that playlist');
  if (progress) progress.files = entries.length;

  const have = new Map(db.prepare('SELECT id,url FROM live_streams WHERE library_id=?').all(lib.id).map((r) => [r.url, r.id]));
  const ins = db.prepare('INSERT INTO live_streams(library_id,name,url,grp,logo,tvg_id,src_kind) VALUES(?,?,?,?,?,?,?)');
  const upd = db.prepare('UPDATE live_streams SET name=?,grp=?,logo=?,tvg_id=? WHERE id=?');
  const seen = new Set();
  db.exec('BEGIN');
  try {
    for (const e of entries) {
      if (seen.has(e.url)) continue;
      seen.add(e.url);
      const id = have.get(e.url);
      if (id) upd.run(e.name || 'Channel', e.group, e.logo, e.tvgId, id);
      else { ins.run(lib.id, e.name || 'Channel', e.url, e.group, e.logo, e.tvgId, e.kind); if (progress) progress.changed++; }
    }
    for (const [url, id] of have) if (!seen.has(url)) db.prepare('DELETE FROM live_streams WHERE id=?').run(id);
    db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---- a custom live channel ---------------------------------------------------------------------
// A playlist URL is a source for ONE channel now, not necessarily for all of them: `previewSource`
// reads the list so the owner can tick an entry, and `live_pick` remembers the tick. A city list of
// four stations then becomes the one channel the owner wanted, and a URL that is a single stream - a
// bare `.m3u8`, a YouTube live link, a Twitch page - is its own one-entry answer.

/** The stream URLs a playlist library keeps, or null when it keeps every entry (the column is NULL). */
export function parsePick(text) {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) && v.length ? v.filter(isUrl) : null;
  } catch { return null; }
}

/**
 * What a source holds, without adding anything: the entries of a channel list, or the single stream a
 * media playlist (or a YouTube / Twitch page) is. `doFetch` is the injection point a test uses, because
 * a real answer needs the network. The URL is never put in an error: a provider link can carry a key.
 */
export async function previewSource(src, { doFetch = fetch } = {}) {
  const url = String(src || '').trim();
  if (!isUrl(url)) throw new Error('enter an http(s) URL');
  if (isYoutube(url) || isTwitch(url)) {
    return { kind: 'stream', entries: [{ name: '', group: isYoutube(url) ? 'YouTube' : 'Twitch', logo: '', tvgId: '', url }] };
  }
  const text = await readSource(url, doFetch);
  if (classifyPlaylist(text) === 'stream') {
    // a live media playlist, not a channel list: the URL itself is the channel
    const name = /^#EXTINF[^,]*,(.+)$/m.exec(text)?.[1]?.trim() || '';
    return { kind: 'stream', entries: [{ name, group: '', logo: '', tvgId: '', url }], total: 1 };
  }
  const entries = parseM3u(text);
  if (!entries.length) throw new Error('no channels found in that playlist');
  // a category list can hold thousands of entries: the picker shows the first 500 and says how many
  return { kind: 'list', entries: entries.slice(0, 500), total: entries.length };
}

/**
 * The `iptv` library that owns a playlist URL, created on first use, with `pick` added to the streams it
 * keeps. One library per URL is what `libraries.path UNIQUE` already insists on, so two custom channels
 * from the same city list share the library and each keeps its own entry - which is why the pick is a set
 * that grows rather than a column the second channel overwrites.
 */
export function ensurePickLibrary(db, url, pick, label) {
  const src = String(url || '').trim();
  if (!isUrl(src)) throw new Error('enter an http(s) URL');
  const want = [...new Set((pick || []).map((u) => String(u || '').trim()).filter(isUrl))];
  if (!want.length) throw new Error('pick at least one stream from that playlist');
  const lib = db.prepare('SELECT * FROM libraries WHERE path=?').get(src);
  if (!lib) {
    const name = String(label || '').trim().slice(0, 80) || 'Custom channel';
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type,live_pick) VALUES(?,?,'iptv',?)").run(name, src, JSON.stringify(want)).lastInsertRowid);
    return db.prepare('SELECT * FROM libraries WHERE id=?').get(id);
  }
  if (lib.type !== 'iptv') throw new Error('that address is already a library of another kind');
  const keep = [...new Set([...(parsePick(lib.live_pick) || []), ...want])];
  // `enabled` is deliberately left alone: a source the owner switched off stays off, and the channel
  // this pick creates is switched on by the route that asked for it
  db.prepare('UPDATE libraries SET live_pick=? WHERE id=?').run(JSON.stringify(keep), lib.id);
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(lib.id);
}

// ---- local channels by broadcast area ---------------------------------------------------------------
// A whole place at once, where a custom channel is one entry out of a playlist: the country, the broadcast
// area (an ISO 3166-2 subdivision, e.g. a US state) or the city the owner lives in. `src/places.js` lists
// them and builds the address, so a city list is the owner's local stations and a country list is
// everything that country broadcasts free.

/**
 * Install a place's playlist as an `iptv` library and stamp `libraries.antenna` with its code. The stamp is
 * what gives that source's channels the `Antenna` chip and lifts them out of the 80-channel starting cap
 * (`syncLiveChannels`): an antenna is not a big playlist the owner has to prune, it is the channels next
 * door, and the health check hides the dead ones by itself.
 *
 * An address that is already a library is adopted rather than added twice (`libraries.path` is unique), so
 * pressing Install on a country whose playlist was pasted in by hand gives that source the chip. The list
 * is read before the stamp is written, and a source this call created is dropped again when it cannot be
 * read, so a pick that cannot be served leaves nothing behind in Setup > Live TV.
 */
export async function installAntenna(db, place, { doFetch = fetch } = {}) {
  const url = playlistUrl(place);
  if (!url) throw new Error('choose a country, an area or a city');
  const have = db.prepare('SELECT * FROM libraries WHERE path=?').get(url);
  if (have && have.type !== 'iptv') throw new Error('that address is already a library of another kind');
  const name = `Antenna · ${String(place.name || place.code).trim()}`.slice(0, 80);
  const id = have?.id ?? Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES(?,?,'iptv')").run(name, url).lastInsertRowid);
  try {
    await syncIptvLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), { files: 0, changed: 0 }, { doFetch });
  } catch (e) {
    if (!have) db.prepare('DELETE FROM libraries WHERE id=?').run(id); // a place that cannot be read is not a source
    throw e;
  }
  // the whole place is the point of an antenna, so a pick kept for a single custom channel is cleared
  db.prepare('UPDATE libraries SET live_pick=NULL, antenna=? WHERE id=?').run(place.code, id);
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(id);
}

/**
 * yt-dlp turns a YouTube live URL into playable HLS URLs. YouTube serves live video and audio as SEPARATE streams
 * (there is no combined "best" format), so this returns one URL (combined) or two (video, then audio).
 */
export async function resolveYoutube(url) {
  const r = await run(cfg.ytdlp, ['-g', '--no-warnings', '--no-playlist', '--js-runtimes', 'node', '-f', 'bv*[height<=720]+ba/b[height<=720]/b', url], { timeout: 45000 });
  const urls = r.out.split('\n').map((s) => s.trim()).filter((s) => isUrl(s)).slice(0, 2);
  return r.code === 0 && urls.length ? urls : null;
}

/**
 * yt-dlp turns a Twitch channel page into the HLS URL of what is airing now. Twitch serves the
 * picture and sound in one playlist, so one URL is the normal answer; two is handled like YouTube's
 * separate tracks. A channel that is off air answers nothing, which is why a Twitch source is an
 * event rather than a 24/7 feed (`checkStreams`).
 */
export async function resolveTwitch(url, { exec = run } = {}) {
  const r = await exec(cfg.ytdlp, ['-g', '--no-warnings', '--no-playlist', url], { timeout: 45000 });
  const urls = String(r.out || '').split('\n').map((s) => s.trim()).filter((s) => isUrl(s)).slice(0, 2);
  return r.code === 0 && urls.length ? urls : null;
}

const openCache = new Map(); // url -> { at, val }
const FAIL_TTL = 10 * 1000;
const OPEN_TTL = 20 * 60 * 1000; // resolved YouTube links last hours; a short cache makes re-tuning instant
/** A run of this stream failed: do not trust the cached link, but also do not re-resolve it more than once every few seconds. */
export const forgetLive = (url) => openCache.set(url, { at: Date.now(), val: null });

/**
 * Everything needed to play a live stream right now: the playable URL(s) and what they contain.
 * Cached briefly so tuning in again (or the health check followed by tuning in) does not repeat the slow work.
 */
export async function openLive(st, timeoutMs = 20000) {
  const hit = openCache.get(st.url);
  // a failure is remembered briefly too, so a viewer sitting on a dead stream does not make us hammer YouTube / the source every few seconds
  if (hit && Date.now() - hit.at < (hit.val ? OPEN_TTL : FAIL_TTL)) return hit.val;
  const urls = st.src_kind === 'youtube' ? await resolveYoutube(st.url)
    : st.src_kind === 'twitch' ? await resolveTwitch(st.url)
    : [st.url];
  let val = null;
  if (urls) {
    const info = await probeLive(urls[0], timeoutMs);
    if (info) val = { urls, info: urls.length > 1 ? { hasVideo: info.hasVideo, hasAudio: true } : info };
  }
  openCache.set(st.url, { at: Date.now(), val });
  if (openCache.size > 500) openCache.delete(openCache.keys().next().value);
  return val;
}

/** Is the stream actually delivering video or audio right now? */
export async function probeLive(url, timeoutMs = 20000) {
  const args = ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0'];
  if (isUrl(url)) args.unshift('-rw_timeout', '10000000');
  const r = await run(cfg.ffprobe, [...args, url], { timeout: timeoutMs });
  if (r.code !== 0) return null;
  const types = r.out.split('\n').map((s) => s.trim());
  const hasVideo = types.includes('video'), hasAudio = types.includes('audio');
  return hasVideo || hasAudio ? { hasVideo, hasAudio } : null;
}

/** Background health check so dead streams don't clutter the guide. */
export async function checkStreams(db, libraryId = null, onProgress) {
  // A Twitch channel is a scheduled event, not a 24/7 feed: it is off air most of the week, so a
  // dead answer must not delete its channel (`syncLiveChannels` keeps it listed) and it must be
  // asked again rather than once.
  const EVENT_KINDS = ['twitch'];
  const EVENT_RECHECK_MS = 10 * 60 * 1000;
  // Every other source is asked once and then asked **again** six hours later, whatever the answer
  // was. `alive IS NULL` used to be the only way back into this list, so a single failed probe - a
  // label's `/live` URL between broadcasts, an HLS origin restarting - wrote `alive=0` for good:
  // `syncLiveChannels` keeps that channel at `item_count=0` (`channels.js:635`), and both the guide
  // (`guide.js:78`) and `GET /api/channels` drop anything at 0. A Signature music pack then read
  // "no items" for the life of the install, with no retry and no reason, and the only cure was
  // removing the pack and adding it again.
  const DEAD_RECHECK_MS = 6 * 60 * 60 * 1000;
  // the id is bound, not spliced; an id that is not a number drops the filter instead of asking
  // SQLite for a column called NaN
  const libId = Number(libraryId);
  const scoped = Boolean(libraryId) && Number.isFinite(libId);
  const filter = scoped ? ' AND library_id=?' : '';
  const now = Date.now();
  const rows = db.prepare(`SELECT id,url,src_kind FROM live_streams
    WHERE (alive IS NULL
      OR (src_kind IN (${EVENT_KINDS.map(() => '?').join(',')}) AND (checked IS NULL OR checked < ?))
      OR (alive = 0 AND (checked IS NULL OR checked < ?)))${filter}`)
    .all(...EVENT_KINDS, now - EVENT_RECHECK_MS, now - DEAD_RECHECK_MS, ...(scoped ? [libId] : []));
  let i = 0, done = 0;
  const upd = db.prepare('UPDATE live_streams SET alive=?, checked=? WHERE id=?');
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < rows.length) {
      const r = rows[i++];
      const ok = await openLive(r, 20000);
      upd.run(ok ? 1 : 0, Date.now(), r.id);
      onProgress?.(++done, rows.length);
    }
  }));
  return rows.length;
}
