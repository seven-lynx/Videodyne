import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// The owner's ask of 2026-12-30, Roku guide only: "the boxes that contain the channel numbers and names
// in the guide are too long, lots of wasted space." The plate was a fixed 480 px with a fixed name column,
// sized for a four-digit number and a 30-character name on two lines. The real list is not that wide: most
// names end well short of the column, and every row paid the same 480.
//
// The plate is measured from the list it draws: the widest number (`layoutPlateNumberWidth`, which
// already sized the number column) and the name column the pick hands it, capped at the 320 the owner
// priced on 2026-12-30 and floored at 180 so two short names still read as a column. The 65th-percentile
// pick itself is exercised in `roku-guide-plate-typical.test.js`. The rows are
// measured where the list arrives, never on a press: the build 49 measurement put Left on All at
// 136-250 ms against a 200 ms bar, so a per-press walk of every name is the regression this catches.
//
// The pure arithmetic runs here in the real BrightScript through `test/roku-brs.mjs`; the walk over the
// rows is read from the source because the harness has no array literal.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const EXTRA = { Asc: (s) => String(s).charCodeAt(0) };

// The longest channel names the guide draws, measured by `layoutTextW` rather than assumed; the fixture
// list is `test/roku-label-fit.test.js`'s, the label-fit review's measured set.
const LONGEST = [
  'Scientology Network WFTT-TV',
  'LifevisionTV (406p) [Not 24/7]',
  'GEB Network KBPX-LD (1080p)',
  'Daystar TV WSLF-LD (720p)',
  'Univision WLTV-DT (720p)',
  'The Beverly Hillbillies',
  'St Lucie Public Schools',
  'ABC KTRK-TV (1080p)',
  'CBS All Access',
  'Comedy Central',
];
const SHORT = ['AMC', 'CBS', 'Food Network', 'Comedy Central'];

function plate() {
  return loadFunctions(
    read('roku/source/layout.brs'),
    ['layoutPlateWidth', 'layoutPlateNameWidth', 'layoutPlateNameCap', 'layoutPlateNumberWidth',
      'layoutPlateNameFloor', 'layoutPlateGap', 'layoutPlateCap', 'layoutTextW', 'layoutAdvance',
      'layoutClass'],
    EXTRA,
  );
}

// The two numbers the row walk hands the arithmetic: the widest number's length, the longest name's width.
const widestNumber = (nums) => Math.max(1, ...nums.map((n) => n.length));
const widestName = (names, layoutTextW) => Math.max(0, ...names.map((n) => layoutTextW(n, 20)));

test('a short list pays only what its longest name needs', () => {
  const { layoutPlateWidth, layoutPlateNumberWidth, layoutPlateNameCap, layoutTextW } = plate();
  const nameCol = widestName(SHORT, layoutTextW);
  const col = Math.max(180, Math.min(layoutPlateNameCap(), nameCol));
  const expected = layoutPlateNumberWidth(widestNumber(['112'])) + 6 + col;
  assert.equal(layoutPlateWidth(layoutPlateNumberWidth(widestNumber(['112'])), col), expected);
  assert.ok(expected < 480, `a short list still answers ${expected}, and 480 is the empty fifth the owner sees`);
});

test('the longest real name measures past the cap, so its column is 320', () => {
  const { layoutPlateNameWidth, layoutPlateNameCap, layoutTextW, layoutPlateWidth, layoutPlateNumberWidth } = plate();
  const nameCol = widestName(LONGEST, layoutTextW);
  assert.ok(nameCol > 320, `the fixture set tops out at ${nameCol} px and never reaches the cap`);
  assert.equal(layoutPlateNameWidth(nameCol), 320, 'a name past the column no longer takes the full 320');
  const numberCol = layoutPlateNumberWidth(4);
  assert.equal(layoutPlateWidth(numberCol, 320), numberCol + 6 + 320,
    'the plate is not the widest number, the gap, and the 320 the long name needs');
  assert.ok(numberCol + 6 + 320 <= 480, 'the measured plate still has to fit inside the 480 it replaced');
});

test('the name column is floored, and a 3-digit number keeps its column', () => {
  const { layoutPlateNameWidth, layoutPlateWidth, layoutPlateNumberWidth } = plate();
  assert.equal(layoutPlateNameWidth(0), 180, 'an empty list answers something other than the floor');
  assert.equal(layoutPlateNameWidth(100), 180, 'a three-letter name collapsed the column');
  assert.equal(layoutPlateNameWidth(400), 320, 'a name past the cap grew the column');
  assert.equal(layoutPlateWidth(layoutPlateNumberWidth(1), 180), layoutPlateNumberWidth(1) + 6 + 180,
    'an empty list is not the floor on the narrowest number');
});

test('a radio number widens the plate by exactly the number column', () => {
  const { layoutPlateWidth, layoutPlateNumberWidth } = plate();
  const tv = layoutPlateWidth(layoutPlateNumberWidth(3), 200);
  const radio = layoutPlateWidth(layoutPlateNumberWidth(4), 200);
  assert.equal(radio - tv, layoutPlateNumberWidth(4) - layoutPlateNumberWidth(3),
    'the number column and the plate no longer move together');
});

test('the cap holds a measured plate inside 480', () => {
  const { layoutPlateWidth, layoutPlateCap } = plate();
  assert.equal(layoutPlateWidth(104, 320), 430, 'the full name column and a 4-digit number do not make 430');
  assert.equal(layoutPlateWidth(200, 400), layoutPlateCap(), 'a plate past the cap is not capped where it used to sit');
  assert.ok(layoutPlateCap() <= 480, `the cap grew to ${layoutPlateCap()} and no longer fits the 480 it replaced`);
});

test('the rows are measured where the list arrives, not inside a press', () => {
  const guide = read('roku/source/guide.brs');
  const apply = guide.match(/^sub guideApplyFilter\(\)[\s\S]*?\r?\nend sub/m);
  assert.ok(apply, 'roku/source/guide.brs has no guideApplyFilter()');
  assert.match(apply[0], /guideMeasurePlate\(\)/,
    'the plate is not measured where the rows arrive, so a press pays for the walk');

  const nav = read('roku/source/guide_nav.brs');
  assert.equal(/guideMeasurePlate\(|layoutPlateWalk\(/.test(nav), false,
    'a key handler measures the plate, which is the walk build 49 priced at every press');

  const view = read('roku/source/view_guide.brs');
  assert.match(view, /^sub guideMeasurePlate\(\)/m, 'view_guide.brs has no guideMeasurePlate()');
  const measure = view.match(/^sub guideMeasurePlate\(\)[\s\S]*?\r?\nend sub/m)[0];
  assert.match(measure, /layoutPlateWalk\(m\.channels\)/, 'the measurement does not walk the rows');
  const num = view.match(/^function plateNumberCol\(\) as integer[\s\S]*?\r?\nend function/m);
  assert.ok(num, 'view_guide.brs has no plateNumberCol()');
  assert.match(num[0], /m\.plateNumW/, 'the number column is still walked at draw time');

  for (const fn of ['drawRuler', 'drawRows', 'drawGuideSelection']) {
    const sub = view.match(new RegExp(`^(sub|function) ${fn}\\((?:[\\s\\S]*?)\\r?\\nend (sub|function)`, 'm'));
    assert.ok(sub, `view_guide.brs has no ${fn}()`);
    assert.equal(/layoutPlateWalk\(/.test(sub[0]), false,
      `${fn}() re-measures the list on every paint instead of reading the one measurement`);
  }
});

test('every reader takes its width from the one measurement', () => {
  const view = read('roku/source/view_guide.brs');
  const bare = [...view.matchAll(/layoutPlateWidth\(\s*\)/g)].length;
  assert.equal(bare, 0, `a reader still calls the parameterless layoutPlateWidth() (${bare})`);
  const name = [...view.matchAll(/layoutPlateNameWidth\(\s*\)/g)].length;
  assert.equal(name, 0, `a reader still calls the parameterless layoutPlateNameWidth() (${name})`);
  const rows = view.match(/^sub drawRows\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(rows, /plateW = plateWidth\(\)/, 'drawRows does not read the measured plate');
  const ruler = view.match(/^sub drawRuler\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(ruler, /x0 = pad \+ plateW/, 'the ruler origin did not move with the plate');
  const cell = view.match(/^sub drawRow\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(cell, /drawRowCells\(g, t, ch, row, x \+ plateW, y, guideWidth\(\) - plateW/,
    'the cells do not start at the plate the row was measured with');

  const layout = read('roku/source/layout.brs');
  const split = layout.match(/^function layoutPlateNameSplit\(name as string\)[\s\S]*?\r?\nend function/m);
  assert.ok(split, 'layout.brs has no layoutPlateNameSplit()');
  assert.match(split[0], /layoutPlateNameWidth\(0\)/,
    'the name split is not made against the column the rows draw in');
});
