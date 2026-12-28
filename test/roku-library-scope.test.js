import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFunctions } from './roku-brs.mjs';

// Select on the guide strip's On demand stop, and the library threw on its own first paint: `Videodyne could
// not draw a frame: Type Mismatch. Operator "+" can't be applied to "String" and "Invalid".` then, and on
// every paint after it (build 39, `.videodyne-local/evidence/roku-overlap/findings.md` section 4 error 1).
//
// `libSeeAll()` builds the scope a rail's See all opens at from the rail's own scope, and the literal it
// built carried sort, type, genre and year without `q`; `libSearchLabel()` added `m.libScope.q` to a string.
// One key was missing from a scope built in a second place, and the paint died on the search tab's label
// before it could draw anything.
//
// The scope keeps its `q` with the other defaults, and the label reads the term through `fieldOf()` with the
// default the rest of the file already uses for a field that may be absent - so a scope built anywhere
// shows "Search" rather than throwing.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** A scope as `fieldOf()` reads one: a key that may be absent, answered rather than thrown on. */
const scope = (fields) => ({
  ...fields,
  DoesExist: (name) => Object.prototype.hasOwnProperty.call(fields, name),
});

test('the search label answers for a scope with no q, instead of throwing on the paint', () => {
  const { libSearchLabel } = loadFunctions(
    [read('roku/source/util.brs'), read('roku/source/view_library.brs')],
    ['fieldOf', 'libSearchLabel'],
  );
  assert.equal(typeof libSearchLabel, 'function', 'roku/source/view_library.brs has no libSearchLabel()');
  assert.equal(libSearchLabel(scope({ sort: 'title', type: '', genre: '', year: '' })), 'Search',
    'a scope built without q is added to a string, which is the Type Mismatch that ended the paint');
  assert.equal(libSearchLabel(scope({ sort: 'title', type: '', genre: '', year: '', q: '' })), 'Search',
    'an empty term does not read as the Search tab');
  assert.equal(libSearchLabel(scope({ q: 'Dragnet' })), 'Search: Dragnet',
    'a term in force is not shown beside the word');
});

test('the See all scope carries every key the grid reads', () => {
  const chips = read('roku/source/lib_chips.brs');
  const seeAll = chips.match(/^sub libSeeAll\(\)[\s\S]*?\nend sub/m);
  assert.ok(seeAll, 'roku/source/lib_chips.brs has no libSeeAll()');
  const literal = seeAll[0].match(/m\.libScope = \{[\s\S]*?\n {4}\}/);
  assert.ok(literal, 'libSeeAll() no longer builds the scope it opens the grid at');
  const grid = read('roku/source/library.brs').match(/^sub libLoadGrid\(\)[\s\S]*?\nend sub/m)[0];
  const read_keys = [...grid.matchAll(/scope\.([a-z]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(read_keys)].sort(), ['genre', 'q', 'sort', 'type', 'year'],
    'the grid reads a key this case does not know about, so the list below is stale');
  const missing = read_keys.filter((key) => !new RegExp(`\\b${key}:`).test(literal[0]));
  assert.deepEqual([...new Set(missing)], [], 'a scope libSeeAll() builds leaves a key the grid reads at invalid');
});
