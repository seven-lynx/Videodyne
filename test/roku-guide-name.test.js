import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// The owner's ask of 2026-12-30: on the Roku guide a channel name too long for the plate's column is
// ellipsized on the line it started, where the Fire TV guide's cells place a title on two lines. The
// plate is 480 px and its name column 348, which is two lines of about 30 characters, so the room is
// there and the drawing never decides: `drawRow` hands the whole name to one label, and a name past the
// column is cut at a word boundary by the device.
//
// `layoutPlateNameSplit(name)` is the decision, in `layout.brs` beside the width it is made against: the
// space a too-long name breaks at, and 0 when the name fits one line or carries no space that leaves
// both halves inside the column. The real BrightScript is executed here through `test/roku-brs.mjs`
// rather than mirrored, so the advance table and the split are one arithmetic, not two copies of it.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const layout = () => read('roku/source/layout.brs');

// `Asc` is the platform's, not this file's: layoutClass() reads a character's code point with it.
const EXTRA = { Asc: (s) => String(s).charCodeAt(0) };

const NAMES = [
  'CBS All Access',
  'Comedy Central',
  'CBC Television',
  'Scientology Network WFTT-TV',
  'LifevisionTV (406p) [Not 24/7]',
  'GEB Network KBPX-LD (1080p)',
  'Daystar TV WSLF-LD (720p)',
  'The Beverly Hillbillies',
  'ABC KTRK-TV (1080p)',
  'St Lucie Public Schools',
];

function loaded() {
  const src = layout();
 return loadFunctions(src, ['layoutPlateNameSplit', 'layoutTitleSplit', 'layoutTextW', 'layoutAdvance', 'layoutClass', 'layoutPlateNameWidth', 'layoutPlateNameCap', 'layoutPlateNameFloor'], EXTRA);
}

test('a channel name that fits the plate stays one line', () => {
  const { layoutPlateNameSplit, layoutPlateNameWidth, layoutTextW } = loaded();
  const room = layoutPlateNameWidth(0);
  for (const name of ['CBS', 'AMC']) {
    assert.ok(layoutTextW(name, 20) <= room, `${name} measures ${layoutTextW(name, 20)} and the floor is ${room}`);
    assert.equal(layoutPlateNameSplit(name), 0, `${name} fits one line and answers a split`);
  }
});

test('a name too long for the column breaks at a space, both halves inside it', () => {
  const { layoutPlateNameSplit, layoutPlateNameWidth, layoutTextW } = loaded();
  const room = layoutPlateNameWidth(0);
  for (const name of NAMES) {
    const at = layoutPlateNameSplit(name);
    if (at === 0) {
      // Only a name that fits, or one whose words cannot be divided inside the column, answers 0.
      const words = name.split(' ');
      const divisible = words.some((word, i) => {
        if (i === 0) return false;
        const first = words.slice(0, i).join(' ');
        const rest = words.slice(i).join(' ');
        return layoutTextW(first, 20) <= room && layoutTextW(rest, 20) <= room;
      });
      assert.ok(layoutTextW(name, 20) <= room || !divisible, `${name} answers one line with words it could have broken`);
      continue;
    }
    assert.equal(name[at - 1], ' ', `${name} does not break at a space (${at})`);
    const first = name.slice(0, at - 1);
    const rest = name.slice(at);
    assert.ok(first.length > 0 && rest.length > 0, `${name} breaks into an empty half`);
    assert.ok(layoutTextW(first, 20) <= room, `${name} line one is ${layoutTextW(first, 20)} px`);
    assert.ok(layoutTextW(rest, 20) <= room, `${name} line two is ${layoutTextW(rest, 20)} px`);
    assert.equal(`${first} ${rest}`, name, `${name} does not rejoin its own halves`);
  }
});

test('the break is the most even one the name allows', () => {
  const { layoutPlateNameSplit, layoutPlateNameWidth, layoutTextW } = loaded();
  const room = layoutPlateNameWidth(0);
  const name = 'LifevisionTV (406p) [Not 24/7]';
  assert.ok(layoutTextW(name, 20) > room, 'the fixture is not longer than the column');
  const at = layoutPlateNameSplit(name);
  const longest = Math.max(layoutTextW(name.slice(0, at - 1), 20), layoutTextW(name.slice(at), 20));
  for (let i = 1; i < name.length; i++) {
    if (name[i] !== ' ') continue;
    const first = name.slice(0, i);
    const rest = name.slice(i + 1);
    if (first === '' || rest === '') continue;
    if (layoutTextW(first, 20) > room || layoutTextW(rest, 20) > room) continue;
    const other = Math.max(layoutTextW(first, 20), layoutTextW(rest, 20));
    assert.ok(other >= longest, `the break at ${i} is more even than the one chosen (${other} < ${longest})`);
  }
});

test('a name with no space in it is never cut through a word', () => {
  const { layoutPlateNameSplit } = loaded();
  assert.equal(layoutPlateNameSplit('Supercalifragilisticexpialidocious'), 0);
  assert.equal(layoutPlateNameSplit(''), 0);
});

test('the view draws the split, once, for the layer and the cursor', () => {
  const view = read('roku/source/view_guide.brs');
  assert.equal(/^(sub|function) drawPlateName\(/m.test(view), true, 'view_guide.brs has no drawPlateName()');
  const calls = [...view.matchAll(/drawPlateName\(g,\s/g)].length;
  assert.equal(calls, 2, `drawRow and drawGuideSelection are the two plates, and ${calls} call(s) were found`);
  assert.equal([...view.matchAll(/layoutTitleSplit\(text,/g)].length, 1, 'the split is read in one place, the plate sub');
  assert.equal(/mkLabel\(g,\s*x \+ 10 \+ numW \+ 6/.test(view), false, 'drawRow still hands the whole name to one label');
  assert.equal(/mkLabel\(g,\s*pad \+ 10 \+ numW \+ 6/.test(view), false, 'drawGuideSelection still hands the whole name to one label');
});
