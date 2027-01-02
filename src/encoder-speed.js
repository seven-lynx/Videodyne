/**
 * How fast the encoder is running, from the one line it prints about it.
 *
 * ffmpeg with `-stats` writes a progress line every `-stats_period` seconds carrying `speed=1.02x`: the
 * rate it is producing media against the media's own clock. A live channel reads its input at real time, so
 * 1.00x is exactly keeping up and anything under it is the edge losing ground. On the owner's server a busy
 * CPU held speed near 0.80x for long enough that the newest segment did not move for 17.3 s, and the picture
 * the owner saw was a skip: nothing in the log said so, because every stderr line was kept only to describe a
 * failure and `-loglevel error` threw the stats away.
 *
 * So the server keeps the stats, reads the rate out of them, and names the fault the moment it is sustained:
 *
 *  - under `SLOW` for `SLOW_SAMPLES` lines in a row (15 s at a 5 s period): one line, once, and the channel
 *    says it on its status until it recovers.
 *  - under `BAD` for `BAD_SECONDS` seconds: `onSick` is called, which is the loop's cue to drop the run and
 *    re-anchor through the pre-roll path, because a child that far behind never catches up on its own.
 *
 * A recovery is a line too, so a channel that was slow has a record of when it stopped being slow. All of it
 * is optional: an encoder that prints no stats (a log level that hides them, a fork without them) reads as
 * unknown, never as healthy.
 */
export const SLOW = 0.95;       // below this the encoder is losing ground against real time
export const BAD = 0.8;         // below this, sustained, it will not recover within the run
export const SLOW_SAMPLES = 3;  // a line every 5 s: three in a row is 15 s of being behind
export const BAD_SECONDS = 15;  // the media the edge can lose before the run is re-anchored
export const STATS_PERIOD = 5;

/** The args that make an encoder report its rate: `-nostats` first, because a build may have it on by default. */
export const statsArgs = () => ['-nostats', '-stats_period', String(STATS_PERIOD), '-stats'];

/**
 * The speed one stderr line reports, or null for a line that carries none.
 * ffmpeg writes `speed=   1.01x` into a line that also has `frame=`, `fps=`, `time=` and `bitrate=`; a
 * build that has not written its first frame leaves the field as `speed=N/A`.
 */
export function speedOf(line) {
  const m = /(?:^|\s)speed=\s*([0-9]*\.?[0-9]+)x/.exec(String(line ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/**
 * What the channel says about its encoder now: the last rate, whether it is behind, for how long, and the
 * worst it has been since the last recovery. `null` fields mean nothing has been read yet.
 */
export function speedState(s) {
  return { speed: s.speed, behind: s.behind, behindSeconds: Math.round(s.behindFor / 1000), worst: s.worst };
}

/**
 * One channel's watcher. `onSlow` gets the sentence to log when the encoder is first found slow, `onFast`
 * when it recovers, and `onSick` is called once per run that stays under `BAD` for `BAD_SECONDS`.
 *
 * `now` and `every` are seams: a test drives the clock instead of waiting for it.
 */
export function createSpeedWatch({ onSlow = null, onFast = null, onSick = null, now = () => Date.now() } = {}) {
  let last = null;      // the last rate read, for the status line
  let behind = false;   // sustained under SLOW
  let short = 0;        // lines in a row under SLOW
  let lowSince = 0;     // when this run first read a rate under BAD
  let behindSince = 0;
  let worst = null;
  let sickCalled = false;

  const read = (rate) => {
    if (rate == null) return;
    last = rate;
    if (worst == null || rate < worst) worst = rate;
    if (rate < SLOW) {
      short++;
      if (!behind && short >= SLOW_SAMPLES) {
        behind = true; behindSince = now();
        onSlow?.(`encoder speed ${rate.toFixed(2)}x for ${SLOW_SAMPLES * STATS_PERIOD}s: the edge is losing ground`);
      }
    } else if (behind) {
      behind = false; short = 0; lowSince = 0;
      onFast?.(`encoder recovered to ${rate.toFixed(2)}x`);
    } else short = 0;
    if (rate < BAD) {
      if (!lowSince) lowSince = now();
      // a run that stays this far behind is dropped rather than ridden out: it holds the edge still
      if (!sickCalled && now() - lowSince >= BAD_SECONDS * 1000) { sickCalled = true; onSick?.(); }
    } else lowSince = 0;
  };

  return {
    /** Attach to one child's stderr and answer the record the run keeps. */
    sample(child) {
      const rec = { speed: null, last: null, lines: 0 };
      child?.stderr?.on?.('data', (d) => {
        for (const line of String(d).split(/\r?\n/)) {
          const rate = speedOf(line);
          if (rate == null) continue;
          rec.lines++;
          rec.last = rate;
          if (rec.speed == null) rec.speed = rate;
          read(rate);
        }
      });
      return rec;
    },
    /** A new run starts clean: the sick call is per run, the channel-wide verdict is not. */
    began() { lowSince = 0; sickCalled = false; },
    get speed() { return last; },
    get behind() { return behind; },
    get behindFor() { return behind ? now() - behindSince : 0; },
    get worst() { return worst; },
    state() { return speedState({ speed: last, behind, behindFor: behind ? now() - behindSince : 0, worst }); },
  };
}
