// The live edge across a run boundary, with an encoder that starts as slowly as the owner's does.
//
// Measured on the owner's server, read-only (2027-01-01): at the end of a run the newest segment stayed put
// for about 9 s while the next ffmpeg started - 2.0 s to start, 5.2 s to the first segment - against a 4 s
// target duration. The harness before this one read 4.2 s between runs because its ffmpeg booted fast on a
// short clip, so it never reproduced the live gap. The encoder here is the fake one (test/fake-encoder.mjs)
// given the measured start, and the channel is the real loop (test/edge-scenario.mjs): an ad break, then two
// programmes, so one ad-to-content and one title-to-title boundary are crossed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeEncoders } from './fake-encoder.mjs';
import { runScenario, cleanup } from './edge-scenario.mjs';

const SEG = 4;        // SEG_SECONDS in src/broadcaster.js
const TOLERANCE = 1;  // the viewer polls once a second

const boundaries = (r) => r.gaps.filter((g) => g.from.slice(0, g.from.indexOf('_')) !== g.to.slice(0, g.to.indexOf('_')));
const show = (r) => boundaries(r).map((g) => `${g.from}->${g.to}=${g.gap}s`).join(' ');

test('with the measured slow start, the edge stands still across each run boundary', async () => {
  const r = await runScenario({ enc: fakeEncoders({ bootMs: 2000, firstMs: 5200, closeLagMs: 1000 }) });
  try {
    const b = boundaries(r);
    console.log(`before: ${show(r)}; max gap ${r.maxGap}s, peak encoders ${r.enc.peak}`);
    assert.ok(b.length >= 2, `the scenario crossed ${b.length} boundaries, not the two it is meant to`);
    assert.ok(r.maxGap > SEG + TOLERANCE + 2, `the edge stood still for ${r.maxGap}s at most: the slow start is not reproduced`);
    assert.equal(r.enc.peak, 1, 'one encoder at a time is what the loop does today');
  } finally { cleanup(r); }
});
