// The release build type must carry the signing config, not only the beta one: the owner's release was
// coming out unsigned because `betaSigning` was attached to `beta` alone (2026-12-31).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const gradle = readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8');

function block(name) {
  const start = gradle.indexOf(`getByName("${name}") {`);
  assert.ok(start >= 0, `no getByName("${name}") block`);
  const end = gradle.indexOf('}', start);
  return gradle.slice(start, end);
}

test('the release build type attaches the signing config when the four properties arrive', () => {
  assert.match(block('release'), /signingConfig\s*=\s*it/);
  assert.match(block('release'), /betaSigning\?\.let/);
});

test('the signing config is still built only from the four properties together', () => {
  for (const p of ['videodyneKeystore', 'videodyneStorePassword', 'videodyneKeyAlias', 'videodyneKeyPassword']) {
    assert.ok(gradle.includes(`gradleProperty("${p}")`), `${p} is read`);
  }
});
