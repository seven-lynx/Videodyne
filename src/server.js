// The entry point: a Fastify instance that listens at import, which is why anything a test must drive
// lives in its own module behind a `register` function (`guide.js`, `iptvout.js`, `popups.js`). It opens
// the database, wires the broadcaster map and the scheduler, and registers the HTTP surface - `/api`,
// `/live`, `/iptv`, `/auto` and the tuner's discovery routes, all behind the key or the session cookie
// `auth.js` reads. Every path a route hands to ffmpeg passes `safePath`, and a logged error passes
// `hideKeys`, because a stream URL carries a credential.

import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { cfg, binFound } from './config.js';
import { openDb, getSettings, setSettings, sqliteProbe, DB_FILE, tx } from './db.js';
import { registerGuide } from './guide.js'; import { artReply } from './art.js';
import { registerOnDemand } from './ondemand.js';
import { registerVod, stopVod, vodSessions } from './vod.js';
import { registerPopups } from './popups.js';
import { registerTracks, trackState } from './tracks.js';
import { registerSkip } from './skip.js';
import { registerAdReview } from './adreview.js';
import { scanLibrary } from './scanner.js';
import { ensureStarterPacks, addStarterPack, removeStarterPack, starterCatalog } from './starter.js';
import { musicCatalog, addMusicChannel, addMusicLibrary, musicOwned, seedPlaylistChannels } from './music.js';
import { initDevices } from './devices.js';
import { libraryGenres, ytResolveStatus } from './youtube.js';
import { inferChannels, musicGenres, syncLiveChannels, talkPerTitle, setChannelNumber, renumberBands, setLibraryEnabled, stampChannelSets, channelSources, createCustomChannel, setCustomChannelSources, finishCustomChannel, libraryUnits, emptyWhy, CHANNEL_COLUMNS } from './channels.js';
import { checkStreams, isUrl, isTwitch, previewSource, ensurePickLibrary, parsePick, syncIptvLibrary, installAntenna } from './iptv.js';
import { loadPlaces, placeByCode } from './places.js';
import { discover, forgetSource, normalizeUrl, upsertSource } from './mediaserver.js';
import { discoverPlex, plexClientId, plexHealth } from './plex.js'; import { registerPlexAuth } from './plexauth.js';
import { subsonicDiscover } from './navidrome.js';
import { ensureSchedule, ensureChannelSchedule, rescheduleFuture, coverageOf } from './scheduler.js';
import { probePending } from './media.js';
import { Broadcaster, hideKeys, tuneIn, rewritePlaylist } from './broadcaster.js';
import { installFatalHandlers } from './fatal.js';
import { addAdPack, addAdUrls, adPackStatus, processAds, removeAd, removeAdPack } from './ads.js';
import { AD_PACKS, packById, packSources } from './adpacks/index.js';
import { initAuth, reqSerializer } from './auth.js';
import { logoFor, logoFields, saveLogo, saveLogoFromUrl, removeLogo, MIME } from './logos.js';
import { registerLogodl } from './logodl.js';
import { hw, detectHw, caps, probeFilters, bufferVerdict } from './hw.js';
import { registerIptvOut } from './iptvout.js';
import { ttsStatus, sample, pruneCache, installVoice, speechQueue, VOICES } from './tts.js';
import { readTls, rereadTls, statusOf } from './tls.js';
import { registerNetwork } from './network.js';
import { registerTools, adopt } from './tools.js';
import { liftServer, encoderPriority } from './priority.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = openDb(cfg.configDir);
// A request is logged by its method, path and peer, never its query string: `?key=` is where a player that
// cannot send a header puts the access key (src/auth.js:89).
const app = Fastify({ logger: { level: 'warn', serializers: { req: reqSerializer } } });
// Read once, at boot: a certificate that is missing, unreadable or not paired with its key stops the
// process with the path in the message, rather than leaving it quietly serving cleartext to the internet
// while the owner believes otherwise (`src/tls.js`).
let tlsState;
try {
  tlsState = readTls({ cert: cfg.tlsCert, key: cfg.tlsKey, port: cfg.tlsPort });
} catch (e) {
  console.error(`[tls] ${e.message}`);
  process.exit(1);
}
// A page served from another origin (an IPTV or web player, a second host) reads the guide and the streams across origins: GET only
app.addHook('onSend', async (req, reply, payload) => {
  if (req.method === 'GET' && (req.url.startsWith('/api/') || req.url.startsWith('/live/'))) reply.header('Access-Control-Allow-Origin', '*');
  return payload;
});
// HTTPS is the door the internet comes in by, so it is the one that says "never again over http": once a
// browser has seen this listener, a stray `http://` link cannot talk it back down to cleartext.
app.addHook('onSend', async (req, reply, payload) => {
  if (tlsState && req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
  return payload;
});
// JSON answers (the guide is the big one: every programme of every channel with its description) are sent gzipped to clients that accept it
const gzip = promisify(zlib.gzip);
// The size below which a JSON answer is not worth compressing. `docs/API.md` states this figure, and
// `test/api-docs-gzip.test.js` folds the sentence to it, so change both or the case goes red.
const GZIP_MIN_BYTES = 1400;
app.addHook('onSend', async (req, reply, payload) => {
  if (typeof payload !== 'string' || payload.length < GZIP_MIN_BYTES || !/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return payload;
  if (!String(reply.getHeader('content-type') || '').startsWith('application/json') || reply.getHeader('content-encoding')) return payload;
  reply.header('Content-Encoding', 'gzip').header('Vary', 'Accept-Encoding');
  return gzip(payload, { level: 4 });
});
const authHook = initAuth(app, db);
const { getToken } = authHook;
// The paired devices the access hook knows about (`src/devices.js`): one row per client, and its three
// routes are what Setup > Access lists, renames and removes. Wiring it after `initAuth` is what gives the
// hook the same registry the routes read, so removing a row closes that client on its next request.
initDevices(app, db, authHook.devices);
/** Stream picture size: a lower one costs much less CPU per channel. Applies to streams as they start. */
function applyStreamSize(h) {
  cfg.height = [480, 576, 720, 1080].includes(Number(h)) ? Number(h) : 720;
  cfg.width = Math.round((cfg.height * 16) / 9 / 2) * 2;
}
applyStreamSize(getSettings(db).streamHeight);
/** What the live buffer can hold: the segments live on `cfg.tmpDir` and nothing else does, so the size of
 *  that filesystem is the pause/rewind ceiling (docs/ENVIRONMENT.md). Measured, never assumed - a desktop
 *  writes them to an ordinary disk, and then the answer is that disk's size. */
function bufferState() {
  let bytes = 0;
  try {
    const stats = fs.statfsSync(cfg.tmpDir);
    bytes = stats.bsize * stats.blocks;
  } catch { /* the folder is created on the first broadcast; there is nothing to measure yet */ }
  return bufferVerdict(bytes, { height: cfg.height, minutes: getSettings(db).pauseBufferMinutes });
}
app.addContentTypeParser(['image/png', 'image/jpeg', 'image/webp'], { parseAs: 'buffer', bodyLimit: 2 * 1024 * 1024 }, (req, body, done) => done(null, body));

// ---------------------------------------------------------------- scanning
const scan = { running: false, phase: 'idle', library: null, dirs: 0, files: 0, changed: 0, removed: 0, probe: null, started: 0, finished: 0, error: null, failed: [], auto: false, link: null };

const scanQueue = new Set(); // library ids requested while a scan was already running ('all' = everything)
async function runScan(libraryIds, auto = false) {
  if (scan.running) { for (const id of libraryIds || ['all']) scanQueue.add(id); return false; }
  Object.assign(scan, { running: true, phase: 'scanning', dirs: 0, files: 0, changed: 0, removed: 0, probe: null, started: Date.now(), error: null, failed: [], auto, link: null });
  const upcoming = () => new Map(db.prepare('SELECT channel_id AS c, COUNT(*) AS n FROM programmes WHERE end > ? GROUP BY channel_id').all(Date.now() / 1000).map((r) => [r.c, r.n]));
  const before = upcoming();
  try {
    const libs = libraryIds
      ? db.prepare(`SELECT * FROM libraries WHERE id IN (${libraryIds.map(() => '?').join(',')})`).all(...libraryIds)
      : db.prepare('SELECT * FROM libraries').all();
    const failed = [];
    for (const lib of libs) {
      scan.library = lib.name;
      // a library that cannot be read (unmounted share, permissions) must not stop the others being scanned
      try { await scanLibrary(db, lib, scan); } catch (e) {
        // The reason travels with the name. Without it a music-video library that failed to scan is just a
        // channel that is not there: nothing on the screen says whether the share was offline, yt-dlp was
        // missing, or the curator's page answered with nothing - and those three have three different fixes.
        const why = hideKeys(String(e?.message || e).split('\n')[0]).trim().slice(0, 300);
        failed.push({ library: lib.name, reason: why });
        console.error(`scan of "${lib.name}" failed:`, why);
      }
    }
    scan.failed = failed;
    if (failed.length) scan.error = `Could not scan: ${failed.map((f) => f.library).join(', ')}`;
    scan.phase = 'reading durations';
    await probePending(db, (done, total) => { scan.probe = `${done}/${total}`; });
    scan.phase = 'building channels';
    // Channel inference is heavy (over a second of blocked server on a large library), so only redo it when the scan actually
    // found something new or gone; the usual hourly rescan of an unchanged library then costs nothing.
    if (scan.changed > 0 || scan.removed > 0 || !db.prepare('SELECT 1 FROM channels LIMIT 1').get()) inferChannels(db);
    syncLiveChannels(db);
    checkStreams(db).then((n) => { if (n) { syncLiveChannels(db); } }).catch((e) => console.error('stream check failed', e));
    scan.phase = 'scheduling';
    // New media is picked up as the schedule rolls forward. Only channels that LOST programmes (their media vanished)
    // are re-planned, so a rescan never reshuffles the upcoming guide for everything else.
    const after = upcoming();
    const hurt = [...before].filter(([c, n]) => (after.get(c) || 0) < n).map(([c]) => c);
    await rescheduleFuture(db, Date.now() / 1000, hurt);
  } catch (e) {
    scan.error = String(e?.stack || e);
    console.error('scan failed', e);
  } finally {
    Object.assign(scan, { running: false, phase: 'idle', finished: Date.now() });
  }
  if (scanQueue.size) {
    const next = scanQueue.has('all') ? null : [...scanQueue];
    scanQueue.clear();
    await runScan(next);
  }
  return true;
}

// ---------------------------------------------------------------- libraries
app.get('/api/libraries', () => db.prepare(`
  SELECT l.*, (SELECT COUNT(*) FROM items i WHERE i.library_id=l.id) AS items,
         (SELECT COUNT(*) FROM ads a WHERE a.library_id=l.id) AS ads FROM libraries l ORDER BY l.id`).all()
  .map((l) => (String(l.type).startsWith('talk_') ? { ...l, perTitle: talkPerTitle(db, l.id, l.type) } : l)));

// ---- media servers (Jellyfin / Emby) as a source of TV and films
const isNavidrome = (b) => b?.kind === 'navidrome';
const isPlex = (b) => b?.kind === 'plex';
const findSource = (b) => (isPlex(b) ? discoverPlex(normalizeUrl(b.url), b.token, { clientId: plexClientId(db) })
  : isNavidrome(b) ? subsonicDiscover(b.url, b.username, b.password, normalizeUrl)
  : discover(b?.url, b?.token, b?.userId));
const publicSource = ({ salt, token, conns, ...rest }) => rest; // credentials and the Plex connection list never go back to the browser
app.post('/api/sources/discover', async (req, reply) => {
  try { return publicSource(await findSource(req.body)); } catch (e) { return reply.code(400).send({ error: e.message }); }
});
app.post('/api/sources', async (req, reply) => {
  try {
    const d = await findSource(req.body);
    const nav = isNavidrome(req.body);
    const kind = nav ? 'navidrome' : isPlex(req.body) ? 'plex' : /emby/i.test(d.product) ? 'emby' : 'jellyfin';
    // One server is one source, whatever address it was typed at (#28): a Plex box answers on a LAN IP, a
    // `*.plex.direct` name and a relay URI, and the UNIQUE constraint only sees the URL. The machine identifier
    // discovery reports finds the row, so a second address updates that row and joins the connection list a scan
    // walks instead of being refused - which is what lets a server added at home be read from anywhere.
    const id = upsertSource(db, {
      kind, name: d.name, url: d.url,
      token: nav ? d.token : String(req.body.token).trim(),
      userId: d.userId, salt: nav ? d.salt : null,
    });
    forgetSource(id);
    return { id, kind, ...publicSource(d) };
  } catch (e) { return reply.code(400).send({ error: e.message }); }
});
app.get('/api/sources', () => db.prepare('SELECT id,kind,name,url,user_id FROM sources ORDER BY id').all()); // never the key
app.delete('/api/sources/:id', async (req) => {
  const id = Number(req.params.id);
  db.prepare("DELETE FROM libraries WHERE substr(path,1,length(?))=?").run(`ms://${id}/`, `ms://${id}/`);
  db.prepare('DELETE FROM sources WHERE id=?').run(id);
  forgetSource(id);
  inferChannels(db); await rescheduleFuture(db);
  return { ok: true };
});

app.post('/api/libraries', async (req, reply) => {
  const { path: p, type, name } = req.body || {};
  if (req.body?.sourceId) { // one view (library) of a Jellyfin / Emby server
    const src = db.prepare('SELECT id,name,kind FROM sources WHERE id=?').get(Number(req.body.sourceId));
    const allowed = src?.kind === 'navidrome' ? ['radio'] : ['tv', 'movies', 'music'];
    if (!src || !req.body.viewId || !allowed.includes(type)) return reply.code(400).send({ error: 'choose a server, a library and a type (Jellyfin / Emby: TV shows, Movies or Music videos; Navidrome: music)' });
    try {
      const r = db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name || `${src.name}`, `ms://${src.id}/${String(req.body.viewId).replace(/[^\w-]/g, '')}`, type);
      const id = Number(r.lastInsertRowid);
      runScan([id]);
      return { id };
    } catch (e) {
      if (/UNIQUE/i.test(String(e?.message))) return reply.code(409).send({ error: 'that library is already added' });
      return reply.code(500).send({ error: 'could not add the library: ' + (e?.message || e) });
    }
  }
  if (!['movies', 'tv', 'music', 'clips', 'radio', 'talk_interviews', 'talk_podcasts', 'talk_audiobooks', 'iptv', 'ads', 'ads_tv', 'ads_movies', 'ads_idents', 'starter', 'youtube', 'youtube_games'].includes(type)) return reply.code(400).send({ error: 'invalid library type' });
  if (type === 'starter') { // a catalog pack, not a folder: the path is the pack's id and no directory is asked for
    try {
      const lib = addStarterPack(db, String(p || '').replace(/^starter:\/\//, ''));
      runScan([lib.id]);
      return { id: lib.id };
    } catch (e) {
      return reply.code(e.statusCode || 500).send({ error: e.message });
    }
  }
  let real;
  let label;
  if (type === 'youtube' || type === 'youtube_games') {
    // a channel URL, never a folder: the scan hands this exact string to yt-dlp, so nothing is resolved
    // against a media root and no directory is ever asked for
    const v = String(p || '').trim();
    let host = '';
    try { host = new URL(v).hostname; } catch { /* not a URL at all */ }
    if (!isUrl(v) || !/^(www\.|m\.)?(youtube\.com|youtu\.be)$/i.test(host)) return reply.code(400).send({ error: 'enter a YouTube channel URL, e.g. https://www.youtube.com/@NASA' });
    real = v;
    label = v.replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').slice(0, 60);
  } else if (type === 'iptv') {
    // a playlist / stream / YouTube URL, or a playlist file inside an allowed folder
    const v = String(p || '').trim();
    if (isUrl(v)) {
      real = v;
      // A Twitch page is named after its channel, not its host: "primevision" reads better than
      // "www.twitch.tv" in the guide, and the owner can rename it afterwards.
      if (isTwitch(v)) label = v.replace(/^https?:\/\/(www\.|m\.)?twitch\.tv\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '') || 'Twitch';
      else { try { label = new URL(v).hostname; } catch { label = v; } }
    } else { real = safePath(v); if (!real || !fs.existsSync(real) || !fs.statSync(real).isFile()) return reply.code(400).send({ error: 'enter an http(s) URL, or a playlist file path' }); label = path.basename(real); }
  } else {
    real = safePath(p);
    if (!real || !fs.existsSync(real) || !fs.statSync(real).isDirectory()) return reply.code(400).send({ error: 'folder not found / not allowed' });
    label = path.basename(real);
  }
  try {
    const r = db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name || label, real, type);
    const id = Number(r.lastInsertRowid);
    console.log(`[libraries] added library ${id} "${name || label}" (${type}, ${real})`);
    if (req.body?.group || req.body?.groupMode || type === 'youtube_games') { // a channel group given at creation, so no extra channel re-plan is needed
      // A replay channel is one channel by definition, so its default is the channel the owner named
      // rather than the genre split a mixed YouTube library would get.
      const group = req.body?.group || (type === 'youtube_games' ? (name || label) : null);
      const mode = ['inferred', 'single', 'both'].includes(req.body?.groupMode) ? req.body.groupMode : (type === 'youtube_games' ? 'single' : 'inferred');
      db.prepare('UPDATE libraries SET channel_group=?, group_mode=? WHERE id=?').run(String(group || '').trim().slice(0, 60) || null, mode, id);
    }
    runScan([id]); // fire and forget
    return { id };
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return reply.code(409).send({ error: 'that folder is already a library' });
    console.error('adding a library failed:', e);
    return reply.code(500).send({ error: 'could not add the library: ' + (e?.message || e) });
  }
});

// choose how a spoken-word library becomes channels: one per show / book, or one station for the whole library
app.patch('/api/libraries/:id', async (req, reply) => {
  const lib = db.prepare('SELECT id, type, name FROM libraries WHERE id=?').get(req.params.id);
  if (!lib) return reply.code(404).send({ error: 'no such library' });
  if (req.body?.path !== undefined || req.body?.name !== undefined) { // re-point a library at another folder (its items are kept; the next scan sorts out what moved) or rename it
    if (req.body.name !== undefined && String(req.body.name).trim()) db.prepare('UPDATE libraries SET name=? WHERE id=?').run(String(req.body.name).trim().slice(0, 80), lib.id);
    if (req.body.path !== undefined) {
      const real = safePath(req.body.path);
      if (!real || !fs.existsSync(real) || !fs.statSync(real).isDirectory()) return reply.code(400).send({ error: 'folder not found / not allowed' });
      if (db.prepare('SELECT 1 FROM libraries WHERE path=? AND id<>?').get(real, lib.id)) return reply.code(409).send({ error: 'another library already uses that folder' });
      console.log(`[libraries] library ${lib.id} now points at ${real}`);
      db.prepare('UPDATE libraries SET path=? WHERE id=?').run(real, lib.id);
      runScan([lib.id]);
    }
  }
  if (req.body?.enabled !== undefined) { // a whole source on or off: the library, its items and its channels' names and numbers all stay
    const on = req.body.enabled ? 1 : 0;
    const touched = setLibraryEnabled(db, lib.id, on);
    console.log(`[libraries] switched ${on ? 'on' : 'off'} "${lib.name}" (${touched} channel(s))`);
    await rescheduleFuture(db);
    return { ok: true, touched };
  }
  if (req.body?.group === undefined && req.body?.groupMode === undefined && req.body?.perTitle === undefined) return { ok: true }; // only a rename / re-point was asked for: done
  if (req.body?.group !== undefined || req.body?.groupMode !== undefined) { // channel group and how it becomes channels
    const mode = req.body.groupMode;
    if (mode !== undefined && !['inferred', 'single', 'both'].includes(mode)) return reply.code(400).send({ error: 'groupMode must be inferred, single or both' });
    if (req.body.group !== undefined) db.prepare('UPDATE libraries SET channel_group=? WHERE id=?').run(String(req.body.group || '').trim().slice(0, 60) || null, lib.id);
    if (mode !== undefined) db.prepare('UPDATE libraries SET group_mode=? WHERE id=?').run(mode, lib.id);
    inferChannels(db); await rescheduleFuture(db);
    return { ok: true };
  }
  if (!String(lib.type).startsWith('talk_')) return reply.code(400).send({ error: 'only podcast, audiobook and interview libraries have this option' });
  if (req.body?.perTitle !== undefined) {
    db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(`talk_per_title_${lib.id}`, req.body.perTitle ? '1' : '0');
    inferChannels(db); await rescheduleFuture(db);
  }
  return { ok: true };
});

app.delete('/api/libraries/:id', async (req) => {
  const gone = db.prepare('SELECT name, path, type FROM libraries WHERE id=?').get(req.params.id);
  console.log(`[libraries] removing library ${req.params.id}${gone ? ` "${gone.name}" (${gone.type}, ${hideKeys(gone.path)})` : ' (not found)'}`); // so a removal is never a mystery
  db.prepare('DELETE FROM libraries WHERE id=?').run(req.params.id);
  inferChannels(db);
  syncLiveChannels(db); await rescheduleFuture(db);
  return { ok: true };
});

// ---- music channels on offer (`src/music.js`): one curator per genre, plus a channel or playlist the
// owner pastes; both are addresses read at scan time (src/youtube.js), never copies.
app.get('/api/music', () => ({ channels: musicCatalog(db), mine: musicOwned(db), genres: musicGenres() }));
app.post('/api/music/channels', async (req, reply) => {
  try {
    const lib = req.body?.id ? addMusicChannel(db, req.body.id, req.body.name) : addMusicLibrary(db, req.body || {});
    console.log(`[music] added "${lib.name}" (${lib.path}) - ${libraryGenres(lib).join(', ') || 'no genre'}`);
    runScan([lib.id]); // fire and forget: the scan reads the listing (src/scanner.js)
    return { id: lib.id, name: lib.name };
  } catch (e) {
    return reply.code(e.statusCode || 500).send({ error: e.message });
  }
});

// ---- starter packs (`src/starters/index.js`): the catalog the first boot seeds, and the add / remove a user asks for afterwards
app.get('/api/starters', () => ({ packs: starterCatalog(db) }));
app.post('/api/starters', async (req, reply) => {
  try {
    const lib = addStarterPack(db, req.body?.id);
    console.log(`[starters] added "${lib.name}" (${lib.path})`);
    runScan([lib.id]); // fire and forget: the pack's sync is the scan (src/scanner.js)
    return { id: lib.id };
  } catch (e) {
    return reply.code(e.statusCode || 500).send({ error: e.message });
  }
});
app.delete('/api/starters/:id', async (req, reply) => {
  try {
    removeStarterPack(db, req.params.id);
    console.log(`[starters] removed pack "${req.params.id}"`);
    inferChannels(db);
    syncLiveChannels(db); await rescheduleFuture(db);
    return { ok: true };
  } catch (e) {
    return reply.code(e.statusCode || 500).send({ error: e.message });
  }
});

app.post('/api/scan', async (req) => ({ started: await runScan(req.body?.libraryId ? [req.body.libraryId] : null) }));
app.get('/api/scan', () => {
  const s = getSettings(db);
  const base = Math.max(scan.finished || 0, scan.started || 0);
  return { ...scan, autoScan: s.autoScan, nextAuto: s.autoScan && !scan.running && base ? base + s.scanIntervalMinutes * 60000 : null };
});

// folder browser (restricted to VIDEODYNE_BROWSE_ROOTS)
function safePath(p) {
  if (!p || typeof p !== 'string') return null;
  const real = path.resolve(p);
  return cfg.browseRoots.some((r) => real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep)) ? real : null; // a root of "/" already ends in the separator
}
app.get('/api/browse', async (req, reply) => {
  if (!req.query.path) return { path: '', parent: null, dirs: cfg.browseRoots.filter((r) => fs.existsSync(r)).map((r) => ({ name: r, path: r })) };
  const real = safePath(req.query.path);
  if (!real) return reply.code(403).send({ error: 'outside allowed roots' });
  try {
    const dirs = fs.readdirSync(real, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('@') && !e.name.startsWith('$'))
      .map((e) => ({ name: e.name, path: path.join(real, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const parent = safePath(path.dirname(real)) && path.dirname(real) !== real ? path.dirname(real) : '';
    return { path: real, parent, dirs };
  } catch (e) { return reply.code(400).send({ error: String(e.message) }); }
});

// What a library holds, grouped the way a channel airs it: a show with its episodes, and a film or a clip
// on its own, each with the folder it lives in. This is the picker behind a custom channel, so it reads only
// rows a scan wrote - every folder it offers is one `inferChannels` can match. `?path=` narrows to a folder
// and `?q=` filters titles; the list is capped and `total` says how many there were.
app.get('/api/libraries/:id/units', (req, reply) => {
  try { return libraryUnits(db, req.params.id, req.query || {}); }
  catch (e) { return reply.code(e.statusCode || 400).send({ error: e.message }); }
});

// ---------------------------------------------------------------- channels / EPG

app.get('/api/channels', (req) => {
  const all = req.query.all === '1', due = coverageOf(db), why = all ? emptyWhy(db) : null; // `?all=1` is the one caller that sees an empty channel, so it is the one that asks why
  return db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels ${all ? '' : 'WHERE enabled=1 AND item_count>0'} ORDER BY number, id`).all()
    .map((c) => ({ ...c, ...logoFields(c), ...(due.get(c.id) || {}), ...(why?.has(c.id) ? { why: why.get(c.id) } : {}) }));
});

app.get('/api/channels/:id/logo', async (req, reply) => {
  const f = logoFor(db.prepare('SELECT id, kind, network FROM channels WHERE id=?').get(req.params.id) || { id: req.params.id });
  if (!f) return reply.code(404).send();
  return reply.header('Cache-Control', 'no-cache').type(MIME[path.extname(f).slice(1)]).send(fs.createReadStream(f));
});
app.put('/api/channels/:id/logo', async (req, reply) => {
  if (!db.prepare('SELECT 1 FROM channels WHERE id=?').get(req.params.id)) return reply.code(404).send({ error: 'No such channel' });
  if (!saveLogo(req.params.id, req.body, req.headers['content-type'])) return reply.code(400).send({ error: 'Send a PNG, JPEG or WebP image (max 2 MB)' });
  return { ok: true };
});
app.delete('/api/channels/:id/logo', async (req) => { removeLogo(req.params.id); return { ok: true }; });

// a channel with nothing in it (its library was removed, or a tag was changed) can be deleted; one with content cannot, it would just be rebuilt
app.delete('/api/channels/:id', async (req, reply) => {
  const c = db.prepare('SELECT id, key, kind, item_count FROM channels WHERE id=?').get(req.params.id);
  if (!c) return reply.code(404).send({ error: 'no such channel' });
  if (c.item_count > 0 || c.kind === 'live') return reply.code(400).send({ error: 'only empty channels can be removed' });
  // the authored record goes with the row, or the next plan builds the channel straight back from it
  tx(db, () => {
    db.prepare('DELETE FROM custom_channels WHERE key=?').run(c.key);
    db.prepare('DELETE FROM channels WHERE id=?').run(c.id);
  });
  return { ok: true };
});
app.delete('/api/channels', async () => { // every empty (non-live) channel
  return tx(db, () => {
    for (const { key } of db.prepare("SELECT key FROM channels WHERE item_count=0 AND kind<>'live'").all()) {
      db.prepare('DELETE FROM custom_channels WHERE key=?').run(key);
    }
    const r = db.prepare("DELETE FROM channels WHERE item_count=0 AND kind<>'live'").run();
    return { removed: Number(r.changes) };
  });
});

app.patch('/api/channels/:id', async (req, reply) => {
  const { name, number, enabled, ads, popups } = req.body || {};
  const id = req.params.id;
  if (name !== undefined && (name === null || typeof name === 'string')) db.prepare('UPDATE channels SET name_override=? WHERE id=?').run(name && name.trim() ? name.trim().slice(0, 80) : null, id);
  if (number !== undefined && Number.isInteger(number) && number > 0) {
    // Two channels cannot share a guide number, and the holder is not the channel being edited: refusing
    // is a visible answer, while clearing the other row (the old "last write wins") moved a channel the
    // user never touched - and every viewer's guide with it (#32).
    const assigned = setChannelNumber(db, id, number);
    if (!assigned.ok) return reply.code(409).send({ error: `Channel ${number} is already used by "${assigned.held.name}"`, channel: assigned.held });
  }
  if (enabled !== undefined) {
    db.prepare('UPDATE channels SET enabled=? WHERE id=?').run(enabled ? 1 : 0, id);
    if (enabled) ensureChannelSchedule(db, Number(id));
  }
  if (ads !== undefined) {
    // advert breaks change the shape of this channel's guide, so its future is planned again - this channel
    // only, because the other channels' schedules are not what the owner just changed
    db.prepare('UPDATE channels SET ads=? WHERE id=?').run(ads ? 1 : 0, id);
    await rescheduleFuture(db, Date.now() / 1000, [Number(id)]);
  }
  if (popups !== undefined) {
    // pop-ups change nothing about the shape of the guide, so this channel is not re-planned
    db.prepare('UPDATE channels SET popups=? WHERE id=?').run(popups ? 1 : 0, id);
  }
  return db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels WHERE id=?`).get(id);
});

app.post('/api/channels/rebuild', async () => { inferChannels(db); await rescheduleFuture(db); return { ok: true }; });

// ---------------------------------------------------------------- custom channels
// A custom channel is the group mechanism (`channel_group` + `group_mode='single'`) with a front door:
// the folders named here are given the same pair a starter pack carries, so the planner builds the
// channel and every later scan keeps it. Nothing is inserted into `channels` - a row the planner did not
// produce is zeroed by the next re-plan, which is why the channel is always the planner's answer.
app.get('/api/channels/:id/sources', (req, reply) => {
  if (!db.prepare('SELECT 1 FROM channels WHERE id=?').get(req.params.id)) return reply.code(404).send({ error: 'no such channel' });
  return channelSources(db, req.params.id);
});

app.post('/api/channels/custom', async (req, reply) => {
  try {
    const body = req.body || {};
    const folders = [];
    for (const p of body.folders || []) { // resolved against the browse roots, exactly like the Libraries tab
      const real = safePath(p);
      if (!real || !fs.existsSync(real) || !fs.statSync(real).isDirectory()) return reply.code(400).send({ error: `folder not found / not allowed: ${p}` });
      folders.push(real);
    }
    const made = createCustomChannel(db, { name: body.name, kind: body.kind, libraryIds: body.libraryIds, folders, picks: body.picks, ads: body.ads === true });
    let channel = made.channel;
    if (made.newLibraryIds.length) {
      // A folder that was not a library holds nothing until it is read, and `inferChannels` builds a
      // channel out of items - so the scan runs before this answers, not after
      await runScan(made.newLibraryIds);
      channel = finishCustomChannel(db, body.name, made.ads) || channel;
    }
    console.log(`[channels] custom channel "${channel?.name}" (#${channel?.id}) from ${folders.length} folder(s), ${(body.libraryIds || []).length} library(ies) and ${(body.picks || []).length} pick(s)`);
    await rescheduleFuture(db);
    if (!channel) return reply.code(400).send({ error: `"${String(body.name || '').trim()}" has no channel: those folders hold no playable media yet, so there is nothing to air. They stay added, and the next scan builds the channel as soon as a file appears.` });
    return channel;
  } catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
});

app.patch('/api/channels/:id/sources', async (req, reply) => {
  try {
    // `picks` is a list and therefore the whole answer; `libraryIds` is the older whole-library one
    const picks = Array.isArray(req.body?.picks) ? req.body.picks : undefined;
    const channel = setCustomChannelSources(db, req.params.id, { libraryIds: req.body?.libraryIds || [], picks });
    console.log(`[channels] "${channel?.name}" (#${channel?.id}) now has ${picks ? `${picks.length} pick(s)` : `${(req.body?.libraryIds || []).length} source(s)`}`);
    await rescheduleFuture(db);
    return channel;
  } catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
});

// A logo handed in as an address (a playlist entry's `tvg-logo`, or one the owner pasted) is fetched once
// and stored, so nothing is hotlinked and the file is the same one an upload writes.
app.post('/api/channels/:id/logo-url', async (req, reply) => {
  if (!db.prepare('SELECT 1 FROM channels WHERE id=?').get(req.params.id)) return reply.code(404).send({ error: 'No such channel' });
  try {
    const ok = await saveLogoFromUrl(req.params.id, req.body?.url);
    return ok ? { ok: true } : reply.code(400).send({ error: 'enter an http(s) image address' });
  } catch (e) { return reply.code(400).send({ error: e.message }); }
});

// ---- a custom channel from a playlist -------------------------------------------------------------
// A playlist URL is a source for ONE channel: `previewSource` reads the list so the owner can tick an
// entry, `live_pick` remembers the tick, and only that entry is mirrored into `live_streams`. A URL that
// is a single stream (a bare `.m3u8`, a YouTube live link, a Twitch page) answers one entry and needs no
// picker at all.
app.post('/api/live/preview', async (req, reply) => {
  try { return await previewSource(String(req.body?.url || '')); }
  catch (e) { return reply.code(400).send({ error: e.message }); } // never echo the address: it can carry a key
});

app.post('/api/channels/custom/live', async (req, reply) => {
  try {
    const { url, pick, name, number } = req.body || {};
    const lib = ensurePickLibrary(db, url, pick, name);
    await syncIptvLibrary(db, lib, { files: 0, changed: 0 }); // mirrors the picked entries only
    syncLiveChannels(db);
    const pinned = parsePick(lib.live_pick) || [];
    const marks = pinned.map(() => '?').join(',') || 'NULL';
    const streams = db.prepare(`SELECT id, name, url, channel_id FROM live_streams WHERE library_id=? AND url IN (${marks}) ORDER BY id`).all(lib.id, ...pinned);
    const channels = streams.map((s) => s.channel_id).filter(Boolean);
    const label = String(name || '').trim().slice(0, 80);
    for (const id of channels) {
      if (label) db.prepare('UPDATE channels SET name_override=? WHERE id=?').run(label, id);
      db.prepare('UPDATE channels SET enabled=1 WHERE id=?').run(id); // the owner just asked for this one
      if (Number.isInteger(number) && number > 0) {
        const assigned = setChannelNumber(db, id, number);
        if (!assigned.ok) return reply.code(409).send({ error: `Channel ${number} is already used by "${assigned.held.name}"` });
      }
    }
    console.log(`[channels] custom live channel: ${channels.length} of ${pinned.length} picked stream(s) on air`);
    return { channels, libraryId: lib.id, streams: streams.map((s) => ({ id: s.id, name: s.name })) };
  } catch (e) { return reply.code(400).send({ error: e.message }); }
});

// The guide and the "what is on now" answer are one shape, built by src/guide.js from one row mapping
registerGuide(app, db, { ensure: () => ensureSchedule(db).catch((e) => console.error('guide-triggered plan failed', e)) });
// The library read as a catalogue, beside the guide: a film or a series picked directly, with no
// channel and no schedule row involved (src/ondemand.js).
registerOnDemand(app, db);
// A file from that catalogue, served straight off the shelf: the direct-play half of the ladder, with HTTP
// ranges and no encoder (src/vod.js)
registerVod(app, db);
// What the pop-up cache holds, and the ASS a track would burn (src/popups.js, POP/P11)
registerPopups(app, db, { W: cfg.width, H: cfg.height });
// The audio track a channel is broadcasting in, and whether the choice is pinned to its show (src/tracks.js)
registerTracks(app, db); registerPlexAuth(app, db, { rescan: (ids) => { void runScan(ids); } }); // Plex sign-in with a strong pin (src/plexauth.js)
// Station logos from tv-logos, fetched in the background (src/logodl.js)
registerLogodl(app, db);
// What this connection actually is: the LAN addresses, the public address on demand and the TLS state above
// (src/network.js; the Setup > Access panel reads it)
// `tls` is read through a function, not handed over as a block: a renewal is served without a restart, so the
// panel has to report the pair on disk rather than the one this process read at boot (#284).
registerNetwork(app, { db, cfg, tls: () => statusOf(tlsState) });

// ---------------------------------------------------------------- live sources (IPTV playlists, streams, YouTube)
const LIVE_PRESETS = [
  { name: 'News channels (iptv-org)', url: 'https://iptv-org.github.io/iptv/categories/news.m3u', note: 'Community list of free public news streams. Hundreds of entries; many are dead, so Videodyne health-checks them.' },
  { name: 'UK channels (iptv-org)', url: 'https://iptv-org.github.io/iptv/countries/uk.m3u', note: 'Free public UK streams, including news.' },
  { name: 'Music channels (iptv-org)', url: 'https://iptv-org.github.io/iptv/categories/music.m3u', note: 'Free public music TV and radio streams.' },
  { name: 'Free-TV curated list', url: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8', note: 'Curated free-to-air channels from many countries.' },
];
app.get('/api/live/presets', () => LIVE_PRESETS);
app.get('/api/live/summary', () => db.prepare(`SELECT l.id, l.name, l.path,
    COUNT(s.id) AS total, SUM(CASE WHEN s.alive=1 THEN 1 ELSE 0 END) AS alive, SUM(CASE WHEN s.alive=0 THEN 1 ELSE 0 END) AS dead,
    SUM(CASE WHEN s.alive IS NULL THEN 1 ELSE 0 END) AS unchecked,
    SUM(CASE WHEN c.enabled=1 AND c.item_count>0 THEN 1 ELSE 0 END) AS on_air
  FROM libraries l LEFT JOIN live_streams s ON s.library_id=l.id LEFT JOIN channels c ON c.id=s.channel_id WHERE l.type='iptv' GROUP BY l.id`).all());
// re-test streams that were found dead (they come back sometimes)
app.post('/api/live/recheck', async () => {
  db.prepare('UPDATE live_streams SET alive=NULL WHERE alive=0').run();
  checkStreams(db).then(() => syncLiveChannels(db)).catch(() => {});
  return { ok: true };
});
// switch every working stream on/off for one playlist
app.post('/api/live/:lib/enable', async (req) => {
  const on = req.body?.enabled ? 1 : 0;
  const r = db.prepare("UPDATE channels SET enabled=? WHERE id IN (SELECT channel_id FROM live_streams WHERE library_id=? AND alive IS NOT 0)").run(on, req.params.lib);
  return { changed: Number(r.changes) };
});

// ---- local channels by broadcast area (iptv-org) ------------------------------------------------
// The picker is three lists out of one catalogue (`src/places.js`): a country, its broadcast areas (ISO
// 3166-2 subdivisions) and their cities. Every entry in it is a playlist that exists, so nothing is
// offered that would 404 a moment later, and an address is built from the entry rather than from what
// was asked for, which is what keeps a code from becoming a path.
app.get('/api/live/places', async (req, reply) => {
  try {
    const { entries, at, cached, stale } = await loadPlaces({ refresh: req.query?.refresh === '1' });
    return { at, cached, stale: Boolean(stale), count: entries.length, places: entries };
  } catch (e) { return reply.code(502).send({ error: e.message }); }
});

app.post('/api/live/antenna', async (req, reply) => {
  try {
    const code = String(req.body?.code || '').trim().toLowerCase();
    const { entries } = await loadPlaces();
    const place = placeByCode(entries, code);
    if (!place) return reply.code(400).send({ error: 'choose a country, an area or a city from the list' });
    const lib = await installAntenna(db, place);
    syncLiveChannels(db); // one channel per stream, under the Antenna chip and switched on by its source
    runScan([lib.id]); // the health check and the number pass, on the path POST /api/libraries takes
    const streams = db.prepare('SELECT COUNT(*) AS n FROM live_streams WHERE library_id=?').get(lib.id).n;
    console.log(`[channels] antenna: ${place.name} (${place.level}) - ${streams} stream(s) in "${lib.name}"`);
    return { libraryId: lib.id, name: lib.name, code: place.code, level: place.level, place: place.name, streams };
  } catch (e) { return reply.code(400).send({ error: e.message }); }
});

app.get('/api/items/:id', async (req, reply) => {
  const r = db.prepare(`SELECT i.*, s.title AS show_title, s.plot AS show_plot, s.genres AS show_genres, s.studios AS show_studios
    FROM items i LEFT JOIN shows s ON s.id=i.show_id WHERE i.id=?`).get(req.params.id);
  if (!r) return reply.code(404).send();
  return {
    id: r.id, title: r.title, artist: r.artist, album: r.album, showTitle: r.show_title, plot: r.plot || r.show_plot || '', year: r.year, rating: r.rating, mpaa: r.mpaa,
    runtime: r.runtime, season: r.season, episode: r.episode, aired: r.aired, actors: JSON.parse(r.actors || '[]'), showId: r.show_id ?? null, kind: r.kind, // showId + kind: what "Go to Series" needs from a guide row, which carries no show id of its own (src/guide.js:58)
    genres: [...new Set([...JSON.parse(r.genres || '[]'), ...JSON.parse(r.show_genres || '[]')])],
    studios: [...new Set([...JSON.parse(r.studios || '[]'), ...JSON.parse(r.show_studios || '[]')])],
  };
});

app.get('/api/art/:id', async (req, reply) => {
  // Poster and cover art: the original file by default, or a cached resized JPEG
  // thumbnail for one of src/art.js's widths (`?w=`). The lookup and the thumbnail
  // cache live in src/art.js so the route stays one call.
  return artReply(req, reply, db);
});

// ---------------------------------------------------------------- settings & ads
app.get('/api/settings', () => getSettings(db));
app.get('/api/hw', () => hw);
// What the server is doing right now: handy when something feels slow. `?channel=` adds the audio
// language that channel is broadcasting in and whether its show pins that choice (src/tracks.js);
// without it the answer stays install-wide, because an unkeyed language would describe no channel.
app.get('/api/status', async (req) => ({
  version: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
  uptimeSeconds: Math.round(process.uptime()),
  memoryMB: Math.round(process.memoryUsage().rss / 1048576),
  load: os.loadavg().map((n) => Number(n.toFixed(2))),
  cpus: os.cpus().length,
  streamHeight: cfg.height,
  // The pause/rewind buffer is the tmpfs and a 1080p channel costs twice a 720p one, so what it holds at
  // the height in use is measured rather than assumed; the Diagnostics tab renders this.
  buffer: bufferState(),
  encoder: hw.active,
  host: cfg.host,
  port: cfg.port,
  // What the internet door is serving, and for how long: on, the subject, the days left and the port -
  // never a byte of the key. A lapsed certificate reads as a negative count, which is the point.
  tls: statusOf(tlsState),
  // What a bug report needs and a screenshot cannot supply: the runtime that is actually running, the
  // file that holds the library, and whether this ffmpeg can draw the text every ident is made of.
  node: process.versions.node,
  dbPath: path.join(cfg.configDir, DB_FILE),
  drawtext: caps.drawtext,
  // What this install actually has. A missing font or binary degrades one feature, never the server,
  // so the answer belongs on the screen a person opens when something is wrong (docs/ENVIRONMENT.md).
  font: { file: cfg.fontFile, exists: !!cfg.fontFile && fs.existsSync(cfg.fontFile) },
  binaries: toolsNow(),
  sqlite: sqliteOk,
  scanning: scan.running ? scan.phase : null,
  // A music channel is nothing but `yt:` videos, so when YouTube will not serve them the channel is a test card
  // with nothing on it to say why: the count and the last reason are what give that failure a name
  // (`src/youtube.js` `resolveYt`, rendered on Setup > Diagnostics).
  yt: ytResolveStatus(),
  // How each Plex source stands: a health row per server, read without an error page when one is switched off
  // or its address stopped answering (src/plex.js `plexHealth`). `POST /api/sources/:id/refresh` is the button
  // that makes Plex and Videodyne rescan together.
  plex: await plexHealth(db),
  speechQueue: speechQueue(),
  broadcasters: [...live.values()].filter((b) => !b.stopped).map((b) => ({
    channel: b.id, name: b.chInfo().name, viewers: b.viewers.size, segments: b.segs.length, ageSeconds: Math.round((Date.now() - b.startedAt) / 1000),
    // Whether this channel's encoder is keeping up, and how far the edge has slipped (`src/encoder-speed.js`):
    // the one screen that says a starved encoder without anybody reading a log.
    encoder: b.encoderState?.(),
  })),
  // An on-demand pipe is a second kind of encoder on the same box, so it is counted on the same screen:
  // how many are playing, how long they have, and the cap they are counted against (`src/vod.js`).
  vod: vodSessions(db),
  ...(req.query.channel ? { audio: await trackState(db, req.query.channel) } : {}),
}));
app.put('/api/settings', async (req) => {
  const before = getSettings(db);
  const body = { ...(req.body || {}) };
  if ('promoVoice' in body && !VOICES[body.promoVoice]) delete body.promoVoice;
  if ('streamHeight' in body && ![480, 576, 720, 1080].includes(Number(body.streamHeight))) delete body.streamHeight;
  if ('hwEncoder' in body && !['auto', 'none', 'vaapi', 'nvenc', 'qsv', 'amf'].includes(body.hwEncoder)) delete body.hwEncoder;
  if ('signOffFrom' in body && !/^\d{1,2}:\d{2}$/.test(String(body.signOffFrom))) delete body.signOffFrom;
  if ('signOffTo' in body && !/^\d{1,2}:\d{2}$/.test(String(body.signOffTo))) delete body.signOffTo;
  if ('pauseBufferMinutes' in body) body.pauseBufferMinutes = Math.min(30, Math.max(0, Math.round(Number(body.pauseBufferMinutes) || 0)));
  if ('promoCount' in body) body.promoCount = Math.min(4, Math.max(1, Math.round(Number(body.promoCount) || 3)));
  if ('promoMaxSeconds' in body) body.promoMaxSeconds = Math.min(120, Math.max(15, Math.round(Number(body.promoMaxSeconds) || 60)));
  if ('promoVolume' in body) body.promoVolume = Math.min(100, Math.max(10, Math.round(Number(body.promoVolume) || 70)));
  const after = setSettings(db, body);
  if (before.hwEncoder !== after.hwEncoder) await detectHw(after.hwEncoder);
  if (before.streamHeight !== after.streamHeight) applyStreamSize(after.streamHeight);
  const scanKeys = ['autoScan', 'scanIntervalMinutes', 'scanOnStartup', 'hwEncoder', 'channelBug', 'lyrics', 'radioStyle', 'streamHeight', 'language', 'subtitleMode', 'promoVolume', 'vodSessions']; // these never need a re-plan
  const plan = (s) => JSON.stringify(Object.entries(s).filter(([k]) => !scanKeys.includes(k)));
  if (plan(before) !== plan(after)) {
    const inferKeys = ['minChannelMinutes', 'minTrackSeconds', 'maxTrackSeconds', 'tvGenreChannelsForAll', 'movieStudioChannels', 'movieStudioMinFilms', 'movieDecadeChannels'];
    if (inferKeys.some((k) => before[k] !== after[k])) inferChannels(db);
    await rescheduleFuture(db);
  }
  return after;
});

// Which pack a pool row came from, resolved once: a pack owns the rows whose `source` is one of its
// items' pages (`src/adpacks/`), so this is a static lookup and needs no column in `ads`. `file` is
// selected because it is the only thing that says whether a row streams or plays from disk.
const packNames = new Map(AD_PACKS.flatMap((p) => packSources(p).map((s) => [s, p.name])));
app.get('/api/ads', () => db.prepare('SELECT id,title,source,file,duration,status,error,library_id,kind,gain FROM ads ORDER BY id DESC').all()
  .map((a) => ({ ...a, pack: packNames.get(a.source) || null })));
app.post('/api/ads', async (req) => {
  const urls = String(req.body?.urls || '').split(/\s+/);
  const added = addAdUrls(db, urls, req.body?.kind);
  processAds(db, () => { if (getSettings(db).adsEnabled) rescheduleFuture(db).catch(() => {}); });
  return { added };
});
// `?channel=` rides along so the X on Setup > Ads writes the same `ad_actions` row the Diagnostics press
// does, with the channel it was taken on (src/ads.js `removeAd`); without it the row still records the spot.
app.delete('/api/ads/:id', async (req) => { removeAd(db, req.params.id, { channel: req.query.channel ?? null }); await rescheduleFuture(db); return { ok: true }; });

// Ad packs (`src/adpacks/`): a pinned catalog of archive.org commercials, added and taken away whole.
// Both writes re-plan behind `adsEnabled`, the way the single-URL routes above do, so a break that was
// already planned airs from the new pool instead of waiting for the next plan.
app.get('/api/adpacks', () => ({ packs: adPackStatus(db) }));
app.post('/api/adpacks', async (req, reply) => {
  const id = String(req.body?.id || '');
  if (!packById(id)) return reply.code(404).send({ error: 'no such ad pack' });
  const added = addAdPack(db, id);
  if (getSettings(db).adsEnabled) await rescheduleFuture(db);
  return { added };
});
app.delete('/api/adpacks/:id', async (req, reply) => {
  const id = String(req.params.id || '');
  if (!packById(id)) return reply.code(404).send({ error: 'no such ad pack' });
  const removed = removeAdPack(db, id);
  if (getSettings(db).adsEnabled) await rescheduleFuture(db);
  return { removed };
});

// ---------------------------------------------------------------- announcements (text-to-speech)
app.get('/api/promo/status', () => ttsStatus());
// download an extra announcer voice into /config/voices (a one-off, started by the user from Settings)
app.post('/api/promo/voices/:id/install', async (req, reply) => {
  const v = VOICES[req.params.id];
  if (!v?.hf) return reply.code(404).send({ error: 'unknown voice' });
  installVoice(req.params.id).catch((e) => console.error('voice install failed:', e.message));
  return { started: true };
});
app.get('/api/promo/sample', async (req, reply) => {
  const voice = VOICES[req.query.voice] ? req.query.voice : 'alan';
  // Why it cannot be spoken is the whole answer the page needs - an unloadable voice, a missing
  // engine - and `sample()` throws it. A bare 503 was how a silent announcer still looked healthy.
  let file;
  try { file = await sample(voice); } catch (e) { return reply.code(503).send({ error: e.message }); }
  return reply.header('Cache-Control', 'no-cache').type('audio/wav').send(fs.createReadStream(file));
});
// what the announcer is going to say next on a channel (handy for checking the script)
app.get('/api/channels/:id/promos', (req) => {
  const now = Date.now() / 1000;
  return db.prepare("SELECT b.start, b.end, p.segments FROM blocks b JOIN promos p ON p.id=b.promo_id WHERE b.channel_id=? AND b.kind='promo' AND b.end>? ORDER BY b.start LIMIT 8")
    .all(req.params.id, now).map((r) => ({ start: r.start, end: r.end, segments: JSON.parse(r.segments).map(({ label, text }) => ({ label, text })) }));
});

// The optional binaries' own installer, beside the voice one: the row that says `missing - ...` carries
// the press that fixes it, and ffmpeg's success re-probes the filters so the next piece starts on the
// pair it just fetched rather than on the one boot failed to find.
registerTools(app, {
  after: async (id) => {
    if (id !== 'ffmpeg') return;
    // Both answers follow the pair the press just fetched: the encoder mode stays what the owner set,
    // so an `auto` server is not left on the `software` value a failed boot wrote into `hw.active`.
    await detectHw(getSettings(db).hwEncoder);
    await probeFilters();
    console.log(`[tools] ffmpeg installed at ${cfg.ffmpeg}: filters and encoder re-probed`);
  },
});

// ---------------------------------------------------------------- live streams
const live = new Map();
function broadcaster(id) {
  // the entry goes in only once start() has returned: a tune-in that cannot start must leave nothing behind
  return tuneIn(live, id, (cid) => new Broadcaster(db, cid, (gone) => live.delete(gone)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_COLD_STARTS = 3; // channels allowed to be spinning up at once; each one is an ffmpeg process that needs a CPU core for a couple of seconds
const coldStarting = () => { let n = 0; for (const b of live.values()) if (!b.stopped && b.segs.length < 2) n++; return n; };

app.get('/live/:id/index.m3u8', async (req, reply) => {
  const id = Number(req.params.id);
  const ch = db.prepare('SELECT id FROM channels WHERE id=? AND enabled=1').get(id);
  if (!ch) return reply.code(404).send();
  let gone = false;
  reply.raw.on('close', () => { gone = true; }); // the player moved on (it cancels the request) or the connection dropped
  let b = live.get(id);
  let created = false;
  if (!b) {
    // Flipping through channels quickly must not start an encoder for every channel on the way: give the viewer a moment to move on,
    // and never let more than a few channels cold-start together (a start-up storm starves every stream, including the one being watched).
    await sleep(250);
    for (let w = 0; w < 60 && !gone && coldStarting() >= MAX_COLD_STARTS && !live.has(id); w++) await sleep(100);
    if (gone) return reply;
    b = live.get(id);
    if (!b) { b = broadcaster(id); created = true; }
  }
  // a paused client asks once (`?hold`) and is kept for the pause buffer (`pauseBufferMinutes`), so the
  // channel survives a picture nobody is fetching for; any later playlist request is a viewer watching again
  if (req.query.hold) b.hold(req.query.v, b.pauseSec); else b.touch(req.query.v);
  const t0 = Date.now();
  while (!gone && ((b.ready < 2 && Date.now() - t0 < 9000) || (b.ready < 1 && Date.now() - t0 < 25000))) {
    await sleep(150);
    if (b.stopped) break;
    b.touch(req.query.v); // still here, still waiting: a slow start (a busy server) must not let the idle timer stop the encoder that is starting for us
  }
  if (gone) {
    if (created && b.segs.length < 2) b.leave(req.query.v); // nobody is waiting for this channel any more: do not leave its encoder running
    return reply;
  }
  let pl = b.playlist(req.query.r);
  if (!pl) return reply.code(503).send('stream not ready');
  // players that log in with ?key= log the master without it, and a master names its renditions by relative URI:
  // carry the viewer and key onto those URIs and the key onto every segment line
  pl = rewritePlaylist(pl, { key: req.query.key, v: req.query.v });
  return reply.header('Cache-Control', 'no-cache').type('application/vnd.apple.mpegurl').send(pl);
});

app.get('/live/:id/:seg', async (req, reply) => {
  const b = live.get(Number(req.params.id));
  const seg = req.params.seg;
  const ts = /^r\d+_(?:(?:v|a\d+)_)?\d+\.ts$/.test(seg);
  const vtt = /^r\d+_(?:s\d+_\d+|empty)\.vtt$/.test(seg); // a subtitle rendition's segment (A6)
  if (!b || !(ts || vtt)) return reply.code(404).send();
  const f = path.join(b.dir, seg);
  if (!fs.existsSync(f)) return reply.code(404).send();
  return reply.header('Cache-Control', 'no-cache').type(ts ? 'video/mp2t' : 'text/vtt').send(fs.createReadStream(f));
});

app.post('/live/:id/stop', async (req) => { live.get(Number(req.params.id))?.leave(req.query.v || req.body?.v); return { ok: true }; });

// Skip Ads: whether the break on air may be cut, and cutting it. Registered here rather than with the guide
// because it is the broadcaster map it needs - one stream per channel, and this is what ends it (src/skip.js)
registerSkip(app, db, { live });
// Screening a spot from Setup > Diagnostics needs the same map: the timeline it reads lives on the
// broadcaster that is encoding the picture (src/adreview.js)
registerAdReview(app, db, { live });

registerIptvOut(app, db, broadcaster, getToken);

// ---------------------------------------------------------------- static
app.register(fastifyStatic, { root: path.join(root, 'public'), prefix: '/' });
app.register(fastifyStatic, { root: path.join(root, 'node_modules/hls.js/dist'), prefix: '/vendor/', decorateReply: false });

// ---------------------------------------------------------------- boot
// A self-test rather than a hope: `node:sqlite` is flagged experimental and every route behind this
// needs the database. The probe is also what /api/status reports, so the boot log and the Diagnostics
// tab cannot disagree about whether the runtime works.
const sqliteOk = sqliteProbe();
if (!sqliteOk) {
  console.error(`node:sqlite cannot open a database on Node ${process.versions.node}: Videodyne needs Node >= 22.13`);
  process.exit(1);
}
// An install from an earlier run, or one this process just finished, is re-pointed before anything reads
// `cfg`: `adopt()` moves only a value that no longer resolves, so `FFMPEG_PATH` and the image's own Piper
// keep winning (`src/tools.js`).
const adoptedTools = adopt();
if (adoptedTools.length) console.log(`[tools] picked up ${adoptedTools.join(', ')} from ${cfg.configDir}`);
// Read at request time, never once at boot: a binary installed from Setup > Diagnostics has to show on the
// next read, and `binFound` stats PATH rather than spawning, so a missing binary is a line on the
// Diagnostics tab instead of a silent skip mid-programme (docs/ENVIRONMENT.md).
const toolsNow = () => ({ ffmpeg: binFound(cfg.ffmpeg), ffprobe: binFound(cfg.ffprobe), ytdlp: binFound(cfg.ytdlp), piper: binFound(cfg.piperBin) });
const tools = toolsNow();
if (!tools.ffmpeg) console.error(`[tools] ffmpeg not found (${cfg.ffmpeg}): nothing can play until it is on PATH or FFMPEG_PATH points at it`);
if (!tools.ytdlp) console.error(`[tools] yt-dlp not found (${cfg.ytdlp}): advert and music-video downloads are unavailable`);
if (!tools.piper) console.error(`[tools] piper not found (${cfg.piperBin}): announcements are skipped - install it from Setup > Diagnostics`);
if (!cfg.fontFile || !fs.existsSync(cfg.fontFile)) console.error(`[tools] font ${cfg.fontFile || '(none for this platform)'} is missing: idents and captions lose their text`);
fs.mkdirSync(cfg.tmpDir, { recursive: true });
fs.rmSync(path.join(cfg.tmpDir, 'live'), { recursive: true, force: true });
// An uncaught exception means the process no longer knows what it is doing, so stop every channel and
// exit 1: a restart into an empty process is honest, while serving from a half-broken one is not. A
// rejection from a client that hung up is the one case that is logged and survived - `src/fatal.js`
// carries the argument. (Failing to bind the port is fatal on its own, below, and needs no teardown:
// no channel has started yet.)
const stopAll = () => { for (const b of live.values()) b.stop(); stopVod(); };
installFatalHandlers({ stop: stopAll });
// A first boot has nothing to watch, so the starter packs are seeded before the port is open: the first
// request already finds the channels, and the guide below has something to plan. Synchronous and offline
// (every row is a URL, already resolved) - `src/starter.js` carries the marker that keeps a settled
// install from gaining them later, or a removed pack from coming back.
const starterSeed = ensureStarterPacks(db);
if (starterSeed.retired.length) {
  // The pack left the catalog, so its library can never sync again and the rows on it are frozen. The
  // rows and the guide channels go with the library; the boot line is where the owner learns it happened.
  inferChannels(db);
  console.log(`[starters] retired ${starterSeed.retired.length} pack librar${starterSeed.retired.length === 1 ? 'y' : 'ies'} the catalog no longer carries: ${starterSeed.retired.join(', ')}`);
}
if (starterSeed.seeded) {
  inferChannels(db);
  console.log(`[starters] seeded ${starterSeed.seeded} packs (${starterSeed.programmes} programs): ${starterSeed.packs.join(', ')}`);
}
// The three rotations that name a channel of their own (Night Out, Tripping, Chilling) are added once,
// on the boot of the upgrade that brings them, so they are in the guide when the owner looks - the same
// one-shot shape as the packs above, and the marker is what keeps a removed channel removed. Rows only:
// each playlist is read by the first scan, exactly like one added by hand.
const musicSeed = seedPlaylistChannels(db);
if (musicSeed.seeded) {
  inferChannels(db);
  console.log(`[music] added ${musicSeed.channels.join(', ')} - read on the next scan`);
}
// An install that predates the number bands is laid out once, here, so the first guide the port answers is
// already in order - and a channel whose number the owner set by hand is left where they put it. The
// marker makes it once, and the pass after the seed sees the starter channels too (`docs/CHANNELS.md`).
// The chips come first: a pack and a custom channel are each under one set chip (`Signature`, `Custom`),
// and the boot is the only place an install that never re-plans picks them up - together with a label the
// code has retired (`stampChannelSets`).
stampChannelSets(db);
const renumbered = renumberBands(db);
if (renumbered.moved) console.log(`[numbers] ${renumbered.moved} channel(s) moved into their band`);
// `exclusive` is Windows' SO_EXCLUSIVEADDRUSE: a specific address cannot bind over another process's
// wildcard socket, so a taken port fails here in one second instead of starving the desktop health gate.
try { await app.listen({ port: cfg.port, host: cfg.host, exclusive: true }); } catch (e) { console.error('cannot listen on', `${cfg.host}:${cfg.port}`, e); process.exit(1); }
console.log(`Videodyne listening on ${cfg.host}:${cfg.port}`);
// The server that spawns the encoders takes the same class they do, once, here (`src/priority.js`): a
// parent below its own children is the one that gets descheduled while a run is being prepared. A refusal
// is one line and the boot carries on - the encoders' own raise is what protects the stream.
if (cfg.encoderPriority) {
  const raised = liftServer({ priority: encoderPriority(), note: (line) => console.log(`[priority] server: ${line}`) });
  if (!raised) console.log('[priority] the server keeps the priority it was started with');
}
// The second door, not a replacement: it serves this same Fastify instance, so no route is registered
// twice and none is missing from either door, while the LAN keeps its plain http on `PORT` because a
// certificate for a public name never covers a LAN address (`src/tls.js`). A port it cannot have stops
// the boot for the same reason an unreadable certificate does - half a listener is worse than none.
if (tlsState) {
  const secure = https.createServer({ key: tlsState.key, cert: tlsState.cert }, (req, res) => app.server.emit('request', req, res));
  try {
    await new Promise((ok, no) => { secure.once('error', no); secure.listen(tlsState.port, cfg.host, ok); });
  } catch (e) {
    console.error('cannot listen for TLS on', `${cfg.host}:${tlsState.port}`, e);
    process.exit(1);
  }
  console.log(`Videodyne listening on https://${cfg.host}:${tlsState.port} (${tlsState.subject}, ${tlsState.expiresInDays} day(s) left)`);
  const warnLapse = (days) => { if (days <= 7) console.warn(`[tls] the certificate expires in ${days} day(s): renew it before it lapses`); };
  warnLapse(tlsState.expiresInDays);
  // The pair is read again while this runs (#284). A renewal replaces the two files in place, and a door that
  // read them only at boot serves an expired certificate for as long as the process lives - on the tray-resident
  // app, days after the renewal succeeded, while GET /api/status reports the count from the first read.
  // `setSecureContext` is the listener's own answer: every connection from here on is served the new pair, and
  // a viewer already mid-handshake keeps the one it started on. A read that refuses the files - half a pair is
  // a moment in every renewal - keeps the one already serving and says so once: stopping the door is what the
  // boot path is for, and the worst answer to a renewal in progress.
  const TLS_RECHECK_MS = 60 * 1000;
  let tlsComplaint = '';
  const applyTls = () => {
    const { state, changed, reason } = rereadTls(tlsState, { cert: cfg.tlsCert, key: cfg.tlsKey, port: cfg.tlsPort });
    if (reason) {
      if (reason !== tlsComplaint) console.error(`[tls] still serving the pair read at boot: ${reason}`);
      tlsComplaint = reason;
      return;
    }
    tlsComplaint = '';
    if (!changed) return;
    secure.setSecureContext({ key: state.key, cert: state.cert });
    tlsState = state;
    console.log(`[tls] certificate re-read (${state.subject}, ${state.expiresInDays} day(s) left): the next connection is served the new pair`);
    warnLapse(state.expiresInDays);
  };
  setInterval(applyTls, TLS_RECHECK_MS);
}

detectHw(getSettings(db).hwEncoder).catch((e) => console.error('hw detect failed', e));
// The same rule, for the same reason: `-filters` is one spawn, so it runs after `listen` and is never
// awaited - `/api/status` answers `null` for the moment it takes, and the Diagnostics tab says so.
probeFilters().catch((e) => console.error('filter probe failed', e));
ensureSchedule(db).catch((e) => console.error('initial schedule failed', e)); // yields between channels, never blocks the server
setInterval(() => ensureSchedule(db).catch((e) => console.error('schedule tick failed', e)), 10 * 60 * 1000);
processAds(db); // resume any pending ad downloads
pruneCache(); setInterval(pruneCache, 6 * 3600 * 1000);

// ---- periodic rescans (network shares don't give us file-change events, so we poll; scans are incremental)
scan.finished = db.prepare('SELECT MAX(last_scan) AS m FROM libraries').get().m || 0;
const hasLibraries = () => db.prepare('SELECT 1 FROM libraries').get() != null;
setTimeout(() => { if (getSettings(db).scanOnStartup && hasLibraries()) runScan(null, true); }, 20000);
setInterval(() => {
  const s = getSettings(db);
  if (!s.autoScan || scan.running || !hasLibraries()) return;
  if (Date.now() - Math.max(scan.finished, scan.started) >= s.scanIntervalMinutes * 60000) runScan(null, true);
}, 60000);
const shutdown = () => { stopAll(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
