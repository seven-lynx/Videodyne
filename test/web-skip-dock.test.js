import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Skip Ads control has to be where a viewer looks for it: beside the transport, not only inside the
// player box. `.player` is 400 px wide with `overflow: hidden` (public/style.css), and the transport is
// only drawn in fullscreen or for a film (paintTransport). A phone page that refuses element fullscreen -
// an iOS home-screen web app does - therefore had a live break it could cut and one small pill to cut it
// with, clipped to the player box at the top of a long guide. These cases hold the second copy: the dock
// that follows the transport, from the same verdict and through the same press.

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

/** The one rule block whose selector list is exactly this selector. */
function rule(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (css.match(new RegExp(`^${esc}\\s*\\{[^}]*\\}`, 'm')) || [''])[0];
}

test('the dock is markup outside #player, in the page the client ships', () => {
  const at = html.indexOf('id="skipDock"');
  assert.ok(at > 0, 'the skip dock is not in the page the client ships');
  assert.ok(html.indexOf('</header>') < at, 'the dock is not outside the player box');
  assert.ok(html.indexOf('id="skipDock"') < html.indexOf('<script src="/vendor/hls.min.js">'), 'the dock lands after the scripts and is never in the page');
});

test('the dock is fixed to the bottom right of the page, outside the clipped player box, over a long guide', () => {
  const dock = rule('.skipdock');
  assert.match(dock, /position:\s*fixed/, 'the dock is not fixed to the viewport');
  assert.match(dock, /bottom:/, 'the dock names no bottom edge');
  assert.match(dock, /right:/, 'the dock names no right edge');
  const z = Number((dock.match(/z-index:\s*(\d+)/) || [])[1]);
  const transport = Number((rule('.transport').match(/z-index:\s*(\d+)/) || [])[1]);
  const dialog = Number((rule('.modal').match(/z-index:\s*(\d+)/) || [])[1]);
  /* the guide's own boxes stack to 6 (`.corner`, the sticky headers), and a fixed element at z 5 lost that
     race in a rendered page: the pill was drawn under a row and under the now line. It has to clear them. */
  const deepestGuideBox = 6;
  assert.ok(Number.isFinite(z) && z > deepestGuideBox, 'the dock lands under a guide row or its now line');
  assert.ok(Number.isFinite(transport) && z > transport, 'the dock is drawn under the full screen transport');
  assert.ok(!Number.isFinite(dialog) || z < dialog, 'the dock is drawn over the setup dialog');
});

test('the dock is hidden whenever the full screen already shows the control', () => {
  assert.match(css, /\.player:fullscreen[^{]*\.skipdock[^{]*\{[^}]*display:\s*none/, 'the dock is drawn in full screen, where the pill is');
  assert.match(css, /\.skipdock\.hidden[^{]*\{|\.skipdock[^{]*\{[^}]*display:\s*none/, 'the dock has no hidden state');
});

test('paintSkip draws the dock from the same answer and the same live condition as the pill', () => {
  const body = app.slice(app.indexOf('function paintSkip()'));
  const fn = body.slice(0, body.indexOf('\n}') + 2);
  assert.match(fn, /skipBtn\.classList\.toggle\('hidden'/, 'the pill no longer keys on canSkip');
  assert.match(fn, /paintSkipDock\(\)/, 'paintSkip does not carry the answer to the dock');
  const dock = app.slice(app.indexOf('function paintSkipDock()'));
  const dfn = dock.slice(0, dock.indexOf('\n}') + 2);
  assert.match(dfn, /airing\?\.canSkip && live/, 'the dock decides the verdict itself instead of the pill\'s');
  assert.match(dfn, /!document\.fullscreenElement/, 'the dock is shown in full screen beside the pill');
  assert.doesNotMatch(dfn, /S\.mode/, 'the dock stands down on a screen a viewer can still watch the picture from');
});

test('the dock\'s buttons are the pill\'s buttons: one state, one press', () => {
  assert.match(app, /\$\('#skipDock'\)\.append\(nextBtn, skipBtn\)/, 'the dock is not built from the same buttons');
  const skip = (app.match(/onclick:\s*\(\)\s*=>\s*skipAds\(\)/g) || []).length;
  assert.equal(skip, 1, 'a second Skip Ads button was built with a press of its own');
  const start = app.indexOf('function paintSkipDock()');
  assert.ok(start > 0, 'there is no dock painter');
  assert.doesNotMatch(app.slice(start, start + 800), /function skipAds|const skipAds/, 'the dock re-implements the press');
});

test('the dock stands down when the page leaves the guide for a film or the app stops', () => {
  const body = app.slice(app.indexOf('function stopAiring()'));
  assert.match(body.slice(0, 600), /airing = null; paintSkip\(\);/, 'stopAiring no longer clears the dock');
});
