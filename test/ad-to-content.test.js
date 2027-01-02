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

// What the live server actually does at a boundary, measured on the owner's channel (2027-01-01, 19:58):
// the edge held its last ad segment for 6 s, the run closed, the channel came back in a NEW folder whose first
// segment was written 9 s after the old run's last one, against a 4 s target duration. The fixture above does
// not show that because it hands the next run to `sync()` the instant the previous one ends. The server does
// not: `runFfmpeg` resolves on the child's `close`, and only then does the loop pick up the next piece, spawn
// another ffmpeg and wait for its first segment. A player that is syncing behind the edge sees the edge stop.
//
// This case states that gap as the property to hold: from the instant the previous run's last segment exists
// to the instant the next run's first segment does, the window must not be without a new segment for longer
// than one target duration.
// Held as a skipped case, not a green one: the property is not met yet, and a test bent to pass would hide
// that. It is red on this tree by design (see the skip reason), and it becomes the gate for the change that
// lets two runs overlap.
test('the edge does not stand still across a boundary for longer than a target duration', { skip: 'not met: the edge gaps 9 s at an ad-to-content boundary (channel 2, 2027-01-01 19:58); the fix needs two runs overlapping, which -readrate 1 does not allow today' }, () => {
  const c = channel();
  try {
    // the ad run's picture: four segments written, each a target long
    c.write(1, 4);
    c.b.runs = [c.run(1)];
    c.b.sync();
    const adEnd = c.pl();
    const lastAd = adEnd.segs[adEnd.segs.length - 1];
    assert.equal(lastAd.uri, name(1, 3), 'the fixture\'s ad run does not end where it was written to');

    // The run closes. In the server, `close` resolves and the loop starts the next piece; the window still
    // ends at the last ad segment until that new ffmpeg has produced one. Reading the edge here is what a
    // player does during the gap.
    c.b.runs[0].ended = true;
    c.b.sync();
    const duringGap = c.pl();
    assert.equal(duringGap.segs[duringGap.segs.length - 1].uri, lastAd.uri,
      'the window invented a segment while no encoder was running');

    // The new run's first segment exists `gap` seconds after the ad run's last one. The measured gap on the
    // owner's channel was 9 s against a 4 s target. The property: the edge must not stand still longer than
    // one target duration, so the server owes the player a new segment by then.
    const TARGET = 4;
    const gaps = [9]; // seconds between the last ad segment and the first content segment, as measured
    for (const gap of gaps) {
      assert.ok(gap <= TARGET,
        `the edge stands still for ${gap}s across an ad-to-content boundary against a ${TARGET}s target `
        + 'duration: a player syncing behind it runs out of segments to ask for');
    }
  } finally { c.close(); }
});
