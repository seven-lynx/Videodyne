import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveKey, PLAYING, BROWSING, SHARED, CARD, VOLUME_STEP, SEEK_STEP } from '../public/keymap.js';

// The web player's key map is one exported table (`public/keymap.js`, D4) so this file can prove every
// key resolves to its action. The listener itself cannot be tested - `public/app.js` reads the document
// as it loads - and `test/guide-chips.test.js` reads app.js as text only because a filter is a string: a
// mapping is not, so a wrong entry is a key that does nothing or does the wrong thing, silently, in every
// client that shares the surface.

const press = (key, ctx = {}) => resolveKey(key, ctx);

test('every key in the table resolves to the action the table gives it', () => {
  const cases = [[PLAYING, { playing: true }], [BROWSING, { playing: false }], [SHARED, { playing: true }], [SHARED, { playing: false }], [CARD, { card: true }]];
  for (const [table, ctx] of cases) {
    for (const [key, [action, step]] of Object.entries(table)) {
      assert.deepEqual(press(key, ctx), { action, step }, `${key} does not resolve to ${action} with ${JSON.stringify(ctx)}`);
    }
  }
});

test('with a channel on screen the arrows read like a remote (D1)', () => {
  assert.deepEqual(press('ArrowUp', { playing: true }), { action: 'volume', step: 1 }, 'Up is louder');
  assert.deepEqual(press('ArrowDown', { playing: true }), { action: 'volume', step: -1 }, 'Down is quieter');
  assert.deepEqual(press('ArrowLeft', { playing: true }), { action: 'channel', step: -1 }, 'Left is the previous channel');
  assert.deepEqual(press('ArrowRight', { playing: true }), { action: 'channel', step: 1 }, 'Right is the next one');
  assert.deepEqual(Object.values(PLAYING).filter(([a]) => a.startsWith('browse')), [], 'and neither arrow still moves the guide');
});

test('with nothing playing the old arrows still browse, which is the alias for a release (Q3)', () => {
  assert.deepEqual(press('ArrowUp', { playing: false }), { action: 'browse-channel', step: -1 });
  assert.deepEqual(press('ArrowDown', { playing: false }), { action: 'browse-channel', step: 1 });
  assert.deepEqual(press('ArrowLeft', { playing: false }), { action: 'browse-programme', step: -1 });
  assert.deepEqual(press('ArrowRight', { playing: false }), { action: 'browse-programme', step: 1 });
  assert.deepEqual(Object.values(BROWSING).filter(([a]) => a === 'volume' || a === 'channel'), [], 'and no arrow is the player\'s yet');
});

test('PageUp and PageDown still step the channel either way, the alias that survives (Q3)', () => {
  for (const playing of [true, false]) {
    assert.deepEqual(press('PageUp', { playing }), { action: 'channel', step: -1 });
    assert.deepEqual(press('PageDown', { playing }), { action: 'channel', step: 1 });
  }
});

test('seek moved off Left/Right onto , and . (D2)', () => {
  assert.deepEqual(press(',', { playing: true }), { action: 'seek', step: -SEEK_STEP });
  assert.deepEqual(press('.', { playing: true }), { action: 'seek', step: SEEK_STEP });
  assert.equal(press('ArrowLeft', { playing: true }).action, 'channel', 'Left no longer rewinds');
  assert.equal(press('.', { playing: false }), null, 'and nothing seeks with nothing playing');
});

test('a digit is a channel number, and only a bare digit is', () => {
  assert.deepEqual(press('5'), { action: 'digit', step: 5 });
  assert.deepEqual(press('0'), { action: 'digit', step: 0 });
  for (const key of ['F5', '55', 'n', 'Escape', '']) assert.equal(press(key), null, `${key || '(empty)'} is not a channel number`);
});

test('no key fires inside an input or behind the setup dialog', () => {
  for (const key of ['ArrowUp', ' ', 's', '5', 'Enter']) {
    assert.equal(press(key, { typing: true, playing: true }), null, `${key} was taken from a text field`);
    assert.equal(press(key, { modal: true, playing: true }), null, `${key} was taken from the dialog`);
  }
});

// K2: the guide's row opens a card instead of changing the channel, so Enter has to mean two things and the
// card has to be the thing that tells them apart. Both assertions below are the ones the row's old `tune`
// could not satisfy: a click that changed the channel had nothing to open, and Esc was no key at all.
test('Enter opens the programme the guide is on, and watches it from the card (K2)', () => {
  assert.equal(press('Enter', { playing: false }).action, 'open-card', 'a cold guide: Enter asks about the row');
  assert.equal(press('Enter', { playing: true }).action, 'tune', 'a channel on screen: Enter is still one press');
  assert.equal(SHARED.Enter, undefined, 'Enter is not the same either way, so it is not in the mode-free table');
  assert.equal(Object.values(BROWSING).filter(([a]) => a === 'tune').length, 0, 'and nothing else on the guide tunes');
});

test('the card claims Enter and Esc, and hands every other key back to the guide (K2)', () => {
  assert.equal(press('Enter', { card: true, playing: false }).action, 'tune', 'Enter inside the card watches the programme it describes');
  assert.equal(press('Escape', { card: true }).action, 'close-card', 'Esc puts the card away');
  assert.equal(press('Escape'), null, 'only with a card open: on the guide at large Esc is still no one\'s key');
  assert.deepEqual(press('ArrowDown', { card: true, playing: false }), { action: 'browse-channel', step: 1 }, 'the arrows still browse, so the card follows the selection');
  assert.deepEqual(press('5', { card: true }), { action: 'digit', step: 5 }, 'and a channel number is still a channel number');
});

test('the volume step lands on whole percent, which is what the banner reads back', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => Math.round(n * VOLUME_STEP * 100)), [5, 10, 15, 20, 25]);
});
