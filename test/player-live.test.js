import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Nothing in `npm test` drives a browser, so the live player's numbers and the pause hold are read as text, the
// way `player-idle.test.js` reads the chrome. The owner's report is what these hold: a phone outside the house
// froze with "Tuning…" every few minutes on a link that was fine, and pausing never helped. Two causes, one
// player - a picture that sits three segments behind the edge with no ceiling above it never gives a lost
// segment back, and a paused picture that stops asking for the playlist loses the channel itself
// (`src/server.js` counts a viewer by that request; `src/broadcaster.js` stops the encoder 25 s after the last).
// The ceiling has a third thing to answer for: hls.js enforces it by moving the playhead, so a rewind or a pause
// inside the same window was pulled back to live. That is what the last test below holds.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('the picture has a latency ceiling, and a ceiling above where it starts', () => {
  const at = web.indexOf('new Hls({');
  assert.ok(at > 0, 'the player no longer builds an hls.js instance where this test can read it');
  const config = web.slice(at, web.indexOf('});', at));
  const num = (name) => {
    const m = web.match(new RegExp(`const ${name} = ([\\d.]+);`));
    return m ? Number(m[1]) : NaN;
  };
  const sync = num('SYNC_SEGS'), max = num('DRIFT_SEGS');
  assert.equal(sync, 3, 'the tune-in still starts three segments (12 s) behind the edge');
  assert.ok(max > sync, `a ceiling of ${max} segments would pull back a picture that is already there`);
  assert.equal(num('DRIFT_RATE'), 1.2, 'nothing closes the gap, so drift is permanent');
  assert.match(config, /liveSyncDurationCount: SYNC_SEGS/, 'the tune-in is not the number this test read');
  assert.match(config, /liveMaxLatencyDurationCount: DRIFT_SEGS/, 'the instance starts with a ceiling no one can name');
  assert.match(config, /maxLiveSyncPlaybackRate: DRIFT_RATE/, 'the rate starts at something other than the one the guard owns');
  assert.match(config, /lowLatencyMode: false/, 'a low-latency playlist this server never publishes');
});

test('a rewind, and a pause, stand the ceiling down until the picture is back at the edge', () => {
  // hls.js re-seeks to `liveSyncPosition` on every playlist refresh once the playhead is more than
  // `liveMaxLatencyDurationCount` target durations behind the edge (`synchronizeToLiveEdge`, 1.7.4), and it does
  // not ask whether the picture is paused. Six segments is 24 s from the edge and a clean picture plays 12 s from
  // it, so anything more than 12 s behind the sync point was dragged to live - the whole window
  // `pauseBufferMinutes` pays for.
  assert.match(web, /h\.config\.liveMaxLatencyDurationCount = viewerBehind \? Infinity : DRIFT_SEGS;/,
    'the ceiling is never stood down, so a rewind is pulled back to live');
  assert.match(web, /h\.config\.maxLiveSyncPlaybackRate = viewerBehind \? 1 : DRIFT_RATE;/,
    'a rewound picture would still be sped back towards the edge');
  assert.match(web, /viewerBehind = at < \(S\.hls\?\.liveSyncPosition \|\| 0\);/,
    'a step back does not say the viewer is behind, so the next refresh takes it away');
  assert.match(web, /if \(S\.playing != null && !S\.playingVod\) \{ viewerBehind = true; guardDrift\(\); \}/,
    'a pause leaves the ceiling armed, and hls.js snaps a paused picture within one target duration');
  assert.match(web, /if \(viewerBehind && !video\.paused && behindSec\(\) <= SETTLE_SEC\) \{ viewerBehind = false; guardDrift\(\); \}/,
    'the ceiling either never comes back, or comes back while the picture is paused and cannot reach the edge');
  assert.match(web, /viewerBehind = false; guardDrift\(\); \/\/ at the edge again/,
    'goLive() leaves the guard down, so a picture that drifts after a skip is never pulled back');
  assert.match(web, /viewerBehind = false; \/\/ a fresh instance/,
    "a channel change keeps the last channel's rewind, and the new one gets no ceiling");
  assert.equal(Number((web.match(/const SETTLE_SEC = (\d+);/) || [])[1]), 4, 'one segment of the four the encoder writes');
});

test('a paused picture asks the server to hold the channel, once, with no timer of its own', () => {
  assert.match(web, /let liveUrl = '';/, 'the playlist a pause would hold open is never remembered');
  assert.match(web, /function holdLive\(\) \{/, 'there is no single hold request to send');
  assert.match(web, /fetch\(`\$\{liveUrl\}&hold=1`\)\.catch\(\(\) => \{\}\);/, 'the hold never reaches the server');
  assert.match(web, /video\.addEventListener\('pause', \(\) => \{ if \(S\.playing != null && !S\.playingVod\) holdLive\(\); \}\);/, 'a pause never asks for the hold');
  assert.match(web, /liveUrl = url;/, 'the hold has no address, because tune() never records the playlist');
  assert.match(web, /liveUrl = '';/, 'leaving a channel leaves its hold open');
  // the server owns the duration (`pauseBufferMinutes`), so a client timer here would be a second source of
  // truth - and a hidden tab throttles one to a minute, which is longer than the reaper waits
  assert.equal(web.includes('HOLD_MS'), false, 'the pause still carries a timeout constant of its own');
  assert.equal(/setInterval\(\(\) => \{ fetch\(liveUrl\)/.test(web), false, 'a timer still holds the channel, and Chrome throttles it in a hidden tab');
});

test('a segment that has aged out goes back to the edge instead of ending the channel', () => {
  assert.match(web, /if \(d\.details === Hls\.ErrorDetails\.FRAG_LOAD_ERROR && d\.response\?\.code === 404\) goLive\(\);/,
    'a 404 fragment is retried for ever, which is the freeze the report describes');
  const at = web.indexOf('Hls.Events.ERROR');
  assert.ok(web.slice(at, at + 900).includes('hls.startLoad()'), 'the retry that a blip in the night needs went with it');
});
