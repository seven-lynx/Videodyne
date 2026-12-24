import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// RR-10: the release-readiness audit found the upgrade documented and no rollback or withdraw
// path written. docs/OPERATIONS.md "Rolling back and withdrawing" is the record; this case keeps
// the procedure for every install kind from going missing, and proves the check itself can fail.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

/** The body of a `### <name>` subsection, up to the next heading at the same or a higher level. */
function subsection(text, name) {
  const at = text.indexOf(`### ${name}\n`);
  if (at === -1) return '';
  const rest = text.slice(at + name.length + 5);
  const next = rest.search(/\n#{2,3} /);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

/** What the rollback section still lacks: one entry per install kind and path it owes. */
const NEEDS = [
  ['the Windows setup rollback', 'win-setup.exe'],
  ['the Windows portable rollback', 'win-portable.exe'],
  ['the AppImage rollback', '.AppImage'],
  ['the rpm rollback', 'rpm -U --oldpackage'],
  ['the headless server rollback', 'videodyne-server_<version>_arm64.deb'],
  ['the container rollback', 'image tag or digest'],
  ['the Store copy', 'Store owns'],
  ['withdrawing a release', 'latest.yml'],
  ['removing an install', 'apt purge'],
  ['the read-only media rule', '/media'],
];

/** Every gap in the section, as a list a failing assertion can read. */
function gaps(text) {
  const out = [];
  const body = subsection(text, 'Rolling back and withdrawing').replace(/\s+/g, ' ');
  if (body === '') return ['missing the Rolling back and withdrawing subsection'];
  for (const [what, needle] of NEEDS) {
    if (!body.includes(needle)) out.push(`${what} does not name ${needle}`);
  }
  if (!body.includes('section 4')) out.push('the rollback does not point at the backup in section 4');
  return out;
}

test('the operations guide records a rollback, withdrawal and removal path', () => {
  const doc = read('docs/OPERATIONS.md');
  assert.deepEqual(gaps(doc), [], 'gaps in the rollback and withdraw section');
});

test('a page without the section is reported', () => {
  const doc = read('docs/OPERATIONS.md');
  const without = doc.replace(/### Rolling back and withdrawing[\s\S]*?(?=\n## )/, '');
  assert.notDeepEqual(gaps(without), [], 'a page missing the subsection is a gap');
  const trimmed = doc.replace(/\n- \*\*AppImage\*\*[^\n]*\n/, '\n');
  assert.ok(gaps(trimmed).some((gap) => gap.includes('.AppImage')), 'a missing AppImage path is a gap');
});
