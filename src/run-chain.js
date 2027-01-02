/**
 * The run chain: which encoded piece is on air, and when the next one may start.
 *
 * A channel is a sequence of runs, one ffmpeg each, and for a long time the next one could only start after the
 * previous one had reported close. That is a measurable cost at every boundary: on this machine (2027-01-01) the
 * newest segment stopped changing for about 4.2 s across each one, which is a whole target duration during which
 * a player syncing behind the edge has nothing to ask for. It waits, and then it is pulled forward - the stall
 * the owner sees as a skip, at the moment the ads end and at the moment a title starts.
 *
 * So two runs overlap for one pre-roll: the next one is started `preRoll` seconds before the one on air runs out,
 * and while both are alive the playlist keeps advancing. Two encoders is the ceiling and it is only reached
 * inside that window - the chain never admits a third.
 *
 * The class is the decision half only, with no encoder, no clock of its own and no filesystem: `due()` answers
 * whether the next piece may start now, `began()` records that it did, and `closed()` records that one finished.
 * What it cannot answer alone is what to play - the loop decides that - so it never names a file.
 */
export class RunChain {
  /** `preRoll`: seconds before the end of the run on air that the next one starts. `maxConcurrent` never rises. */
  constructor({ preRoll = 9, maxConcurrent = 2 } = {}) {
    this.preRoll = Math.max(0, Number(preRoll) || 0);
    this.maxConcurrent = Math.max(1, Number(maxConcurrent) || 1);
    this.live = new Set(); // runs started and not yet closed
    this.airing = null;    // the run whose segments are the end of the playlist
    this.next = null;      // the run that has been started early and is filling, until `airing` closes
    this.started = 0; this.closed = 0; this.peak = 0;
  }

  /** How many encoders are alive right now, and the most that have ever been. */
  get concurrent() { return this.live.size; }

  /**
   * May the loop start the next piece now? `now` and `endsAt` are wall-clock seconds: `endsAt` is when the run
   * on air has no more picture (its start plus what it was planned to produce). True once the loop is inside the
   * pre-roll window, and false while a run is already filling or the ceiling is reached.
   */
  due(now, endsAt) {
    if (this.next) return false; // one pre-roll at a time: a second would be a third encoder
    if (this.live.size >= this.maxConcurrent) return false;
    if (!this.airing) return true; // nothing on air: the first run always starts
    const left = Number(endsAt) - Number(now);
    return Number.isFinite(left) && left <= this.preRoll;
  }

  /** A run has been started. `early` marks the one that began inside the previous run's pre-roll. */
  began(run, { early = false } = {}) {
    this.live.add(run);
    this.started++;
    if (this.live.size > this.peak) this.peak = this.live.size;
    if (early) this.next = run;
    else if (!this.airing) this.airing = run;
    if (!this.next) this.airing = this.airing || run;
    return this;
  }

  /**
   * A run has closed. When the one that closed was on air, the early run becomes the one on air. The caller is
   * never told to start anything here: the loop's own `due()` call on the next pass owns that.
   */
  ended(run) {
    this.live.delete(run);
    this.closed++;
    if (this.next === run) this.next = null;
    if (this.airing === run) {
      this.airing = this.next && this.live.has(this.next) ? this.next : null;
      this.next = null;
    }
    return this;
  }

  /** The edge stands still once no run is filling the window: a player asking now gets nothing new. */
  get stalled() { return !this.next && this.live.size === 0; }
}

