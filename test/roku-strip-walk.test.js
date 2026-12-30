// A strip walk's cost, and the one pass that made it.
//
// Build 46's perf package, measured on the owner's Premiere 2026-12-30 (roku-perf-46b-{A4,B1}.raw.log):
// a Left that lands on a chip with channels under it costs 1298-1371 ms, and a Fwd/Rev walk 1259-1391 ms,
// with 43-119 ms of that in the paint (`render_ms`). A move onto a chip whose page draws no row costs
// 14-34 ms. So ~1.2 s a move is spent in `handleKey` and no drawing pass owns it. Nothing in the six
// timed passes walks the channel list, so the walk is a call made by the key path itself or by what the
// key path calls before the paint - and the strip walk is the only key path whose cost moves with the
// number of channels.
//
// These cases hold the shape that keeps a strip move a decision and a paint: the section keys, the
// strip's own steps and the filter's apply reach no walk of `m.channels`, and a chip's label reads the
// count the chip list took instead of asking again. They read the `.brs` as text, like the rest of the
// Roku suite, because nothing here can run a SceneGraph.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'roku');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** A function or sub body, comments stripped - a comment naming a call is not a call. */
function body(text, name) {
  const found = text.match(new RegExp(`^(function|sub) ${name}\\([\\s\\S]*?\\nend \\1`, 'm'));
  assert.ok(found, `${name}() is not in the file`);
  return found[0].split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
}

/** Calls made in one body, as names. */
const callsIn = (text) => [...text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)]
  .map((m) => m[1])
  .filter((name) => !['if', 'while', 'for', 'each', 'then', 'return'].includes(name));

/**
 * Every function `start` can reach, across the guide's sources. A name defined in one of them is
 * followed; a builtin or a method is not.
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
    for (const called of callsIn(own.get(queue.shift()) ?? '')) {
      if (!own.has(called) || seen.has(called)) continue;
      seen.add(called);
      queue.push(called);
    }
  }
  return seen;
}

const GUIDE = [read('source/view.brs'), read('source/view_guide.brs'), read('source/guide.brs'), read('source/guide_nav.brs')];

test('nothing a key press reaches in the handler walks the channel list', () => {
  // The handler is timed as `handle_ms`, and build 46 put 1298-1371 ms of a strip move there. The walks
  // of `m.channels` in this closure are that second: guideCount() is one walk, and guideChips() is one
  // per chip.
  //
  // The guide's list arrives on the scene's timer, not on a key, and `onNetGuide` counts every chip when
  // it lands (guideChips) - that is where the count belongs. The closure is cut at it: what a press can
  // reach is the handler, its steps and the paint, and the arrival is the one function outside it.
  // guideOrdered() and guideMatches() are one filter over the list per chip change, and the filter has to
  // run: they stay reachable, held to one walk a press by the case below.
  const reached = closure('handleKeyInner', [read('source/keys.brs'), ...GUIDE]);
  reached.delete('onNetGuide');
  for (const name of ['guideCount', 'guideChips']) {
    assert.ok(!reached.has(name),
      `handleKey() reaches ${name}(), which walks every channel inside the timed handler`);
  }
  assert.ok(reached.has('guideStepFilter'), 'handleKey() no longer reaches the strip walk, so this case is stale');
  assert.ok(reached.has('guideSectionKeys'), 'handleKey() no longer reaches the paint, so this case is stale');
  assert.ok(reached.has('guideOrdered'), 'no chip change filters the list any more, so this case is stale');
});

test('a strip step is arithmetic on the strip, and applying a chip is a filter over channels once', () => {
  // The step decides where the cursor lands (the strip's stops) and hands the chip to guideSetFilter(),
  // which is the one place a filter is chosen. guideApplyFilter() is the one walk that keeps the page,
  // and it runs once per chip, not once per chip per press.
  const nav = read('source/guide_nav.brs');
  const step = body(nav, 'guideStepFilter');
  assert.doesNotMatch(step, /\bguideCount\s*\(|\bguideOrdered\s*\(|\bguideApplyFilter\s*\(/,
    'a strip step walks the channel list before the filter is applied');
  const guide = read('source/guide.brs');
  const apply = body(guide, 'guideApplyFilter');
  // One list for the chip, two fallback lists when it would empty the page - and the last of those is
  // the list that is kept. A second pass over the chips would be a second walk per press; the page under
  // the cursor is re-selected by guideApplyFilter() itself.
  assert.equal((apply.match(/guideOrdered\s*\(/g) ?? []).length, 5,
    'the apply walks the list once per candidate page and once for the page it keeps, and nothing else');
  assert.doesNotMatch(apply, /filterId <> chipId/, 'the apply rebuilds a page it was given a chip for');
  const set = body(guide, 'guideSetFilter');
  assert.doesNotMatch(set, /\bguideCount\s*\(/, 'applying a chip counts every channel again');
});
