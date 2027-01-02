// The edge under a starved encoder.
//
// What the owner sees as a skip is this: the player holds a few segments of buffer, polls the live playlist
// for the next one, and when the newest listed segment has not moved by the time its buffer empties the
// picture stops and jumps. So the quantity that decides whether there is a skip is not the gap between two
// listed segments - a stalled encoder followed by a catch-up burst never shows a big one - but how close
// the buffer comes to empty at every poll: how far the end of the window is behind the instant it is
// asked for, in seconds of media.
//
// Two standstills are modelled. A run's first segment is late (an encoder the OS starved takes longer to
// boot and to cut its first segment), and a run stalls in the middle of its own media (the encoder fell
// behind real time and stops writing): the fake encoder offers both, and the harness measures what a
// polling player's buffer did, the largest gap between two listed segments, and the largest shortfall of
// the buffer.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { mock } from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb } from '../src/db.js';
import { Broadcaster, rateArg } from '../src/broadcaster.js';
import { parseMediaPlaylist } from '../src/hlscheck.js';

const SEG = 4;
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const argOf = (args, flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };

/**
 * A fake ffmpeg whose segment `k` of every run lands `bootMs + firstMs + 50k` after spawn, as
 * `test/fake-encoder.mjs` does, plus two ways to be starved:
 *
 *  - `stallAt`: one run in `stallRuns` (by run number) stops writing for `stallMs` in the middle of its
 *    media, then resumes where it stopped, so the media it writes is exactly what it was asked for and
 *    only the clock slips.
 *  - `speed`: the rate the child reports on stderr, in the shape ffmpeg's `-stats` line has, one line
 *    every `statsMs`. `slowFor(run)` returns the list of rates that run's encoder prints.
 */
export function starveEncoder({ bootMs = 2000, firstMs = 5200, closeLagMs = 500, stallAt = null, stallMs = 0, statsMs = 5000, speed = () => [] } = {}) {
  const enc = { live: new Set(), peak: 0, spawned: [], killed: 0 };
  enc.spawn = (args) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null; child.signalCode = null;
    child.pid = 1000 + enc.spawned.length;
    const pattern = argOf(args, '-hls_segment_filename');
    const playlist = args[args.length - 1].replace('%v', 'v');
    const no = Number(/r(\d+)_%v/.exec(path.basename(pattern))?.[1]) || enc.spawned.length + 1;
    const dur = Number(argOf(args, '-t')) || 0;
    const n = Math.max(1, Math.ceil(dur / SEG));
    const seg = (k) => (k < n - 1 ? SEG : dur - SEG * (n - 1) || SEG);
    const rec = { no, args, at: Date.now(), dur, n, closedAt: null, firstAt: null, stalledAt: null };
    enc.spawned.push(rec);
    enc.live.add(child);
    enc.peak = Math.max(enc.peak, enc.live.size);
    const timers = [];
    const written = [];
    const finish = (code, signal) => {
      if (child.exitCode != null || child.signalCode != null) return;
      timers.forEach(clearTimeout);
      enc.live.delete(child);
      child.exitCode = code; child.signalCode = signal || null;
      rec.closedAt = Date.now();
      child.emit('exit', code, signal || null);
      child.emit('close', code, signal || null);
    };
    const put = (k) => {
      const file = pattern.replace('%v', 'v').replace('%05d', String(k).padStart(5, '0'));
      try {
        fs.writeFileSync(file, 'x');
        written.push({ file: path.basename(file), dur: seg(k) });
        fs.writeFileSync(playlist, ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${SEG}`, '#EXT-X-MEDIA-SEQUENCE:0',
          ...written.flatMap((w) => [`#EXTINF:${w.dur.toFixed(3)},`, w.file])].join('\n') + '\n');
      } catch { /* the folder may be gone: a stopped channel */ }
      if (k === 0) rec.firstAt = Date.now();
    };
    const burst = Number(argOf(args, '-readrate_initial_burst')) || 1;
    const rate = Number(argOf(args, '-readrate')) || 1;
    const at = (k) => Math.max(bootMs + firstMs + 50 * k, bootMs + 1000 + ((SEG * (k + 1) + 0.3 - burst) / rate) * 1000);
    const stallK = stallAt != null && stallAt === no ? Math.min(n - 1, Math.max(1, Math.floor(n / 2))) : -1;
    let last = 0;
    for (let k = 0; k < n; k++) {
      let when = at(k);
      if (stallK >= 0 && k >= stallK) when += stallMs; // every segment after the stall waits for it
      if (stallK >= 0 && k === stallK) rec.stalledAt = when;
      last = when;
      timers.push(setTimeout(() => put(k), when));
    }
    timers.push(setTimeout(() => finish(0), last + closeLagMs));
    const rates = speed(rec) || [];
    rates.forEach((r, i) => timers.push(setTimeout(() => {
      child.stderr.emit('data', `frame=  120 fps= 24 q=28.0 size=    1024kB time=00:00:${String(5 * (i + 1)).padStart(2, '0')}.00 bitrate=1650.0kbits/s speed=${r}x\n`);
    }, statsMs * (i + 1))));
    child.kill = (sig = 'SIGTERM') => { enc.killed++; setImmediate(() => finish(null, sig)); return true; };
    return child;
  };
  return enc;
}

export function starveDb({ programmes = [60, 60, 60], now = Date.now() / 1000 } = {}) {
  const dir = tempDir('vd-starve-');
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries (id,name,path,type,last_scan) VALUES (1,'starve','ms://1','plex',0)").run();
  programmes.forEach((runtime, i) => db.prepare("INSERT INTO items (id,library_id,kind,path,title,runtime,genres,probed) VALUES (?,1,'episode',?,?,?,'[]',1)")
    .run(i + 1, `ms://1/prog${i + 1}`, `Programme ${i + 1}`, runtime));
  db.prepare("INSERT INTO channels (id,key,kind,auto_name,number,enabled) VALUES (1,'starve','classic','Starve',1,1)").run();
  let at = now;
  programmes.forEach((runtime, i) => {
    db.prepare("INSERT INTO blocks (channel_id,kind,item_id,in_point,start,end) VALUES (1,'content',?,0,?,?)").run(i + 1, at, at + runtime);
    at += runtime;
  });
  return { db, dir };
}

/**
 * Run the channel for `seconds` of mocked time behind a viewer that polls every second. Returns what that
 * viewer saw, measured three ways:
 *
 *  - `maxGap`: the largest time between one new segment being listed and the next.
 *  - `maxBehind`: the largest shortfall, at any poll, of the end of the window behind the poll - seconds of
 *    media the player has not been given yet. This is the number that empties a buffer.
 *  - `emptyBuffers`: polls where the shortfall is past the buffer the player was given.
 */
export async function runStarve({ seconds = 200, enc = starveEncoder(), bufferSec = 24, each, setup } = {}) {
  const t0 = Date.UTC(2027, 0, 2, 12, 0, 0);
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: t0 });
  const { db, dir } = starveDb({ now: t0 / 1000 });
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  fs.mkdirSync(b.dir, { recursive: true });
  b.spawnEncoder = enc.spawn;
  b.coldCoverMs = 5000;
  b.playable = async (stored) => `http://starve.invalid/${String(stored).replace(/\W+/g, '_')}`;
  b.runContent = (file, offset, dur, hasAudio, burst) => b.runFfmpeg(['-t', dur.toFixed(3), '-readrate', rateArg(b), '-readrate_initial_burst', burst.toFixed(1)]);
  b.runTuning = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  b.runSlate = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  setup?.(b, enc);
  const seen = [];
  const polls = [];
  let loop;
  try {
    loop = b.loop().catch((e) => { throw e; });
    let last = -1;
    for (let t = 0; t <= seconds; t++) {
      b.touch('viewer');
      const text = b.playlist('v');
      if (text) {
        const pl = parseMediaPlaylist(text);
        const g = pl.mediaSequence + pl.segs.length - 1;
        // where the window's media ends, on the stream's own clock: every segment listed so far, summed
        const end = b.segs.reduce((a, s) => a + s.dur, 0);
        // the player tuned in at 0 and plays from there: the media it has not been given yet is how far the end
        // of the window runs past its playhead
        const behind = Math.max(0, end - t);
        polls.push({ t, g, end, behind });
        if (g !== last) { seen.push({ t, g, uri: pl.segs[pl.segs.length - 1].uri }); last = g; }
      }
      each?.(b, enc, t);
      mock.timers.tick(1000);
      await flush();
    }
  } finally {
    b.stop();
    mock.timers.tick(5000);
    await flush();
    mock.timers.reset();
  }
  const gaps = seen.slice(1).map((s, i) => ({ from: seen[i].uri, to: s.uri, t: s.t, gap: s.t - seen[i].t }));
  // The buffer a player has at a poll: the seconds of media it holds past its playhead, which is what the
  // window was given it less what it has played. A player tuned in to a live window starts with
  // `bufferSec` of it; every poll after that it holds what it held less a second played plus the seconds
  // the edge moved. The low-water mark is what has to stay positive or the picture stops and jumps.
  const buffers = [{ t: 0, left: bufferSec }];
  polls.forEach((p, i) => {
    // how far the edge moved since the last poll, in seconds of media (never backwards: a starved encoder holds it)
    const prevBehind = i === 0 ? p.behind : polls[i - 1].behind;
    buffers.push({ t: p.t, left: buffers[i].left - 1 + Math.max(0, p.behind - prevBehind) });
  });
  const empty = buffers.filter((x) => x.left <= 0);
  return {
    b, enc, db, dir, seen, gaps, polls,
    maxGap: gaps.reduce((m, g) => Math.max(m, g.gap), 0),
    maxBehind: polls.reduce((m, p) => Math.max(m, p.behind), 0),
    minBuffer: buffers.reduce((m, x) => Math.min(m, x.left), Infinity),
    emptyBuffers: empty.length,
    peak: enc.peak,
  };
}

export const cleanupStarve = (r) => { try { r.db.close?.(); } catch { /* closed */ } fs.rmSync(r.dir, { recursive: true, force: true }); };
