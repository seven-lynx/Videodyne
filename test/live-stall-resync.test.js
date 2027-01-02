// A live picture that stalls and then resumes somewhere else reads as a skip, and the owner reports the player
// showing "buffering" when it happens. hls.js is only asked to recover from a FATAL error here
// (public/app.js, the ERROR handler), so an ordinary stall makes no error at all: the picture waits where it
// stopped, and on a channel whose playlist moves on under it, the wait ends at a place the stream has passed.
// These cases hold the rule that ends that wait - one resync to the live edge per stall, and never over a
// picture the viewer paused.
//
// The file is a browser script with no exports, so what is proved here is the rule's shape and its guards,
// read from the source. The behavior it is for needs a browser and a live channel, which is what
// `test/title-boundary.test.js` measures on the server side.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

const graceMs = () => {
  const m = /const STALL_RESYNC_SEC = (\d+);/.exec(app);
  assert.ok(m, 'public/app.js no longer names the stall grace');
  return Number(m[1]) * 1000;
};

// The grace is set from a measurement, not a guess: the edge of the owner's channel stood still for 9 s across
// an ad-to-content boundary (2027-01-01 19:58, last segment at :42, next at :51, 4 s target). A grace under that
// would move a picture that is only waiting for the encoder to come back.
test('the grace sits just past the measured edge gap, and inside a window', () => {
  const g = graceMs();
  const MEASURED_GAP_MS = 9000; // the ad-to-content gap measured on channel 2, 2027-01-01 19:58
  assert.ok(g > MEASURED_GAP_MS,
    `a ${g}ms grace would nudge a picture that is only waiting out a ${MEASURED_GAP_MS}ms edge gap`);
  assert.ok(g <= 12000, `a ${g}ms grace leaves the viewer on a frozen picture past the whole window`);
});

test('the rule nudges once per stall, and never a paused picture or a file', () => {
  const text = app.slice(app.indexOf('function checkStall('), app.indexOf('const stallTimer'));
  assert.ok(text.length > 0, 'public/app.js has no checkStall()');
  assert.match(text, /if \(stallNudges >= 1\) return;/, 'the rule has no once-per-stall guard');
  assert.match(text, /stallNudges\+\+/, 'the rule never counts its nudge');
  assert.match(text, /goLive\(\)/, 'the rule never puts the picture back at the edge');
  assert.match(text, /video\.paused/, 'the rule can move a picture the viewer paused');
  assert.match(text, /S\.playingVod/, 'the rule can nudge a file playing on demand');
  // and the count is reset only by a picture that is moving again, so two stalls get one nudge each
  const playing = app.indexOf("video.addEventListener('playing'");
  assert.ok(playing > 0, 'there is no playing handler');
  assert.match(app.slice(playing, playing + 400), /stallSince = 0/, 'a moving picture does not clear the stall');
});

test('both events that mean "not moving" start the clock, and neither moves a paused picture', () => {
  for (const ev of ['waiting', 'stalled']) {
    const at = app.indexOf(`video.addEventListener('${ev}'`);
    assert.ok(at > 0, `public/app.js has no ${ev} handler`);
    const chunk = app.slice(at, at + 400);
    assert.match(chunk, /!stallSince/, `the ${ev} handler does not start the stall clock`);
    assert.match(chunk, /video\.paused/, `the ${ev} handler does not skip a paused picture`);
  }
});

test('the stall is timed on its own tick, because timeupdate stops firing while stalled', () => {
  assert.match(app, /const stallTimer = setInterval\(checkStall, 1000\);/,
    'the stall is timed on an event that stops firing while the picture is stalled');
  // the tick must not be armed before the rule it calls exists
  assert.ok(app.indexOf('function checkStall(') < app.indexOf('const stallTimer'),
    'the timer is armed before checkStall is defined');
});
