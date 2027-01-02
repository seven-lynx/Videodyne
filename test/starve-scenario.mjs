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
import { Broadcaster, rateArg, STALL_SLACK } from '../src/broadcaster.js';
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

  // Programme pieces of a minute: short enough that a run hands the next one over inside the run of a case
  // (`preRollFor`), and the schedule is five hours deep so that no case reaches its end.
export function starveDb({ programmes = null, now = Date.now() / 1000, pauseMinutes = 0, ads = [] } = {}) {
  const runtime = 60, count = 300;
  programmes = programmes || Array.from({ length: count }, () => runtime);
  const dir = tempDir('vd-starve-');
  const db = openDb(dir);
  // the pause/rewind setting raises the advertised window; a stall is judged against the ordinary channel,
  // which is the window the owner's player was buffering against
  const set = db.prepare("INSERT INTO settings (key,value) VALUES ('pauseBufferMinutes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  set.run(String(pauseMinutes));
  db.prepare("INSERT INTO libraries (id,name,path,type,last_scan) VALUES (1,'starve','ms://1','plex',0)").run();
  programmes.forEach((runtime, i) => db.prepare("INSERT INTO items (id,library_id,kind,path,title,runtime,genres,probed) VALUES (?,1,'episode',?,?,?,'[]',1)")
    .run(i + 1, `ms://1/prog${i + 1}`, `Programme ${i + 1}`, runtime));
  db.prepare("INSERT INTO channels (id,key,kind,auto_name,number,enabled) VALUES (1,'starve','classic','Starve',1,1)").run();
  // the channel's own list of what it airs, and its count: the schedule is only ever extended for a channel
  // that has both, and a case that outlives its blocks needs the loop to plan the next ones (`extendChannel`)
  programmes.forEach((_, i) => db.prepare('INSERT INTO channel_items (channel_id,item_id) VALUES (1,?)').run(i + 1));
  db.prepare('UPDATE channels SET item_count=? WHERE id=1').run(programmes.length);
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
export async function runStarve({ seconds = 200, enc = starveEncoder(), bufferSec = null, pauseMinutes = 0, windowSegs = null, each, setup } = {}) {
  const t0 = Date.UTC(2027, 0, 2, 12, 0, 0);
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: t0 });
  const { db, dir } = starveDb({ now: t0 / 1000, pauseMinutes });
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  // the advertised window is what the player buffers against, and it is the thing under test here, so a case
  // states its own rather than inheriting the install's pause/rewind setting
  if (Number.isInteger(windowSegs)) b.windowSegs = windowSegs;
  fs.mkdirSync(b.dir, { recursive: true });
  b.spawnEncoder = enc.spawn;
  b.coldCoverMs = 5000;
  b.playable = async (stored) => `http://starve.invalid/${String(stored).replace(/\W+/g, '_')}`;
  b.runContent = (file, offset, dur, hasAudio, burst) => b.runFfmpeg(['-t', dur.toFixed(3), '-readrate', rateArg(b), '-readrate_initial_burst', burst.toFixed(1)]);
  b.runTuning = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  b.runSlate = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  // The generated pieces (the ident before every programme, the test card) go through the same run and the
  // same fake encoder: a case is about the edge of the playlist, and a piece whose encoder never runs would
  // leave a hole the schedule then fills with cards for the rest of the run.
  b.runIdent = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  b.runSignoff = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  setup?.(b, enc);
  // What a player holds: the media the channel advertises in its live window, which is what the owner's own
  // player was buffering against when the stream skipped.
  const buffer = bufferSec ?? b.windowSegs * SEG;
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
        // Where the window's media ends on the stream's own clock. The playlist lists a window, not the whole
        // stream, so the end is the newest listed segment's place in the stream: every segment up to it, by the
        // channel's own count. This only moves when the channel lists something new, which is the point - a
        // stalled encoder leaves it standing.
        // The media the channel has put on its stream, on the stream's own clock: the media sequence number the
        // window starts at plus the durations it lists. That is where a player's playlist ends, counted off the
        // channel's own sequence - which only ever grows - rather than off the pruned segment list.
        const listed = pl.segs.length;
        const end = pl.mediaSequence * SEG + sumDur(pl.segs);
        polls.push({ t, g, end, listed });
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
  // What a polling player holds at each poll, in seconds of media, and the number that decides a skip.
  //
  // What a player holds, polled the way a client polls.
  //
  // A live player keeps a small buffer: it tunes in near the edge, holds `bufferSec` of media, and plays at
  // real time, one second of media per second. At every poll it takes whatever the window has gained since the
  // last one and plays one second, so what is left is `bufferSec + gained - 1`. When that reaches zero the
  // picture stops, and the next segment it is handed jumps it forward - the skip. So the measurement is the
  // low-water mark of that number across the run, and the stall it outlasted is that mark, read backwards.
  const buffers = [];
  let held = buffer;
  let prevEnd = null;
  for (const p of polls) {
    const gained = prevEnd == null ? 0 : Math.max(0, p.end - prevEnd);
    held = prevEnd == null ? buffer : held + gained - 1;
    prevEnd = p.end;
    buffers.push({ t: p.t, left: held });
  }
  const empty = buffers.filter((x) => x.left <= 0);
  return {
    b, enc, db, dir, seen, gaps, polls,
    maxGap: gaps.reduce((m, g) => Math.max(m, g.gap), 0),
    buffer,
    // how far the edge of the window ran past the playhead at most: the same fact from the other side
    maxBehind: buffers.reduce((m, x) => Math.max(m, x.left), 0),
    minBuffer: buffers.reduce((m, x) => Math.min(m, x.left), Infinity),
    emptyBuffers: empty.length,
    peak: enc.peak,
  };
}

/** The media the channel has put on its stream: every segment it has listed so far, by its own duration. */
function sumDur(segs) {
  return segs.reduce((a, s) => a + (Number(s.dur) || 0), 0);
}

export const cleanupStarve = (r) => { try { r.db.close?.(); } catch { /* closed */ } fs.rmSync(r.dir, { recursive: true, force: true }); };
