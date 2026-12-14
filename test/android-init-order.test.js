import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Kotlin runs property initializers and `init` blocks in textual order, so an `init` that reaches a field
// declared below it reads null and the constructor throws before any screen exists. That is exactly what took
// the phone app down on every launch (#286): `AppVm`'s `init` called `syncRows()`, which adds `serverRows`, and
// `serverRows` sat further down the class. Nothing else could see it - `npm test` runs no Kotlin, the JVM tests
// are pure objects that cannot construct an `AndroidViewModel`, and `assemblePhoneDebug` compiles the null
// happily. So the rule is read out of the source here, the way other text guards in this suite do.
//
// One level of calls is expanded (`init` -> a same-class function), because #286 was that shape. A lambda body
// is *not* charged to the block that creates it: `store.onChange = { ... }` runs when the store changes, long
// after construction, and charging it would refuse a correct class.
const SRC = new URL('../android/app/src/', import.meta.url);

/** The text of a brace block, keeping only what sits at its own depth - so nested lambdas drop out. */
function topLevelOf(source, open) {
  let depth = 0;
  let out = '';
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '{') { depth++; if (depth === 1) continue; }
    else if (c === '}') { depth--; if (depth === 0) return { text: out, end: i }; }
    if (depth === 1) out += c;
  }
  return null;
}

const PROPERTY = /^ {4}(?:(?:private|internal|public|protected|override|lateinit|const)\s+)*(?:val|var)\s+(\w+)/gm;

/** Every fault in one Kotlin source, as `{ line, property, via }`, empty when the class is safe. */
export function initOrderFaults(source) {
  const faults = [];
  const lineAt = (offset) => source.slice(0, offset).split('\n').length;
  const blocks = [];
  for (const m of source.matchAll(/^\s{4}(?:private\s+)?init\s*\{/gm)) {
    const open = source.indexOf('{', m.index);
    const body = topLevelOf(source, open);
    if (body) blocks.push({ at: m.index, text: body.text });
  }
  if (!blocks.length) return faults;
  // the properties each handler reads, at its own depth: `fun name(...)` -> the fields its body names
  const readers = new Map();
  for (const m of source.matchAll(/^\s{4}(?:private\s+|internal\s+|suspend\s+)*fun\s+(\w+)\s*\(/gm)) {
    const open = source.indexOf('{', source.indexOf(')', m.index));
    if (open < 0) continue;
    const body = topLevelOf(source, open);
    if (body) readers.set(m[1], body.text);
  }
  for (const block of blocks) {
    // a field is late when its declaration sits after the block that reads it
    for (const p of source.matchAll(PROPERTY)) {
      if (p.index < block.at) continue;
      const name = p[1];
      if (new RegExp(`\\b${name}\\b`).test(block.text)) {
        faults.push({ line: lineAt(block.at), property: name, via: 'the init block' });
        continue;
      }
      for (const [fn, body] of readers) {
        if (!new RegExp(`\\b${fn}\\s*\\(`).test(block.text)) continue;
        if (new RegExp(`\\b${name}\\b`).test(body)) faults.push({ line: lineAt(block.at), property: name, via: fn });
      }
    }
  }
  return faults;
}

/** Every `.kt` under android/app/src, as `{ name, source }`. */
function kotlinFiles(dir = SRC, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) kotlinFiles(full, out);
    else if (entry.name.endsWith('.kt')) out.push({ name: path.relative(path.dirname(SRC.pathname), full.pathname), source: fs.readFileSync(full, 'utf8') });
  }
  return out;
}

test('no Kotlin class reaches a field from an init block before that field exists', () => {
  const faults = kotlinFiles().flatMap((f) => initOrderFaults(f.source).map((x) => ({ ...x, file: f.name })));
  assert.deepEqual(faults, [], 'a field is declared below the init block that reads it, so the constructor reads null');
});

test('the rule refuses the shape that took the phone app down (#286)', () => {
  // AppVm before the fix: init -> syncRows() -> serverRows, declared after both
  const broken = [
    'class AppVm(app: Application) {',
    '    init {',
    '        downloads = store.list()',
    '        syncRows()',
    '    }',
    '    private var serverRows: List<Rail> = emptyList()',
    '    private fun syncRows() {',
    '        libRows = listOfNotNull(KeptRail.rail(downloads)) + serverRows',
    '    }',
    '}',
  ].join('\n');
  assert.deepEqual(initOrderFaults(broken), [{ line: 2, property: 'serverRows', via: 'syncRows' }]);
});

test('a field read directly by the block is refused too', () => {
  const direct = ['class Direct {', '    init {', '        println(later)', '    }', '    private var later = 1', '}'].join('\n');
  assert.deepEqual(initOrderFaults(direct), [{ line: 2, property: 'later', via: 'the init block' }]);
});

test('a lambda assigned in an init runs later, so it is not the same fault', () => {
  const fine = ['class Fine {', '    init {', '        store.onChange = { rows = store.list() }', '    }', '    private var rows: List<Int> = emptyList()', '}'].join('\n');
  assert.deepEqual(initOrderFaults(fine), []);
});

test('a class with no init block is not examined', () => {
  assert.deepEqual(initOrderFaults('class Plain { private var later = 1\n fun read() = later }'), []);
});
