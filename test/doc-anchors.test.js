import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A `file.js:N` in a document or a comment is a claim about one line of one file. `#126` was that
// claim going false: one anchor in `scheduler.js` was blank and `extendOne` was cited at a line inside
// `extendRotation`, which one case then held for that module alone. On 2026-12-04, `dev` @ `739c198`
// still carried eight citations into blank lines elsewhere, so this case holds every `src/*.js`
// citation in the tree to the module it names: the line exists, it is not whitespace, and when the
// citing sentence names a symbol, the line sits inside that symbol's span. Adding a note to the top
// of a module moves every anchor below it, so this is the case that stays red until the documents
// follow the code rather than the other way round.
//
// A citation that points at a comment is allowed - `docs/SCHEDULE.md` cites `scheduler.js:8-13`
// deliberately - but a sentence that names a symbol may not land outside it.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** Every module a citation may name, as its lines. */
const modules = new Map(
  fs.readdirSync(path.join(ROOT, 'src'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f.slice(0, -3), read(`src/${f}`).split('\n')]),
);

/** A declaration and its span: a function, a `const`, or a method. `docs-config.test.js` reads the first
 *  two off `scheduler.js`; the third is what a `broadcaster.js` anchor or a `channels.js` helper is. */
const DECL = /^(?:export )?(?:async )?function ([A-Za-z_$][\w$]*)\(|^(?:export )?const ([A-Za-z_$][\w$]*) =|^ {2}(?:async )?(?:static )?([A-Za-z_$][\w$]*)\([^)]*\)\s*\{/;
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'try', 'await', 'new']);

function spansOf(lines) {
  const starts = [];
  lines.forEach((line, i) => {
    const m = DECL.exec(line);
    const name = m && (m[1] || m[2] || m[3]);
    if (name && !KEYWORDS.has(name)) starts.push({ name, at: i + 1 });
  });
  return new Map(starts.map((s, k) => [s.name, [s.at, (starts[k + 1]?.at ?? lines.length + 1) - 1]]));
}

const spans = new Map([...modules].map(([name, lines]) => [name, spansOf(lines)]));

/** Every tracked surface that cites a module: the documents, the readme and the four code trees. */
function targets() {
  const dir = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.js'))
    .map((e) => `${d}/${e.name}`);
  return [
    ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
    'README.md',
    ...dir('src'), ...dir('test'), ...dir('desktop'), ...dir('public'),
  ];
}

test('every src/ line a document or a comment cites is the line that carries it', () => {
  const bad = [];
  for (const file of targets()) {
    read(file).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/([A-Za-z0-9_-]+)\.js:(\d+)(?:-(\d+))?/g)) {
        const [, name, from, to] = m;
        const lines = modules.get(name);
        if (!lines) continue; // a citation of a file outside src/, or of a document
        const lo = Number(from);
        const hi = Number(to ?? from);
        const where = `${file}:${i + 1} cites ${name}.js:${to ? `${lo}-${hi}` : lo}`;
        if (lo < 1 || lo > hi || hi > lines.length) {
          bad.push(`${where}: not a range inside a ${lines.length}-line file`);
          continue;
        }
        if (!lines[lo - 1].trim()) {
          bad.push(`${where}: points at a blank line`);
          continue;
        }
        const named = [...line.matchAll(/`([A-Za-z_$][\w$]*)`/g)]
          .map((n) => n[1])
          .filter((n) => spans.get(name).has(n));
        if (named.length && !named.some((n) => lo >= spans.get(name).get(n)[0] && lo <= spans.get(name).get(n)[1])) {
          bad.push(`${where}: ${named.map((n) => `${n} sits at ${spans.get(name).get(n).join('-')}`).join(', ')}`);
        }
      }
    });
  }
  assert.deepEqual(bad, [], 'a citation names a line of a src/ module that does not carry what its sentence names');
});

test('the nine core modules open with a design note a reader meets before the code', () => {
  // `#36`: the modules carrying the broadcast's invariants opened with an import list, so the rule a
  // reader needed first was 400-900 lines down. The other modules already do this; these nine did not.
  const nine = ['channels', 'broadcaster', 'server', 'db', 'media', 'scanner', 'nfo', 'config', 'tts'];
  const bad = nine.filter((name) => {
    const first = modules.get(name).find((line) => line.trim());
    return !first.startsWith('//');
  });
  assert.deepEqual(bad, [], 'these modules open with something other than a note');
});
