import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A `file.js:N` in a document or a comment is a claim about one line of one file. `#126` was that
// a claim going false: one anchor in `scheduler.js` was blank and `extendOne` was cited at a line inside
// `extendRotation`, which one case then held for that module alone. On 2026-12-04, `dev` @ `739c198`
// still carried eight citations into blank lines elsewhere, so this case holds every citation in the tree
// to the module it names: the line exists, it is not whitespace, and when the citing sentence names a
// symbol, the line sits inside that symbol's span. Adding a note to the top of a module moves every anchor
// below it, so this is the case that stays red until the documents follow the code rather than the other
// way round.
//
// It read `src/` alone until 2026-12-05, which is why `#186` could sit there: `docs/CLIENTS.md` cited a
// `catch` in `desktop/main.js` for the line that loads the window, and two `packaging/` files cited a font
// lookup that had moved 160 lines down. A module outside `src/` now resolves too, and a sentence that names
// no symbol is only ever held to the blank-line rule - so the correction carries a name beside its number.
//
// A name counts in either of the two shapes the tree writes it: in backticks (`pickFiller`,
// `broadcaster.js:520`) or in parentheses straight after the number (`main.js:565-568 (startEmbedded)`).
// Nothing read the second shape until #270, and `packaging/prepare.cjs` cited `startEmbedded` at a line
// inside another function for as long as that line was not blank.
//
// A citation that points at a comment is allowed - `docs/SCHEDULE.md` cites `scheduler.js:9-15`
// deliberately - but a sentence that names a symbol may not land outside it.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Every module a citation may name, as its lines, from the four trees that carry them: `src/`, and the
 * `desktop/`, `public/` and `packaging/` code that both cites and is cited. The key is the bare name a
 * citation writes before `.js`, so `src/` claims a name first - `ondemand` is `src/ondemand.js` - and a
 * tree outside it only answers for a name nothing in `src/` took (#186).
 */
const CODE = ['.js', '.cjs', '.mjs'];
const modules = new Map();
for (const rel of ['src', 'desktop', 'public', 'packaging'].flatMap((d) => fs
  .readdirSync(path.join(ROOT, d), { withFileTypes: true })
  .filter((e) => e.isFile() && CODE.some((x) => e.name.endsWith(x)))
  .map((e) => `${d}/${e.name}`))) {
  const name = path.basename(rel).replace(/\.(?:c|m)?js$/, '');
  if (!modules.has(name)) modules.set(name, read(rel).split('\n'));
}

/**
 * The image's own line numbers, read so a `Dockerfile:N` is a claim the same way a `server.js:N` is.
 * `#215` was `packaging/deb/videodyne-server.service` citing the line above the `CMD` it meant, and this
 * case never looked at either file: the citation regex only knew `.js`, and `packaging/` claimed three
 * extensions that did not include the unit file. An instruction the citing sentence names (`CMD`,
 * `COPY`, `ENV` …) has to be the instruction the cited line starts with.
 */
const dockerfile = read('Dockerfile').split('\n');
const INSTRUCTION = /^(FROM|ARG|RUN|COPY|ADD|WORKDIR|ENV|EXPOSE|VOLUME|USER|HEALTHCHECK|CMD|ENTRYPOINT|LABEL|SHELL|STOPSIGNAL)\b/;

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

/** Every tracked surface that cites a module: the documents, the readme and the five code trees. */
function targets() {
  const dir = (d, exts = ['.js']) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
    .filter((e) => e.isFile() && exts.some((x) => e.name.endsWith(x)))
    .map((e) => `${d}/${e.name}`);
  return [
    ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
    'README.md',
    ...dir('src'), ...dir('test'), ...dir('desktop', CODE), ...dir('public'),
    // `packaging/` is where the desktop build's citations live: the builder manifest is YAML and the
    // pre-flight is CJS, and both pointed at `main.js` lines that had not carried a font lookup for months
    ...dir('packaging', [...CODE, '.yml', '.md', '.service']),
    // The deb's unit file sits one level below where a flat listing looks, and it is the file whose own
    // comment cited the wrong `Dockerfile` line for a year (#215). `payload/` is build staging, not source.
    ...dir('packaging/deb', ['.service']),
  ];
}

/**
 * Every citation in one file's text that does not land where its sentence puts it. The text is a
 * parameter rather than a path so the planted case below can run a line the tree does not carry through
 * this same scan - a case that reads only the tree proves nothing about a rule the tree already obeys.
 */
function citationProblems(file, text) {
  const bad = [];
  text.split('\n').forEach((line, i) => {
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
      // A name in parentheses straight after the number is the same claim as one in backticks - the
      // pre-flight writes `main.js:565-568 (startEmbedded)` - and the blank-line rule alone would let
      // that parenthesis name a symbol a hundred lines away (#270).
      const beside = /^\s*\(([A-Za-z_$][\w$]*)\)/.exec(line.slice(m.index + m[0].length));
      const named = [...line.matchAll(/`([A-Za-z_$][\w$]*)`/g)]
        .map((n) => n[1])
        .concat(beside ? beside[1] : [])
        .filter((n) => spans.get(name).has(n));
      if (named.length && !named.some((n) => lo >= spans.get(name).get(n)[0] && lo <= spans.get(name).get(n)[1])) {
        bad.push(`${where}: ${named.map((n) => `${n} sits at ${spans.get(name).get(n).join('-')}`).join(', ')}`);
      }
    }
    for (const m of line.matchAll(/(?:^|[^A-Za-z0-9_./-])Dockerfile:(\d+)(?:-(\d+))?/g)) {
      const lo = Number(m[1]);
      const hi = Number(m[2] ?? m[1]);
      const where = `${file}:${i + 1} cites Dockerfile:${m[2] ? `${lo}-${hi}` : lo}`;
      if (lo < 1 || lo > hi || hi > dockerfile.length) {
        bad.push(`${where}: not a range inside a ${dockerfile.length}-line file`);
        continue;
      }
      const said = dockerfile[lo - 1].trim();
      if (!said || said.startsWith('#')) {
        bad.push(`${where}: points at a blank line or a comment`);
        continue;
      }
      const named = [...line.matchAll(/`([A-Z]+)`/g)].map((n) => n[1]).filter((n) => INSTRUCTION.test(n));
      const carries = INSTRUCTION.exec(said)?.[1];
      if (named.length && !named.some((n) => n === carries)) {
        bad.push(`${where}: the line starts with ${carries ? `\`${carries}\`` : 'no instruction'}, and the sentence names ${named.map((n) => `\`${n}\``).join(' or ')}`);
      }
    }
  });
  return bad;
}

test('every line a document or a comment cites is the line that carries it', () => {
  const bad = targets().flatMap((file) => citationProblems(file, read(file)));
  assert.deepEqual(bad, [], 'a citation names a line of a module that does not carry what its sentence names');
});

test('a symbol written in parentheses is held to its span like one in backticks', () => {
  // #270: the pre-flight writes `main.js:565-568 (startEmbedded)`, and the paragraph that sends a reader
  // there cited that same function more than a hundred lines above its declaration - lines the blank-line
  // rule alone let pass, so the parenthesis named a symbol elsewhere in the module and nothing read it.
  // The span's own first line passes the scan; the declaration after its last line does not.
  const [at, end] = spans.get('main').get('startEmbedded');
  const after = end + 1;
  assert.deepEqual(citationProblems('planted.md', `\`main.js:${at}-${end} (startEmbedded)\``), []);
  assert.deepEqual(citationProblems('planted.md', `\`main.js:${after} (startEmbedded)\``),
    [`planted.md:1 cites main.js:${after}: startEmbedded sits at ${at}-${end}`]);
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
