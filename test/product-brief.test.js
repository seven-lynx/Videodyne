import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The plan review found the plan contract answered nowhere: no User, no Problem, no Appetite, no
// Risks, no Verification table. `docs/PRODUCT.md` is that answer as one tracked page, and this case
// is the copy a clone can read - `plan-check.mjs` lives in a different tree and is not this
// repository's gate, so the shape it enforces is asserted here too.
//
// Both directions, as the contract itself asks: a `MUST` with no Verification row is an unfinished
// promise, and a Verification row for a requirement the page does not state is a row about nothing.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const doc = read('docs/PRODUCT.md');

/** The body of a `## <name>` section, up to the next `## ` heading. */
function section(name) {
  const lines = doc.split('\n');
  const at = lines.findIndex((line) => new RegExp(`^##\\s+${name}\\s*$`, 'i').test(line));
  if (at === -1) return '';
  const rest = [];
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) break;
    rest.push(lines[i]);
  }
  return rest.join('\n').trim();
}

test('the brief states the three lines the contract opens with', () => {
  for (const label of ['User', 'Problem', 'Appetite']) {
    assert.match(doc, new RegExp(`^${label}:\\s*\\S`, 'im'), `the brief has no ${label}: line`);
  }
});

test('every section the contract names is present and says something', () => {
  for (const name of ['Non-goals', 'Data', 'Interfaces', 'Risks', 'Done', 'Verification', 'First slice']) {
    assert.ok(section(name).length > 0, `the brief has no ${name} section, or it is empty`);
  }
});

test('each non-goal carries its reason', () => {
  const bullets = section('Non-goals').split('\n').filter((line) => /^[-*]\s+\S/.test(line));
  assert.ok(bullets.length >= 3, 'the brief cuts almost nothing, which is a brief that decided nothing');
  for (const bullet of bullets) {
    assert.match(bullet, /\s-\s+\S/, `a non-goal has no reason: ${bullet.slice(0, 60)}`);
  }
});

test('every MUST has a Verification row, and every row has a MUST', () => {
  const musts = [...section('Interfaces').matchAll(/\b(req-\d+):[^\n]*\bMUST\b/gi)].map((m) => m[1].toLowerCase());
  assert.ok(musts.length > 0, 'the Interfaces section promises nothing');
  const rows = section('Verification').split('\n')
    .map((line) => line.split('|').slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells.length >= 4 && /^req-\d+$/i.test(cells[0]))
    .map((cells) => cells[0].toLowerCase());
  for (const id of musts) assert.ok(rows.includes(id), `${id} has a MUST and no Verification row`);
  for (const id of rows) assert.ok(musts.includes(id), `${id} has a Verification row and no MUST`);
});

test('a risk row carries its impact, its cheapest test and its timebox', () => {
  const rows = section('Risks').split('\n')
    .map((line) => line.split('|').slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells.length >= 5 && !/^[-: ]+$/.test(cells[0]) && cells[0].toLowerCase() !== 'risk');
  assert.ok(rows.length >= 3, 'the brief names almost no risk');
  for (const cells of rows) {
    assert.ok(cells.every((cell) => cell !== ''), `a risk row has an empty cell: ${cells[0]}`);
    assert.match(cells[4], /\b(hour|evening|day|week|minute)/i, `${cells[0]} has no timebox`);
  }
});

test('the brief is reachable from the docs index', () => {
  assert.match(read('docs/README.md'), /\[PRODUCT\.md\]\(PRODUCT\.md\)/, 'the index does not link the brief');
});

test('a decision the owner has not made is marked, not decided', () => {
  assert.match(doc, /owner to confirm/i, 'the appetite is the owner\'s, and the brief says so');
});
