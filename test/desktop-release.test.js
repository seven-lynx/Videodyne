import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `.github/workflows/desktop.yml` is the only thing that ever produces an installer a user downloads, and
// every way it breaks is silent: a tag that matches nothing attaches nothing, a renamed artefact leaves the
// release glob matching nothing, and a build machine with no root install dies inside the payload hook after
// electron-builder has already begun. Two files have to agree for one release, so both are read here as text
// - a YAML parse would mean a dependency, which the four-dependency contract does not allow, and the lines
// pinned below are the ones a rename or a trigger edit actually moves (DESK/R3).
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('a release tag runs the packaging workflow, and only the desktop tag family does', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /push:\n\s+tags:\n\s+- 'desktop-v\*'/, 'desktop-v* is the family a release tag comes from');
  // `v*` is upstream's server tag: docker.yml:6-8 fires its buildx image job on it (R5 keeps that file
  // byte-identical to Baseline), and the fork remote already carries v0.8.0..v0.9.3. Matching it here would
  // turn every one of those into a desktop build, so the narrow filter is what makes "no Docker job" true.
  assert.doesNotMatch(wf, /^\s*- 'v\*'$/m, 'a bare v* tag would also start a Docker image job');
  assert.match(wf, /workflow_dispatch:/, 'and a human can build one without tagging');
});

test('the build installs the server tree from the repository root before it packs', () => {
  const wf = read('.github/workflows/desktop.yml');
  // packaging/prepare.cjs:50-54 refuses to stage a payload without `<root>/node_modules`, and the job's
  // `defaults.run.working-directory` is `desktop` (:24-26), so a root install has to say so explicitly.
  assert.match(wf, /working-directory: \.\n\s+run: npm ci/, 'the root install, not one inside desktop/');
  const ci = wf.indexOf('run: npm ci');
  const pack = wf.indexOf('run: npm run ${{ matrix.script }}');
  assert.ok(ci > 0 && pack > 0, 'both steps are named');
  assert.ok(ci < pack, 'the root install runs before electron-builder asks the hook to stage the payload');
  // The runner's own node becomes `payload/bin/node` (prepare.cjs:37) and ships to the user, so it is the
  // version the suite is measured on - the same one docker.yml:17 runs - not whatever a stale pin says.
  assert.match(wf, /node-version: 24/, 'the runtime inside the installer is the one npm test runs on');
});

test('the release is created on a tag, by a job allowed to write it', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /permissions:\n\s+contents: write/, 'attaching assets needs a writable token');
  assert.match(wf, /startsWith\(github\.ref, 'refs\/tags\/'\)/, 'the release step is skipped on a manual run');
  assert.match(wf, /files: desktop\/dist\/Videodyne-Desktop-\*/, 'and it takes the built artefacts');
});

test('a tag attaches four names: the portable exe, the installer, the AppImage and the deb', () => {
  const wf = read('.github/workflows/desktop.yml');
  const yml = read('packaging/electron-builder.yml');
  const glob = /files: desktop\/dist\/(Videodyne-Desktop-\*)/.exec(wf);
  assert.ok(glob, 'the release glob is where the names come from');
  // One artifactName per target group (#53 gave the two Windows targets one each), and the two legs upload
  // into one release: two Windows names plus two Linux ones is the "four artifacts" DESK/R3 asks for.
  const names = [...yml.matchAll(/artifactName: (\S+)/g)].map((m) => m[1]);
  assert.equal(names.length, 3, 'one name per group: portable, nsis, linux');
  const prefix = glob[1].replace('*', '');
  const outside = names.filter((n) => !n.startsWith(prefix));
  assert.deepEqual(outside, [], 'a name outside the glob is an artefact the release page never shows');
  const targets = (block) => (new RegExp(`${block}:\\n\\s+target:\\n((?:\\s+- \\w+\\n)+)`).exec(yml) || [, ''])[1]
    .split('\n').filter((l) => /- \w+/.test(l)).length;
  const four = targets('win') + targets('linux');
  assert.equal(four, 4, 'portable + nsis + AppImage + deb');
});

test('the packaging workflow carries no Docker job, so a tag publishes no image', () => {
  const wf = read('.github/workflows/desktop.yml');
  const actions = [...wf.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(actions.filter((a) => /docker/i.test(a)), [], 'the image is upstream docker.yml, never this file');
  assert.doesNotMatch(wf, /docker\.yml/, 'and it does not reach into that workflow either');
});
