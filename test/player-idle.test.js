import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Nothing in `npm test` drives a browser, so the idle rule and the pointer that feeds it are read as text. The
// class is set by a timer in `public/app.js` and drawn by `public/style.css`, which is why both are read here.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const rule = (sel) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) || '';

test('a few seconds without the mouse takes the cursor and the chrome away', () => {
  assert.match(web, /const IDLE_MS = 3000;/, 'no idle delay is declared, so nothing re-arms the clock');
  assert.match(web, /addEventListener\('pointermove', wake, \{ passive: true \}\)/, 'a moving pointer never wakes the chrome');
  assert.match(rule('.player:fullscreen.fs-idle'), /cursor: none/, 'the pointer is still drawn while idle');
  // the box, the transport and the card an episode's end draws (N1) are all chrome over the picture: one
  // rule takes them away together, or the card sits over an idle picture nobody can point at
  assert.match(rule('.player:fullscreen.fs-idle .osd, .player:fullscreen.fs-idle .transport, .player:fullscreen.fs-idle .nextup'),
    /opacity: 0; pointer-events: none; /,
    'the box, the transport and the next-episode card do not leave with the pointer, or they still take clicks with no cursor to aim');
});

test('a paused picture keeps its controls', () => {
  assert.match(web, /idleTimer = setTimeout\(\(\) => \{ if \(!video\.paused\) el\.classList\.add\('fs-idle'\); \}, IDLE_MS\);/,
    'a pause is hidden anyway, leaving a paused screen with nothing on it');
  assert.match(web, /video\.addEventListener\('play', \(\) => \{ paintTransport\(\); wake\(\); \}\)/, 'a resumed picture never re-arms the clock');
  assert.match(web, /video\.addEventListener\('pause', \(\) => \{ paintTransport\(\); wake\(\); \}\)/, 'a pause does not bring the chrome back');
});

test('a moving pointer holds the box up instead of letting it fall away', () => {
  assert.match(web, /function armOsd\(ms = 4500\)/, 'there is no separate arm, so a move cannot push the hide back');
  assert.match(web, /if \(repainted \|\| !wasUp\) armOsd\(ms\);/, 'showOsd stops arming the hide');
  assert.match(web, /if \(\$\('#osd'\)\.classList\.contains\('show'\)\) armOsd\(\); else showOsd\(\);/,
    'a move over a box already up does nothing, so it hides under the mouse');
});

test('the idle class is dropped on the way out of fullscreen', () => {
  assert.match(web, /if \(document\.fullscreenElement\) wake\(\);/, 'entering fullscreen never starts the clock');
  assert.match(web, /else \{ clearTimeout\(idleTimer\); \$\('#player'\)\.classList\.remove\('fs-idle'\); \}/,
    'leaving fullscreen keeps a window hiding its own cursor');
});

test("a key's box is the chrome waking too", () => {
  assert.match(web, /if \(document\.fullscreenElement\) wake\(\); \/\/ a key's box is the chrome waking/,
    'a key shows a box the idle class is still hiding, so I turns the picture black with a box nobody can see');
  const wakeAt = web.indexOf("wake(); // a key's box is the chrome waking");
  const armAt = web.indexOf('if (repainted || !wasUp) armOsd(ms);');
  assert.ok(wakeAt > 0 && armAt > wakeAt, "the call's own delay is armed after wake, whose arm would cut the I key's 9 s plot to 4.5");
});
