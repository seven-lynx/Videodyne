// The only place that spawns ffmpeg or ffprobe to *ask* a file a question: `run` spawns with a timeout and
// keeps the tail of stderr, `probe` reads its duration and streams, `firstPts` reads the clock a segment's
// first picture sits on, `detectCuts` turns `blackdetect` into
// the advert cuts stored against a recording, and `probePending` measures the files that never have been.
// `errLimit` caps what is kept, because a diagnostic needs only its tail while `detectCuts`' whole output
// is its result. `CUT_FLOOR` is the shortest thing that may be called an advert, and it is the same floor
// the scheduler fills a break with - which is why it lives here rather than in either caller.

import { spawn } from 'node:child_process';
import { cfg } from './config.js';

/**
 * `errLimit` caps how much stderr is kept. A diagnostic only needs its tail, but a scan's stderr *is* its
 * result (`detectCuts`), so the cap is an option rather than a constant.
 */
export function run(cmd, args, { timeout = 0, errLimit = 4000 } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '';
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const t = timeout ? setTimeout(() => p.kill('SIGKILL'), timeout) : null;
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err = (err + d).slice(-errLimit)));
    p.on('error', (e) => { if (t) clearTimeout(t); resolve({ code: -1, out, err: String(e) }); });
    p.on('close', (code) => { if (t) clearTimeout(t); resolve({ code, out, err }); });
  });
}

/**
 * The first video packet's presentation time of a segment, in seconds, or null when it cannot be read: the
 * clock the picture is on, which a cue file's `X-TIMESTAMP-MAP` has to name to be drawn at the right instant.
 */
export async function firstPts(file) {
  const r = await run(cfg.ffprobe, ['-v', 'error', '-show_entries', 'packet=pts_time', '-select_streams', 'v', '-read_intervals', '%+#1', '-of', 'csv=p=0', file], { timeout: 15000 });
  if (r.code !== 0) return null;
  const n = parseFloat(String(r.out).split('\n')[0].split(',')[0]);
  return Number.isFinite(n) ? n : null;
}

/** -> { duration, hasAudio, vcodec, acodec, audio, subs } or null when the file is unreadable */
export async function probe(file) {
  const r = await run(cfg.ffprobe, ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_type,codec_name,height,width,bit_rate:stream_tags=language,title:stream_disposition=default,forced', '-of', 'json', file], { timeout: 30000 });
  if (r.code !== 0) return null;
  try {
    const j = JSON.parse(r.out);
    const duration = parseFloat(j.format?.duration);
    const st = j.streams || [];
    const pick = (type, withCodec) => st.filter((s) => s.codec_type === type).map((s) => ({ lang: s.tags?.language || '', title: s.tags?.title || '', default: !!s.disposition?.default, forced: !!s.disposition?.forced, ...(withCodec ? { codec: s.codec_name } : {}) }));
    // The codecs, not only the tracks: the on-demand ladder decides between a browser playing the file and an
    // ffmpeg per viewer on them (`src/vod.js`), and a listing needs neither. `acodec` is the first audio stream,
    // because that is the one a browser plays with no help.
    const audio = pick('audio', true), video = st.find((s) => s.codec_type === 'video');
    const bitrate = Number(j.format?.bit_rate) || Number(video?.bit_rate) || 0;
    return { duration: Number.isFinite(duration) ? duration : 0, size: Number(j.format?.size) || 0, hasAudio: audio.length > 0, hasVideo: !!video,
      vcodec: video?.codec_name || '', acodec: audio[0]?.codec || '',
      height: Number(video?.height) || 0, bitrate, audio, subs: pick('subtitle', true) };
  } catch { return null; }
}

/** `blackdetect` with the thresholds a recorded break needs: a short span and a low pixel threshold, so a fade between two spots is a boundary. */
const BLACKDETECT = 'blackdetect=d=0.3:pix_th=0.10';
/** A piece under this is a fragment, not an advert — the same floor `scheduler.js` puts on a break (`FILL_FLOOR`). */
export const CUT_FLOOR = 3;

/**
 * The spots inside a recorded break, in seconds: `[{ start, len }]`, from `blackdetect`'s own lines. A black
 * span is a boundary, not an advert — the spot before it ends where the black begins and the next one starts
 * where it ends, so no spot carries a frame of the fade. A span at the head or the tail is the tape's own
 * leader and is trimmed rather than yielding a half-second spot, and a piece under `CUT_FLOOR` is dropped.
 * A file with no black span in it is one spot covering the whole file, which the caller reads as "no cuts".
 */
export function cutsFromBlack(text, duration) {
  const total = Number(duration) || 0;
  if (!(total > 0)) return [];
  const spans = [];
  const hay = String(text || '');
  const re = /black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)/g;
  let m;
  while ((m = re.exec(hay))) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) spans.push([start, end]);
  }
  const round = (n) => Math.round(n * 100) / 100;
  const out = [];
  let at = 0;
  const close = (end) => {
    const len = round(end - at);
    if (len >= CUT_FLOOR) out.push({ start: round(at), len });
    at = end;
  };
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    if (start <= at + 0.5) { at = Math.max(at, end); continue; } // the leader: trimmed, never a spot
    close(start); // the spot this black span closes ...
    if (end >= total - 0.5) { at = total; break; } // ... or the tail: the reel ends there
    at = end; // the next spot starts after the black
  }
  if (at < total) close(total);
  return out;
}

/**
 * `blackdetect` over one file, and the spots it finds. An unreadable file has no cuts rather than an error:
 * the import must not fail because a scan could not run, and a row with no cut list is a row that airs
 * exactly as it did before (`scheduler.js` `adSpots`). `runFn` is injected by `test/archive.test.js`.
 */
export async function detectCuts(file, { duration = 0, timeout = 30 * 60 * 1000, runFn = run } = {}) {
  const r = await runFn(cfg.ffmpeg, ['-hide_banner', '-nostdin', '-i', String(file), '-vf', BLACKDETECT, '-an', '-sn', '-f', 'null', '-'],
    { timeout, errLimit: 1_000_000 });
  return r.code === 0 ? cutsFromBlack(r.err, duration) : [];
}

/** Audio file -> { duration, tags:{title,artist,album,genre,date} } (tag keys lower-cased) */
export async function probeTags(file) {
  const r = await run(cfg.ffprobe, ['-v', 'error', '-show_entries', 'format=duration:format_tags', '-of', 'json', file], { timeout: 30000 });
  if (r.code !== 0) return null;
  try {
    const f = JSON.parse(r.out).format || {};
    const tags = {};
    for (const [k, v] of Object.entries(f.tags || {})) tags[k.toLowerCase()] = String(v);
    const duration = parseFloat(f.duration);
    return { duration: Number.isFinite(duration) ? duration : 0, tags };
  } catch { return null; }
}

// A failed probe is retried, not written off: an unmounted share or a file still being copied is the
// common case, and the old permanent `probed=2` never came back because nothing looked at it again.
// Seconds to wait since the previous attempt, indexed by the number of failures already recorded;
// past the last entry the file is given up and logged once.
const RETRY = [0, 3600, 21600, 86400];

/** Background fill-in of durations for items whose NFO had no durationinseconds. */
export async function probePending(db, onProgress, { now = Date.now, probe: probeFn = probe, log = console.error } = {}) {
  const at = Math.floor(now() / 1000); // seconds, the unit `probe_checked` is stored in
  const rows = db.prepare('SELECT id,path,probed,probe_attempts,probe_checked FROM items WHERE probed IN (0,2)').all()
    // never probed is always due; a failure waits its backoff, and a file already given up is not selected
    .filter((r) => r.probed === 0 || (r.probe_attempts < RETRY.length && (r.probe_checked == null || at - r.probe_checked >= RETRY[r.probe_attempts])));
  let i = 0, done = 0;
  const ok = db.prepare('UPDATE items SET runtime=?, probed=1, probe_attempts=0, probe_checked=? WHERE id=?');
  const bad = db.prepare('UPDATE items SET probed=2, probe_attempts=probe_attempts+1, probe_checked=? WHERE id=?');
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < rows.length) {
      const r = rows[i++];
      const p = await probeFn(r.path);
      if (p && p.duration > 0) ok.run(p.duration, at, r.id);
      else {
        // the runtime is left as it was: a duration from the NFO is a claim, and 0 would read as "measured, and empty"
        bad.run(at, r.id);
        if (r.probe_attempts + 1 >= RETRY.length) log(`probe: giving up on "${r.path}" after ${RETRY.length - 1} retries, ffprobe cannot read it`);
      }
      onProgress?.(++done, rows.length);
    }
  }));
}
