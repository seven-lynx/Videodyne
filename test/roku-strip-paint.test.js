// What a chip change repaints, and how much work the row draw does per cell.
//
// Build 48's perf package, measured on the owner's Premiere 2026-12-30 (roku-perf-48-{A4,B1}.raw.log):
// a strip move that changes the page costs 134-273 ms and 39-132 ms of that is `render_ms`, where the
// presses that kept the page cost 8 and 66 ms. The draw split names the pass - `rows` p95 107-121 ms on
// a seven-row page - so the paint, not the handler, is what still misses 200 ms.
//
// Two costs are in that pass. The bar is keyed on the text of every chip, so a chip whose count moved
// (the count is the channels behind it) empties and refills every chip node on a page change the bar's
// own labels did not change. And a cell measured its title with `layoutTextW()`, a character-by-character
// walk over the whole title, on every cell of every row of every page - while `layoutTitleSplit()` is
// the same walk and is what decides between one line and two, so the answer already exists.
//
// These cases hold the shape the fix gives them. They read the `.brs` as text, like the rest of the Roku
// suite, because nothing here can run a SceneGraph; the split itself is executed through
// `test/roku-brs.mjs` where its arithmetic is the claim.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'roku');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** A function or sub body, comments stripped - a comment naming a call is not a call. */
function body(text, name) {
  const found = text.match(new RegExp(`^(function|sub) ${name}\\([\\s\\S]*?\\nend \\1`, 'm'));
  assert.ok(found, `${name}() is not in the file`);
  return found[0].split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
}

const EXTRA = { Asc: (s) => String(s).charCodeAt(0) };

test('the strip is keyed on the label it draws, never on the count behind it', () => {
  // The count is a number of channels under the chip, so it moves whenever the page's own list moves -
  // and the bar has never drawn a count. A key that carries it empties and refills every chip node on a
  // press the strip looks the same after.
  const draw = read('source/view_guide.brs');
  const strip = body(draw, 'guideStripText');
  assert.match(strip, /\.label\b/, 'the strip text no longer reads a chip\'s label, so this case is stale');
  assert.doesNotMatch(strip, /guideChipLabel\s*\(/,
    'the strip text is built from guideChipLabel(), which carries the count the bar does not draw');
  const bars = body(read('source/guide.brs'), 'guideChips');
  assert.match(bars, /label: /, 'a chip no longer keeps its label, so the strip text has nothing to read');
});

test('a cell asks the split once, and no caller measures a title a second time', () => {
  // The row draw is the measured pass: a page of seven rows at ~30-50 nodes a row, and every cell called
  // layoutTextW() over a whole title before placing it, then decided one line or two from that number.
  const draw = read('source/view_guide.brs');
  const cells = body(draw, 'drawRowCells');
  assert.doesNotMatch(cells, /layoutTitleSplit\s*\(/,
    'a cell asks the split for a title - it has the width it is placing into and nothing more to decide');
  assert.equal((cells.match(/layoutTextW\s*\(/g) ?? []).length, 1,
    'a cell walks its title more than once on a row draw - the row draw is the measured pass');
  const plate = body(draw, 'drawPlateName');
  assert.match(plate, /layoutTitleSplit\s*\(/, 'the plate no longer folds into the one split');
  assert.doesNotMatch(plate, /layoutPlateNameSplit\s*\(/, 'the plate keeps its own split beside the shared one');
});

test('the split a cell draws is the split its cursor draws, executed', () => {
  // One answer for the layer and the selection: `layoutPlateNameSplit()` is the title split against the
  // plate's own column, so a highlighted row cannot break its name where the row beside it would not.
  const src = read('source/layout.brs');
  const { layoutTitleSplit, layoutPlateNameSplit, layoutTextW, layoutPlateNameWidth } = loadFunctions(
    src,
    ['layoutTitleSplit', 'layoutPlateNameSplit', 'layoutTextW', 'layoutAdvance', 'layoutClass', 'layoutPlateNameWidth', 'layoutPlateNameCap', 'layoutPlateNameFloor'],
    EXTRA,
  );

  // Fits: no split, so the callers draw one line and ask the width once. The column is measured from the
  // list (layoutPlateNameWidth's widest name), and no list is in hand here: 0 is the floor every list is
  // measured up from, which is the column layoutPlateNameSplit() itself is made against.
  const floor = layoutPlateNameWidth(0);
  for (const name of ['CBS', 'AMC']) {
    assert.equal(layoutTitleSplit(name, floor), 0, `${name} fits the plate and answered a split`);
  }
  // A name wider than the floor takes its lines at the floor: that is the measured plate, not a regression.
  assert.ok(layoutTextW('Comedy Central', 20) > floor, 'the fixture is inside the floor and proves nothing');
  assert.ok(layoutTitleSplit('Comedy Central', floor) > 0, 'a name past the floor answered one line');

  // Too wide: the break is a space and both halves are inside the box.
  for (const name of ['LifevisionTV (406p) [Not 24/7]', 'Scientology Network WFTT-TV', 'GEB Network KBPX-LD (1080p)']) {
    assert.ok(layoutTextW(name, 20) > floor, `${name} is inside the plate, so it cannot prove a break`);
    const at = layoutTitleSplit(name, 300);
    assert.ok(at > 0, `${name} answered no split at 300 px`);
    assert.equal(name[at - 1], ' ', `${name} does not break at a space (${at})`);
    assert.ok(layoutTextW(name.slice(0, at - 1), 20) <= 300, `${name} line one is over the box`);
    assert.ok(layoutTextW(name.slice(at), 20) <= 300, `${name} line two is over the box`);
  }

  // The plate's split is the shared split against the plate's column, not a second copy of it.
  for (const name of ['CBS', 'LifevisionTV (406p) [Not 24/7]', 'Scientology Network WFTT-TV', 'Supercalifragilistic']) {
    assert.equal(layoutPlateNameSplit(name), layoutTitleSplit(name, floor), `${name} splits two ways`);
  }
});

test('the bar is drawn at the start the key was built from', () => {
  // guideStripFirst() answers the first chip drawn; drawChips() takes that answer as an argument rather
  // than asking again, so the key that decides whether the bar repaints and the paint that draws it read
  // one value.
  const draw = read('source/view_guide.brs');
  const bars = body(draw, 'drawChips');
  assert.match(bars, /sub drawChips\(g as object, t as object, start as integer\)/, 'drawChips() answers its own start again');
  assert.doesNotMatch(bars, /guideChipStart\s*\(/, 'drawChips() asks for the start the caller already computed');
  const render = body(draw, 'renderGuide');
  assert.match(render, /drawChips\(m\.guideChips, t, guideStripFirst\(\)\)/, 'renderGuide() no longer hands the strip its start');
});
