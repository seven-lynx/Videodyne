import test from 'node:test';
import assert from 'node:assert/strict';
import { hm, range } from '../public/clock.js';

// coordinator step 202: every client reads a time of day as `h:mm AM/PM`, not the device's 24-hour
// setting. The boundaries are executed, not read: midnight, noon, the first afternoon hour, the last
// minute of the day, and a range that crosses noon.
const at = (h, m) => new Date(2026, 0, 5, h, m, 0).getTime() / 1000;

test('midnight, noon and the first afternoon hour read as a 12-hour clock', () => {
  assert.equal(hm(at(0, 5)), '12:05 AM');
  assert.equal(hm(at(12, 0)), '12:00 PM');
  assert.equal(hm(at(13, 30)), '1:30 PM');
  assert.equal(hm(at(9, 40)), '9:40 AM');
  assert.equal(hm(at(23, 59)), '11:59 PM');
});

test('a range names its meridiem once unless it crosses noon or midnight', () => {
  assert.equal(range(at(21, 40), at(22, 41)), '9:40-10:41 PM');
  assert.equal(range(at(11, 40), at(12, 41)), '11:40 AM-12:41 PM');
  assert.equal(range(at(23, 40), at(0, 41)), '11:40 PM-12:41 AM');
});

test('a value that is not a time still reads as a clock, never NaN', () => {
  for (const bad of [NaN, undefined, null, 'not a time']) {
    assert.match(hm(bad), /^\d{1,2}:\d{2} (AM|PM)$/, `hm(${String(bad)}) is not a clock`);
  }
});
