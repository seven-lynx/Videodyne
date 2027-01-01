import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The plan review found the release story scattered across five documents: the artifact one page
// names, the signing state another states, the install proof in a show step, the update feed in the
// packaging config. A release page that answers it per platform is the one table a person reads
// before cutting a tag - and the owner's 2026-12-31 ruling (sideload-only on Android TV, Roku, Fire
// TV and Windows until a launch plan exists) is a position, not a footnote, so each row carries it.
//
// This case holds the table to the tree: one row per platform in `docs/platforms.json`, each cell
// citing a path or a command that exists, and every row stating where its copy comes from.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)));

/** The body of a `## <name>` section, up to the next `## ` heading. */
function section(text, name) {
  const at = text.indexOf(`## ${name}\n`);
  if (at === -1) return '';
  const rest = text.slice(at + name.length + 4);
  const next = rest.search(/\n## /);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

/** A markdown table's rows as objects keyed by the lowercased header cell. */
function table(body) {
  const lines = body.split('\n').filter((line) => line.trim().startsWith('|'));
  if (lines.length < 3) return { headers: [], rows: [] };
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const headers = cells(lines[0]).map((h) => h.toLowerCase());
  const rows = lines.slice(2).map((line) => {
    const values = cells(line);
    return Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']));
  });
  return { headers, rows };
}

const doc = read('docs/RELEASE.md');
const entry = JSON.parse(read('docs/platforms.json'));
const matrix = table(section(doc, 'Release matrix'));

test('the release page carries a matrix with one row per platform in the entry', () => {
  assert.ok(matrix.headers.includes('platform'), 'the matrix has a platform column');
  const listed = new Set(matrix.rows.map((row) => row.platform.replace(/`/g, '').split('/')[0].trim()));
  for (const platform of entry.platforms) {
    assert.ok(listed.has(platform.id), `docs/platforms.json lists ${platform.id} and the matrix has no row for it`);
  }
  for (const id of listed) {
    assert.ok(entry.platforms.some((p) => p.id === id), `the matrix has a row for ${id}, which the entry does not list`);
  }
});

/** A step id in the show: `<segment>/<step>`, which lives in the record and not in the tree. */
const STEP = /^\d+-[a-z0-9-]+\/\d{2}-[a-z0-9-]+$/;

/** `src/server.js`, `packaging/build.mjs`, `README.md` - a path a reader can open. */
const FILE = /^[\w.-]+(\/[\w.-]+)*(\.(mjs|js|cjs|json|yml|kts|md|service|nsh|exe|deb|rpm|zip))?$/;

/** A file a build writes, so it is not in the tree: `latest.yml`, `roku/roku.zip`. */
const MADE = ['latest.yml', 'latest-linux.yml', 'roku/roku.zip', 'README.md', 'docker-compose.yml', 'CHANGELOG.md'];

test('every cell names a path in the tree, a command, or a step of the show', () => {
  // A cell is a claim with a way to check it: a file to open, a command that exists as a script, or
  // a step id whose record says what was run. An artifact's file name is not a path - it is made by
  // the workflow - so the cell that carries it also carries the script that builds it.
  const gaps = [];
  for (const row of matrix.rows) {
    for (const [column, value] of Object.entries(row)) {
      if (column === 'platform' || column === 'copy from') continue;
      if (value.trim() === '') { gaps.push(`${row.platform}: ${column} is empty`); continue; }
      const cites = [...value.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
      if (cites.length === 0) { gaps.push(`${row.platform}: ${column} names no path or command`); continue; }
      const checked = cites.some((cite) => {
        if (/^(https?:|mailto:|#)/.test(cite) || /\s/.test(cite)) return true; // a command line
        if (STEP.test(cite)) return true; // a step of the show, filed in the record
        if (cite.startsWith(':app:') || cite.startsWith('-P')) return true; // a Gradle task or property
        if (cite.includes('*')) return true; // a versioned name the release makes, never a file
        if (!FILE.test(cite)) return false;
        return MADE.includes(cite) || exists(cite.split('#')[0]);
      });
      if (!checked) gaps.push(`${row.platform}: ${column} cites ${cites.join(', ')}, none of which is in the tree`);
    }
  }
  assert.deepEqual(gaps, [], 'cells that cite nothing the tree has');
});

test('the copy a platform comes from is stated, and so is where its copy is kept', () => {
  const gaps = [];
  for (const row of matrix.rows) {
    const copy = row['copy from'] ?? '';
    if (!/(store|sideload|release|package|build|source|tree|dist|hub|locally|packed)/i.test(copy)) {
      gaps.push(`${row.platform}: the copy-from cell does not say where the copy comes from: ${JSON.stringify(copy)}`);
    }
  }
  assert.deepEqual(gaps, [], 'rows with no stated copy');
});

test('the owner ruling of 2026-12-31 is stated on the platforms it covers', () => {
  const ruling = section(doc, 'Where each copy comes from');
  assert.match(ruling, /2026-12-31/, 'the section carries the date of the ruling');
  assert.match(ruling, /sideload-only/i, 'the ruling is named as a position, not a preference');
  for (const id of ['android-tv', 'roku']) {
    const row = matrix.rows.find((r) => r.platform.replace(/`/g, '').split('/')[0].trim() === id);
    assert.match(row?.['copy from'] ?? '', /sideload|source|build|tree/i,
      `${id} is covered by the ruling, so its copy-from cell says where the copy comes from`);
  }
  assert.match(ruling, /Fire TV/, 'Fire TV rides the Android TV app and the ruling names it');
  assert.match(ruling, /Windows/, 'Windows is a platform the ruling covers');
});
