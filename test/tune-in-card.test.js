import test from 'node:test';
import assert from 'node:assert/strict';
import { Broadcaster, COLD_CARD_TRIES, pickCard } from '../src/broadcaster.js';

// A channel that has not put a frame on air yet is still tuning in: its first `yt:` resolve is cold, and a
// failed one is retried while the card airs (`src/broadcaster.js`). The test card's bars and 1 kHz tone
// mean something failed, so they answer a failure after the channel has aired - and a channel that keeps
// failing cold, because by then the refusal is the story. No encoder, no port: the rule is pure, and the
// card's silence is held against the arguments it would spawn.

test('a cold channel gets the silent tuning card on its first failure', () => {
  assert.equal(pickCard({ aired: false, coldFails: 0 }), 'tuning');
  assert.equal(pickCard({ aired: false, coldFails: COLD_CARD_TRIES - 1 }), 'tuning');
});

test('a failure after the channel has aired is the test card', () => {
  assert.equal(pickCard({ aired: true, coldFails: 0 }), 'test');
  assert.equal(pickCard({ aired: true, coldFails: COLD_CARD_TRIES }), 'test');
});

test('a channel that keeps failing cold gives the tuning card up for the test card', () => {
  assert.equal(pickCard({ aired: false, coldFails: COLD_CARD_TRIES }), 'test');
  assert.equal(pickCard({ aired: false, coldFails: COLD_CARD_TRIES + 1 }), 'test');
});

test('the tuning card is silent, so the tone keeps meaning that something failed', async () => {
  const b = Object.create(Broadcaster.prototype);
  b.runNo = 0;
  b.chInfo = () => ({ name: 'Night Out', number: 512 });
  b.encodeArgs = () => ({ vf: 'format=yuv420p', tail: '', codec: [] });
  b.textFile = (name) => `${name}.txt`;
  b.asset = (file) => file;
  let args = null;
  b.runFfmpeg = (a) => { args = a; return Promise.resolve(1); };
  await b.runTuning(6);
  const line = args.join(' ');
  assert.match(line, /color=c=0x0a1030/, 'the tuning card is not the test card background');
  assert.match(line, /anullsrc=r=48000:cl=stereo/, 'the tuning card has no silence on its audio input');
  assert.doesNotMatch(line, /smptebars|pal75bars/, 'the tuning card drew the test card');
  assert.doesNotMatch(line, /sine=/, 'the tuning card carried the tone that means something failed');
});
