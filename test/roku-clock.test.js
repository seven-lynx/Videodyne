import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// Every time this channel draws - the guide's ruler ticks and header span, the banner's `min left` and next
// line, the sheet's span - comes from `clockText()` in `roku/source/util.brs`, which read the device's own
// hours. A television set to 24-hour drew `17:30` on every one of them (build 39,
// `.videodyne-local/evidence/roku-overlap/findings.md` section 2). The format is the channel's now, not the
// device's: `h:mm AM/PM`, no leading zero on the hour.
//
// The pattern is `clockLabel(hour, minute)` - integers in, text out - so the four boundaries are executed
// here rather than read: midnight, noon, the first hour of the afternoon, and the last minute of the day.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/**
 * The two widths the label-fit review measured for the 12-hour strings, in px at `fontFor(16)`: the ruler
 * tick `| 12:30 PM` is about 135, and the widest sentence the banner draws, `180 min left   until 11:59 PM`,
 * is 390 (`.openclaw/workspace/coordinator/reports/2026-12-28-roku-label-fit-design.md`, sections 3.2 and
 * 3.8). A box narrower than its string loses the minute and the suffix, which is what both drew in 24-hour.
 */
const RULER_NEED = 135;
const TIME_LEFT_NEED = 390;

test('every clock is h:mm AM/PM, and the pattern is one function', () => {
  const util = read('roku/source/util.brs');
  const { clockLabel } = loadFunctions(util, ['clockLabel', 'pad2']);
  assert.equal(typeof clockLabel, 'function', 'roku/source/util.brs has no clockLabel()');
  assert.equal(clockLabel(0, 5), '12:05 AM', 'midnight is not 12:05 AM');
  assert.equal(clockLabel(12, 0), '12:00 PM', 'noon is not 12:00 PM');
  assert.equal(clockLabel(13, 30), '1:30 PM', 'the afternoon keeps a leading zero or a 24-hour hour');
  assert.equal(clockLabel(23, 59), '11:59 PM', 'the last minute of the day is not 11:59 PM');
  assert.equal(clockLabel(9, 5), '9:05 AM', 'a single-digit hour takes a leading zero, or the minute loses one');
  assert.equal(clockLabel(11, 59), '11:59 AM', 'the hour before noon is not morning');

  // The clock object is the only thing `clockText()` still does: it reads a time and hands it to the pattern.
  const clockText = util.match(/^function clockText\([\s\S]*?\nend function/m);
  assert.ok(clockText, 'roku/source/util.brs has no clockText()');
  assert.match(clockText[0], /return clockLabel\(dt\.GetHours\(\), dt\.GetMinutes\(\)\)/,
    'clockText() formats an hour of its own instead of asking clockLabel()');
});

test('no other script reads the device clock, so no screen can keep a 24-hour hour', () => {
  const hours = fs.readdirSync(path.join(root, 'roku/source'))
    .filter((f) => f.endsWith('.brs'))
    .filter((f) => /GetHours\(\)|GetMinutes\(\)/.test(read(`roku/source/${f}`)));
  assert.deepEqual(hours, ['util.brs'], 'an hour is formatted outside util.brs, where the pattern cannot reach it');
});

test('the ruler boxes hold the 12-hour tick', () => {
  // The tick is `| 12:30 PM` - the widest string this channel draws in those two boxes - and both boxes were
  // 96, which clipped the four-character 24-hour time already. Roku clips a one-line label at its node's own
  // width, so the box is the promise: too narrow is a truncated minute and a missing suffix. Ticks sit 264 px
  // apart on a three-hour window, so a 140 box cannot collide with its neighbour.
  const guide = read('roku/source/view_guide.brs');
  // The width is the argument before `lineFor(16)`, which the tick's own call already carries.
  const calls = [...guide.matchAll(/mkLine\([^\n]*"\| " \+ clockText\([^\n]*/g)];
  assert.equal(calls.length, 2, 'source/view_guide.brs has no two ruler ticks to size');
  const layout = read('roku/source/layout.brs');
  const named = layout.match(/function layoutTickWidth\(\) as integer\s*\r?\n\s*return (\d+)/);
  assert.ok(named, 'source/layout.brs has no layoutTickWidth(), so the tick box is a literal again');
  assert.ok(Number(named[1]) >= RULER_NEED,
    `layoutTickWidth() is ${named[1]} px and "| 12:30 PM" needs ${RULER_NEED}`);
  for (const [call] of calls) {
    if (/layoutTickWidth\(\)/.test(call)) continue;
    const box = /,\s*(\d+),\s*lineFor\(/.exec(call);
    assert.ok(box && Number(box[1]) >= RULER_NEED, 'a ruler tick is drawn in a literal box that is too narrow');
  }
});

test('the banner gives the time-left sentence the width of the 12-hour string', () => {
  // `4 min left   until 5:00 PM` is 374 px and the worst realistic sentence is 390, in a 250 box that drew
  // `4 min left   unti.`. The bar gives up the width, and the gap between the two stays as it was.
  const osd = read('roku/source/view_osd.brs');
  const line = osd.match(/mkLine\(o, x \+ w - (\d+), y \+ 86, (\d+), lineFor\(16\), left\.ToStr\(\).*clockText/);
  assert.ok(line, 'source/view_osd.brs no longer draws the time left and its clock on one line');
  const [, xOff, box] = line.map(Number);
  assert.ok(box >= TIME_LEFT_NEED, `the time-left sentence is drawn in ${box} px and needs ${TIME_LEFT_NEED}`);
  assert.equal(Number(xOff), box, 'the time-left box does not end at the banner\'s right edge');
  const bar = osd.match(/mkBar\(o, x, y \+ 96, w - (\d+), 10,/);
  assert.ok(bar, 'source/view_osd.brs no longer draws the progress bar beside the time left');
  assert.ok(Number(bar[1]) - box >= 10, 'the progress bar runs under the time-left sentence');

  // The state box the same review widened takes the row's right end, and the channel name has to stop short
  // of it: the number box holds the first 150 px, and the review asks for 20 px clear beside the state.
  const state = osd.match(/mkLine\(o, x \+ w - (\d+), y, (\d+), lineFor\(24\), state/);
  assert.ok(state, 'source/view_osd.brs no longer draws the state beside the channel name');
  const [stateOff, stateBox] = state.slice(1).map(Number);
  assert.equal(stateOff, stateBox, 'the state box does not end at the banner\'s right edge');
  assert.ok(stateBox >= 324, `the state box is ${stateBox} px and \`1 hr 12 min behind live\` needs 324`);
  const name = osd.match(/mkLine\(o, x \+ (\d+), y, w - (\d+), lineFor\(30\), name/);
  assert.ok(name, 'source/view_osd.brs no longer draws the channel name');
  assert.equal(Number(name[1]) + 20, Number(name[2]) - stateOff,
    'the channel name runs under the state box: its offset and the 20 px gap must add up to what the state gives up');
});
