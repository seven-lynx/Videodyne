import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { badgesOf, render, stateFor } from '../scripts/badges.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('a hand-written override outranks the entry state when the renderer draws', () => {
  const data = {
    progress: { closed: 1, total: 1 },
    platforms: [{ id: 'desktop', name: 'desktop', state: 'live', override: 'beta' }],
  };
  assert.equal(stateFor(data.platforms[0]), 'beta', 'an override is the state the renderer draws');
  const [desktop] = badgesOf(data);
  assert.match(desktop.text, /fill="#dfb317"/, 'beta draws the yellow state');
  assert.doesNotMatch(desktop.text, /fill="#4c1"/, 'the stale live green is not drawn');
});

test('the committed entry and its rendered badges are current', () => {
  const result = render(root, { check: true });
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('a CRLF checkout of every committed badge is read as current', () => {
  const dir = mkdtempSync(path.join(tempDir(), 'videodyne-badges-'));
  try {
    mkdirSync(path.join(dir, 'docs', 'badges'), { recursive: true });
    copyFileSync(path.join(root, 'docs', 'platforms.json'), path.join(dir, 'docs', 'platforms.json'));
    for (const name of readdirSync(path.join(root, 'docs', 'badges'))) {
      const text = readFileSync(path.join(root, 'docs', 'badges', name), 'utf8').replace(/\r?\n/g, '\r\n');
      writeFileSync(path.join(dir, 'docs', 'badges', name), text, 'utf8');
    }
    const result = render(dir, { check: true });
    assert.equal(result.code, 0, result.lines.join('\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the committed entry carries a state on every platform', () => {
  const data = JSON.parse(readFileSync(path.join(root, 'docs', 'platforms.json'), 'utf8'));
  assert.equal(typeof data.progress, 'object');
  for (const platform of data.platforms) {
    assert.ok(platform.state, `${platform.id} carries the state its writer publishes`);
  }
});
