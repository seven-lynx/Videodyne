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

// A player that has just fetched the whole advertised window sits on it: six 4 s segments are 24 seconds of
// picture it plays without asking the server for anything, and the playlist is what it asks for next. A window
// of 25 seconds sat one second past that 24, so a healthy viewer was forgotten, the channel stopped under the
// picture it was showing, and the request that followed cold-started it - the 38 second stall the 2026-12-29
// Roku proof saw after 50 seconds of a cold 1739 tune (182-roku-live-fixes/03). The reaper's window is now
// twice the playing time the playlist hands a player, so the quiet stretch of a viewer that is only playing
// out its buffer is not a viewer that left.
test('a viewer playing out the window it fetched is kept, not mistaken for one that left', () => {
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 26_000]]), now: NOW }), { forget: [], stop: false },
    'a viewer one segment past the 24 s window was forgotten while it was still playing the buffer');
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 30_000]]), now: NOW }), { forget: [], stop: false });
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 47_000]]), now: NOW }), { forget: [], stop: false });
});

test('a viewer nobody has heard from is forgotten once the window has passed', () => {
  assert.deepEqual(reapViewers({ viewers: new Map([['v', NOW - 49_000]]), now: NOW }), { forget: ['v'], stop: true });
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
