import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The player's chrome is drawn by `public/app.js` and painted by `public/style.css`, and nothing in `npm test`
// can drive a browser, so both are read as text - the way `test/banner-art.test.js` reads the banner and
// `test/setup-dialog.test.js` reads the dialog's rules.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const rule = (sel) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) || '';

test('the transport is one bar at the bottom, for a channel and a film alike', () => {
  assert.match(rule('.transport'), /bottom: 10px/, 'the transport is not at the bottom of the frame');
  assert.match(rule('.player:fullscreen .transport'), /bottom: 18px/, 'fullscreen does not lift it off the edge');
  assert.match(web, /const el = transportBar\(\), film = !!S\.playingVod, live = S\.playing != null;/,
    'the bar still only knows about films, so a channel in fullscreen has no controls');
  assert.match(web, /el\.classList\.toggle\('show', \(film \|\| live\)/, 'a live channel never shows the bar');
  assert.match(web, /\(!!document\.fullscreenElement \|\| film\)/, 'the bar is drawn in a window for a channel it does not belong to');
});

test('a channel counts the programme it is airing, a film counts its file', () => {
  assert.match(web, /function airWindow\(ch, t\)/, 'there is no window for a channel, so the track has nothing to fill');
  assert.match(web, /const t = Date\.now\(\) \/ 1000 - behind, win = airWindow\(ch, t\);/, 'a rewind does not move the window with the picture');
  assert.match(web, /transportEls\.time\.textContent = `\$\{od\.clock\(p\.at\)\} \/ /, 'elapsed and total are not drawn');
  assert.match(web, /transportEls\.left\.textContent = p\.dur > 0/, 'the remaining time is missing from the controls');
});

test('Stop lives in the transport, and the corner buttons are gone', () => {
  assert.match(web, /btn\('⏹', 'Stop watching \(S\)', \(\) => stopPlaying\(\)\)/, 'the bar has no stop control');
  assert.match(web, /btn\('⏪', 'Back 10 seconds \(,\)', \(\) => seekBy\(-10\)\)/, 'the bar seeks with a film-only call');
  assert.doesNotMatch(html, /stopBtn|stopbtn/, 'the corner Stop button is still in the markup');
  assert.doesNotMatch(html, /backBtn|backbtn/, 'the corner Back button is still in the markup');
  assert.doesNotMatch(web, /\$\('#stopBtn'\)|\$\('#backBtn'\)/, 'a listener still points at a button the markup has lost');
  assert.doesNotMatch(css, /\.backbtn|\.stopbtn/, 'the corner-button rules outlive the buttons');
});

test('the info box owns the top of a fullscreen picture and carries Back to Guide', () => {
  assert.match(rule('.player:fullscreen .osd'), /top: 4%/, 'the box is still at the bottom of the picture');
  assert.match(rule('.player:fullscreen .osd'), /bottom: auto/, 'the box is anchored to both edges at once');
  assert.match(web, /onclick: \(\) => exitFullscreen\(\) \}, '☰ Back to Guide'\)/, 'Back to Guide left the box');
  assert.match(web, /const ch = playingChannel\(\), vod = S\.playingVod;/, 'a film has no box of its own to hang its buttons on');
  assert.match(rule('.osdbtn'), /pointer-events: auto/, 'the box swallows its own buttons');
  assert.match(web, /!fs && cur \? h\('div', \{ class: 'prog' \}/, "the window's own bar left the preview with nothing to show");
});

// A forward press on a live channel aims for the edge of what has been fetched. The clamp used to stop one
// second short of it, so a press of 10 s from 150 s landed at 159 s and the newest segment could not be
// reached by pressing at all. The bound is the seekable end itself: a player can hold that position, and
// the browser clamps to a frame anyway.
test('a forward press on a live channel reaches the end of the seekable range', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = src.indexOf('function seekBy(sec)');
  assert.notEqual(start, -1, 'seekBy is where the transport calls it');
  let depth = 0; let end = start;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  const body = src.slice(start, end);
  const run = (currentTime, lo, hi) => {
    const video = { currentTime, seekable: { length: 1, start: () => lo, end: () => hi } };
    const S = { playingVod: null, playing: 7, hls: { liveSyncPosition: hi - 12 } };
    const scope = { S, video, Math, showOsd: () => {}, guardDrift: () => {} };
    const fn = new Function(...Object.keys(scope), body + '; return seekBy;');
    fn(...Object.values(scope))(10);
    return video.currentTime;
  };
  assert.equal(run(100, 40, 160), 110, 'ten seconds forward from 100 is 110');
  assert.equal(run(155, 40, 160), 160, 'ten seconds forward from 155 stops at the end, not one second short of it');
  assert.equal(run(41, 40, 162), 51, 'and a press inside the range is not clamped by the old bound');
});
