import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `docs/platforms.json` is the fleet's status surface: the badge renderer draws one image per
// entry, and the README table is that entry read by a person. It listed five platforms while the
// tree builds seven - the phone flavor ships in the same Gradle call as the TV one, and `roku/`
// is a whole client - and it said `live` for a Raspberry Pi package whose own README line says
// the packages have not run on real Pi hardware. A status surface that overstates is the one
// thing it must not do, so this case holds both directions: every surface in the tree has a row,
// and a row that ships no proof is not `live`.
//
// It reads the tree as text and binds nothing: the entry, the renderer's own id rule, the README
// table, and one artifact path per platform.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)));

const entry = JSON.parse(read('docs/platforms.json'));
const byId = new Map(entry.platforms.map((platform) => [platform.id, platform]));

/** The ids the tree actually builds a client or a package for, and the path that proves it. */
const SURFACES = {
  desktop: 'desktop/package.json',
  pi: 'packaging',
  server: 'src/server.js',
  container: 'Dockerfile',
  'android-tv': 'android/app/build.gradle.kts',
  'android-phone': 'android/app/build.gradle.kts',
  roku: 'roku/manifest',
};

test('every surface the tree builds has a row in the platform entry', () => {
  for (const [id, proof] of Object.entries(SURFACES)) {
    assert.ok(exists(proof), `${id} claims ${proof}, which is not in the tree`);
    assert.ok(byId.has(id), `no \`${id}\` row in docs/platforms.json, and ${proof} is in the tree`);
  }
});

test('a row that ships no hardware proof does not read live', () => {
  const readme = read('README.md');
  const untested = /have not run on real Pi hardware/.test(readme);
  assert.ok(untested, 'the README line this case rests on is gone; re-read it before changing the state');
  assert.notEqual(byId.get('pi')?.state, 'live',
    'the README says the arm64 packages have not run on real Pi hardware, so the Pi row cannot read live');
  assert.equal(byId.get('pi')?.state, 'beta', 'the Pi row states the state its packages have reached');
});

test('every row names a platform in words, and its own badge file is rendered', () => {
  for (const platform of entry.platforms) {
    assert.match(platform.id, /^[a-z0-9][a-z0-9._-]*$/, `${platform.id} is not an id the renderer draws`);
    assert.ok(platform.name && platform.name === platform.name.toLowerCase(),
      `${platform.id} carries the label its badge shows, lowercase`);
    assert.ok(exists(`docs/badges/${platform.id}.svg`), `docs/badges/${platform.id}.svg is not rendered`);
  }
});

test('the README status table draws one badge per row', () => {
  const readme = read('README.md');
  const table = readme.slice(readme.indexOf('## Status'));
  for (const platform of entry.platforms) {
    assert.ok(table.includes(`docs/badges/${platform.id}.svg`),
      `the README status table does not draw docs/badges/${platform.id}.svg`);
  }
});

test('the count badge is the renderer count, not a hand-kept percentage', () => {
  assert.match(read('docs/badges/progress.svg'), />\d+\/\d+</, 'the progress badge carries `3/5`, never a percentage');
});
