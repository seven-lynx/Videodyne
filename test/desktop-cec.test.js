import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cec from '../desktop/cec.js';

// A television's remote reaches a Raspberry Pi over HDMI-CEC and nothing else: Chromium has no CEC of its
// own, the kernel exposes the bus, and `cec-client` prints one line per button. That line is all this reads
// (desktop/cec.js), and the press is handed back to the page as a key - so the mapping is what decides
// whether a couch can drive the guide, and it is the one part of the chain a machine without a television
// can still test.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('a button press is read out of the line cec-client prints', () => {
  assert.equal(cec.parseCecLine('DEBUG: [ 82270] key pressed: up (1) current(ff) duration(0)'), 'up');
  assert.equal(cec.parseCecLine('DEBUG: [ 82359] key pressed: select (0) current(ff) duration(0)'), 'select');
  assert.equal(cec.parseCecLine('key pressed: channel up (48)'), 'channel up', 'two words are one button');
});

test('a coloured key keeps its own brackets, and everything else is not a press', () => {
  // the coloured keys carry parentheses of their own: the name runs to the last (number), not the first
  assert.equal(cec.parseCecLine('DEBUG: [ 82270] key pressed: F1 (blue) (71) current(ff) duration(0)'), 'f1 (blue)');
  assert.equal(cec.parseCecLine('DEBUG: [ 82359] key released: up (1) D:89ms'), '', 'a TV that sends both must not press twice');
  assert.equal(cec.parseCecLine('TRAFFIC: [ 82359] >> 01:8b:71'), '', 'bus traffic is not a button');
  assert.equal(cec.parseCecLine(''), '');
  assert.equal(cec.parseCecLine(undefined), '', 'no line at all is not a crash');
});

test('every button a remote offers lands on a key the page already answers', () => {
  const cases = {
    up: 'Up', down: 'Down', left: 'Left', right: 'Right', // the player's, or the guide's, depending what is on screen
    select: 'Return', exit: 'Escape',
    play: 'Space', pause: 'Space', stop: 's',
    forward: '.', backward: ',', 'channel up': 'PageUp', 'channel down': 'PageDown',
    info: 'i', 'root menu': 'g',
  };
  for (const [button, key] of Object.entries(cases)) {
    assert.deepEqual(cec.cecPress(button), { key }, `${button} presses ${key}`);
  }
});

test('the power button takes the same way out as the on-screen control', () => {
  assert.deepEqual(cec.cecPress('standby'), { action: 'quit' });
  assert.deepEqual(cec.cecPress('power'), { action: 'quit' });
  // and it is the same rule, not a second one: two presses are still what quits (desktop/window.js)
  assert.equal(cec.cecPress('standby').key, undefined, 'a quit is not a key');
});

test('a button the page has no use for is dropped, not guessed at', () => {
  assert.equal(cec.cecPress('red'), null);
  assert.equal(cec.cecPress('volume up'), null, 'the television keeps its own volume');
  assert.equal(cec.cecPress(''), null);
  assert.equal(cec.cecPress(undefined), null);
});

test('the shell reads the bus, claims a playback address, and stops with the app', () => {
  const main = read('desktop/main.js');
  assert.match(main, /const \{ CEC_ARGS, parseCecLine, cecPress \} = require\('\.\/cec'\)/, 'the reading is imported, not copied');
  assert.match(main, /spawn\('cec-client', CEC_ARGS, \{ stdio: \['ignore', 'pipe', 'ignore'\] \}\)/, 'read only: the bus is not for talking');
  assert.deepEqual([...cec.CEC_ARGS], ['-t', 'p', '-d', '1'], '-t p claims a playback device, so the TV addresses its remote to us');
  assert.match(main, /win\.webContents\.sendInputEvent\(\{ type: 'keyDown', keyCode \}\)/, 'the press becomes a key event on the window');
  assert.match(main, /if \(press\.action === 'quit'\) requestQuit\(\);/, 'the power button goes through the one exit rule');
  assert.match(main, /cecBuffer = lines\.pop\(\) \|\| ''/, 'a line arriving in two chunks is one press, not two');
  assert.match(main, /cec\.on\('error', \(e\) => \{/, 'a machine without cec-client logs and carries on');
  assert.match(main, /app\.on\('will-quit', \(\) => \{ try \{ if \(cec\) cec\.kill\(\); \}/, 'and the reader does not outlive the app');
});
