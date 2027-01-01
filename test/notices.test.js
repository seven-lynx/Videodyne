import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shipped, render, readBlock, check, DOC } from '../scripts/notices.mjs';

// RR-13: the release audit found no dependency license list and no check behind one. The list is
// only worth keeping if it is the one the lockfiles produce and drift cannot pass silently, so
// this file pins the committed page, the CLI check, and the refusal on a package with no license.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts', 'notices.mjs');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

test('the page lists every shipped package from both lockfiles with its license', () => {
  const text = read(DOC);
  const verdict = check(text);
  assert.equal(verdict.ok, true, verdict.reason);
  const block = readBlock(text);
  assert.ok(block !== null, 'the dependency block is present');

  const lock = JSON.parse(read('package-lock.json')).packages;
  const expected = Object.keys(lock).filter((key) => key !== '').length;
  const serverBlock = block.split('### Desktop app')[0];
  const rows = serverBlock.split('\n').filter((line) => line.startsWith('| `'));
  assert.equal(rows.length, expected, 'the server table lists every package in package-lock.json');

  assert.match(block, /\| `fastify` \| \d[^|]* \| MIT \|/, 'fastify rides the server payload');
  assert.match(block, /\| `electron-updater` \| \d[^|]* \| MIT \|/, 'electron-updater rides the app');
  assert.match(block, /\| `electron` \| \d[^|]* \| MIT \|/, 'Electron is the desktop runtime');
  assert.doesNotMatch(block, /`electron-builder`/, 'build tooling is not shipped');
});

test('the check passes on the tree and fails on a stale copy', () => {
  const ok = run('--check');
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);

  const stale = read(DOC).replace(/^\| `fastify` .*$/m, '');
  const tmp = path.join(tempDir(), `third-party-stale-${process.pid}.md`);
  fs.writeFileSync(tmp, stale, 'utf8');
  try {
    const bad = run('--check', '--file', tmp);
    assert.equal(bad.status, 1, 'a missing row must fail the check');
    assert.match(`${bad.stdout}${bad.stderr}`, /stale/i);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

test('a package with no license is refused rather than listed blank', () => {
  const packages = { 'node_modules/unlicensed': { version: '1.0.0' } };
  assert.throws(() => shipped(packages, ['unlicensed']), /names no license/);
});

test('the rendered block is the one the page carries', () => {
  assert.equal(readBlock(read(DOC)), render());
});
