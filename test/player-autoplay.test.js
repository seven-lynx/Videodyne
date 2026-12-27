import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Nothing in `npm test` drives a browser, so the autoplay rule is read as text: `public/app.js` is where the
// want lives, and these assertions are what stops it sliding back to a `play()` whose refusal nobody reads.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('nothing asks for a frame and then forgets the answer', () => {
  assert.doesNotMatch(web, /video\.play\(\)\.catch\(\(\) => \{\}\)/, 'a fire-and-forget play is back, so a refusal is silent again');
  const awaited = web.match(/await video\.play\(\)/g) || [];
  assert.equal(awaited.length, 1, 'the one place that plays is not the one place named below');
  assert.match(web, /async function tryPlay\(\)/, 'there is no single call that keeps the answer');
  assert.match(web, /if \(!wantFrame \|\| !video\.paused\) return;/, 'a second try is not suppressed while the first is in flight');
});

test('every way a source starts goes through the rule', () => {
  assert.match(web, /video\.src = p\.url;\n\s+applySubTrack\(\);\n\s+applySpeed\(\);\n\s+paintTransport\(\);\n\s+if \(at > 0 && v\.mode === 'direct'\)/, 'a file play still plays by itself');
  assert.match(web, /wantPlay\(\);\n\s+showOsd\(\);/, 'a file play (or goLive) no longer asks through the rule');
  assert.match(web, /hls\.on\(Hls\.Events\.MANIFEST_PARSED, \(\) => \{\s*wantPlay\(\);/, 'the manifest no longer asks through the rule');
  assert.match(web, /\} else \{ video\.src = url; wantPlay\(\); \}/, 'a native-HLS source no longer asks through the rule');
  assert.match(web, /if \(S\.playing === ch\.id\) \{ goFullscreen\(\); if \(video\.paused\) wantPlay\(\);/, 'an OK on the tuned channel no longer un-pauses through the rule');
  assert.match(web, /p\.url = odStreamUrl\(p, at\);\n\s+video\.src = p\.url;\n\s+applySubTrack\(\);\n\s+applySpeed\(\);\n\s+wantPlay\(\);/, 'a seek no longer asks through the rule');
});

test('the want survives a source that arrives long after the keypress', () => {
  assert.match(web, /video\.addEventListener\('canplay', \(\) => \{ if \(wantFrame\) tryPlay\(\); \}\)/, 'a late first frame never asks again');
  assert.match(web, /video\.addEventListener\('loadeddata', \(\) => \{ if \(wantFrame\) tryPlay\(\); \}\)/, 'late data never asks again');
  assert.match(web, /const PLAY_BACKOFF = \[1000, 2000, 4000, 8000\];/, 'the backoff is gone, so a busy channel is tried once');
  assert.match(web, /video\.addEventListener\('playing', \(\) => \{\n\s+clearTimeout\(wantTimer\); wantTimer = 0;\n\s+wantFrame = false;/, 'a moving picture never clears the want, so the retries keep firing over it');
});

test("a viewer's own pause is never undone by the rule", () => {
  assert.match(web, /if \(video\.paused\) wantPlay\(\);\s+else \{\s+viewerPaused = true; stopWanting\(\); video\.pause\(\);/, 'Space pauses without saying the viewer asked, or leaves a want that plays it again');
  assert.match(web, /stopWanting\(\); \/\/ the frame this channel was waiting for is not wanted any more/, 'leaving a channel keeps asking for its frame');
  assert.match(web, /\/\/ a detached <video> keeps painting its last frame, and keeps the audio going: drop the source too\n\s+stopWanting\(\);/, 'stopping the player leaves a retry armed on a dropped source');
});

test('a browser that refuses sound plays the picture muted', () => {
  assert.match(web, /if \(e\?\.name === 'NotAllowedError' && !video\.muted\)/, 'a refusal has no answer, so the picture stands still');
  assert.match(web, /video\.muted = true; soundBlocked = true;/, 'the element is not muted, so the retry is refused the same way');
  assert.match(web, /say\('Sound is off: this browser blocked it\. Press any key to turn it on\.'\)/, 'a muted picture is never said out loud');
  assert.match(web, /let soundBlocked = false;/, 'the next key has nothing to read to give the sound back');
});

test('the next key gives the sound back', () => {
  assert.match(web, /function soundBack\(\) \{\n  if \(!soundBlocked\) return;\n  soundBlocked = false; video\.muted = false;/, 'nothing unmutes the element, so a blocked browser stays silent for good');
  assert.match(web, /if \(soundBlocked && act\.action !== 'mute'\) soundBack\(\);/, 'the next key never reads the flag the refusal set');
  assert.match(web, /case 'mute': video\.muted = !video\.muted; soundBlocked = false;/, 'the mute key leaves a block the viewer has just answered');
});

test('a refusal that is not about sound is said with its reason', () => {
  assert.match(web, /if \(!wantSaid && e\?\.name !== 'AbortError'\) \{/, 'every refusal that is not the sound is silent again');
  assert.match(web, /say\(`The channel did not start: \$\{e\?\.name \|\| 'the browser refused it'\}\.`\)/, 'the banner never names what went wrong');
  assert.match(web, /wantFrame = true; wantTries = 0; wantSaid = false;/, 'a second tune cannot say anything, because the first one used the one line');
});
