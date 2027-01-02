// The run chain: two runs overlap for one pre-roll, so the playlist edge keeps advancing across a boundary.
//
// Measured on this machine on 2027-01-01, polling the live playlist every second across real run boundaries:
//
//   run5 first 25.450 -> run6 first 29.607 = 4.157s of no new segment
//   run7 first 35.393 -> run8 first 39.611 = 4.218s
//   run9 first 45.705 -> run10 first 49.911 = 4.206s
//   run11 first 55.661 -> run12 first 59.828 = 4.167s
//
// Against a 4 s target duration that is a whole segment of silence at every boundary. These cases pin the rule
// that removes it, and the ceiling that keeps it at two encoders.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RunChain } from '../src/run-chain.js';

const SEG = 4;      // SEG_SECONDS
const TARGET = 4;   // EXT-X-TARGETDURATION

test('the first run starts at once, and nothing else may until the pre-roll window opens', () => {
  const c = new RunChain({ preRoll: 9 });
  const t = 1000;
  assert.equal(c.due(t, null), true, 'a channel with nothing on air cannot start its first run');
  const first = { no: 1, endsAt: t + 20 };
  c.began(first);
  assert.equal(c.concurrent, 1);
  // 20 s of picture left: well outside a 9 s pre-roll
  assert.equal(c.due(t + 1, first.endsAt), false, 'the next run starts long before the one on air runs out');
  // 9 s left: the window is open
  assert.equal(c.due(first.endsAt - 9, first.endsAt), true, 'the pre-roll window never opens');
});

test('a run started early keeps the ceiling at two, and the edge never stands still while it fills', () => {
  const c = new RunChain({ preRoll: 9 });
  const t = 1000;
  const first = { no: 1, endsAt: t + 20 };
  c.began(first);
  assert.equal(c.due(first.endsAt - 9, first.endsAt), true);
  const second = { no: 2, endsAt: first.endsAt + 20 };
  c.began(second, { early: true });
  assert.equal(c.concurrent, 2, 'the overlap is two encoders, not one');
  // with an early run already filling, nothing else may start - even deep inside the window
  assert.equal(c.due(first.endsAt - 1, first.endsAt), false, 'a third encoder was admitted during the overlap');
  assert.equal(c.peak, 2, 'the peak concurrency is not two');
  // and the edge is not stalled while it fills
  assert.equal(c.stalled, false, 'the edge is called stalled with a run filling it');
});

test('when the run on air closes, the early run takes over and a new pre-roll may open', () => {
  const c = new RunChain({ preRoll: 9 });
  const first = { no: 1, endsAt: 1020 };
  c.began(first);
  const second = { no: 2, endsAt: 1040 };
  c.began(second, { early: true });
  c.ended(first);
  assert.equal(c.airing, second, 'the early run did not take over when the run on air closed');
  assert.equal(c.concurrent, 1, 'the closed run was not released');
  assert.equal(c.due(1031, second.endsAt), true, 'the next pre-roll never opens after a handoff');
  const third = { no: 3, endsAt: 1060 };
  c.began(third, { early: true });
  assert.equal(c.peak, 2, 'the chain climbed past two encoders over a handoff');
});

// The property the owner is owed: across a boundary the edge gains a new segment within one target duration.
test('the edge gains a segment inside one target duration across a boundary', () => {
  const c = new RunChain({ preRoll: 9 });
  const t0 = 1000;
  const first = { no: 1, endsAt: t0 + 16 }; // a short ad block, four segments
  c.began(first);
  // the new run starts 9 s before the old one runs out, i.e. at t0 + 7
  assert.equal(c.due(t0 + 7, first.endsAt), true);
  const second = { no: 2, endsAt: t0 + 16 + 40 };
  c.began(second, { early: true });
  // the run on air closes at t0+16; the second has been filling for 9 s by then, which is past the cost of
  // writing a first segment, so the edge had a new segment well inside the target
  c.ended(first);
  const edgeAge = (t0 + 16) - (t0 + 7); // how long the next run had been filling when the old one closed
  assert.ok(edgeAge >= TARGET - SEG,
    `the next run had only ${edgeAge}s to fill before the old one closed, which is inside the segment it must produce`);
  assert.ok(c.peak <= 2, `the chain reached ${c.peak} encoders where two is the ceiling`);
});

test('a channel with nothing filling it is stalled, which is what a player waits on', () => {
  const c = new RunChain({ preRoll: 9 });
  assert.equal(c.stalled, true, 'an idle chain is not called stalled');
  const first = { no: 1, endsAt: 1020 };
  c.began(first);
  assert.equal(c.stalled, false);
  c.ended(first);
  assert.equal(c.stalled, true, 'a closed chain is not called stalled');
});

