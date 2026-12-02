import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `docs/CLIENTS.md` claims to be measured from the source, and it folded both Android apps into one
// `Android (both)` column - which stopped being true the day the phone app and the TV app had their own
// application ids, own manifests and own screens. The client order that ranks them (desktop, phone, Roku,
// TV) needs a column per client, and the parity rule that binds each rank needs every gap to carry a
// reason instead of a silent dash.
//
// This file is what keeps that table honest, the way `api-docs.test.js` keeps `docs/API.md` honest: the
// same route scan over `src/*.js`, a normalised comparison, and no port bound. It asserts three things a
// reader would otherwise have to take on trust - the five client columns are the five known clients, every
// row answers every column, and every route the table names is a route the server actually registers. A
// renamed route or a sixth client therefore fails here rather than drifting quietly in a document.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');

/** The clients the table is allowed to have a column for, in the order it shows them. */
const CLIENTS = ['Web', 'Desktop', 'Android TV', 'Android phone', 'Roku'];

/** One shape for a path: `<x>` and `:x` are the same placeholder, and a query string is not the path. */
const norm = (p) => p.split('?')[0].replace(/<[^>]*>/g, ':').replace(/:[A-Za-z0-9_]+/g, ':').replace(/\/+$/, '');

const registered = fs.readdirSync(srcDir)
  .filter((f) => f.endsWith('.js'))
  .flatMap((f) => [...fs.readFileSync(path.join(srcDir, f), 'utf8').matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)]
    .map((m) => `${m[1].toUpperCase()} ${norm(m[2])}`));

/** The route table in `docs/CLIENTS.md`: the header row, then one cell array per route. */
function table() {
  const lines = fs.readFileSync(path.join(root, 'docs', 'CLIENTS.md'), 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => /^\|\s*Route\s*\|/.test(line));
  assert.ok(start >= 0, 'docs/CLIENTS.md has no route table (a row starting `| Route |`)');
  const rows = [];
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.startsWith('|')) break;
    if (/^\|[\s|:-]+\|$/.test(line)) continue; // the `|---|---|` separator
    rows.push(line.split('|').slice(1, -1).map((cell) => cell.trim()));
  }
  return rows;
}

const rows = table();

test('the table has one column per client, and no more', () => {
  assert.ok(registered.length > 40, `the route scan found ${registered.length} routes in src/*.js`);
  assert.ok(rows.length >= 10, `the table has ${rows.length} rows`);
  assert.deepEqual(rows[0].slice(1), CLIENTS, 'the header names exactly these clients, in this order');
  for (const row of rows.slice(1)) {
    assert.equal(row.length, CLIENTS.length + 1, `row \`${row[0]}\` has ${row.length} cells, not ${CLIENTS.length + 1}`);
  }
});

test('every cell is a tick or a dash with its reason', () => {
  for (const row of rows.slice(1)) {
    for (const [i, cell] of row.slice(1).entries()) {
      const ok = cell.startsWith('✓') || /^-\s+\S/.test(cell);
      assert.ok(ok, `${CLIENTS[i]} answers \`${row[0]}\` with \`${cell}\`; use a tick, or a dash and the reason`);
    }
  }
});

test('every route the table names is a route the server registers', () => {
  const missing = [];
  for (const row of rows.slice(1)) {
    for (const m of row[0].matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_:./*-]*)/g)) {
      const route = `${m[1]} ${norm(m[2])}`;
      if (route.endsWith('*')) {
        const prefix = `${m[1]} ${norm(m[2].slice(0, -1))}`;
        if (!registered.some((r) => r.startsWith(prefix))) missing.push(`${route} (no route under it)`);
      } else if (!registered.includes(route)) {
        missing.push(route);
      }
    }
    // A path with no method in front of it documents a `GET`, as `api-docs.test.js` already assumes.
    for (const m of row[0].matchAll(/(^|,)\s*`(\/[A-Za-z0-9_:./*-]+)`/g)) {
      const route = `GET ${norm(m[2])}`;
      if (m[2].endsWith('*')) {
        const prefix = `GET ${norm(m[2].slice(0, -1))}`;
        if (!registered.some((r) => r.startsWith(prefix))) missing.push(`${route} (no route under it)`);
      } else if (!registered.includes(route)) {
        missing.push(route);
      }
    }
  }
  assert.deepEqual([...new Set(missing)].sort(), [], 'routes the table names and the server does not register');
});
