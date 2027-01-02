// The live window against a standstill: a player's buffer has to outlast the stall the owner measured.
//
// Measured in this harness on the tree before the change (2027-01-02): a channel advertising its six-segment
// window (24 s of media) left a polling player 10 s of buffer after a 17 s standstill, and 8 s after one that
// started 8 s into a run. The stall the owner reported was 17.3 s, so the margin had already run out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runStarve, starveEncoder, cleanupStarve } from './starve-scenario.mjs';
import { STALL_SLACK } from '../src/broadcaster.js';

// The standstill measured on the owner's server, and a longer one so the margin is not fitted to one number.
const STALL_SECONDS = 17.3;
const STALL_LONGER = 24;

test('a channel advertises enough window to outlast the measured standstill', () => {
  assert.ok(STALL_SLACK >= STALL_SECONDS, `slack ${STALL_SLACK}s against a ${STALL_SECONDS}s standstill`);
});

test('a 17 s standstill leaves the player its buffer, not a skip', async () => {
  const r = await runStarve({ seconds: 260, enc: starveEncoder({ stallAt: 2, stallMs: Math.round(STALL_SECONDS * 1000) }) });
  try {
    assert.equal(r.emptyBuffers, 0, `the buffer emptied at ${r.polls.find((p, i) => r.buffer + (p.end - (r.polls[i - 1]?.end ?? p.end)) - 1 <= 0)?.t}s`);
    assert.ok(r.minBuffer > 0, `low-water mark ${r.minBuffer.toFixed(1)}s`);
  } finally { cleanupStarve(r); }
});

// The owner's other symptom: the picture stops at the start of a title, before its first segment lands. That is
// a standstill at the front of a run, and the window has to cover it the same way.
test('a standstill at the start of a title leaves the player its buffer', async () => {
  const r = await runStarve({ seconds: 260, enc: starveEncoder({ firstMs: 5200 + Math.round(STALL_SECONDS * 1000) }) });
  try {
    assert.ok(r.minBuffer > 0, `low-water mark ${r.minBuffer.toFixed(1)}s`);
  } finally { cleanupStarve(r); }
});

test('a standstill longer than the one measured still leaves buffer', async () => {
  const r = await runStarve({ seconds: 260, enc: starveEncoder({ stallAt: 2, stallMs: STALL_LONGER * 1000 }) });
  try {
    assert.ok(r.minBuffer > 0, `low-water mark ${r.minBuffer.toFixed(1)}s against a ${STALL_LONGER}s standstill`);
  } finally { cleanupStarve(r); }
});

test('a channel with no stall keeps a full buffer', async () => {
  const r = await runStarve({ seconds: 200, enc: starveEncoder() });
  try {
    assert.equal(r.emptyBuffers, 0);
    assert.ok(r.minBuffer >= 20, `low-water mark ${r.minBuffer.toFixed(1)}s`);
  } finally { cleanupStarve(r); }
});
