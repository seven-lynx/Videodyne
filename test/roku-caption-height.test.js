import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// A single-line caption is a `mkLine()` box. `fontFor()` snaps the requested px onto one of Roku's
// fixed families, which are taller than the request, and `lineFor()` is the arithmetic that gives
// that family its one-line height (roku/source/draw.brs:23). A box sized from the request rather than
// from `lineFor()` clips the top and bottom of every glyph. Nothing in `npm test` draws a screen, so
// the geometry is proved from the source instead: the real `fontFor`/`lineFor` are executed out of
// `roku/source/draw.brs` through `test/roku-brs.mjs`, and every `mkLine` in `roku/source` is read and
// compared against them. A `mkLabel` is held to the same rule when its text can only ever be one row: a box
// with a multi-line budget is a different question, and a box holding a single caption is this one.
//
// `232` is mostly about those labels, and this guard used to skip them on that "line budget" reading. The
// numbers `232` prints cannot be checked against the tree any more - `view_library.brs:93` is now a tile
// assignment, not a `mkLine` - so the guard is what answers it, and a guard that never read a label could
// not.
//
// This was written for the `232` label-clipping report, which named `view_sheet.brs:39` passing 22
// into a 42 box, `:94` passing 18 into a 34, `view_library.brs:116` a 20/34 and `:166` an 18/34. Every
// one of those four is the compliant reading, not a clip: `lineFor(22)` is 42, `lineFor(20)` is 34,
// `lineFor(18)` is 34, and the box in each case equals its family's height. The report's numbers are
// right and its verdict (that the box is shorter than the family) is wrong. No code changed for it;
// this guard is what the report should have had, so the next claim of this shape is checkable.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const DRAW = read('roku/source/draw.brs');
const { fontFor, lineFor } = loadFunctions(DRAW, ['fontFor', 'lineFor']);

/** The `mkLine(...)` and `mkLabel(...)` calls of a source: `{ where, line, call, args }`. */
export function callsOf(source, where = 'source') {
  const out = [];
  source.split('\n').forEach((text, i) => {
    for (const call of ['mkLine(', 'mkLabel(']) {
      for (let at = text.indexOf(call); at >= 0; at = text.indexOf(call, at + 1)) {
        // A call starts a word: `xmkLine(` and a mention inside a comment are not calls.
        if (at > 0 && /[A-Za-z0-9_]/.test(text[at - 1])) continue;
        const args = [''];
        let depth = 0;
        let started = false;
        let line = 0;
        for (let p = at; p < text.length; p++) {
          const c = text[p];
          if (c === '(') {
            depth++;
            if (depth === 1) {
              started = true;
              continue;
            }
          }
          if (c === ')') {
            depth--;
            if (depth === 0) {
              line = i + 1;
              break;
            }
          }
          if (c === ',' && depth === 1) {
            args.push('');
            continue;
          }
          if (started) args[args.length - 1] += c;
        }
        if (line > 0) out.push({ where, line, call: call.slice(0, -1), args: args.map((a) => a.trim()) });
      }
    }
  });
  return out;
}

/** A literal integer, or `null` for anything the source computes at run time. */
const literal = (arg) => (/^-?\d+$/.test(arg) ? Number(arg) : null);

/** The argument of a lone `lineFor(<n>)`, or `null`. */
const LINE_OF = /^lineFor\(\s*(\d+)\s*\)$/;

/**
 * Whether a `mkLabel` can only ever show one row, which is when its box is a caption's height and not a
 * budget. The tallest two rows this family fits is `lineFor()` doubled, so a box below that has no second
 * row to wrap into.
 */
function labelFitsOneRow(args) {
  const px = literal(args[6]);
  const box = literal(args[4]);
  if (px === null || box === null) return false;
  return box < lineFor(px) * 2;
}

/** Every `mkLine`, and every one-row `mkLabel`, whose box is shorter than the family it draws. */
export function clippedIn(source, where = 'source') {
  const out = [];
  for (const { line, call, args } of callsOf(source, where)) {
    // A `mkLabel` wraps when its box has room for a second row. With room for one, it is a caption and
    // clips exactly as a line does - the case `232` names.
    if (call === 'mkLabel' && !labelFitsOneRow(args)) continue;
    const box = args[4];
    const px = literal(args[6]);
    if (px === null) continue; // a computed size is the source's call, not a literal to police
    const need = lineFor(px);
    const m = LINE_OF.exec(box);
    if (m) {
      if (Number(m[1]) !== px) out.push(`${where}:${line} lineFor(${m[1]}) but draws at ${px}`);
      continue;
    }
    const fixed = literal(box);
    if (fixed === null) continue;
    if (fixed < need) out.push(`${where}:${line} box ${fixed} is shorter than lineFor(${px}) = ${need}`);
  }
  return out;
}

test('the executed lineFor is the height of the family the request lands on', () => {
  // The families are the ones `fontFor()` returns; each request maps onto its family's one-line height.
  assert.equal(fontFor(22), 'font:MediumSystemFont');
  assert.equal(lineFor(22), 42);
  assert.equal(fontFor(20), 'font:SmallBoldSystemFont');
  assert.equal(lineFor(20), 34);
  assert.equal(fontFor(18), 'font:SmallBoldSystemFont');
  assert.equal(lineFor(18), 34);
  assert.equal(fontFor(16), 'font:SmallSystemFont');
  assert.equal(lineFor(16), 30);
});

test('the scanner reads a call the way the source writes one', () => {
  // The rule can fail, which is the only reason a green run means anything. The sample has a call
  // behind `then`, a call whose height is `lineFor(px)`, and a word that merely ends in the name.
  const sample = [
    '    if x then mkLine(g, tx, y + 88, tw, 22, subline, 22, t.dim)',
    '    mkLine(g, tx, y + 134, tw, lineFor(20), meta, 20, t.dim)',
    '    xmkLine(g, tx, y, tw, 1, text, 9, t.dim)',
  ].join('\n');
  const calls = callsOf(sample, 'fixture');
  assert.equal(calls.length, 2, 'the prefixed word is not a call');
  assert.deepEqual(calls[0].args.slice(4, 8), ['22', 'subline', '22', 't.dim']);
  assert.equal(literal(calls[0].args[4]), 22);
  assert.equal(calls[1].args[4], 'lineFor(20)');
});

test('a box shorter than its family is caught; a box equal to it is not', () => {
  // The red the fix would need to turn green: box 22 at 22 px clips against lineFor(22) = 42, and a
  // box at exactly the family height does not.
  assert.deepEqual(clippedIn('mkLine(g, tx, y, tw, 22, subline, 22, t.dim)', 'fixture'), [
    'fixture:1 box 22 is shorter than lineFor(22) = 42',
  ]);
  assert.deepEqual(clippedIn('mkLine(g, tx, y, tw, 42, subline, 22, t.dim)', 'fixture'), []);
  assert.deepEqual(clippedIn('mkLine(g, tx, y, tw, lineFor(22), subline, 22, t.dim)', 'fixture'), []);
});

test('a one-row label is held to the same box as a line; a multi-line budget is not', () => {
  // `232`'s table is labels, and the guard used to walk past every one of them. An 18 request in an 18
  // box is the clip the report describes: lineFor(18) is 34, so the family is nearly twice its box.
  assert.deepEqual(clippedIn('mkLabel(g, tx, y, tw, 18, caption, 18, t.dim)', 'fixture'), [
    'fixture:1 box 18 is shorter than lineFor(18) = 34',
  ]);
  assert.deepEqual(clippedIn('mkLabel(g, tx, y, tw, 34, caption, 18, t.dim)', 'fixture'), []);
  // Three lines at 34 is a budget, not a caption: the box is meant to be taller than one line.
  assert.deepEqual(clippedIn('mkLabel(g, tx, y, tw, 102, description, 18, t.dim)', 'fixture'), []);
});

test('no caption in a Roku view draws in a box shorter than its family', () => {
  const views = fs.readdirSync(path.join(root, 'roku/source')).filter((f) => f.startsWith('view_') && f.endsWith('.brs'));
  assert.ok(views.length > 0, 'roku/source holds no view_*.brs');
  const clipped = views.flatMap((f) => clippedIn(read(`roku/source/${f}`), f));
  assert.deepEqual(clipped, [], `a caption box clips its glyphs:\n  ${clipped.join('\n  ')}`);
});
