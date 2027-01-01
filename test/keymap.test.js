import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveKey, PLAYER, GUIDE, SHARED, CARD, FOCUS, ONDEMAND, FILM, RESUME, NEXTUP, VOLUME_STEP, SEEK_STEP } from '../public/keymap.js';
import { classifyControl } from '../public/keymap.js';

// The web player's key map is one exported table (`public/keymap.js`, D4) so this file can prove every
// key resolves to its action. The listener itself cannot be tested - `public/app.js` reads the document
// as it loads - and `test/guide-chips.test.js` reads app.js as text only because a filter is a string: a
// mapping is not, so a wrong entry is a key that does nothing or does the wrong thing, silently, in every
// client that shares the surface.

const press = (key, ctx = {}) => resolveKey(key, ctx);

test('every key in the table resolves to the action the table gives it', () => {
  const cases = [[PLAYER, { fullscreen: true }], [GUIDE, {}], [SHARED, { fullscreen: true }], [SHARED, {}], [CARD, { card: true }], [FOCUS, { focus: true }], [ONDEMAND, { ondemand: true }], [FILM, { film: true }], [RESUME, { prompt: true }], [NEXTUP, { nextup: true }]];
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

// #220: a television's remote has no Tab key, so the Setup dialog gets a declared walk - Up/Down between
// rows, Left/Right inside one, Return activates and Escape closes - and a text field still keeps its keys
// instead of having them swallowed by the walk.
test('the Setup dialog walks its rows from the arrows, Return activates and Escape closes', () => {
  assert.deepEqual(press('ArrowDown', { focus: true }), { action: 'focus-row', step: 1 }, 'Down is the next row');
  assert.deepEqual(press('ArrowUp', { focus: true }), { action: 'focus-row', step: -1 }, 'Up is the row before it');
  assert.deepEqual(press('ArrowRight', { focus: true }), { action: 'focus-item', step: 1 }, 'Right is the next control in the row');
  assert.deepEqual(press('ArrowLeft', { focus: true }), { action: 'focus-item', step: -1 }, 'Left is the control before it');
  assert.deepEqual(press('Return', { focus: true }), { action: 'activate', step: 0 }, 'a remote select presses what is focused');
  assert.deepEqual(press('Enter', { focus: true }), { action: 'activate', step: 0 }, 'Enter is the same press on a keyboard');
  assert.deepEqual(press('Escape', { focus: true }), { action: 'close-dialog', step: 0 }, 'Escape closes the dialog');
  // #551: a text field inside the dialog is no longer a trap - the caret keeps Left/Right, but Up/Down
  // walk to the next and previous row so a remote reaches the end of the panel; Enter and Escape walk too.
  for (const key of ['Return', 'Enter', 'Escape']) {
    assert.notEqual(press(key, { focus: true, typing: true }), null, `${key} walks even with a text field focused`);
  }
  assert.notEqual(press('ArrowDown', { focus: true, typing: true }), null, 'Down walks off a focused text field');
  assert.equal(press('ArrowLeft', { focus: true, typing: true, control: control({ tag: 'INPUT', type: 'text' }) }), null, 'but Left is the caret, so the field keeps it');
  assert.equal(press(' ', { focus: true }), null, 'the player transport does not leak into the dialog');
  assert.equal(press('5', { focus: true }), null, 'nor does a channel digit');
  assert.deepEqual(press('ArrowDown', { focus: true, fullscreen: true }), { action: 'focus-row', step: 1 },
    'the dialog owns the arrows even over a fullscreen picture');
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

// K3: the footer strip is the one place a viewer reads the map, so it has to say what the key does. K2
// moved Enter off "watch" - on the guide it opens the programme's card, and the card's own Enter watches
// it - and the strip kept the old word until now. This is the pair the stale line failed: the strip names
// the card, and nothing on it claims Enter watches a channel from the guide.
test('the footer strip says Enter opens the programme, as the guide answers it (K3)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const footer = html.slice(html.indexOf('<footer class="keys">'), html.indexOf('</footer>'));
  assert.match(footer, /<b>Enter<\/b>\s*program/, 'the strip names what Enter opens on the guide');
  assert.doesNotMatch(footer, /<b>Enter<\/b>\s*watch/, 'and it no longer says Enter watches from the guide');
  assert.equal(press('Enter', {}).action, 'open-card', 'which is the action the strip is describing');
});

test('the volume step lands on whole percent, which is what the banner reads back', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => Math.round(n * VOLUME_STEP * 100)), [5, 10, 15, 20, 25]);
});

// OND O6: the library's grid is not the guide. Its arrows move a cursor, Enter opens and Escape goes
// back - and a digit stops being a channel number, because there is no channel on that page to number.
test('the library grid has its own keys, and a digit is not a channel number there', () => {
  assert.deepEqual(press('ArrowDown', { ondemand: true }), { action: 'move-row', step: 1 }, 'Down is the next row');
  assert.deepEqual(press('ArrowUp', { ondemand: true }), { action: 'move-row', step: -1 });
  assert.deepEqual(press('ArrowRight', { ondemand: true }), { action: 'move', step: 1 }, 'Right is the next tile');
  assert.deepEqual(press('ArrowLeft', { ondemand: true }), { action: 'move', step: -1 });
  assert.deepEqual(press('Enter', { ondemand: true }), { action: 'open', step: 0 }, 'Enter opens; it does not tune');
  assert.deepEqual(press('Escape', { ondemand: true }), { action: 'back', step: 0 }, 'Escape is the way out of a page');

  assert.equal(press('5', { ondemand: true }), null, 'a digit is not a channel number on the grid');
  assert.equal(press('0', { ondemand: true }), null);
  assert.deepEqual(press('[', { ondemand: true }), { action: 'screen', step: -1 }, '[ and ] change the screen, not the channel filter');
  assert.deepEqual(press(']', { ondemand: true }), { action: 'screen', step: 1 });
  assert.equal(press('i', { ondemand: true }), null, "the guide's card is not the library's");
  assert.equal(press('End', { ondemand: true }), null, 'and there is no live edge to jump to');

  assert.equal(press(' ', { ondemand: true }).action, 'pause', 'the transport still works');
  assert.deepEqual(press('-', { ondemand: true }), { action: 'volume', step: -1 }, 'and so does the volume');
  assert.equal(press('G', { ondemand: true }).action, 'guide', 'G leaves the library for the guide');
  assert.equal(press('g', { ondemand: true }).action, 'guide');

  assert.deepEqual(press('ArrowDown', {}), { action: 'browse-channel', step: 1 }, 'the guide is untouched');
  assert.deepEqual(press('ArrowDown', { fullscreen: true }), { action: 'channel', step: -1 }, 'and so is the player');
  const leaks = (t) => Object.values(t).filter(([a]) => ['move', 'move-row', 'open', 'back', 'screen'].includes(a));
  assert.deepEqual(leaks(PLAYER), [], 'no grid action leaked into the player table');
  assert.deepEqual(leaks(GUIDE), [], 'nor into the guide table');
  assert.deepEqual(leaks(SHARED), [], 'nor into the mode-free table');
});

// ODPL D9: a file playing is not a channel. The defect this fixes was the arrows moving the library's cursor
// behind the picture - a viewer pressing Right on a film scrolled the shelf instead of scrubbing the film.
test('with a film playing the arrows scrub it, and OK is play/pause', () => {
  assert.deepEqual(press('ArrowLeft', { film: true }), { action: 'seek', step: -SEEK_STEP });
  assert.deepEqual(press('ArrowRight', { film: true }), { action: 'seek', step: SEEK_STEP });
  assert.deepEqual(press('ArrowLeft', { film: true, ondemand: true }), { action: 'seek', step: -SEEK_STEP },
    'the library behind the picture does not get them back');
  assert.deepEqual(press('ArrowRight', { film: true, fullscreen: true }), { action: 'seek', step: SEEK_STEP });
  assert.equal(press('Enter', { film: true, fullscreen: true }).action, 'pause', 'OK on a picture that is not a channel');
  assert.equal(press('Enter', { film: true, ondemand: true }).action, 'open',
    'but the library keeps Enter while it is up: it opens the tile under the cursor');
  assert.deepEqual(press(' ', { film: true }).action, 'pause', 'Space is still pause');
  assert.equal(press('s', { film: true }).action, 'stop', 'and S still stops');
  assert.deepEqual(press('ArrowDown', { film: true, ondemand: true }), { action: 'move-row', step: 1 },
    'Up and Down still browse the library while a film plays in the window');
  assert.equal(resolveKey('ArrowLeft', {}).action, 'browse-programme', 'and with no film the guide is untouched');
  assert.equal(FILM.Escape, undefined, 'Esc is the browser leaving fullscreen, never a stop');
});

// S5: playback is first class. The film table gains the speed steps and the next-episode keys, and the
// resume prompt and the countdown each claim Enter and Escape while they are up.
test('a film answers the speed and next-episode keys, and a prompt or countdown claims Enter and Escape', () => {
  assert.deepEqual(press('>', { film: true }), { action: 'speed', step: 1 }, 'faster');
  assert.deepEqual(press('<', { film: true }), { action: 'speed', step: -1 }, 'slower');
  assert.deepEqual(press('n', { film: true }), { action: 'next-episode', step: 0 });
  assert.deepEqual(press('x', { film: true }), { action: 'cancel-next', step: 0 });
  assert.deepEqual(press('>', { film: true, fullscreen: true }), { action: 'speed', step: 1 });
  assert.equal(press('>', {}), null, 'the speed keys are the film\'s, not the guide\'s');
  assert.equal(press('n', {}), null);

  assert.deepEqual(press('Enter', { film: true, prompt: true }), { action: 'resume', step: 0 }, 'the resume prompt');
  assert.deepEqual(press('Escape', { film: true, prompt: true }), { action: 'restart', step: 0 });

  assert.deepEqual(press('Enter', { film: true, nextup: true }), { action: 'next-episode', step: 0 }, 'the countdown');
  assert.deepEqual(press('Escape', { film: true, nextup: true }), { action: 'cancel-next', step: 0 });
  assert.deepEqual(press('x', { film: true, nextup: true }), { action: 'cancel-next', step: 0 });
});

// #551: the Setup dialog's walk stopped at the first checkbox on Playback, Ads, Access and Diagnostics,
// because `typing` was any INPUT. `classifyControl` is the answer the dialog handler reads: a text field
// owns every key, a number field owns the arrows but keeps its digits, a range owns its own Left/Right,
// and a closed select owns Up/Down (opening and changing it) while Left/Right and Escape walk the row.
// A checkbox, radio or button owns nothing, so the row arrows walk past it.
const control = (o) => classifyControl(o);

test('classifyControl names what a focused control is, from its tag and type alone', () => {
  assert.deepEqual(control({ tag: 'INPUT', type: 'text' }), { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] }, 'text keeps the caret arrows');
  assert.deepEqual(control({ tag: 'INPUT', type: 'password' }), { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] }, 'password is text');
  assert.deepEqual(control({ tag: 'INPUT' }), { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] }, 'an INPUT with no type is text');
  assert.deepEqual(control({ tag: 'INPUT', type: 'number' }), { kind: 'number', owns: [] }, 'a number keeps its digits and lets the ring walk');
  assert.deepEqual(control({ tag: 'INPUT', type: 'range' }), { kind: 'range', owns: ['ArrowLeft', 'ArrowRight'] }, 'a range keeps Left/Right, which move it');
  assert.deepEqual(control({ tag: 'SELECT' }), { kind: 'select', owns: [] }, 'a select lets the ring walk (Up/Down leave a closed list)');
  assert.deepEqual(control({ tag: 'INPUT', type: 'checkbox' }), { kind: 'button', owns: [] }, 'a checkbox owns no arrow');
  assert.deepEqual(control({ tag: 'INPUT', type: 'radio' }), { kind: 'button', owns: [] }, 'a radio owns no arrow');
  assert.deepEqual(control({ tag: 'BUTTON' }), { kind: 'none', owns: [] }, 'a button owns no arrow');
  assert.deepEqual(control({ tag: 'TEXTAREA' }), { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] }, 'a textarea is text');
  assert.deepEqual(control({ tag: 'DIV' }), { kind: 'none', owns: [] }, 'nothing else is a control');
});

test('a checkbox, radio or button no longer swallows the row arrows: Down walks to the next row', () => {
  // Before #551 `typing` was any INPUT, and `resolveKey` returned null before the walk ever answered.
  assert.deepEqual(press('ArrowDown', { focus: true, control: control({ tag: 'INPUT', type: 'checkbox' }) }), { action: 'focus-row', step: 1 },
    'a focused checkbox does not take the row arrows');
  assert.deepEqual(press('ArrowUp', { focus: true, control: control({ tag: 'INPUT', type: 'radio' }) }), { action: 'focus-row', step: -1 });
  assert.deepEqual(press('ArrowLeft', { focus: true, control: control({ tag: 'INPUT', type: 'checkbox' }) }), { action: 'focus-item', step: -1 },
    'and Left/Right walk the controls inside the row');
  assert.deepEqual(press('Enter', { focus: true, control: control({ tag: 'INPUT', type: 'checkbox' }) }), { action: 'activate', step: 0 },
    'Enter presses the checkbox the row is on');
});

test('a text field keeps Left/Right (the caret) but Down walks off it, so the ring never traps on a field', () => {
  // A remote cannot type, so there is nothing to hold the walk for: Down reaches the next row from any
  // field, and Left/Right move the caret. Typing still works because the walk answers null for letters.
  assert.deepEqual(press('ArrowDown', { focus: true, control: control({ tag: 'INPUT', type: 'text' }) }), { action: 'focus-row', step: 1 }, 'Down walks off a text field');
  assert.equal(press('ArrowLeft', { focus: true, control: control({ tag: 'INPUT', type: 'text' }) }), null, 'Left is the caret');
  assert.equal(press('ArrowRight', { focus: true, control: control({ tag: 'INPUT', type: 'password' }) }), null, 'and Right in a password field');
  assert.equal(press('a', { focus: true, control: control({ tag: 'INPUT', type: 'text' }) }), null, 'a letter is not an action, so the browser types it');
  // A number field owns no arrow: a remote that lands on one has to come off it, so Down walks.
  assert.deepEqual(press('ArrowDown', { focus: true, control: control({ tag: 'INPUT', type: 'number' }) }), { action: 'focus-row', step: 1 }, 'a number field does not take Down');
  assert.deepEqual(press('ArrowRight', { focus: true, control: control({ tag: 'INPUT', type: 'number' }) }), { action: 'focus-item', step: 1 }, 'nor Right');
  assert.equal(press('1', { focus: true, control: control({ tag: 'INPUT', type: 'number' }) }), null, 'but a digit is not an action: nothing else claims it');
});

test('a range keeps Left/Right, and Up/Down walks off a range or a select: the ring reaches the last row', () => {
  assert.equal(press('ArrowLeft', { focus: true, control: control({ tag: 'INPUT', type: 'range' }) }), null, 'a range moves its own slider on Left');
  assert.equal(press('ArrowRight', { focus: true, control: control({ tag: 'INPUT', type: 'range' }) }), null, 'and Right');
  assert.deepEqual(press('ArrowDown', { focus: true, control: control({ tag: 'INPUT', type: 'range' }) }), { action: 'focus-row', step: 1 }, 'but Down walks off it');
  assert.deepEqual(press('ArrowUp', { focus: true, control: control({ tag: 'INPUT', type: 'range' }) }), { action: 'focus-row', step: -1 }, 'and Up');
  // A select: Up/Down walk (the arrow that leaves a closed list and reaches the next row), and so do
  // Left/Right (the closed list has nothing to change with them). Enter presses it and Escape closes.
  assert.deepEqual(press('ArrowDown', { focus: true, control: control({ tag: 'SELECT' }) }), { action: 'focus-row', step: 1 }, 'a closed select lets Down walk');
  assert.deepEqual(press('ArrowUp', { focus: true, control: control({ tag: 'SELECT' }) }), { action: 'focus-row', step: -1 }, 'and Up');
  assert.deepEqual(press('ArrowRight', { focus: true, control: control({ tag: 'SELECT' }) }), { action: 'focus-item', step: 1 }, 'Right walks the row');
  assert.deepEqual(press('Escape', { focus: true, control: control({ tag: 'SELECT' }) }), { action: 'close-dialog', step: 0 }, 'Escape closes the dialog');
});

test('no control set means the walk answers every arrow, as it did before a field was focused', () => {
  assert.deepEqual(press('ArrowDown', { focus: true }), { action: 'focus-row', step: 1 });
  assert.equal(press('ArrowDown', { typing: true, fullscreen: true }), null, 'the text gate still holds outside Setup');
});

// #220 asks for three things and the walk's third is a sentence, not a control: a viewer who reaches a
// text field from a sofa presses OK at a field no remote can type in, and the dialog has to say so before
// they press it twice. The words live in `public/app.js`, which cannot be imported here, so the case reads
// the source - the same reason `test/guide-chips.test.js` does. Without it, the painter and the sentence can
// drift apart and nothing fails: the hint renders empty and the sofa is silent again.
test('a text field in Setup says out loud that it needs a keyboard (#220)', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const sentence = "This field needs the machine's own keyboard - a remote cannot type in it.";
  assert.ok(app.includes(sentence), 'the dialog no longer names the keyboard a text field needs');
  // The words are painted under the Setup header and toggled by a focus listener: an element nobody shows
  // is the same silence as no element at all.
  assert.match(app, /class: 'focushint note hidden'[^)]*\)/, 'the hint element is gone from the Setup dialog');
  const paint = app.match(/function paintFocusHint\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(paint, 'public/app.js has no paintFocusHint()');
  assert.match(paint[0], /focushint/, 'the painter no longer reads the hint element');
  assert.match(paint[0], /isTextField\(document\.activeElement\)/, 'the painter no longer asks whether the focused field types');
  assert.match(app, /'focusin', paintFocusHint|focusin", paintFocusHint/, 'nothing listens for focus, so the hint never shows');
});
