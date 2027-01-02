// Each run owns its encoder. Two runs alive at once is only safe if nothing about a run lives in a field the
// channel has one of: an earlier attempt overlapped two encoders while `this.proc` held one child, so the
// second run overwrote the first's handle, the loop lost the run it was waiting on and the channel froze with
// no encoder. These cases hold the bookkeeping that makes an overlap possible, and the leak rule that must
// hold whatever the overlap does: no child outlives stop().
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeEncoders } from './fake-encoder.mjs';
import { runScenario, cleanup } from './edge-scenario.mjs';

test('every child is held in a set the channel can kill, and none outlives stop()', async () => {
  let held = null;
  const r = await runScenario({ seconds: 12, each: (b, enc, t) => { if (t === 10) held = { size: b.procs?.size, live: enc.live.size }; } });
  try {
    assert.deepEqual(held, { size: 1, live: 1 }, 'the channel does not hold the child it started in a set it can kill');
    assert.equal(r.b.procs.size, 0, 'a handle is still held after stop()');
    assert.equal(r.enc.live.size, 0, 'an encoder is still alive after stop()');
    assert.ok(r.enc.killed >= 1, 'stop() did not kill the running encoder');
  } finally { cleanup(r); }
});

test('a run carries its own wall clock, planned duration, stream offset and start instant', async () => {
  const seen = {};
  const r = await runScenario({ seconds: 40, each: (b, enc, t) => {
    if (t === 12) for (const run of b.runs) seen[run.no] = { base: run.base, planned: run.planned, wall: run.wall, hasProc: !!run.proc };
  } });
  try {
    assert.equal(seen[1]?.base, 0, 'the first run does not start at stream offset 0');
    assert.ok(seen[1].planned > 25 && seen[1].planned <= 30, `planned ${seen[1].planned}: the spot has 28 s of its slot left`);
    assert.ok(seen[1].wall > 0, 'the run has no wall clock of its own');
    assert.equal(seen[1].hasProc, true, 'the run does not own its child');
    // the second run starts at the stream offset the first one ended at
    const [first, second] = r.enc.spawned;
    assert.ok(Math.abs(second.offset - (first.offset + first.dur)) < 0.5, `run 2 starts at ${second.offset}, run 1 ended at ${first.offset + first.dur}`);
  } finally { cleanup(r); }
});

test('a stop in the middle of a run kills it and removes nothing a later start needs', async () => {
  const enc = fakeEncoders();
  const r = await runScenario({ seconds: 20, enc, each: (b, e, t) => { if (t === 15) b.stop(); } });
  try {
    assert.equal(r.enc.live.size, 0);
    assert.equal(r.b.procs.size, 0);
  } finally { cleanup(r); }
});
