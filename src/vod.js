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
//     folder the owner declared, and the test is `safePath`'s (`src/server.js:381`) one level down. That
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
import { choose, filterPath, normLang, select } from './streams.js';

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
 * with the chosen audio track (`audio`), and burns in the subtitle file (`subs`) when there is one - a live
 * stream has no subtitle menu, while the on-demand client draws its own `<track>` and passes `subs=off`.
 */
export function pipeArgs({ real, pos = 0, mode, info, audio = 0, subs = null }) {
  // `subs` is the ASS file to burn in: a client that draws the subtitle itself passes `subs=off` to
  // `/vod/:id/stream`, and then `select()` is not asked to burn the default one.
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
export async function start({ db, item, pos = 0, spawn: sp = spawn, probe: pr = probe, onEnd, audio, subs } = {}) {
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
  // `subs=off` says the client is drawing the subtitle track itself (the tracks menu attaches a
  // `<track>`), so the default one is not burned into the picture; `audio` is the 0-based audio stream
  // the viewer picked, falling back to the language the settings choose when it names nothing usable.
  const noBurn = String(subs ?? '').toLowerCase() === 'off';
  const choice = info
    ? (noBurn ? { audio: choose(info, settings).audio, subs: null } : select(item.real, info, settings))
    : { audio: 0, subs: null };
  const asked = Number(audio);
  const audioIndex = Number.isInteger(asked) && asked >= 0 && (!info?.audio?.length || asked < info.audio.length)
    ? asked : choice.audio;
  const args = pipeArgs({ real: item.real, pos: at, mode, info, audio: audioIndex, subs: choice.subs });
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

// ---------------------------------------------------------------- subtitle and audio tracks (S4)
//
// A file's sidecars sit beside it (`Movie.en.srt`, `Movie.vtt`), and embedded streams are what the same
// ffprobe already sees. Both are offered as WebVTT so a browser can draw them in a `<track>`, and the
// pipe hands the selected audio track to ffmpeg while `subs=off` stops it burning the default one.

const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);

/** Sidecar subtitle files beside a video -> [{name, file, lang, codec, forced}], sorted by name. */
export function sidecarsFor(real) {
  try {
    const d = path.dirname(real), base = path.parse(real).name.toLowerCase();
    return fs.readdirSync(d)
      .filter((n) => /\.(srt|vtt)$/i.test(n) && n.toLowerCase().startsWith(base))
      .map((n) => {
        const mid = n.slice(base.length, n.length - path.extname(n).length).toLowerCase().split('.').filter(Boolean);
        return {
          name: n, file: path.join(d, n), codec: path.extname(n).slice(1).toLowerCase(),
          lang: mid.map(normLang).find(Boolean) || '', forced: mid.includes('forced'),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch { return []; }
}

/** A SubRip file as WebVTT: the cue stamps take dots and the header is the one a track requires. */
export function srtToVtt(text) {
  const body = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/^WEBVTT/.test(body)) return body;
  return `WEBVTT\n\n${body.replace(/(\d{2}:\d{2}:\d{2})[,.](\d{3})/g, '$1.$2')}`;
}

/** Shift every cue in a WebVTT file earlier by `seconds`: a pipe restarts its clock at the resume point. */
export function shiftVtt(vtt, seconds) {
  const off = Number(seconds) || 0;
  if (!off) return String(vtt ?? '');
  const fix = (m) => {
    const [, h, min, sec, ms] = m.match(/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/);
    let t = Number(h) * 3600 + Number(min) * 60 + Number(sec) + Number(ms) / 1000 - off;
    if (t < 0) t = 0;
    const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = Math.floor(t % 60);
    const msPart = Math.round((t - Math.floor(t)) * 1000);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(msPart).padStart(3, '0')}`;
  };
  return String(vtt ?? '').replace(/\d{2}:\d{2}:\d{2}\.\d{3}/g, fix);
}

/**
 * One file's audio and subtitle tracks, for the player's Subtitles/Audio menu -> {id, audio, subs, defaults}.
 *
 * `audio` is the probe's audio streams (0-based, the same index ffmpeg maps as `0:a:<n>`). `subs` puts the
 * sidecar files first (each served as WebVTT at `url`), then the embedded text streams the probe already
 * sees (converted to WebVTT on demand); a bitmap subtitle a browser could not draw is not offered.
 * `defaults` is what `streams.select` would have chosen on its own: the preferred audio index, and the index
 * into `subs` of the default subtitle (null when the settings would burn none).
 */
export async function tracksFor(db, id, f, pr = probe) {
  const n = Number(id);
  const info = await probeItem(f, pr);
  const audio = (info?.audio || []).map((a, i) => ({
    index: i, lang: a.lang || '', title: a.title || '', codec: a.codec || '', default: !!a.default, forced: !!a.forced,
  }));
  const sidecars = sidecarsFor(f.real);
  const embedded = (info?.subs || []).map((s, i) => ({
    index: i, source: 'embedded', lang: s.lang || '', title: s.title || '', codec: s.codec || '',
    forced: !!s.forced, default: !!s.default, url: `/vod/${n}/subtitles/embedded/${i}.vtt`,
  })).filter((s) => TEXT_SUBS.has(low(s.codec)));
  const subs = [
    ...sidecars.map((s, i) => ({
      index: i, source: 'sidecar', lang: s.lang, title: s.name, codec: s.codec, forced: s.forced,
      default: false, url: `/vod/${n}/subtitles/sidecar/${i}.vtt`,
    })),
    ...embedded,
  ];
  const settings = getSettings(db);
  const c = info ? choose(info, settings) : { audio: 0, sub: null, pref: 'eng', spoken: true };
  const mode = settings.subtitleMode || 'foreign';
  const want = mode !== 'off' && (c.sub != null || !c.spoken || mode === 'always');
  let sub = null;
  if (want) {
    const pref = c.pref || 'eng';
    let hit = sidecars.findIndex((s) => s.lang === pref && !s.forced);
    if (hit < 0) hit = sidecars.findIndex((s) => s.lang === pref);
    if (hit < 0) hit = sidecars.findIndex((s) => !s.lang);
    if (hit >= 0) sub = hit;
    else if (c.sub != null) {
      const at = subs.findIndex((s) => s.source === 'embedded' && s.index === c.sub);
      if (at >= 0) sub = at;
    }
  }
  return { id: n, audio, subs, defaults: { audio: c.audio ?? 0, sub } };
}

/** Extract one embedded subtitle stream as WebVTT through ffmpeg; `sp` is injected so a test needs none. */
function extractVtt(file, index, sp) {
  return new Promise((resolve) => {
    let out = '', done = false, timer = null;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(v);
    };
    let child;
    try {
      child = sp(cfg.ffmpeg, ['-nostdin', '-v', 'error', '-i', file, '-map', `0:s:${index}`, '-c:s', 'webvtt', '-f', 'webvtt', 'pipe:1'],
        { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch { finish(null); return; }
    timer = setTimeout(() => { try { child.kill?.(); } catch { /* gone */ } finish(null); }, 30000);
    child.stdout?.on('data', (d) => { out += d; });
    child.stderr?.on('data', () => {});
    child.on('error', () => finish(null));
    child.on('exit', (code) => finish(code === 0 && out ? out : null));
  });
}

/**
 * `GET /vod/:id/file` - the direct-play half of the ladder.
 *
 * This is A in D1's "A+B": the browser fetches the file itself and seeks with `Range`, so there is no
 * encoder and no session to count. B is `GET /vod/:id/stream`, below. `/vod/` is in `PROTECTED`
 * (`src/auth.js:14`), so a password protects these bytes the moment it exists; a client that logs in with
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
   * `GET /vod/:id/tracks` - the file's audio and subtitle tracks, for the player's Subtitles/Audio menu.
   * The same cached probe the verdict and the pipe use, so asking costs no second ffprobe.
   */
  app.get('/vod/:id/tracks', async (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    return tracksFor(db, req.params.id, f, pr);
  });

  /**
   * `GET /vod/:id/subtitles/:source/:index.vtt` - one subtitle track as WebVTT. `source` is `sidecar` (a
   * `.srt`/`.vtt` file beside the video, converted when it is SubRip) or `embedded` (a text stream out of
   * the file, extracted through ffmpeg). `?pos=` shifts the cues back to a pipe's zero-based clock.
   */
  app.get('/vod/:id/subtitles/:source/:index', async (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    const source = String(req.params.source || '');
    const index = Number(String(req.params.index || '').replace(/\.vtt$/i, ''));
    if (!Number.isInteger(index) || index < 0) return reply.code(404).send({ error: 'no such subtitle' });
    const shift = Number(req.query?.pos) || 0;
    if (source === 'sidecar') {
      const s = sidecarsFor(f.real)[index];
      if (!s) return reply.code(404).send({ error: 'no such subtitle' });
      let text;
      try { text = fs.readFileSync(s.file, 'utf8'); } catch { return reply.code(404).send({ error: 'no such subtitle' }); }
      return reply.header('content-type', 'text/vtt; charset=utf-8').send(shiftVtt(srtToVtt(text), shift));
    }
    if (source === 'embedded') {
      const info = await probeItem(f, pr);
      const sub = info?.subs?.[index];
      if (!sub || !TEXT_SUBS.has(low(sub.codec))) return reply.code(404).send({ error: 'no such subtitle' });
      const out = await extractVtt(f.real, index, sp);
      if (!out) return reply.code(502).send({ error: 'could not read that subtitle track' });
      return reply.header('content-type', 'text/vtt; charset=utf-8').send(shiftVtt(srtToVtt(out), shift));
    }
    return reply.code(404).send({ error: 'no such subtitle' });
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
      audio: req.query.audio, subs: req.query.subs,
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
