import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { badgesOf, render } from '../scripts/badges.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('a derived state map outranks the hand-written entry state when the renderer draws', () => {
  const data = {
    progress: { closed: 1, total: 1 },
    states: { desktop: 'beta' },
    platforms: [{ id: 'desktop', name: 'desktop', state: 'live' }],
  };
  const [desktop] = badgesOf(data);
  assert.match(desktop.text, /fill="#dfb317"/, 'beta draws the yellow state');
  assert.doesNotMatch(desktop.text, /fill="#4c1"/, 'the stale live green is not drawn');
});

test('the committed entry and its rendered badges are current', () => {
  const result = render(root, { check: true });
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('the committed entry carries the derived states its writer publishes', () => {
  const data = JSON.parse(readFileSync(path.join(root, 'docs', 'platforms.json'), 'utf8'));
  assert.equal(typeof data.progress, 'object');
  assert.equal(typeof data.states, 'object');
  for (const platform of data.platforms) {
    assert.ok(platform.id in data.states, `${platform.id} has a derived state`);
  }
});
