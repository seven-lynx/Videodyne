import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Roku channel is BrightScript and SceneGraph, which no tool in this repo compiles and no test can
// run: `npm test` has no Roku in it, and the only device that could prove it belongs to the owner
// (R3). What a test can still hold is the three things a reader would otherwise take on trust - that
// `roku/` is a channel Roku would load at all, that every server path it asks for is a path the
// server registers, and that the one place the access key is concatenated is the one place.
//
// The fourth case is the parity rule in `docs/CLIENTS.md` made mechanical: the Roku column may tick a
// route only if the channel's source names that route. A tick nobody's code backs is the drift the
// table exists to catch, and it fails here instead of drifting quietly in a document.
//
// The route scan is the one `client-parity.test.js` and `api-docs.test.js` already use - the same
// `app.get('/x')` regex over `src/*.js` - so the two cannot disagree about what the server serves.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const roku = path.join(root, 'roku');
const read = (p) => fs.readFileSync(path.join(roku, p), 'utf8');

/** `<x>` and `:x` are the same placeholder, and a query string is not the path. */
const norm = (p) => p.split('?')[0].replace(/<[^>]*>/g, ':').replace(/:[A-Za-z0-9_]+/g, ':').replace(/\/+$/, '');

/** Every `.brs` and `.xml` under `roku/`, as paths relative to it. */
function files(dir = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(roku, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...files(rel));
    else if (/\.(brs|xml)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

/** The server paths the channel names, as literals - which is why they live in one function. */
const named = new Set(files()
  .flatMap((f) => [...read(f).matchAll(/"(\/(?:api|live)\/[A-Za-z0-9_:.\/-]*)"/g)].map((m) => norm(m[1]))));

const registered = new Set(fs.readdirSync(path.join(root, 'src'))
  .filter((f) => f.endsWith('.js'))
  .flatMap((f) => [...fs.readFileSync(path.join(root, 'src', f), 'utf8').matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)]
    .map((m) => norm(m[2]))));

const manifest = Object.fromEntries(read('manifest').split(/\r?\n/)
  .filter((line) => line.includes('='))
  .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));

test('roku/ is a channel Roku would load: a manifest, one screen, two components', () => {
  for (const key of ['title', 'id', 'major_version', 'minor_version', 'build_version', 'ui_resolutions']) {
    assert.ok(manifest[key], `the manifest has no \`${key}\`, which is one of the keys Roku requires`);
  }
  assert.equal(manifest.title, 'Videodyne', 'the channel is titled after the server it watches');
  assert.match(read('source/main.brs'), /CreateScene\("MainScene"\)/, 'source/main.brs creates the main scene');
  assert.deepEqual(fs.readdirSync(path.join(roku, 'components')).filter((f) => f.endsWith('.xml')).sort(),
    ['MainScene.xml', 'PlayerScene.xml'], 'the channel is a main scene and a player, and nothing else yet');
});

test('each component includes the one request helper, because Roku does not share source/', () => {
  // Roku compiles source/*.brs into the main thread and gives each component its own scope, so a
  // component cannot call apiUrl() unless that file is a second <script> in its own XML. One helper,
  // three includes - that is the documented workaround, and the reason this is asserted at all.
  for (const component of ['MainScene.xml', 'PlayerScene.xml']) {
    assert.match(read(`components/${component}`), /<script[^>]+uri="pkg:\/source\/api\.brs"/,
      `${component} does not include pkg:/source/api.brs, so it cannot build a URL with the key on it`);
  }
  assert.match(read('source/api.brs'), /function apiUrl\(/, 'the helper is apiUrl in source/api.brs');
});

test('every server path the channel names is a path the server registers', () => {
  assert.ok(named.size >= 4, `the channel names ${named.size} server paths, fewer than a live client needs`);
  assert.deepEqual([...named].filter((p) => !registered.has(p)).sort(), [],
    'paths the channel asks for and the server does not register');
});

test('the key is concatenated in one place, and no log line carries a URL', () => {
  // Comments name ?key= on purpose - they explain why it exists - so this reads the code with its
  // BrightScript `'` comments stripped, and a status label that prints the bare base is still allowed.
  const code = (f) => read(f).replace(/^\s*'.*$/gm, '');
  const holders = files().filter((f) => /roUrlTransfer/.test(code(f)));
  assert.deepEqual(holders, ['source/api.brs'], 'the HTTP transfer is made in exactly one file');
  const builders = files().filter((f) => f !== 'source/api.brs' && /[?&]key=/.test(code(f)));
  assert.deepEqual(builders, [], 'a second file builds a keyed URL instead of calling apiUrl');
  const loud = files().filter((f) => /^\s*print\b[^\n]*(key|url|apiBase)/im.test(code(f)));
  assert.deepEqual(loud, [], 'a URL here carries the key, so no log line may carry either');
});

test('the Roku column ticks only routes the channel actually asks for', () => {
  const lines = fs.readFileSync(path.join(root, 'docs', 'CLIENTS.md'), 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => /^\|\s*Route\s*\|/.test(line));
  assert.ok(start >= 0, 'docs/CLIENTS.md has no route table (a row starting `| Route |`)');
  const column = lines[start].split('|').slice(1, -1).map((cell) => cell.trim()).indexOf('Roku');
  assert.ok(column > 0, 'docs/CLIENTS.md lost its Roku column');
  const rows = [];
  for (let i = start + 1; i < lines.length && lines[i].startsWith('|'); i += 1) {
    if (/^\|[\s|:-]+\|$/.test(lines[i])) continue;
    rows.push(lines[i].split('|').slice(1, -1).map((cell) => cell.trim()));
  }
  const ticks = rows.filter((row) => row[column]?.startsWith('✓'));
  assert.ok(ticks.length > 0, 'the Roku column ticks nothing, so it claims nothing');
  const overclaimed = ticks.flatMap((row) => [...row[0].matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_:./*-]*)/g)]
    .filter((m) => !named.has(norm(m[2].replace(/\*$/, ''))))
    .map((m) => `${m[1]} ${m[2]}`));
  assert.deepEqual(overclaimed, [], 'the Roku column ticks routes the channel never asks for');
});

