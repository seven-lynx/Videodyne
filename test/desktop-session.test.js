import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import session from '../desktop/session.js';

// Closing the window used to hide it and nothing else, so this window's stream went on playing - picture and
// sound - and the only way to end it was Quit, which also took the guide off air for every TV. The rule is
// one line (desktop/session.js), and the three places that have to agree with it are read here as text: a
// pure module cannot reach into main.js, and a window needs Electron to exist at all.
//
// The same seam carries the fullscreen rule: the player takes the whole window fullscreen on a tune, Windows
// takes the caption and the resize border with it, and `Esc` - the exit every browser gives - was one the
// shell never had.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('a window with its own server hides and leaves its viewer; quitting really closes', () => {
  assert.equal(session.closeAction({ embedded: true, quitting: false }), 'hide-and-leave');
  assert.equal(session.closeAction({ embedded: true, quitting: true }), 'close',
    'Quit stops the server, so the window goes too - the close handler must not preventDefault it');
  assert.equal(session.closeAction({ embedded: false, quitting: false }), 'close',
    'a window pointed at another machine has nothing to keep alive');
  assert.equal(session.closeAction(), 'close', 'no arguments is the plain close');
});

test('main tells the page before it hides, and the page stops playing', () => {
  const main = read('desktop/main.js');
  const at = main.indexOf("win.on('close'");
  assert.ok(at > 0, 'the close handler exists');
  const handler = main.slice(at, at + 500);
  assert.match(handler, /closeAction\(\{ embedded: !!server, quitting \}\)/, 'the rule decides, not an inline condition');
  const sent = handler.indexOf('send(LEAVE_CHANNEL)');
  assert.ok(sent > 0, 'the page is told');
  assert.ok(sent < handler.indexOf('win.hide()'), 'and told before the window goes away');
  assert.match(read('desktop/preload.js'), /onLeave:/, 'preload exposes the message');
  assert.match(read('public/app.js'), /onLeave\?\.\(\(\) => stopPlaying\(\)\)/, 'and the page stops its stream');
});

test('the tray image ships in the package that loads it', () => {
  // `build/` is buildResources: it names the .exe's icon and is never packed, so a tray built from
  // build/icon.png was an empty image at runtime - a blank space on the taskbar. The image lives in
  // assets/, it is named in `files:`, and main.js reads it with fs, which sees inside app.asar.
  const yml = read('packaging/electron-builder.yml');
  const block = (/^files:\n((?:\s+- .*\n|\s*# .*\n)+)/m.exec(yml) || [, ''])[1];
  assert.match(block, /^\s+- assets\/\*\*\/\*$/m, 'assets/ is part of the app');
  assert.ok(fs.existsSync(path.join(ROOT, 'desktop', 'assets', 'tray.png')), 'and the image is in the tree');
  assert.ok(fs.existsSync(path.join(ROOT, 'desktop', 'assets', 'tray@2x.png')), 'and the 2x drawing beside it');
  const main = read('desktop/main.js');
  assert.match(main, /createFromBuffer\(fs\.readFileSync\(path\.join\(__dirname, 'assets', name\)\)\)/,
    'read through fs: nativeImage.createFromPath does not reach inside an asar');
  for (const name of ['tray.png', 'tray@2x.png']) {
    assert.ok(main.includes(`scaled('${name}'`), `${name} is read by the shell`);
  }
  assert.match(main, /addRepresentation\(\{ scaleFactor: 2, width: size \* 2, height: size \* 2,/,
    'the 2x drawing is a representation, so a 200 percent taskbar gets it rather than a stretched 32');
});

test('Escape leaves whatever fullscreen the shell is in', () => {
  assert.equal(session.escapeAction(), 'none', 'nothing fullscreen: Escape is the page\'s (it closes the Setup overlay)');
  assert.equal(session.escapeAction({ windowFullscreen: true }), 'window',
    'F11: there is no page fullscreen to release, so only the shell can bring the title bar back');
  assert.equal(session.escapeAction({ pageFullscreen: true }), 'page',
    'the player: its own exit is the one that also releases the window');
  assert.equal(session.escapeAction({ windowFullscreen: true, pageFullscreen: true }), 'page',
    'a page fullscreen IS a window fullscreen in Electron - one exit, not two');
});

test('the shell wires Escape, and the window follows the page out of fullscreen', () => {
  const main = read('desktop/main.js');
  // Tuning a channel enters fullscreen by itself (fullscreen-on-select, the default), and the page's own G
  // and F only ever release a `#player` fullscreen: a window F11 took fullscreen had no exit on screen at
  // all, and the caption - the close button - goes with it.
  assert.match(main, /win\.webContents\.on\('leave-html-full-screen', \(\) => \{\n\s+htmlFullscreen = false;\n\s+if \(!win\.isDestroyed\(\) && win\.isFullScreen\(\)\) win\.setFullScreen\(false\);/,
    'a page that leaves on its own must not leave the window borderless');
  assert.match(main, /let htmlFullscreen = false;/, 'main tracks the page\'s fullscreen, to tell the two apart');
  const at = main.indexOf("on('before-input-event'");
  assert.ok(at > 0, 'the shell sees Escape before the page does');
  const handler = main.slice(at, at + 500);
  assert.match(handler, /escapeAction\(\{ windowFullscreen: win\.isFullScreen\(\), pageFullscreen: htmlFullscreen \}\)/,
    'the rule decides, not an inline condition');
  assert.doesNotMatch(handler, /preventDefault/, 'the page still gets its own Escape');
});
