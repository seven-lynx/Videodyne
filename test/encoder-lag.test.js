// The encoder's own speed line: what the server reads out of it, when it names a slow channel, and when it
// gives up on a child that will not catch up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { speedOf, createSpeedWatch, statsArgs, SLOW_SAMPLES, STATS_PERIOD } from '../src/encoder-speed.js';
import { runStarve, starveEncoder, cleanupStarve } from './starve-scenario.mjs';

const LINE = (speed) => `frame=  120 fps= 24 q=28.0 size=  1024kB time=00:00:20.00 bitrate=1650.0kbits/s speed=${speed}x\n`;

test('a progress line names its speed, and a line without one names nothing', () => {
  assert.equal(speedOf(LINE('0.87')), 0.87);
  assert.equal(speedOf('speed=   1.01x'), 1.01);
  assert.equal(speedOf('speed=N/A'), null);
  assert.equal(speedOf('Error opening input'), null);
  assert.equal(speedOf(null), null);
});

test('the stats args ask for a line every five seconds, and nothing else', () => {
  assert.deepEqual(statsArgs(), ['-nostats', '-stats_period', '5', '-stats']);
  assert.equal(STATS_PERIOD, 5);
});

test('three slow samples in a row is one line, and a recovery is one more', () => {
  const said = [];
  let t = 0;
  const w = createSpeedWatch({ now: () => t, onSlow: (l) => said.push(`slow:${l}`), onFast: (l) => said.push(`fast:${l}`) });
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  w.sample(child);
  child.stderr.emit('data', LINE('1.05'));
  for (let i = 0; i < SLOW_SAMPLES + 2; i++) { t += STATS_PERIOD * 1000; child.stderr.emit('data', LINE('0.88')); }
  assert.equal(said.filter((s) => s.startsWith('slow:')).length, 1);
  assert.equal(w.behind, true);
  t += STATS_PERIOD * 1000; child.stderr.emit('data', LINE('1.00'));
  assert.equal(w.behind, false);
  assert.equal(said.filter((s) => s.startsWith('fast:')).length, 1);
});

test('fifteen seconds under 0.8 asks for a re-anchor once, not every sample after', () => {
  let sick = 0, t = 0;
  const w = createSpeedWatch({ now: () => t, onSick: () => sick++ });
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  w.sample(child);
  for (let i = 0; i < 8; i++) { t += STATS_PERIOD * 1000; child.stderr.emit('data', LINE('0.7')); }
  assert.equal(sick, 1);
  // a new run starts its own clock; the channel-wide verdict is kept
  w.began();
  for (let i = 0; i < 8; i++) { t += STATS_PERIOD * 1000; child.stderr.emit('data', LINE('0.7')); }
  assert.equal(sick, 2);
  assert.equal(w.state().behind, true);
  assert.equal(w.state().worst, 0.7);
});

test('an encoder that prints no stats reads as unknown, never as healthy', () => {
  const w = createSpeedWatch();
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  w.sample(child);
  child.stderr.emit('data', 'Error opening input\n');
  assert.equal(w.state().speed, null);
  assert.equal(w.state().behind, false);
});

test('a channel whose encoder stays under 0.8 is logged, re-anchored and keeps airing', async () => {
  const r = await runStarve({ seconds: 200, bufferSec: 24, enc: starveEncoder({ speed: () => ['0.70', '0.71', '0.69', '0.72', '0.70', '0.71', '0.70'] }) });
  try {
    assert.ok(r.b.lagGen >= 1, 'the lagging run was cut');
    // the window still moves after the cut, and the media sequence never goes backwards
    assert.ok(r.seen.length > 6, `listed ${r.seen.length} segments`);
    assert.ok(r.seen.every((s, i) => i === 0 || s.g > r.seen[i - 1].g));
    assert.equal(r.b.encoderState().behind, true);
  } finally { cleanupStarve(r); }
});

test('an encoder that keeps up is never cut', async () => {
  const r = await runStarve({ seconds: 120, bufferSec: 24, enc: starveEncoder({ speed: () => ['1.02', '1.01', '1.03'] }) });
  try {
    assert.equal(r.b.lagGen, 0);
    assert.equal(r.b.encoderState().behind, false);
    assert.ok(r.b.encoderState().speed >= 1);
  } finally { cleanupStarve(r); }
});
