import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Nothing in `npm test` drives a browser, so the live player's numbers and the pause hold are read as text, the
// way `player-idle.test.js` reads the chrome. The owner's report is what these hold: a phone outside the house
// froze with "Tuning…" every few minutes on a link that was fine, and pausing never helped. Two causes, one
// player - a picture that sits three segments behind the edge with no ceiling above it never gives a lost
// segment back, and a paused picture that stops asking for the playlist loses the channel itself
// (`src/server.js` counts a viewer by that request; `src/broadcaster.js` stops the encoder 25 s after the last).
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('the picture has a latency ceiling, and a ceiling above where it starts', () => {
  const at = web.indexOf('new Hls({');
  assert.ok(at > 0, 'the player no longer builds an hls.js instance where this test can read it');
  const config = web.slice(at, web.indexOf('});', at));
  const num = (key) => {
    const m = config.match(new RegExp(`${key}:\\s*([\\d.]+)`));
    return m ? Number(m[1]) : NaN;
  };
  const sync = num('liveSyncDurationCount'), max = num('liveMaxLatencyDurationCount');
  assert.equal(sync, 3, 'the tune-in still starts three segments (12 s) behind the edge');
  assert.ok(max > sync, `a ceiling of ${max} segments would pull back a picture that is already there`);
  assert.equal(num('maxLiveSyncPlaybackRate'), 1.2, 'nothing closes the gap, so drift is permanent');
  assert.match(config, /lowLatencyMode: false/, 'a low-latency playlist this server never publishes');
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
