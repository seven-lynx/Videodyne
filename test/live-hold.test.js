import test from 'node:test';
import assert from 'node:assert/strict';
import { reapViewers, Broadcaster } from '../src/broadcaster.js';

// The only thing the server counts as a viewer is the playlist request (`src/server.js`, the one `touch` on
// `/live/:id/index.m3u8`), so a paused picture - which makes none - was forgotten after 25 seconds, the
// channel was stopped, and the folder it had paused into was deleted (`src/broadcaster.js`). `hold` is the
// one request that says "paused, keep me", and this is the rule the reaper follows. No encoder, no port: the
// rule is pure, the way `createReaper` is for files.
const NOW = 1_000_000;

test('a paused viewer is kept past the 25 seconds the reaper waits for a request', () => {
  const viewers = new Map([['v', NOW - 30_000]]);
  const paused = new Map([['v', NOW + 60_000]]);
  assert.deepEqual(reapViewers({ viewers, paused, now: NOW }), { forget: [], stop: false });
});

test('a pause that has run out is forgotten like any other viewer, and the channel stops', () => {
  const viewers = new Map([['v', NOW - 30_000]]);
  const paused = new Map([['v', NOW - 1]]);
  assert.deepEqual(reapViewers({ viewers, paused, now: NOW }), { forget: ['v'], stop: true });
});

test('a viewer nobody has heard from is forgotten exactly as before', () => {
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 30_000]]), now: NOW }), { forget: ['v'], stop: true });
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 24_000]]), now: NOW }), { forget: [], stop: false });
});

test('one viewer leaving does not stop a channel another one is still holding', () => {
  const viewers = new Map([['idle', NOW - 60_000], ['paused', NOW - 60_000]]);
  const paused = new Map([['paused', NOW + 60_000]]);
  assert.deepEqual(reapViewers({ viewers, paused, now: NOW }), { forget: ['idle'], stop: false });
});

test('a plain request clears the hold, because fetching the playlist is watching again', () => {
  const b = Object.create(Broadcaster.prototype);
  b.viewers = new Map(); b.paused = new Map();
  b.hold('v', 600);
  assert.equal(b.paused.has('v'), true, 'the hold was never recorded');
  b.touch('v');
  assert.equal(b.paused.has('v'), false, 'the viewer resumed and is still held open');
});

test('a hold of zero is no hold at all, so pauseBufferMinutes 0 changes nothing', () => {
  const b = Object.create(Broadcaster.prototype);
  b.viewers = new Map(); b.paused = new Map();
  b.hold('v', 0);
  assert.equal(b.paused.size, 0);
  assert.equal(b.viewers.has('v'), true, 'a viewer that asked for nothing is not counted');
});

test('leaving ends a hold at once, so a closed player does not keep the encoder', () => {
  const b = Object.create(Broadcaster.prototype);
  b.viewers = new Map(); b.paused = new Map();
  let stopped = false;
  b.stopped = false; b.stop = () => { stopped = true; };
  b.hold('v', 600);
  b.leave('v');
  assert.equal(b.viewers.size, 0);
  assert.equal(b.paused.size, 0);
  assert.equal(stopped, true, 'the last viewer left and the channel was kept alive');
});
