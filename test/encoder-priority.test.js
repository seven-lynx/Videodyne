// The priority of an encoder, and what a refused one costs: nothing but a line.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { liftPriority, liftServer, encoderPriority } from '../src/priority.js';
import { spawnEncoder } from '../src/broadcaster.js';

const ABOVE = os.constants.priority.PRIORITY_ABOVE_NORMAL;

test('every encoder child is raised to above normal the moment it is spawned', () => {
  const seen = [];
  const child = new EventEmitter();
  child.pid = 4242;
  const spawnFn = (bin, args) => { seen.push({ bin, args }); return child; };
  const out = spawnEncoder(['-i', 'in', '-t', '4'], { ffmpeg: 'ffmpeg-x', spawnFn, priority: ABOVE, set: (pid, p) => seen.push({ pid, p }), note: () => {} });
  assert.equal(out, child);
  assert.deepEqual(seen[0], { bin: 'ffmpeg-x', args: ['-i', 'in', '-t', '4'] });
  assert.deepEqual(seen[1], { pid: 4242, p: ABOVE });
});

test('a priority the OS refuses is one line, and the run carries on', () => {
  const lines = [];
  const raised = liftPriority(4242, { priority: ABOVE, note: (l) => lines.push(l), set: () => { const e = new Error('denied'); e.code = 'EPERM'; throw e; } });
  assert.equal(raised, false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /above normal/);
  // and the child is still started: a run never depends on the raise
  const seen = [];
  const child = new EventEmitter();
  child.pid = 77;
  const out = spawnEncoder(['-t', '4'], { spawnFn: () => { seen.push('spawned'); return child; }, priority: ABOVE, set: () => { throw new Error('EPERM'); }, note: (l) => lines.push(l) });
  assert.equal(out, child);
  assert.deepEqual(seen, ['spawned']);
  assert.equal(lines.length, 2);
});

test('a spawn that failed has no child to raise, and says nothing', () => {
  const lines = [];
  const child = new EventEmitter(); // a failed spawn answers a child with no pid
  const out = spawnEncoder(['-t', '4'], { spawnFn: () => child, priority: ABOVE, set: () => { throw new Error('should not be called'); }, note: (l) => lines.push(l) });
  assert.equal(out, child);
  assert.deepEqual(lines, []);
});

test('switched off, no child is touched', () => {
  const seen = [];
  const child = new EventEmitter();
  child.pid = 9;
  spawnEncoder(['-t', '4'], { spawnFn: () => child, priority: null, set: (pid) => seen.push(pid), note: () => {} });
  assert.deepEqual(seen, []);
});

test('the server raises itself through the same call', () => {
  const seen = [];
  const ok = liftServer({ priority: ABOVE, set: (pid, p) => seen.push({ pid, p }), note: () => {} });
  assert.equal(ok, true);
  assert.deepEqual(seen, [{ pid: process.pid, p: ABOVE }]);
  assert.equal(encoderPriority(), ABOVE);
});
