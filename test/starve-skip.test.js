// The live edge under a starved encoder: the buffer a polling player holds, the priority every encoder is
// given, and the lag the server names when its own child cannot keep up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runStarve, starveEncoder, cleanupStarve } from './starve-scenario.mjs';

// What a player holds: the live window the channel advertises, which is what the owner's own player was
// buffering against when the stream skipped.
const BUFFER = 24;

test('a 17 s stall mid-run never empties the buffer a polling player holds', async () => {
  const r = await runStarve({ seconds: 200, bufferSec: BUFFER, enc: starveEncoder({ stallAt: 2, stallMs: 17000 }) });
  try {
    assert.equal(r.enc.peak <= 2, true, `peak encoders ${r.enc.peak}`);
    assert.ok(r.minBuffer > 0, `the buffer emptied at poll ${r.polls.find((p, i) => BUFFER - i + p.behind <= 0)?.t}`);
  } finally { cleanupStarve(r); }
});

test('the largest gap between two listed segments stays under the buffer', async () => {
  const r = await runStarve({ seconds: 200, bufferSec: BUFFER, enc: starveEncoder({ stallAt: 2, stallMs: 17000 }) });
  try {
    assert.ok(r.maxGap < BUFFER, `max gap ${r.maxGap}s against a ${BUFFER}s buffer`);
  } finally { cleanupStarve(r); }
});
