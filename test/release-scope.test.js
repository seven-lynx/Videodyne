import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The release page had no recorded scope or non-goals. `docs/RELEASE.md` is the record; this case
// keeps either half from going missing and pins its scope to the tag family and workflow that
// produce a release.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

/** The body of a `## <name>` section, up to the next `## ` heading. */
function section(text, name) {
  const at = text.indexOf(`## ${name}\n`);
  if (at === -1) return '';
  const rest = text.slice(at + name.length + 4);
  const next = rest.search(/\n## /);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

/** What a release page still lacks, as a list of gaps. */
function gaps(text) {
  const out = [];
  const scope = section(text, 'What a release includes');
  const nonGoals = section(text, 'Non-goals');
  if (scope === '') out.push('missing the scope section');
  if (nonGoals === '') out.push('missing the non-goals section');
  for (const needle of ['desktop-v<version>', 'desktop-v*', 'CHANGELOG.md', 'desktop/package.json',
    'packaging/versions.json', 'package.json', 'android/app/build.gradle.kts']) {
    if (!scope.includes(needle)) out.push(`scope does not name ${needle}`);
  }
  for (const needle of ['hosted service', 'telemetry', 'signed', 'v*', 'PAID-PLANS.md',
    'Microsoft Store']) {
    if (!nonGoals.includes(needle)) out.push(`non-goals do not name ${needle}`);
  }
  return out;
}

test('the release page records a scope and non-goals', () => {
  const doc = read('docs/RELEASE.md');
  assert.ok(section(doc, 'Checking a release').length > 20, 'the page states how a release is checked');
  assert.deepEqual(gaps(doc), [], 'gaps in the release scope page');
});

test('the scope follows the release workflow and the index links the page', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /\n {2}push:\n {4}tags:\n {6}- 'desktop-v\*'\n/, 'desktop-v* is the push tag a release comes from');
  assert.ok(wf.includes("startsWith(github.ref, 'refs/tags/')"), 'a tag runs the release steps');
  assert.match(read('docs/README.md'), /\[RELEASE\.md\]\(RELEASE\.md\)/);
});

test('a page without a section is reported', () => {
  const doc = read('docs/RELEASE.md');
  const withoutNonGoals = doc.replace(/## Non-goals[\s\S]*?(?=\n## )/, '');
  assert.notDeepEqual(gaps(withoutNonGoals), [], 'a page missing non-goals is a gap');
  const withoutScope = doc.replace(/## What a release includes[\s\S]*?(?=\n## )/, '');
  assert.notDeepEqual(gaps(withoutScope), [], 'a page missing its scope is a gap');
});
