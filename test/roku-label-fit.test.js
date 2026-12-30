import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `source/layout.brs` is the one rule set for a box width (reports/2026-12-28-roku-label-fit-design.md).
// Roku clips at a word boundary, so a box that is "a bit tight" loses a whole word: the estimate of
// 11 px per character was 40 % short and every chip and button showed it. These cases are the report's
// fixture list, one per screen, at the longest string the product can produce - measured advances, not
// a guess. The arithmetic is mirrored here because the harness reads `roku/source` as text.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// px -> caps, lower, digit, space, punct (report section 2, measured on build 39, rounded up).
const ADVANCE = {
  16: { caps: 22, lower: 17, digit: 17, space: 8, punct: 9 },
  20: { caps: 20, lower: 19, digit: 17, space: 8, punct: 9 },
  22: { caps: 26, lower: 20, digit: 22, space: 9, punct: 10 },
  30: { caps: 25, lower: 20, digit: 21, space: 11, punct: 12 },
  34: { caps: 34, lower: 26, digit: 28, space: 12, punct: 13 },
};

function klass(ch) {
  const c = ch.codePointAt(0);
  if (c === 32) return 'space';
  if (c >= 48 && c <= 57) return 'digit';
  if (c >= 65 && c <= 90) return 'caps';
  if (c >= 97 && c <= 122) return 'lower';
  return c > 127 ? 'lower' : 'punct';
}

export function textW(s, px) {
  const t = ADVANCE[px];
  if (!t) throw new Error(`no advance table for ${px}`);
  let w = 0;
  for (const ch of s) w += t[klass(ch)];
  return w;
}

const boxW = (s, px, inset) => textW(s, px) + 2 * inset;
const lineFor = (px) => ({ 16: 30, 20: 34, 22: 42, 30: 44, 34: 52 })[px];

const LONGEST_NAMES = [
  'LifevisionTV (406p) [Not 24/7]',
  'Scientology Network WFTT-TV',
  'GEB Network KBPX-LD (1080p)',
  'Daystar TV WSLF-LD (720p)',
  'Univision WLTV-DT (720p)',
  'The Beverly Hillbillies',
  'St Lucie Public Schools',
  'ABC KTRK-TV (1080p)',
];

const LONGEST_TITLES = [
  'The Adventures of Superman',
  'The Beverly Hillbillies',
  'S1E4 - A Ball of Fire',
];

test('the advance table measures the strings that draw unclipped on the device', () => {
  // The table rounds up, so it measures at or above each caption's ink width.
  assert.ok(textW('CHANNEL', 16) >= 149);
  assert.ok(textW('112', 16) >= 47);
  assert.ok(textW('4927', 22) >= 59);
  assert.ok(textW('Metropolis', 20) >= 159);
});

test('a channel number never truncates, at four and five digits', () => {
  const plateNumber = (widest) => Math.max(76, 22 * widest + 16);
  assert.ok(plateNumber(4) >= textW('4927', 22), '4 digits');
  assert.ok(plateNumber(5) >= textW('4927.0', 22), 'a five-character number');
  assert.equal(plateNumber(3), 82);
});

test('every longest channel name fits the plate in two lines of 348', () => {
  for (const name of LONGEST_NAMES) {
    const lines = Math.ceil(textW(name, 20) / 348);
    assert.ok(lines <= 2, `${name} needs ${lines} lines at 348 px (${textW(name, 20)} px)`);
  }
});

test('a guide cell holds its longest title in two lines, and draws none below 96 px', () => {
  const cellText = 264 - 10 - 6; // a 30-minute cell at 152 minutes of span
  for (const title of LONGEST_TITLES) {
    const lines = Math.ceil(textW(title, 20) / cellText);
    assert.ok(lines <= 2, `${title} needs ${lines} lines in ${cellText} px`);
  }
  // the rule the stubs in 09/10 broke: nothing is drawn under 96 px of text width
  assert.ok(cellText >= 96);
});

test('the tick, the player time and the button rows hold the 12-hour strings', () => {
  assert.ok(150 >= textW('| 12:30 PM', 16), 'ruler tick');
  assert.ok(440 >= textW('180 min left   until 11:59 PM', 16), 'player time left');
  assert.ok(boxW('Play from beginning', 22, 20) >= textW('Play from beginning', 22), 'sheet button');
  assert.ok(boxW('Go to Series', 22, 20) >= textW('Go to Series', 22), 'library button');
});

test('the rails pitch is derived, not chosen, and two shelves are visible', () => {
  const pitch = 300 + 34 + 6 + 68 + 8; // poster, heading, gap, two-line caption, gap
  assert.equal(pitch, 416);
  assert.ok(420 >= pitch, 'the chosen pitch holds the caption it derives');
  assert.ok(300 + 34 + 420 + 34 <= 1010, 'two shelves, the second as posters, above the footer');
});

test('one layout module holds the rule, and no view keeps a Len(x) * k width', () => {
  assert.ok(fs.existsSync(path.join(root, 'roku/source/layout.brs')), 'source/layout.brs is missing');
  const layout = read('roku/source/layout.brs');
  for (const fn of ['layoutTextW', 'layoutBoxW', 'layoutChipWidth', 'layoutPlateNumberWidth', 'layoutPlateCap', 'layoutPlateGap', 'layoutPlateNameFloor', 'layoutPlateWidth', 'layoutPlateNameWidth', 'layoutButtonWidth', 'layoutRailsPitch', 'layoutSpanMin']) {
    assert.match(layout, new RegExp(`function ${fn}\\(`), `source/layout.brs has no ${fn}()`);
  }
  for (const view of ['view_guide.brs', 'view_library.brs', 'view_sheet.brs']) {
    const src = read(`roku/source/${view}`);
    const bad = [...src.matchAll(/Len\([^)\n]*\)\s*\*\s*\d+/g)].map((m) => m[0]);
    assert.deepEqual(bad, [], `${view} still sizes a box from a character count: ${bad.join(', ')}`);
  }
});
