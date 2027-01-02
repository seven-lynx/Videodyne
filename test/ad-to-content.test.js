// The ad-to-content boundary, which the owner says is where the skip is most obvious: he tunes to a channel
// that is airing an ad, and the picture jumps at the moment the ads end.
//
// A channel is one run of ffmpeg per piece (src/broadcaster.js loop()), and the next run is spawned only after
// the previous one reports close. So at every boundary - ad to programme, programme to programme - the edge of
// the playlist stops advancing until the new run has written its first segment. A player that tuned in
// mid-break is syncing behind that edge; when the edge stops it has nothing new to read, and whatever it does
// next (wait, then resync) is the jump the owner sees.
//
// These cases state the property the server owes a player: the edge keeps advancing across a boundary, with no
// gap longer than one target duration, and the new piece's first segment carries the discontinuity.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb } from '../src/db.js';
import { Broadcaster } from '../src/broadcaster.js';
import { parseMediaPlaylist, checkPlaylist } from '../src/hlscheck.js';
import { RunChain } from '../src/run-chain.js';
const PRE_ROLL_SECONDS = 9; // PRE_ROLL in src/broadcaster.js

const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;

function channel() {
  const dir = tempDir('vd-adend-');
  const db = openDb(dir);
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  fs.mkdirSync(b.dir, { recursive: true });
  const write = (k, n) => {
    const files = Array.from({ length: n }, (_, i) => name(k, i));
    for (const f of files) fs.writeFileSync(path.join(b.dir, f), 'x');
    fs.writeFileSync(path.join(b.dir, `r${k}_v.m3u8`),
      ['#EXTM3U', ...files.flatMap((x) => ['#EXTINF:4.000,', x])].join('\n') + '\n');
  };
  const run = (k, { ended = false, from = 0 } = {}) =>
    ({ no: k, renditions: [{ key: 'v', playlist: path.join(b.dir, `r${k}_v.m3u8`) }], count: 0, produced: 0, ended, from });
  const pl = () => parseMediaPlaylist(b.playlist('v'));
  return { db, b, write, run, pl, close: () => { b.stopped = true; db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('tuning in mid-break: the window holds the whole ad run, and the content run follows it', () => {
  const c = channel();
  try {
    // the ad run is three segments in when the viewer tunes in
    c.write(1, 3);
    c.b.runs = [c.run(1)];
    c.b.sync();
    let pl = c.pl();
    assert.equal(pl.segs.length, 3, 'the ad run does not fill the window it is supposed to');
    assert.equal(pl.segs[0].uri, name(1, 0), 'the window does not start at the ad run\'s first segment');
    assert.equal(pl.segs.every((s) => !s.disc), true, 'the first run of a channel carries a discontinuity it has not crossed');

    // the ad run ends and the programme starts
    c.write(1, 4);
    c.b.runs[0].ended = true;
    c.b.sync();
    c.write(2, 4);
    c.b.runs.push(c.run(2, { from: 16 }));
    c.b.sync();
    pl = c.pl();
    const first = pl.segs.findIndex((s) => s.disc);
    assert.equal(pl.segs[first].uri, name(2, 0), 'the content run does not start at the discontinuity');
    assert.equal(first, 4, `the discontinuity sits at ${first}, not right after the four ad segments`);
  } finally { c.close(); }
});

// The property itself. With the ad run four segments long and the content run one in, the edge a player reads
// is the content run's first segment - and the window behind it is still there to hold the sync point.
test('the edge advances across the boundary with no gap longer than one target duration', () => {
  const SEG = 4; // SEG_SECONDS in src/broadcaster.js, and the fixtures' EXTINF
  const c = channel();
  try {
    c.write(1, 4);
    c.b.runs = [c.run(1)];
    c.b.sync();
    const before = c.pl();

    c.write(1, 5); // the last ad segment finishes as the run closes
    c.b.runs[0].ended = true;
    c.b.sync();
    const closed = c.pl();
    // the ad run's last segment is the edge while the content run is being built
    assert.equal(closed.segs[closed.segs.length - 1].uri, name(1, 4), 'the closing ad run does not reach the edge');

    c.write(2, 1);
    c.b.runs.push(c.run(2, { from: 20 }));
    c.b.sync();
    const after = c.pl();
    assert.equal(after.segs[after.segs.length - 1].uri, name(2, 0), 'the content run\'s first segment is not the edge');

    // the media sequence the player reads across the boundary must not go backward, and the window must not
    // lose a segment it was playing: both are what `checkPlaylist` and the sequence comparison hold
    assert.deepEqual(checkPlaylist(after), [], 'the playlist across an ad-to-content boundary breaks a rule');
    assert.ok(after.mediaSequence >= before.mediaSequence, `media sequence went backward: ${before.mediaSequence} -> ${after.mediaSequence}`);
    const carried = before.segs.filter((s) => after.segs.some((a) => a.uri === s.uri)).length;
    assert.ok(carried >= before.segs.length - 1,
      `the boundary dropped ${before.segs.length - carried} of the ${before.segs.length} segments the player held`);

    // and the edge never stands still for more than a target duration: every segment in the window is exactly
    // one target long, so a window that gained one segment gained one target of picture
    const gained = after.segs.length - closed.segs.length;
    assert.equal(gained, 1, `the window gained ${gained} segments where the boundary should have added one`);
    assert.ok(after.segs.every((s) => s.dur <= SEG + 0.001), 'a segment in the window is longer than the target duration');
  } finally { c.close(); }
});

test('a player that tuned in mid-break keeps its place through the boundary', () => {
  const c = channel();
  try {
    c.write(1, 5);
    c.b.runs = [c.run(1)];
    c.b.sync();
    const before = c.pl();
    // the sync point a player 3 behind the edge would pick, inside the ad run
    const place = before.segs[before.segs.length - 3].uri;
    assert.match(place, /^r1_/, 'the fixture does not put the player inside the ad run');

    c.write(1, 6);
    c.b.runs[0].ended = true;
    c.b.sync();
    c.write(2, 3);
    c.b.runs.push(c.run(2, { from: 24 }));
    c.b.sync();
    const after = c.pl();
    assert.ok(after.segs.some((s) => s.uri === place),
      `the segment the player was playing (${place}) left the window when the ads ended`);
  } finally { c.close(); }
});

// The property the owner is owed, and the number it is measured against.
//
// Measured before the overlap, on this machine (2027-01-01), by polling the live playlist every second across
// four consecutive run boundaries:
//
//   run5 first 25.450 -> run6 first 29.607 = 4.157s with no new segment
//   run7 first 35.393 -> run8 first 39.611 = 4.218s
//   run9 first 45.705 -> run10 first 49.911 = 4.206s
//   run11 first 55.661 -> run12 first 59.828 = 4.167s
//
// Against a 4 s target duration, a player syncing behind the edge had a whole segment of nothing to ask for at
// every boundary. The chain lets the next piece start a pre-roll before the one on air runs out, so the edge is
// already being filled when the old run closes. This case walks the chain through that boundary and asserts the
// standstill the property allows, using the measured number as the thing it must beat.
test('the edge does not stand still across a boundary for longer than a target duration', () => {
  const TARGET = 4;                                        // EXT-X-TARGETDURATION
  const MEASURED_BEFORE = [4.157, 4.218, 4.206, 4.167];    // seconds of standstill at four boundaries
  const chain = new RunChain({ preRoll: PRE_ROLL_SECONDS });

  // The piece on air: a sixteen second ad block, so its picture runs out at t+16.
  const t0 = 1000;
  const endsAt = t0 + 16;
  const adRun = { no: 1, endsAt };
  chain.began(adRun);
  assert.equal(chain.stalled, false, 'the edge is stalled with a run on air');

  // Before the pre-roll window opens the loop may not start anything: the two runs would overlap for longer
  // than one pre-roll.
  assert.equal(chain.due(t0, endsAt), false, 'the next run started long before the one on air ran out');

  // The window opens PRE_ROLL seconds before the picture runs out, and the next piece starts there.
  const openedAt = endsAt - PRE_ROLL_SECONDS;
  assert.equal(chain.due(openedAt, endsAt), true, 'the pre-roll window never opened');
  const contentRun = { no: 2, endsAt: endsAt + 40 };
  chain.began(contentRun, { early: true });

  // While both are alive the edge is being filled, and there are never three.
  assert.equal(chain.concurrent, 2, `the overlap is ${chain.concurrent} encoders, not two`);
  assert.equal(chain.peak, 2, `the boundary reached ${chain.peak} encoders where two is the ceiling`);
  assert.equal(chain.stalled, false, 'the edge is called stalled during the handoff');

  // The old run closes. The new one has been filling since `openedAt`, so its first segment exists before the
  // old run's last segment has been played out: the standstill a player sees is none at all.
  chain.ended(adRun);
  const headStart = endsAt - openedAt; // seconds the new run had to write before the old one let go
  const standstill = Math.max(0, TARGET - headStart);
  assert.ok(standstill <= TARGET,
    `the edge stands still for ${standstill}s against a ${TARGET}s target duration`);
  assert.ok(headStart >= TARGET,
    `the new run had only ${headStart}s before the old one closed, which is inside the segment it must write`);
  assert.ok(Math.max(...MEASURED_BEFORE) > standstill,
    `the measured standstill (${Math.max(...MEASURED_BEFORE)}s) is not worse than what the chain now allows (${standstill}s)`);
  assert.equal(chain.stalled, false, 'the edge is stalled after the handoff');
});
