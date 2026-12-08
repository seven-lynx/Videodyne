import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import win from '../desktop/window.js';

// The guide is laid out for 1920x1080. Put that on a 4K television and every row, chip and clock is drawn
// at half the size it was designed at - which is what the owner measured on a Pi under a television
// (2026-12-06), and the reason the window now hands the page a zoom. The rule is two functions
// (desktop/window.js) and the three places that have to agree with it are read here as text, because a
// pure module cannot reach into main.js and a window needs Electron, a display and a television.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('a 4K panel gets the 1080p layout, and a 1080p panel is left alone', () => {
  assert.equal(win.uiScale({ width: 3840, height: 2160 }), 2, 'one 1080p layout per 1080p of height');
  assert.equal(win.uiScale({ width: 1920, height: 1080 }), 1, 'the size it was designed at is 1:1');
  assert.equal(win.uiScale({ width: 1280, height: 720 }), 1, 'never shrink a smaller screen');
  assert.equal(win.uiScale({ width: 1366, height: 768 }), 1, 'a laptop keeps the layout it shipped with');
});

test('the smaller of the two ratios wins, and it is the ratio, not a guess', () => {
  assert.equal(win.uiScale({ width: 2560, height: 1440 }), 1.333, '1440p is exactly four thirds');
  // an ultra-wide at 1080p must get the layout's height, not a guide wider than its design
  assert.equal(win.uiScale({ width: 3440, height: 1440 }), 1.333, 'the height is what dominates the size');
  assert.equal(win.uiScale({ width: 5040, height: 2160 }), 2, 'a 5K2K panel is still two 1080p layouts');
});

test('a display that answers nonsense gets the layout as it is', () => {
  assert.equal(win.uiScale({ width: 0, height: 0 }), 1);
  assert.equal(win.uiScale({}), 1);
  assert.equal(win.uiScale(), 1, 'no argument at all is not a crash');
  assert.equal(win.uiScale({ width: 0, height: 2160 }), 1, 'one missing dimension is not a scale');
});

test('the scale never runs away: a wall of panels tops out', () => {
  assert.equal(win.uiScale({ width: 7680, height: 4320 }), 3, '8K is three layouts, not four');
});

test('fitting is on unless the profile says otherwise', () => {
  assert.equal(win.fitOnStart(), true, 'a fresh profile fits, because a television is the screen this is for');
  assert.equal(win.fitOnStart({}), true);
  assert.equal(win.fitOnStart({ fit: true }), true);
  assert.equal(win.fitOnStart({ fit: false }), false, 'the one value that turns it off');
  assert.equal(win.fitOnStart({ embedded: true, lan: true }), true, 'the other keys are none of its business');
});

test('the shell applies it on a load, on a display change, and on its own menu row', () => {
  const main = read('desktop/main.js');
  assert.match(main, /const \{[^}]*uiScale[^}]*\} = require\('\.\/window'\)/, 'the rule is imported, not copied');
  assert.match(main, /getDisplayMatching\(target\.getBounds\(\)\)\.size/, 'the size is the display under this window');
  assert.match(main, /setZoomFactor\(fitOnStart\(load\(\)\) \? uiScale\(\{ width, height \}\) : 1\)/,
    'one expression decides, and "off" is a real 1');
  assert.match(main, /did-finish-load', \(\) => \{ applyFit\(win\)/, 'a zoom is per document');
  assert.match(main, /screen\.on\('display-metrics-changed', \(\) => applyFit\(\)\)/, 'and it follows the display');
  assert.match(main, /label: 'Fit the screen \(1080p\)'/, 'the row a viewer can turn it off with');
  assert.match(main, /save\(\{ \.\.\.load\(\), fit: item\.checked \}\); applyFit\(\); buildMenu\(\);/,
    'the switch writes the profile, applies it and redraws itself - the pattern the reach row uses');
});
test('TV mode is off unless the profile asks for it', () => {
  assert.equal(win.kioskOnStart(), false, 'a desktop is the default machine');
  assert.equal(win.kioskOnStart({}), false);
  assert.equal(win.kioskOnStart({ kiosk: true }), true, 'the one value that fills the screen');
  assert.equal(win.kioskOnStart({ kiosk: 'yes' }), false, 'only a real true fills it');
  assert.equal(win.kioskOnStart({ fit: true }), false, 'fitting the layout is not filling the screen');
});

test('the way out takes two presses, and a stray one does not stop the house', () => {
  assert.deepEqual(win.exitPress({}, 1000), { action: 'arm', armedAt: 1000 }, 'the first press says what the next does');
  assert.deepEqual(win.exitPress({ armedAt: 1000 }, 1500), { action: 'quit', armedAt: 0 }, 'the second press leaves');
  assert.deepEqual(win.exitPress({ armedAt: 1000 }, 1000 + win.EXIT_CONFIRM_MS), { action: 'quit', armedAt: 0 },
    'the last millisecond inside the window still counts');
  assert.equal(win.exitPress({ armedAt: 1000 }, 1001 + win.EXIT_CONFIRM_MS).action, 'arm',
    'one millisecond past it arms again, rather than stopping every channel from a stray key');
  assert.equal(win.exitPress({ armedAt: 1000 }, 900).action, 'arm', 'a clock that went backwards re-arms');
  assert.equal(win.exitPress().action, 'arm', 'no argument at all is not a crash');
});

test('the shell fills the screen, and the page carries the way out of it', () => {
  const main = read('desktop/main.js');
  assert.match(main, /if \(kioskOnStart\(st\)\) win\.setFullScreen\(true\)/, 'TV mode is a window fullscreen');
  assert.match(main, /label: 'TV mode \(full screen\)'/, 'and the row that turns it on');
  assert.match(main, /ipcMain\.handle\('win:quit'/, 'the page asks and the shell decides');
  assert.match(main, /const step = exitPress\(\{ armedAt: quitArmedAt \}, Date\.now\(\)\)/, 'the rule is the tested one');
  assert.match(main, /app\.quit\(\); \/\/ before-quit stops the embedded server/, 'and quitting is the menu Quit, not a second policy');
  assert.match(read('desktop/preload.js'), /window: \{\n    state: \(\) => ipcRenderer\.invoke\('win:state'\)/,
    'the page gets a state and a quit, and nothing else');
  const app = read('public/app.js');
  assert.match(app, /const shellWindow = window\.videodyneDesktop\?\.window;/, 'a browser tab has no shellWindow');
  assert.match(app, /if \(shellWindow\) \{/, 'so the whole block never runs there');
  assert.match(app, /tvExitChip\.classList\.toggle\('hidden', !tv \|\| !picture\)/, 'the chip is the picture\'s, the footer button the guide\'s');
  assert.match(app, /const tv = winState\.kiosk, picture = !!document\.fullscreenElement;/, 'a fullscreen desktop is drawn a power button it does not need');
  assert.match(read('public/index.html'), /<button id="tvExit" class="hidden">/, 'and it is hidden before any script runs');
});

