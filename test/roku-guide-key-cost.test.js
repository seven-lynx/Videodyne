import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Build 40 pays about 1050 ms on every row move that build 39 did not (roku-perf-39-A1.log against
// roku-perf-40-A1.log, medians over 20 presses). The cost is outside all six timed draw passes: it is
// `guideSectionKeys()`, which `renderGuide()` calls before `perfDrawBegin()`. Build 40 keys the strip's
// bar on each chip's label, the label ends in a count, and `guideCount()` walks every channel for it -
// ten chips, ten walks, every press, and `guideChipStart()` repeats the walk for every candidate start
// at a deep strip position.
//
// `guideChips()` already asks `guideCount()` for every candidate when the list arrives and threw the
// answers away. These cases hold the two halves: the section keys never reach the walk, and the label
// reads the map the chip list filled. They read the `.brs` as text, like the rest of the Roku suite,
// because nothing here can run a SceneGraph.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** A function or sub body, comments and all - the callers below are matched by name, not by line. */
function body(text, name) {
  const found = text.match(new RegExp(`^(function|sub) ${name}\\([\\s\\S]*?\\nend \\1`, 'm'));
  assert.ok(found, `${name}() is not in the file`);
  return found[0];
}

/** Calls made in one body, as names: `guideCount(chip.id)` is `guideCount`. */
const callsIn = (text) => [...text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)]
  .map((m) => m[1])
  .filter((name) => !['if', 'while', 'for', 'each', 'then', 'return'].includes(name));

/**
 * Every function `start` can reach, across both files. A name in the guide's own set is followed; a
 * builtin or a method is not, which is why the names are collected from the two files only.
 */
function closure(start, sources) {
  const own = new Map();
  for (const source of sources) {
    for (const [, kind, name] of source.matchAll(/^(function|sub) ([A-Za-z_][A-Za-z0-9_]*)\(/gm)) {
      own.set(name, body(source, name));
    }
  }
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const name = queue.shift();
    for (const called of callsIn(own.get(name) ?? '')) {
      if (!own.has(called) || seen.has(called)) continue;
      seen.add(called);
      queue.push(called);
    }
  }
  return seen;
}

test('the guide section keys never ask the channel list for a count', () => {
  const sources = [read('roku/source/view_guide.brs'), read('roku/source/guide.brs')];
  const reached = closure('guideSectionKeys', sources);
  assert.ok(reached.has('guideStripText'), 'the section keys no longer build the strip text, so this case is stale');
  assert.ok(!reached.has('guideCount'),
    'a key is built from a count: guideCount() walks every channel once per chip, on every press, before any pass is timed');
});

test('a chip label is a lookup, and the map is filled when the chips are', () => {
  const draw = read('roku/source/view_guide.brs');
  const label = body(draw, 'guideChipLabel');
  assert.match(label, /m\.chipCounts/, 'the label still asks for a count instead of reading the one the chip list took');
  assert.doesNotMatch(label, /guideCount\s*\(/, 'the label walks the channel list on the paint');

  const guide = read('roku/source/guide.brs');
  const chips = body(guide, 'guideChips');
  const stored = chips.indexOf('m.chipCounts[');
  const pushed = chips.indexOf('keep.Push');
  assert.ok(stored >= 0, 'guideChips() takes the counts and keeps none of them');
  assert.ok(pushed >= 0, 'guideChips() no longer keeps a chip, so this case is stale');
  assert.ok(stored < pushed, 'a kept chip was never counted, so its label would fall back to a walk on every paint');
  assert.match(body(guide, 'guideReset'), /m\.chipCounts = \{\}/, 'a guide reload keeps the last list\'s counts');
});

test('the section keys are inside the clock, so a cost there cannot hide', () => {
  // The 1050 ms sat before `perfDrawBegin()` and therefore in no pass at all: the draw line read
  // `clear=0 chips=0 rows=121` and looked like a fast frame. The clock starts before the keys now.
  const draw = read('roku/source/view_guide.brs');
  // Comments name both calls, so the order is read off the statements alone.
  const render = body(draw, 'renderGuide').split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const begin = render.indexOf('perfDrawBegin()');
  const keys = render.indexOf('guideSectionKeys(');
  assert.ok(begin >= 0 && keys >= 0, 'renderGuide() no longer starts the clock or builds the keys');
  assert.ok(begin < keys, 'guideSectionKeys() runs before perfDrawBegin(), so its cost lands in no pass');
});
