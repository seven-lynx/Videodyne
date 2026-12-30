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
// `broadcaster.js:526`) or in parentheses straight after the number (`main.js:573-576 (startEmbedded)`).
// Nothing read the second shape until #270, and `packaging/prepare.cjs` cited `startEmbedded` at a line
// inside another function for as long as that line was not blank.
//
// A citation that points at a comment is allowed - `docs/SCHEDULE.md` cites `scheduler.js:9-15`
// deliberately - but a sentence that names a symbol may not land outside it.
//
// A citation whose target is NOT a `.js`/`.cjs`/`.mjs` module is counted and left alone on purpose. On
// 2026-12-30, 47 of the tree's citations pointed elsewhere: 12 at `.md`, 11 at `.yml`, 9 at `.json`, 6 at
// `.brs`, and the rest at external paths (a `node_modules` file, `tools/jfplan.mjs`). Fourteen were read
// by hand and eleven held; the misses were real but too few and too ragged to hold mechanically - a
// paragraph sending the owner to a Markdown heading, and three YAML globs cited one to three lines above
// the glob. A `.md` line is a heading, a table row or a blank with nothing a sentence names as a symbol; a
// `.json` line is a `"key": value` only when the indentation is right; a `.brs` line is an identifier only
// when it declares a function, which is rare. The reader cannot hold any of those to the module standard -
// the sentence quotes a value or a path, not a declarator - so it refuses to hold them rather than fire on
// every prose anchor. The hand review is what catches this class, not the case: a future widening must find
// a mechanical anchor in each target the way the `Dockerfile:N` instruction rule did, or it is a rule that
// fires on prose forever (#185's lesson).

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
/** A token that repeats is a place only beside the citation: a table row says `detectHw`, `probeFilters`
 *  and `processAds` next to one range, and one of them is within this many lines of it. Wide enough to
 *  cover a table row's whole span, narrow enough that a name mentioned only in the opening note does not
 *  count as the place a reader was sent. */
const BESIDE = 40;

/** The identifier-shaped tokens in the clause a citation sits in, not the whole line. A row can carry
 *  four citations, and a token beside the third one is not a claim about the first; the clause is what a
 *  reader reads as one sentence, cut at the separators a row and a sentence use between citations. The
 *  citation's own span is never cut, so the `.` inside `media.js:50` is not a boundary. */
function clauseIdents(line, start, end) {
  let lo = start;
  let hi = end;
  // A citation in parentheses names the clause before the parenthesis (`the floor `FILL_FLOOR`
  // (`media.js:49`)`), so the scan starts behind the open bracket, not at the number.
  while (lo > 0 && !/[,;\n]/.test(line[lo - 1]) && !/\.\s/.test(line.slice(lo - 2, lo))) lo--;
  while (hi < line.length && !/[,;\n]/.test(line[hi]) && !/\.\s/.test(line.slice(hi, hi + 2))) hi++;
  const clause = line.slice(lo, hi);
  return [...clause.matchAll(/`([^`]+)`/g)].map((n) => n[1])
    .filter((t) => /^[A-Za-z_$][\w$.]*$/.test(t) && /[A-Z_]/.test(t) && /[A-Za-z]/.test(t));
}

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
      if (!lines) continue; // a citation of a document, a `.json`/`.yml`/`.brs`, or a path outside the tree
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
      // pre-flight writes `main.js:573-576 (startEmbedded)` - and the blank-line rule alone would let
      // that parenthesis name a symbol a hundred lines away (#270).
      const beside = /^\s*\(([A-Za-z_$][\w$]*)\)/.exec(line.slice(m.index + m[0].length));
      const named = [...line.matchAll(/`([A-Za-z_$][\w$]*)`/g)]
        .map((n) => n[1])
        .concat(beside ? beside[1] : [])
        .filter((n) => spans.get(name).has(n));
      if (named.length && !named.some((n) => lo >= spans.get(name).get(n)[0] && lo <= spans.get(name).get(n)[1])) {
        bad.push(`${where}: ${named.map((n) => `${n} sits at ${spans.get(name).get(n).join('-')}`).join(', ')}`);
        continue;
      }
      // A sentence that names no symbol held only to the blank-line rule let a prose citation pass with
      // the wrong line (#523): `docs/REMOTE.md` cited the bind knob at a comment and the cookie flags at
      // the reader, and the case stayed green. A sentence quoting identifier-shaped tokens - an env var, a
      // constant, a column - is held to the one nearest its citation, which is what names the place.
      if (!named.length) {
        // Only the first citation in a clause is held. A row that lists nine functions and cites three
        // ranges is one claim - `registerGuide` opens the group and `574-591` says where it runs - so
        // holding a later number to the first name would read the row as nine separate claims.
        if (/[A-Za-z0-9_-]+\.js:\d+/.test(line.slice(0, m.index))) continue;
        // A sentence quoting several tokens names no single place only when none of them is in the module.
        // When one is, it is the token the citation is about - #185 was a boot table row listing four
        // functions and citing a line inside the TLS block, and the `length !== 1` skip let it through.
        // A row like `1000; ... calls ensureChannelSchedule` is about the token nearest the number, so the
        // nearest held token is the claim and the others are read as context around it.
        const inModule = clauseIdents(line, m.index, m.index + m[0].length).map((token) => {
          const word = new RegExp(`\\b${token.replace(/[.$]/g, '\\$&')}\\b`);
          const at = [];
          lines.forEach((l, j) => { if (word.test(l)) at.push(j + 1); });
          return { token, at };
        }).filter((t) => t.at.length);
        if (!inModule.length) continue;
        const dist = ({ at }) => Math.min(...at.map((n) => (n < lo ? lo - n : n > hi ? n - hi : 0)));
        const nearest = inModule.reduce((a, b) => (dist(a) <= dist(b) ? a : b));
        // A token that sits on exactly one line is the place itself, so the citation has to land on it -
        // the one-token case keeps its exactness. A token that repeats is a place only beside the number.
        const limit = nearest.at.length === 1 ? 0 : BESIDE;
        if (dist(nearest) > limit) {
          bad.push(`${where}: \`${nearest.token}\` ${nearest.at.length === 1 ? 'is only at' : 'is at'} ${nearest.at.join(', ')}`);
        }
        continue;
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

test('a document names the module a line belongs to, never a bare line number', () => {
  // #510: `docs/BROADCAST.md` cited most of `src/broadcaster.js` as a bare `:NNN` behind a backticked
  // name, and the case above reads `file.js:N` only - so none of those anchors was ever opened, and
  // by 2026-12-29 they were more than 250 lines out. The form names no file for the scan to read, so
  // a document that writes it carries a citation nothing can hold; the absolute form is the same
  // sentence with a module in it, and every anchor on that page was re-measured into it.
  // `CHANGELOG.md` is history and keeps the text it was written with, so it is not read.
  const docs = [
    ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
    'README.md',
  ];
  const bad = docs.flatMap((file) => read(file).split('\n').flatMap((line, i) =>
    [...line.matchAll(/`:\d+(?:-\d+)?`/g)].map((m) => `${file}:${i + 1} writes ${m[0]}`)));
  assert.deepEqual(bad, [], 'a bare line anchor names no module, so nothing can hold it to the line it means');
});

test('a symbol written in parentheses is held to its span like one in backticks', () => {
  // #270: the pre-flight writes `main.js:573-576 (startEmbedded)`, and the paragraph that sends a reader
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

test('a citation that names no symbol is held to the one line its token sits on', () => {
  // #523: a sentence that quotes a token rather than a symbol was checked only for existing on a
  // non-blank line, so `docs/REMOTE.md` cited the bind knob at a comment and the cookie flags at the
  // reader and the case stayed green. The token is one identifier-shaped word, and it names a single
  // line of the module - so a citation to any other line is a claim the sentence does not support.
  const hostAt = modules.get('media').findIndex((l) => /\bFILL_FLOOR\b/.test(l)) + 1;
  assert.deepEqual(citationProblems('planted.md', `the floor \`FILL_FLOOR\` (\`media.js:${hostAt}\`)`), []);
  assert.deepEqual(citationProblems('planted.md', `the floor \`FILL_FLOOR\` (\`media.js:${hostAt + 1}\`)`),
    [`planted.md:1 cites media.js:${hostAt + 1}: \`FILL_FLOOR\` is only at ${hostAt}`]);
  // #185: the count of every `*.js:N` citation on 2026-12-30 found 26 sentences quoting several tokens
  // and 49 quoting one that repeats, and hand-checking them found the boot table citing a line inside the
  // TLS block. Two shapes, two reasons they name one place after all: a token the module carries is the
  // one the citation is about even beside other names, and a repeated token is a place once the number is
  // behind its first occurrence. A row that carries none of its tokens is still left alone, because it
  // names nothing the module can answer for.
  const starterAt = modules.get('server').findIndex((l) => /\bensureStarterPacks\b/.test(l)) + 1;
  assert.deepEqual(citationProblems('planted.md',
    `\`a\`, \`processAds\` and \`ensureSchedule\` (\`server.js:${starterAt}\`)`), []);
  assert.ok(citationProblems('planted.md',
    `\`detectHw\`, \`probeFilters\`, \`ensureStarterPacks\`, \`processAds\` (\`server.js:900\`)`).length > 0);
  // A sentence naming tokens the module does not carry at all - a row of future constants, say - still
  // names no place to hold, so the case keeps its silence there rather than failing a record.
  assert.deepEqual(citationProblems('planted.md', 'one `STATION` constant (`iptvout.js:44`)'), []);
});
