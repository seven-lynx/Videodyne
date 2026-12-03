import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveKey, PLAYER, GUIDE, SHARED, CARD, VOLUME_STEP, SEEK_STEP } from '../public/keymap.js';

// The web player's key map is one exported table (`public/keymap.js`, D4) so this file can prove every
// key resolves to its action. The listener itself cannot be tested - `public/app.js` reads the document
// as it loads - and `test/guide-chips.test.js` reads app.js as text only because a filter is a string: a
// mapping is not, so a wrong entry is a key that does nothing or does the wrong thing, silently, in every
// client that shares the surface.

const press = (key, ctx = {}) => resolveKey(key, ctx);

test('every key in the table resolves to the action the table gives it', () => {
  const cases = [[PLAYER, { fullscreen: true }], [GUIDE, {}], [SHARED, { fullscreen: true }], [SHARED, {}], [CARD, { card: true }]];
  for (const [table, ctx] of cases) {
    for (const [key, [action, step]] of Object.entries(table)) {
      assert.deepEqual(press(key, ctx), { action, step }, `${key} does not resolve to ${action} with ${JSON.stringify(ctx)}`);
    }
  }
});

// The owner's rule, and the reason the mode is "fullscreen" and not "playing": with the picture filling the
// screen there is no guide to move around, so the arrows are the player's - and the banner therefore always
// describes the video actually on screen, never a selection nobody can see.
test('fullscreen reads like a set-top box: Up/Down step the channel, Left/Right scrub', () => {
  assert.deepEqual(press('ArrowUp', { fullscreen: true }), { action: 'channel', step: 1 }, 'Up is the next channel');
  assert.deepEqual(press('ArrowDown', { fullscreen: true }), { action: 'channel', step: -1 }, 'Down is the one before it');
  assert.deepEqual(press('ArrowLeft', { fullscreen: true }), { action: 'seek', step: -SEEK_STEP }, 'Left rewinds');
  assert.deepEqual(press('ArrowRight', { fullscreen: true }), { action: 'seek', step: SEEK_STEP }, 'Right fast-forwards');
  assert.deepEqual(Object.values(PLAYER).filter(([a]) => a.startsWith('browse')), [], 'and no arrow moves the guide behind the picture');
});

test('with the guide on screen the arrows move around it, and none of them is the player\'s', () => {
  assert.deepEqual(press('ArrowUp', {}), { action: 'browse-channel', step: -1 });
  assert.deepEqual(press('ArrowDown', {}), { action: 'browse-channel', step: 1 });
  assert.deepEqual(press('ArrowLeft', {}), { action: 'browse-programme', step: -1 });
  assert.deepEqual(press('ArrowRight', {}), { action: 'browse-programme', step: 1 });
  assert.deepEqual(Object.values(GUIDE).filter(([a]) => a === 'volume' || a === 'channel' || a === 'seek'), [], 'no guide key is a player key');
});

test('the volume is - and + in either mode, and no arrow is (owner)', () => {
  for (const fullscreen of [true, false]) {
    assert.deepEqual(press('-', { fullscreen }), { action: 'volume', step: -1 });
    assert.deepEqual(press('+', { fullscreen }), { action: 'volume', step: 1 });
  }
  assert.deepEqual(press('_', {}), { action: 'volume', step: -1 }, 'Shift+minus is the same key');
  assert.deepEqual(press('=', { fullscreen: true }), { action: 'volume', step: 1 }, 'and so is plus on a bare keyboard');
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    for (const fullscreen of [true, false]) assert.notEqual(press(key, { fullscreen }).action, 'volume', `${key} is not the volume`);
  }
});

test('seek is the horizontal arrows in fullscreen, and , / . in either mode', () => {
  assert.deepEqual(press('ArrowLeft', { fullscreen: true }), { action: 'seek', step: -SEEK_STEP });
  assert.deepEqual(press('ArrowRight', { fullscreen: true }), { action: 'seek', step: SEEK_STEP });
  assert.deepEqual(press(',', {}), { action: 'seek', step: -SEEK_STEP }, 'the guide keeps them too, for what is paused');
  assert.deepEqual(press('.', {}), { action: 'seek', step: SEEK_STEP });
});

test('PageUp and PageDown step the channel in either mode', () => {
  for (const fullscreen of [true, false]) {
    assert.deepEqual(press('PageUp', { fullscreen }), { action: 'channel', step: -1 });
    assert.deepEqual(press('PageDown', { fullscreen }), { action: 'channel', step: 1 });
  }
});

test('a digit is a channel number, and only a bare digit is', () => {
  assert.deepEqual(press('5'), { action: 'digit', step: 5 });
  assert.deepEqual(press('0'), { action: 'digit', step: 0 });
  for (const key of ['F5', '55', 'n', 'Escape', '']) assert.equal(press(key), null, `${key || '(empty)'} is not a channel number`);
});

test('no key fires inside an input or behind the setup dialog', () => {
  for (const key of ['ArrowUp', 'ArrowLeft', '-', ' ', 's', '5', 'Enter']) {
    assert.equal(press(key, { typing: true, fullscreen: true }), null, `${key} was taken from a text field`);
    assert.equal(press(key, { modal: true, fullscreen: true }), null, `${key} was taken from the dialog`);
  }
});

// K2: the guide's row opens a card instead of changing the channel, so Enter has to mean two things and the
// card has to be the thing that tells them apart. Both assertions below are the ones the row's old `tune`
// could not satisfy: a click that changed the channel had nothing to open, and Esc was no key at all.
test('Enter opens the programme the guide is on, and watches it from the card (K2)', () => {
  assert.equal(press('Enter', {}).action, 'open-card', 'the guide: Enter asks about the row');
  assert.equal(press('Enter', { fullscreen: true }).action, 'tune', 'fullscreen: Enter is still one press');
  assert.equal(SHARED.Enter, undefined, 'Enter is not the same either way, so it is not in the mode-free table');
  assert.equal(Object.values(GUIDE).filter(([a]) => a === 'tune').length, 0, 'and nothing else on the guide tunes');
});

test('the card claims Enter and Esc, and hands every other key back to the guide (K2)', () => {
  assert.equal(press('Enter', { card: true }).action, 'tune', 'Enter inside the card watches the programme it describes');
  assert.equal(press('Escape', { card: true }).action, 'close-card', 'Esc puts the card away');
  assert.equal(press('Escape'), null, 'only with a card open: on the guide at large Esc is still no one\'s key');
  assert.deepEqual(press('ArrowDown', { card: true }), { action: 'browse-channel', step: 1 }, 'the arrows still browse, so the card follows the selection');
  assert.deepEqual(press('5', { card: true }), { action: 'digit', step: 5 }, 'and a channel number is still a channel number');
});

test('the volume step lands on whole percent, which is what the banner reads back', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => Math.round(n * VOLUME_STEP * 100)), [5, 10, 15, 20, 25]);
});
