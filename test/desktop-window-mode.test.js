import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mode from '../desktop/window-mode.js';

// A desktop media player carries two window modes: always on top, and minimal mode - the small
// picture-and-transport window VLC and Windows Media Player both offer. The rules live in
// desktop/window-mode.js, which requires no `electron`, and this is what drives them without a display.
// The parts that need a window (the menu, setAspectRatio, the body class the page draws) are read as text
// from main.js and the page, the way desktop-window.test.js reads them: a pure module cannot reach into
// main.js, and a window needs Electron, a display and a window manager.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('always on top is on only for a real true', () => {
  assert.equal(mode.alwaysOnTop(), false, 'a fresh profile does not float');
  assert.equal(mode.alwaysOnTop({}), false);
  assert.equal(mode.alwaysOnTop({ aot: false }), false);
  assert.equal(mode.alwaysOnTop({ aot: true }), true, 'the one value that floats it');
  assert.equal(mode.alwaysOnTop({ aot: 'yes' }), false, 'a string is not the answer');
  assert.equal(mode.alwaysOnTop({ aot: 1 }), false, 'and neither is a number');
  assert.equal(mode.alwaysOnTop({ embedded: true, lan: true }), false, 'the other keys are none of its business');
});

test('minimal mode is off unless the profile asks, and never under TV mode', () => {
  assert.equal(mode.minimalOnStart(), false, 'a desktop is the default machine');
  assert.equal(mode.minimalOnStart({}), false);
  assert.equal(mode.minimalOnStart({ min: true }), true, 'the one value that opens small');
  assert.equal(mode.minimalOnStart({ min: 'true' }), false, 'only a real true is small');
  assert.equal(mode.minimalOnStart({ min: true, kiosk: true }), false, 'a full screen has no guide to hide');
  assert.equal(mode.minimalOnStart({ fit: false }), false, 'fitting the layout is not a mode');
});

test('the normal window is what the profile saved, or the size it has always opened at', () => {
  assert.deepEqual(mode.sizeFor('normal', {}), { width: 1280, height: 760 }, 'the size create() has always used');
  assert.deepEqual(mode.sizeFor('normal', { w: 1600, h: 900 }), { width: 1600, height: 900 }, 'the remembered size');
  assert.deepEqual(mode.sizeFor('normal', { w: 0, h: 900 }), { width: 1280, height: 900 }, 'a zero is not a size');
  assert.deepEqual(mode.sizeFor('normal', { w: 'wide', h: -1 }), { width: 1280, height: 760 }, 'nor is a word');
});

test('the minimal window is small and 16:9, and never wider than the normal one', () => {
  assert.deepEqual(mode.sizeFor('minimal', {}), { width: 720, height: 405 }, 'a channel inside a title bar');
  assert.equal(mode.MINIMAL.width / mode.MINIMAL.height, mode.ASPECT.width / mode.ASPECT.height, 'the default is the shape');
  assert.deepEqual(mode.sizeFor('minimal', { w: 800, h: 600 }), { width: 720, height: 405 },
    'a normal window narrower than 720 is not upscaled by going small');
  assert.deepEqual(mode.sizeFor('minimal', { minSize: { width: 960, height: 540 } }), { width: 960, height: 540 },
    'a size the viewer dragged to is the size it comes back at');
  assert.deepEqual(mode.sizeFor('minimal', { minSize: { width: 10, height: 10 } }), { width: 320, height: 180 },
    'and it never goes below a picture');
});

test('entering minimal mode does not overwrite where the normal window was', () => {
  const normal = { embedded: true, w: 1600, h: 900 };
  const small = mode.remember(normal, 'minimal', { width: 720, height: 405 });
  assert.deepEqual(small, { embedded: true, w: 1600, h: 900, minSize: { width: 720, height: 405 } },
    'the small size is its own key');
  assert.equal(small.w, 1600, 'the normal width is still there');
  assert.deepEqual(small.minSize, { width: 720, height: 405 });
  const moved = mode.remember(small, 'minimal', { width: 900, height: 506 });
  assert.deepEqual(moved, { embedded: true, w: 1600, h: 900, minSize: { width: 900, height: 506 } },
    'and the small window remembers the size it was dragged to');
});

test('leaving minimal mode restores the normal size, and stays left', () => {
  const saved = { embedded: true, w: 1600, h: 900, min: true, minSize: { width: 720, height: 405 } };
  const { profile, size } = mode.restoreOnLeave(saved);
  assert.deepEqual(size, { width: 1600, height: 900 }, 'the size the viewer left, not the small one');
  assert.equal(profile.min, false, 'the next start is not small');
  assert.deepEqual(profile.minSize, { width: 720, height: 405 }, 'the small size is kept for the next time');
  assert.equal(profile.w, 1600, 'and the normal size is untouched');
  const fresh = mode.restoreOnLeave({ min: true });
  assert.deepEqual(fresh.size, { width: 1280, height: 760 }, 'a profile with no normal size restores the default');
  assert.equal(fresh.profile.min, false);
});

test('a normal window remembers its own size, and a broken size changes nothing', () => {
  assert.deepEqual(mode.remember({ w: 1, h: 2 }, 'normal', { width: 1280, height: 760 }), { w: 1280, h: 760 });
  const kept = { w: 1280, h: 760, min: false };
  assert.deepEqual(mode.remember(kept, 'normal', { width: NaN, height: 0 }), kept, 'a nonsense size is dropped, not saved');
  assert.deepEqual(mode.remember(kept, 'normal'), kept, 'no size at all is not a crash');
});

test('always on top is applied before the page loads, from the profile', () => {
  const main = read('desktop/main.js');
  assert.match(main, /const windowMode = require\('\.\/window-mode'\)/, 'the rule is imported, not copied');
  assert.match(main, /alwaysOnTop: windowMode\.alwaysOnTop\(st\)/, 'the window is built floating, not floated a frame later');
  assert.match(main, /function setAlwaysOnTop\(on\) \{[\s\S]{0,400}save\(\{ \.\.\.load\(\), aot: !!on \}\);\n\s*win\.setAlwaysOnTop/, 'one writer saves and applies');
});

test('the title bar right-click menu and the tray both carry the switch', () => {
  const main = read('desktop/main.js');
  assert.match(main, /win\.on\('system-context-menu', \(event\) => \{ event\.preventDefault\(\); buildWindowMenu\(\)\.popup\(\{ window: win \}\); \}\)/,
    'the system menu is replaced, not doubled');
  assert.match(main, /label: 'Always on top', type: 'checkbox', checked: win\.isAlwaysOnTop\(\), click: \(item\) => setAlwaysOnTop\(item\.checked\) \}/,
    'the row reads the window and writes through the one setter');
  const tray = main.slice(main.indexOf('function updateTray()'), main.indexOf('// The tray\'s own image'));
  assert.match(tray, /label: 'Always on top', type: 'checkbox'/, 'the tray carries the same switch');
  assert.match(main, /label: 'Always on top', type: 'checkbox', checked: windowMode\.alwaysOnTop\(load\(\)\)/, 'and so does the menu bar');
  assert.match(main, /win\.on\('always-on-top-changed',/, 'a window told from elsewhere writes what it was told');
});

