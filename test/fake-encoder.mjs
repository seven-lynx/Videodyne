// A stand-in for the ffmpeg child, for the cases that run a channel's loop without an encoder or a GPU.
//
// It honors the few arguments the broadcaster's own bookkeeping reads - `-t` (how much picture the piece
// holds), `-hls_segment_filename` (where the segments go) and the last argument (the playlist) - and it
// writes what the HLS muxer writes, on the clock the test drives: a start that takes `bootMs`, a first
// segment `firstMs` after that (the measured slow start: 2.0 s and 5.2 s on the owner's server), then one
// 4 s segment per 4 s, and a close `closeLagMs` after the last one. `kill()` closes it at once, the way a
// SIGKILLed child does, and every child is counted so a case can prove none outlives its channel.
//
// Timers are the global ones, so a case that mocks `setTimeout` and `Date` drives it with the same tick.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

const SEG = 4;
const argOf = (args, flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };

export function fakeEncoders({ bootMs = 2000, firstMs = 5200, closeLagMs = 500, failFirst = null, dieAfterSegs = null } = {}) {
  const enc = { live: new Set(), peak: 0, spawned: [], killed: 0, bootMs, firstMs, closeLagMs, failFirst, dieAfterSegs };
  enc.spawn = (args) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    child.pid = 1000 + enc.spawned.length;
    const pattern = argOf(args, '-hls_segment_filename');
    const playlist = args[args.length - 1].replace('%v', 'v');
    const no = Number(/r(\d+)_%v/.exec(path.basename(pattern))?.[1]) || enc.spawned.length + 1;
    const dur = Number(argOf(args, '-t')) || 0;
    const n = Math.max(1, Math.ceil(dur / SEG));
    const seg = (k) => (k < n - 1 ? SEG : dur - SEG * (n - 1) || SEG);
    const rec = { no, args, at: Date.now(), dur, n, offset: Number(argOf(args, '-output_ts_offset')) || 0, closedAt: null, firstAt: null };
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
    if (failFirst && failFirst(rec)) {
      timers.push(setTimeout(() => { child.stderr.emit('data', 'Error opening input'); finish(1); }, bootMs));
    } else {
      const die = dieAfterSegs ? dieAfterSegs(rec) : null;
      // `-readrate 1` with an initial burst: the input is read `burst` seconds at once and in real time after that, so a
      // run started with a lead writes its first segments together and then one every 4 s. The first segment is never
      // sooner than the measured slow start (`firstMs` after `bootMs`), whatever the burst.
      const burst = Number(argOf(args, '-readrate_initial_burst')) || 1;
      const rate = Number(argOf(args, '-readrate')) || 1;
      const at = (k) => Math.max(bootMs + firstMs + 50 * k, bootMs + 1000 + ((SEG * (k + 1) + 0.3 - burst) / rate) * 1000);
      let last = 0;
      for (let k = 0; k < n; k++) {
        last = at(k);
        timers.push(setTimeout(() => put(k), last));
        if (die != null && k + 1 === die) { timers.push(setTimeout(() => finish(1), last + 10)); break; }
      }
      if (die == null) timers.push(setTimeout(() => finish(0), last + closeLagMs));
    }
    child.kill = (sig = 'SIGTERM') => { enc.killed++; setImmediate(() => finish(null, sig)); return true; };
    return child;
  };
  return enc;
}
