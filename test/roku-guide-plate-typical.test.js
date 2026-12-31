import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// The owner's second ask of 2026-12-30, after build 50: sizing the name column from the LONGEST name did
// not free the plate, because one `Scientology Network WFTT-TV` (489 px) pins the column at its 348 cap and
// most names end far short of it. Measured on the real list (2004 channels with items): 296 px at the
// median, 475 at the 90th percentile, 846 at the longest - so the longest-name rule and the 90th answer the
// same 348, and the plate stayed at 458 of 480.
//
// The column is the 65th percentile, and the owner's ruling of the same day took the CAP to 320: at 348 the
// column answered 344 and freed nothing against the 348 two lines hold, while 320 halves the ellipsized set
// and frees 76 px of program cell on the real list. A name
// past the column takes the plate's second line as `6cc51c6` made it, and a name whose words cannot be
// divided inside the column ellipsizes. The number column still follows the widest real number.
//
// `layoutPlatePickWidth()` is a one-pass rank selection (rank = Int(Count * 80 / 100)); the walk stays where
// the list arrives. The harness in `test/roku-brs.mjs` has no numeric array index, so the pick's arithmetic
// is mirrored here and its shape is read from the source, while the clamp it returns through is executed.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const EXTRA = { Asc: (s) => String(s).charCodeAt(0) };

function layout() {
  return loadFunctions(
    read('roku/source/layout.brs'),
    ['layoutPlateNameWidth', 'layoutPlateNameCap', 'layoutPlateNameFloor', 'layoutPlateCap',
      'layoutPlateNumberWidth', 'layoutPlateGap', 'layoutTitleSplit',
      'layoutPlateNameSplit', 'layoutTextW', 'layoutAdvance', 'layoutClass'],
    EXTRA,
  );
}

// The mirror of layoutPlatePickWidth(): rank = Int(n * 65 / 100), clamped to 1..n, and the width at that
// rank of the list measured at 20 px, returned through the same floor-and-cap the BrightScript uses.
function pick(widths, floor, cap) {
  const sorted = [...widths].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return floor;
  let rank = Math.trunc((n * 65) / 100);
  if (rank < 1) rank = 1;
  if (rank > n) rank = n;
  return Math.max(floor, Math.min(cap, sorted[rank - 1]));
}

const LONGEST = 'Scientology Network WFTT-TV'; // 489 px, the name that pinned build 50's column

test('the pick counts its array, and Len() on it is the Type Mismatch build 51 showed', () => {
  // Build 51 and every build after it painted no guide: the plate's pick read `Len(widths)` on an roArray,
  // and `Len` is a string function, so the throw reached the screen as `Videodyne could not draw a frame:
  // Type Mismatch.` The harness used to coerce whatever `Len` was given with `String(s)`, so an array
  // answered a number here while the device threw - which is why the suite was green over a channel that
  // painted nothing. `Len` throws now, and the real function is handed the list the view hands it.
  const src = read('roku/source/layout.brs');
  const { layoutPlatePickWidth, layoutPlateNameFloor, layoutTextW } = loadFunctions(
    src,
    ['layoutPlatePickWidth', 'layoutPlateNameFloor', 'layoutPlateNameCap', 'layoutTextW', 'layoutAdvance', 'layoutClass'],
    EXTRA,
  );
  const widths = [...NAMES.map((n) => layoutTextW(n, 20)), 489];
  const wanted = pick(widths, layoutPlateNameFloor(), 320);
  assert.equal(layoutPlatePickWidth(widths), wanted,
    'the pick did not answer the 65th percentile of the list it was handed');
  // The empty list is the floor, and that branch counts too: it is the other `Len(widths)` line.
  assert.equal(layoutPlatePickWidth([]), layoutPlateNameFloor(),
    'an empty list did not answer the floor, so the first of the two counts is still a Len()');
});
// A typical list: nine short names and the one long one, as the owner's own list reads (296 px at its
// median against a 489 px tail). The longest-name rule answered 348 for it; the 65th answers a column 56 px
// shorter, and the 320 cap holds even when the rank sits past it.
const NAMES = [
  'AMC', 'CBS', 'Food Network', 'Comedy Central', 'CBC Television', 'The Weather Channel',
  'BBC America', 'Hallmark', 'HBO', LONGEST,
];

test('one very long name does not widen the column to the cap', () => {
  const f = layout();
  const widths = NAMES.map((n) => f.layoutTextW(n, 20));
  const longest = Math.max(...widths);
  assert.equal(longest, f.layoutTextW(LONGEST, 20), 'the fixture is not the longest name');
  assert.ok(longest > 348, `the fixture tops out at ${longest} px and never reaches the cap`);
  const raw = [...widths].sort((a, b) => a - b)[Math.trunc((widths.length * 80) / 100) - 1];
  const col = f.layoutPlateNameWidth(raw);
  assert.ok(col < 320, `one ${longest} px name still pinned the column at ${col}`);
  assert.equal(col, Math.max(f.layoutPlateNameFloor(), raw), 'the column is not the 65th percentile');
});

test('a list of all-long names caps the column at 320, not the 348 it held', () => {
  const f = layout();
  const widths = ['Scientology Network WFTT-TV', 'LifevisionTV (406p) [Not 24/7]', 'GEB Network KBPX-LD (1080p)',
    'Daystar TV WSLF-LD (720p)', 'The Adventures of Superman and the Mole Men', 'Scientology Network WFTT-TV',
    'LifevisionTV (406p) [Not 24/7]', 'GEB Network KBPX-LD (1080p)', 'Daystar TV WSLF-LD (720p)',
    'The Adventures of Superman and the Mole Men'].map((n) => f.layoutTextW(n, 20));
  assert.ok(Math.min(...widths) > 320, 'the fixture has a name the 320 cap does not bind');
  assert.equal(f.layoutPlateNameWidth(pick(widths, f.layoutPlateNameFloor(), f.layoutPlateCap())), 320,
    'a list of all-long names did not take the 320 cap');
  assert.equal(f.layoutPlateNameWidth(Math.max(...widths)), 320, 'a name past the cap grew the column past 320');
});

test('the floor holds under a short list, and an empty one is the floor', () => {
  const f = layout();
  const floor = f.layoutPlateNameFloor();
  assert.equal(pick(Array.from({ length: 100 }, (_, i) => 120 + (i % 50)), floor, f.layoutPlateCap()),
    floor, 'the floor did not hold under a short list');
  assert.equal(pick([], floor, f.layoutPlateCap()), floor, 'an empty list is not the floor');
  const wide = Array.from({ length: 100 }, (_, i) => (i < 80 ? 300 + i : 380 + i));
  assert.equal(pick(wide, floor, f.layoutPlateCap()), 364, 'the column is not the 65th percentile');
});

test('a name past the column still splits, and one past two lines ellipsizes', () => {
  const f = layout();
  const room = f.layoutPlateNameWidth(f.layoutPlateNameFloor());
  assert.ok(f.layoutTitleSplit('Comedy Central', room) > 0, 'a name past the column did not take a second line');
  assert.equal(f.layoutPlateNameSplit('Supercalifragilisticexpialidocious'), 0,
    'a name with no space was cut through a word instead of ellipsizing');
});

test('the pick is a one-pass rank selection the view calls once, where the list arrives', () => {
  const layoutSrc = read('roku/source/layout.brs');
  const pickSrc = layoutSrc.match(/^function layoutPlatePickWidth\([\s\S]*?\r?\nend function/m);
  assert.ok(pickSrc, 'layout.brs has no layoutPlatePickWidth()');
  assert.match(pickSrc[0], /rank = Int\(n \* 65 \/ 100\)/, 'the pick is not at the 65th percentile');
  assert.match(pickSrc[0], /if rank < 1 then rank = 1/, 'the rank is not clamped at the low end');
  assert.match(pickSrc[0], /if rank > n then rank = n/, 'the rank is not clamped at the high end');
  assert.equal(/Sort\(/.test(pickSrc[0]), false, 'the pick sorts the list, where a rank selection does not');

  const view = read('roku/source/view_guide.brs');
  const layoutSrc2 = read('roku/source/layout.brs');
  assert.match(layoutSrc2, /^function layoutPlateWalk\(/m, 'layout.brs has no layoutPlateWalk()');
  const measure = view.match(/^sub guideMeasurePlate\(\)[\s\S]*?\r?\nend sub/m)[0];
  assert.match(measure, /layoutPlateWalk\(m\.channels\)/, 'the measurement does not walk the names once');
  assert.match(measure, /layoutPlatePickWidth\(walk\.widths\)/, 'the measurement does not hand the pick its widths');
  const guide = read('roku/source/guide.brs');
  assert.match(guide.match(/^sub guideApplyFilter\(\)[\s\S]*?\r?\nend sub/m)[0], /guideMeasurePlate\(\)/,
    'the plate is still measured on a paint rather than where the rows arrive');
  const nav = read('roku/source/guide_nav.brs');
  assert.equal(/layoutPlateWalk\(|guideMeasurePlate\(/.test(nav), false, 'a key handler measures the plate');
});
