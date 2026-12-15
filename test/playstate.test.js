import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { playLabel, fmtClock } from '../public/playstate.js';

// Nothing in `npm test` drives a browser, so the badge's word is proved twice: the helper's truth table
// here, and the page's two flags read as text, because a flag nobody sets is a badge that lies again.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const channel = (o = {}) => playLabel({ live: true, ...o });

test('a channel that has painted nothing says it is tuning, not that it is paused', () => {
  assert.equal(channel(), 'Tuning…');
  assert.equal(channel({ paused: true, readyState: 0 }), 'Tuning…', 'a cold channel is paused by the element, and the badge called that a pause');
  assert.equal(channel({ paused: true, readyState: 2 }), 'Tuning…', 'data on its way is not a picture');
});

test('a film says it is loading, because a station coming in is a different wait', () => {
  assert.equal(playLabel({ live: false, paused: true, readyState: 0 }), 'Loading…');
});

test('a picture that has played and is waiting now says it is buffering, ad break included', () => {
  assert.equal(channel({ started: true, paused: true, readyState: 4 }), 'Buffering…', 'a break that stops the picture still reads as a pause');
  assert.equal(channel({ started: true, readyState: 2 }), 'Buffering…', 'a rebuffer on a picture that is not paused is silent again');
});

test("Paused is the viewer's own word, and outranks every wait", () => {
  assert.equal(channel({ viewerPaused: true, paused: true, readyState: 0 }), '⏸ Paused', 'a pause before the first frame is not the viewer\'s');
  assert.equal(channel({ viewerPaused: true, started: true, paused: true, readyState: 4 }), '⏸ Paused');
  assert.equal(channel({ viewerPaused: true, started: true, paused: false, readyState: 4 }), '', 'a picture that is moving says it is paused');
});

test('a picture at the live edge says nothing, and one behind it says how far', () => {
  assert.equal(channel({ started: true, readyState: 4 }), '');
  assert.equal(channel({ started: true, readyState: 4, behind: 95 }), '⏪ 1:35 behind live');
  assert.equal(playLabel({ live: false, started: true, readyState: 4, behind: 95 }), '', 'a film has no live edge to be behind');
});

test('the clock is minutes and zero-padded seconds', () => {
  assert.equal(fmtClock(0), '0:00');
  assert.equal(fmtClock(5), '0:05');
  assert.equal(fmtClock(95), '1:35');
  assert.equal(fmtClock(3600), '60:00');
});

test('the banner asks the helper instead of the element alone', () => {
  assert.match(web, /import \{ playLabel, fmtClock \} from '\.\/playstate\.js';/, 'the page no longer imports the state word');
  assert.match(web, /const state = playLabel\(\{ live: !!ch, viewerPaused, started, paused: video\.paused, readyState: video\.readyState, behind \}\);/,
    'the banner reads the element alone again, so a cold channel says Paused');
  assert.doesNotMatch(web, /const state = video\.paused \?/, 'the old one-line state is back');
  assert.doesNotMatch(web, /const fmtClock = /, 'a second clock drifted from the one the helper exports');
});

test("the page keeps the two facts the element cannot say", () => {
  assert.match(web, /let viewerPaused = false;/, 'nothing records that the viewer asked for the pause');
  assert.match(web, /let started = false;/, 'nothing records that a frame has moved since the source changed');
  const asked = web.match(/viewerPaused = true/g) || [];
  assert.equal(asked.length, 1, 'a pause is attributed to the viewer somewhere other than the pause key');
  assert.match(web, /if \(video\.paused\) wantPlay\(\);\s+else \{\s+viewerPaused = true; stopWanting\(\); video\.pause\(\);/,
    'the pause key no longer says the pause was the viewer\'s');
  assert.match(web, /viewerPaused = false; \/\/ a frame is being asked for/, 'asking for a frame leaves the viewer\'s pause recorded');
  assert.match(web, /started = true; \/\/ and the badge can stop saying it is still tuning/, 'a moving picture never clears the tuning word');
  assert.match(web, /started = false; viewerPaused = false; \/\/ the next source has painted nothing yet/,
    'a source that changed still answers with the last one\'s frame state');
});
