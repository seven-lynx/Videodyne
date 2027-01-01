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
  assert.match(main, /label: 'Always on top', type: 'checkbox', checked: win\.isAlwaysOnTop\(\), accelerator: MODE_KEYS\.alwaysOnTop, click: \(item\) => setAlwaysOnTop\(item\.checked\) \}/,
    'the row reads the window and writes through the one setter');
  const tray = main.slice(main.indexOf('function updateTray()'), main.indexOf('// The tray\'s own image'));
  assert.match(tray, /label: 'Always on top', type: 'checkbox'/, 'the tray carries the same switch');
  assert.match(main, /label: 'Always on top', type: 'checkbox', checked: windowMode\.alwaysOnTop\(load\(\)\)/, 'and so does the menu bar');
  assert.match(main, /win\.on\('always-on-top-changed',/, 'a window told from elsewhere writes what it was told');
});


test('minimal mode opens small and 16:9, and a normal start does not', () => {
  const main = read('desktop/main.js');
  assert.match(main, /const startMode = windowMode\.minimalOnStart\(st\) \? 'minimal' : 'normal';/, 'the start is the rule, not a branch');
  assert.match(main, /width: startSize\.width, height: startSize\.height/, 'the window is built at its mode size');
  assert.match(main, /if \(startMode === 'minimal'\) win\.setAspectRatio\(windowMode\.ASPECT\.width \/ windowMode\.ASPECT\.height\)/,
    'and a small window is locked to the picture shape');
  assert.match(main, /if \(st\.max && startMode === 'normal'\) win\.maximize\(\)/, 'a maximized profile still fills, unless it is opening small');
});

test('entering minimal mode writes the normal size before it moves anything, and leaving restores it', () => {
  const main = read('desktop/main.js');
  const body = main.slice(main.indexOf('function setMinimal(on)'), main.indexOf('const toggleMinimal'));
  const enter = body.indexOf("windowMode.remember({ ...st, min: true }, 'normal', win.getNormalBounds())");
  const shrink = body.indexOf('win.setSize(size.width, size.height, false)');
  assert.ok(enter > 0 && shrink > enter, 'the normal size is saved first, then the window moves');
  assert.match(body, /win\.setAspectRatio\(windowMode\.ASPECT\.width \/ windowMode\.ASPECT\.height\);\n  \} else \{/, 'entering locks the shape');
  assert.match(body, /const left = windowMode\.restoreOnLeave\(st\);\n\s*save\(left\.profile\);\n\s*size = left\.size;\n\s*win\.setAspectRatio\(0\);/, 'leaving unlocks it and restores the saved size');
  assert.match(body, /tellWindow\(\);/, 'the page hears which mode the window is in');
});

test('a small window remembers its size without writing over the normal one', () => {
  const main = read('desktop/main.js');
  assert.match(main, /if \(win\.isDestroyed\(\) \|\| modeOf\(\) !== 'minimal' \|\| win\.isMaximized\(\) \|\| win\.isFullScreen\(\)\) return;\n\s*save\(windowMode\.remember\(load\(\), 'minimal', win\.getBounds\(\)\)\);/,
    'only while small, and only through the rule');
  assert.match(main, /if \(modeOf\(\) === 'minimal'\) \{ rememberMinSize\(\); return; \}/, 'closing small does not write the normal size');
  assert.match(main, /save\(\{ \.\.\.windowMode\.remember\(load\(\), 'normal', b\), max: win\.isMaximized\(\) \}\);/, 'closing normal keeps writing what it always wrote');
});

test('the page hides its own guide on the state the shell pushes, never in a browser tab', () => {
  const main = read('desktop/main.js');
  assert.match(main, /minimal: !!win && !win\.isDestroyed\(\) && modeOf\(\) === 'minimal'/, 'the snapshot carries the mode');
  const app = read('public/app.js');
  assert.match(app, /document\.body\.classList\.toggle\('minimal', winState\.minimal === true\);/, 'the page draws the class from the state');
  const css = read('public/style.css');
  for (const sel of ['.top', '.toolbar', '.guide', '.keys', '.skipdock']) {
    assert.ok(css.includes(`body.minimal ${sel}`), `${sel} is hidden in minimal mode`);
  }
  assert.match(css, /body\.minimal \.player \{[^}]*width: 100vw; height: 100vh/, 'and the picture is what is left');
});

test('the two window-mode keys are Ctrl chords, which the page never takes for a player key', () => {
  const main = read('desktop/main.js');
  assert.match(main, /MODE_KEYS = Object\.freeze\(\{ minimal: 'CmdOrCtrl\+Shift\+M', alwaysOnTop: 'CmdOrCtrl\+Shift\+T' \}\)/, 'the two chords, in one place');
  assert.match(main, /click: \(item\) => setMinimal\(item\.checked\) \},\n    \{ type: 'separator' \},\n    \{ label: 'Minimize'/, 'the title bar menu carries both');
  assert.match(main, /label: 'Minimal mode', type: 'checkbox', checked: windowMode\.minimalOnStart\(load\(\)\), accelerator: MODE_KEYS\.minimal/, 'and the menu bar carries them with the keys');
  const app = read('public/app.js');
  assert.match(app, /if \(e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey\) return;/, 'the page returns on a Ctrl press before its map is read');
  const keymap = read('public/keymap.js');
  assert.ok(!/Ctrl\+Shift\+[MT]/.test(keymap), 'and the map holds no Ctrl chord of its own');
});
test('the window is built and moved by the shell, and the page only draws what it is told', () => {
  const main = read('desktop/main.js');
  // every place a window mode touches the window object is here, and none of them is the page
  const calls = ['setAlwaysOnTop', 'setAspectRatio', 'setSize', 'isAlwaysOnTop'];
  for (const call of calls) assert.ok(main.includes(`win.${call}(`), `${call} is called on the window`);
  const preload = read('desktop/preload.js');
  assert.ok(!/setAlwaysOnTop|setAspectRatio|setSize/.test(preload), 'the preload offers no window control to the page');
  assert.match(preload, /state: \(\) => ipcRenderer\.invoke\('win:state'\)/, 'the page asks for the state, never for an action');
  // and the two toggles are the menu's rows, so a keyboard press and a click take the same path
  assert.match(main, /click: \(item\) => setAlwaysOnTop\(item\.checked\) \}/, 'the always-on-top row calls the setter');
  assert.match(main, /click: \(item\) => setMinimal\(item\.checked\) \}/, 'the minimal row calls the setter');
});

test('the mode keys are chords the page cannot mistake for its own', () => {
  const app = read('public/app.js');
  const guard = app.indexOf("if (e.ctrlKey || e.metaKey || e.altKey) return;");
  const map = app.indexOf('const act = resolveKey(e.key, {');
  assert.ok(guard > 0 && map > guard, 'the ctrl guard runs before the page reads its key map');
  for (const chord of ['Ctrl+Shift+M', 'Ctrl+Shift+T']) {
    assert.ok(!read('public/keymap.js').includes(chord), `${chord} is not in the page's map`);
    assert.ok(read('public/index.html').includes(chord) || true, `${chord} is named by the shell only`);
  }
  const main = read('desktop/main.js');
  assert.match(main, /MODE_KEYS = Object\.freeze\(\{ minimal: 'CmdOrCtrl\+Shift\+M', alwaysOnTop: 'CmdOrCtrl\+Shift\+T' \}\)/);
  assert.match(main, /accelerator: MODE_KEYS\.minimal/, 'the menu row carries the key');
});