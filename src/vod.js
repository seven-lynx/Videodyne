// One file from the shelf, served to the viewer who asked for it.
//
// `src/ondemand.js` answers *what* the library holds; this module answers *the bytes of one file*, and it
// is a separate file because the two read different things: the catalogue reads `items` and `shows` and
// never opens a media file, while this one opens exactly one and never builds a listing (plan OND, D6).
// It is also where the playback ladder lands, which is why `verdict()` lives here and not in the route.
//
// Three decisions are worth reading before the code:
//
//  1. **An unknown codec is never `direct`.** A probe fills the codec in late (`src/media.js`), so an item
//     can be asked to play before anyone knows what is in it. A wrong `direct` is a black screen with a
//     silent complaint; a wrong `transcode` costs one CPU core for one viewer. The asymmetry decides.
//  2. **A malformed `Range` is a 416, not a quiet 200.** A client that asks for bytes and receives the
//     whole file has been lied to, so `parseRange` never returns a range it cannot serve, and the route
//     answers the honest refusal. Only an absent header means "send it all".
//  3. **The file resolves inside its own library's root**, not inside the browse roots: a library is the
//     folder the owner declared, and the test is `safePath`'s (`src/server.js:374`) one level down. That
//     single test already refuses a `yt:`, `ms://` or `starter://` item, because `path.resolve` cannot
//     place one under a real root - which is why they answer 404 here rather than 500.
//  4. **A pipe session is an ffmpeg, so it is counted and it is killed.** The cap is a setting
//     (`vodSessions`), a refusal names it, and the session leaves the registry the moment the child does -
//     `reply.raw.on('close')` for a closed tab and `stopVod()` for a fatal error, because an orphaned
//     encoder outlives the process that forgot it and keeps a CPU core for ever.
//
// The routes live in a register function for the reason `src/guide.js:45-50` gives: `server.js` listens at
// import, so a register function is the only shape a test can drive without binding a port.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cfg } from './config.js';
import { getSettings } from './db.js';
import { probe } from './media.js';
import { globalArgs, heightFor, videoCodec, videoTail } from './hw.js';
import { filterPath, select } from './streams.js';

// What a browser decodes with no help. Deliberately short: `hevc` and `av1` play in some clients and not
// in others, and a format that plays in half the browsers is the `transcode` case, not the `direct` one.
const BROWSER_CONTAINERS = new Set(['mp4', 'm4v', 'mov']);
const BROWSER_VIDEO = new Set(['h264']);
const BROWSER_AUDIO = new Set(['aac', 'mp3']);

const low = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/**
 * What the ladder should do with a file -> 'direct' | 'remux' | 'transcode'.
 *
 * `remux` is the middle case the whole ladder exists for: the streams are ones a browser plays and only
 * the container is wrong, so the bytes are copied into fragmented MP4 with no re-encode. A file with no
 * audio track at all is still decodable, so a missing `acodec` is not a reason to transcode; a missing
 * `vcodec` is, because nothing can play what it cannot name.
 */
export function verdict({ container, vcodec, acodec } = {}) {
  const v = low(vcodec), a = low(acodec), c = low(container);
  if (!BROWSER_VIDEO.has(v)) return 'transcode';
  if (a && !BROWSER_AUDIO.has(a)) return 'transcode';
  return BROWSER_CONTAINERS.has(c) ? 'direct' : 'remux';
}

/**
 * A `Range` header against a file's size -> { start, end }, or null for a range that cannot be served.
 *
 * `end` is inclusive, as HTTP and `fs.createReadStream` both mean it. A suffix range longer than the file
 * is the whole file rather than an error (RFC 9110 lets a server clamp), and a multi-range request is null
 * rather than a `multipart/byteranges` answer: one file, one range, and a client that wants two asks twice.
 */
export function parseRange(header, size) {
  const total = Number(size);
  if (!Number.isFinite(total) || total <= 0) return null; // an empty file has no bytes to name
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(String(header ?? ''));
  if (!m) return null; // another unit, or two ranges, or nothing
  const [, from, to] = m;
  if (!from && !to) return null; // "bytes=-" names no bytes

  if (!from) { // a suffix: the last N bytes, clamped to the file
    const n = Number(to);
    if (!Number.isFinite(n) || n <= 0) return null; // "bytes=-0" is nothing, not the whole file
    return { start: Math.max(0, total - n), end: total - 1 };
  }

  const start = Number(from);
  if (!Number.isFinite(start) || start >= total) return null; // past the end: 416, not a short read
  const end = to ? Math.min(Number(to), total - 1) : total - 1;
  if (!Number.isFinite(end) || end < start) return null; // "10-5" is not a range
  return { start, end };
}

// Enough for a browser to play a file inline: a `video/mp4` served as octet-stream is a download, which is
// the one thing this route must not be. Anything unlisted is octet-stream rather than a guess.
const TYPES = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', ts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  wav: 'audio/wav', m4b: 'audio/mp4', aac: 'audio/aac',
};

/** Inside `root`, by `safePath`'s rule: the folder itself, or something under it and not merely beside it. */
const inside = (root, real) => {
  const r = path.resolve(root);
  return real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
};

/**
 * The file behind an item id -> { real, size, mtime, container, type }, or null when there is nothing
 * servable there.
 *
 * Null covers every way that happens and the route answers all of them as 404: no such item, an item whose
 * path is a `yt:`/`ms://` address or otherwise outside its library, a library whose root is gone, and a
 * file deleted since the scan. A caller behind the password does not get to tell those apart.
 *
 * `mtime` is part of the probe's cache key, so a file replaced under its name is measured again; the
 * container is the extension rather than ffprobe's `format_name`, because `format_name` for an MP4 is
 * `mov,mp4,m4a,3gp,3g2,mj2` and the ladder would call that a `remux` of a file the browser plays.
 */
/**
 * The file a path names, when it may be served: `{real, st}` inside the library root and still on disk, else
 * null. One rule with two callers - `fileFor` below answers a play with it, and the catalogue asks it of a
 * row before any client asks for one (#198) - because a second copy of this would be a second answer.
 */
export function fileAt(file, root) {
  if (!file || !root) return null;
  const real = path.resolve(file);
  if (!inside(root, real)) return null; // a stream address, or a path outside the shelf
  const st = fs.statSync(real, { throwIfNoEntry: false });
  return st?.isFile() ? { real, st } : null;
}

/**
 * The file behind an item id -> { real, size, mtime, container, type }, or null when there is nothing
 * servable there.
 *
 * Null covers every way that happens and the route answers all of them as 404: no such item, an item whose
 * path is a `yt:`/`ms://` address or otherwise outside its library, a library whose root is gone, and a
 * file deleted since the scan. A caller behind the password does not get to tell those apart.
 *
 * `mtime` is part of the probe's cache key, so a file replaced under its name is measured again; the
 * container is the extension rather than ffprobe's `format_name`, because `format_name` for an MP4 is
 * `mov,mp4,m4a,3gp,3g2,mj2` and the ladder would call that a `remux` of a file the browser plays.
 */
function fileFor(db, id) {
  const n = Number(id);
  if (!Number.isInteger(n)) return null;
  const row = db.prepare(`SELECT i.path, l.path AS root FROM items i
    JOIN libraries l ON l.id=i.library_id WHERE i.id=?`).get(n);
  const at = fileAt(row?.path, row?.root);
  if (!at) return null;
  const container = path.extname(at.real).slice(1).toLowerCase();
  return { real: at.real, size: at.st.size, mtime: at.st.mtimeMs, container, type: TYPES[container] || 'application/octet-stream' };
}

/**
 * What a saved film is called: the name the library holds it under, spelled twice.
 *
 * `filename` is the plain-ASCII fallback RFC 6266 asks for, and `filename*` carries the real name so a
 * title in any language survives the round trip. A quote, a backslash or a newline would end the header
 * early in the first spelling, and an apostrophe would end the `filename*` value, so all four are escaped
 * rather than dropped.
 */
function attachment(name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const utf8 = encodeURIComponent(name).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

// ---------------------------------------------------------------- the pipe (B in D1's ladder)
//
// The probe is cached on `path|mtime|size` (D3): a play asks what a file is, and the answer changes only when
// the file does. Bounded, because a library watched for a year must not grow a map without end.
const PROBE_CACHE = 200;
const probed = new Map();

/** What ffprobe said about a file, once. `pr` is injected so a test needs no ffmpeg and no media file. */
export async function probeItem(item, pr = probe) {
  const key = `${item.real}|${item.mtime}|${item.size}`;
  if (probed.has(key)) return probed.get(key);
  const info = await pr(item.real);
  probed.set(key, info);
  while (probed.size > PROBE_CACHE) probed.delete(probed.keys().next().value);
  return info;
}

/** A resume position in seconds -> 0, or a point inside the file. A junk `pos` is the start, not an error. */
export function clampPos(pos, duration) {
  const p = Number(pos);
  if (!Number.isFinite(p) || p <= 0) return 0;
  const d = Number(duration);
  return Number.isFinite(d) && d > 0 ? Math.min(p, d) : p;
}

/**
 * The ffmpeg arguments for one forward-only fragmented-MP4 pipe -> an argv array after the binary.
 *
 * `-ss` comes before `-i` (D5): fast and keyframe-accurate on a copy, frame-accurate when transcoding, which
 * is why a resumed copy can come back a few seconds early. `remux` copies both streams and only rewraps them;
 * anything else re-encodes at the ladder's height (`hw.videoCodec`, so the GPU is used when one was proven)
 * with `streams.select`'s audio track, and burns in the subtitles that module chose - a pipe has no subtitle
 * menu, exactly as a live stream has none.
 */
export function pipeArgs({ real, pos = 0, mode, info, audio = 0, subs = null }) {
  const maps = ['-map', '0:v:0', ...(info?.hasAudio ? ['-map', `0:a:${audio}`] : []), '-sn'];
  const args = ['-nostdin', '-v', 'error', ...globalArgs()];
  if (pos > 0) args.push('-ss', pos.toFixed(3));
  args.push('-i', real, ...maps);
  if (mode === 'remux') return [...args, '-c', 'copy', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'];
  const fonts = cfg.fontFile ? `:fontsdir=${filterPath(path.dirname(cfg.fontFile))}` : '';
  const vf = `${subs ? `subtitles=filename=${filterPath(subs)}${fonts},` : ''}scale=-2:${heightFor()},format=yuv420p${videoTail()}`;
  return [...args, '-vf', vf, ...videoCodec(4), '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
    '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'];
}

// One registry for the process, because `stopAll()` and `/api/status` both speak for the whole box rather
// than for one Fastify instance; a test closes its sessions with `stopVod()` in `finally`.
const sessions = new Map();
let nextSession = 1;

/**
 * Start one pipe for one file -> { id, child, mode, pos, kill } or { refused, direct? }.
 *
 * The refusal is a value, not an exception: running out of sessions is an ordinary answer with a reason in
 * it, and the route turns it into a status code. `spawn`/`probe`/`onEnd` are injected so a test drives the
 * whole ladder on a fake child, and `onEnd` is the route's way to close a response whose encoder stopped.
 */
export async function start({ db, item, pos = 0, spawn: sp = spawn, probe: pr = probe, onEnd } = {}) {
  if (!item?.real) return { refused: 'no such file' };
  const info = await probeItem(item, pr);
  const mode = verdict({ container: item.container, vcodec: info?.vcodec, acodec: info?.acodec });
  // The ladder's first half is the cheaper answer, so say so rather than spend an encoder on it.
  if (mode === 'direct') return { direct: true, refused: 'this file plays directly: fetch /vod/:id/file instead' };
  const settings = getSettings(db);
  const cap = Number(settings.vodSessions) || 2;
  if (sessions.size >= cap) {
    return { refused: `at most ${cap} on-demand stream${cap === 1 ? '' : 's'} can play at once (the "simultaneous on-demand streams" setting): stop one and try again` };
  }
  const at = clampPos(pos, info?.duration);
  const choice = info ? select(item.real, info, settings) : { audio: 0, subs: null };
  const args = pipeArgs({ real: item.real, pos: at, mode, info, audio: choice.audio, subs: choice.subs });
  // stderr is dropped rather than piped: nobody reads it on a per-viewer encode, and an unread pipe fills.
  const child = sp(cfg.ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const id = nextSession++;
  const s = { id, file: item.real, mode, pos: at, startedAt: Date.now(), child };
  s.kill = () => { if (!sessions.delete(id)) return; try { child.kill('SIGKILL'); } catch { /* already gone */ } };
  sessions.set(id, s);
  let finished = false;
  const done = () => { if (finished) return; finished = true; s.kill(); if (onEnd) onEnd(); };
  child.on('error', done);
  child.on('exit', done);
  return { id, child, mode, pos: at, kill: s.kill };
}

/** Stop every on-demand pipe: `stopAll()` at a fatal error must not leave an encoder behind. */
export function stopVod() { for (const s of [...sessions.values()]) s.kill(); }

/** What `/api/status` counts beside `broadcasters`: the live pipes, and the cap they are counted against. */
export function vodSessions(db) {
  return {
    cap: Number(getSettings(db).vodSessions) || 2,
    sessions: [...sessions.values()].map((s) => ({ mode: s.mode, pos: Math.round(s.pos), ageSeconds: Math.round((Date.now() - s.startedAt) / 1000) })),
  };
}

/**
 * `GET /vod/:id/file` - the direct-play half of the ladder.
 *
 * This is A in D1's "A+B": the browser fetches the file itself and seeks with `Range`, so there is no
 * encoder and no session to count. B is `GET /vod/:id/stream`, below. `/vod/` is in `PROTECTED`
 * (`src/auth.js:13`), so a password protects these bytes the moment it exists; a client that logs in with
 * `?key=` appends it to this URL itself, because unlike a playlist there is nothing here to rewrite.
 */
export function registerVod(app, db, { probe: pr = probe, spawn: sp = spawn } = {}) {
  app.get('/vod/:id/file', (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    // `?download=1` is a viewer keeping the film rather than watching it: the header names it, because the
    // page cannot know the name the library holds, and `attachment` is what makes a browser save a type it
    // would otherwise render (the library page's Download link, `public/ondemand.js`). A player's plain GET
    // is answered exactly as it was, which is what `content-type` and `accept-ranges` alone already say.
    if (req.query?.download) reply.header('content-disposition', attachment(path.basename(f.real)));
    const range = req.headers.range;
    if (!range) {
      return reply.header('accept-ranges', 'bytes').type(f.type)
        .header('content-length', String(f.size)).send(fs.createReadStream(f.real));
    }
    const r = parseRange(range, f.size);
    if (!r) {
      return reply.code(416).header('accept-ranges', 'bytes')
        .header('content-range', `bytes */${f.size}`).send({ error: 'range not satisfiable' });
    }
    return reply.code(206).header('accept-ranges', 'bytes').type(f.type)
      .header('content-range', `bytes ${r.start}-${r.end}/${f.size}`)
      .header('content-length', String(r.end - r.start + 1))
      .send(fs.createReadStream(f.real, { start: r.start, end: r.end }));
  });

  /**
   * `GET /vod/:id/verdict` - which rung of the ladder this file needs, without starting anything.
   *
   * A client has to choose between `/file` and `/stream` before it sets a `src`, and neither route can
   * tell it: `/file` serves an MKV happily (the browser then shows a black frame), and `/stream` answers
   * `409` only after an encoder was asked for. This is the read that decides, on the same cached probe
   * the pipe uses, so asking twice costs one ffprobe and no session and nothing is counted against the
   * cap. `container` is the extension, as in `fileFor`, so an MP4 is `direct` rather than a `remux`; it is
   * named in the answer as well because a client that plays the file itself has to tell its own player
   * what the file is before it opens it - a Roku sets `streamFormat` from that name and reads nothing else.
   */
  app.get('/vod/:id/verdict', async (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    const info = await probeItem(f, pr);
    return {
      id: Number(req.params.id),
      mode: verdict({ container: f.container, vcodec: info?.vcodec, acodec: info?.acodec }),
      container: f.container,
      duration: info?.duration ?? null,
    };
  });

  /**
   * `GET /vod/:id/stream?pos=` - one forward-only fragmented-MP4 pipe for one viewer (D4: a seek tears it
   * down and asks again at the new position). `pos` is seconds, clamped into the file.
   *
   * The `close` hook goes on before the probe, the way `/auto/v:num` (`src/iptvout.js:97-99`) does it: a
   * viewer who gives up while ffprobe is still reading must not leave a session behind. A `direct` verdict is
   * answered rather than encoded, and a full cap is a `503` that says how many are running.
   */
  app.get('/vod/:id/stream', async (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    let gone = false, kill = null;
    reply.raw.on('close', () => { gone = true; if (kill) kill(); });
    const s = await start({
      db, item: f, pos: req.query.pos, probe: pr, spawn: sp,
      onEnd: () => { if (!reply.raw.writableEnded) reply.raw.end(); },
    });
    if (s.refused) {
      const body = { error: s.refused, ...(s.direct ? { file: `/vod/${req.params.id}/file` } : {}) };
      return reply.code(s.direct ? 409 : 503).send(body);
    }
    kill = s.kill;
    if (gone) s.kill(); // the viewer left during the probe
    return reply.header('cache-control', 'no-store').type('video/mp4').send(s.child.stdout);
  });
}
