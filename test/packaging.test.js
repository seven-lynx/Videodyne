import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { versions, matrix, parseArgs, resolve, control, payload, UsageError } from '../packaging/build.mjs';

// PI/P1 puts the Pi packaging skeleton in `packaging/`: one version file, one build script per deb, and the
// matrix the two architectures come from. Every case below pins the file against the surface it must not
// contradict - `desktop/package.json` for the release line, the two upstream-owned manifests it only
// records, and `docker.yml:48` for the platforms - because the plan gate that watches those is local-only,
// and a package is built by whoever clones the branch rather than by the machine that wrote it.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const V = versions();
const M = matrix();
const build = (artefact, ...args) => spawnSync(process.execPath,
  [path.join(root, 'packaging', `build-${artefact}.mjs`), ...args], { encoding: 'utf8' });

test('versions.json carries one number for every artefact this tree builds', () => {
  assert.match(V.version, /^\d+\.\d+\.\d+$/, `versions.json has no usable version: ${V.version}`);
  for (const artefact of ['server', 'desktop']) {
    assert.equal(typeof V[artefact], 'string', `versions.json has no ${artefact} row`);
    assert.equal(V[artefact], V.version, `${artefact} ships ${V[artefact]} while the product is ${V.version}`);
  }
  assert.equal(Object.keys(M.artefacts).length, 2, 'the matrix names the two debs');
});

test('the product version is the fork release line, and the two upstream manifests stay pinned', () => {
  // The owner's 2026-11-30 ruling: the desktop tag family carries the product version, and bumping a
  // manifest this fork does not own would make every rebase conflict. So the file records them instead.
  const desktop = JSON.parse(read('desktop/package.json')).version;
  assert.equal(desktop, V.version, 'desktop/package.json is the release line, so it carries versions.json version');
  const upstream = JSON.parse(read('package.json')).version;
  const android = read('android/app/build.gradle.kts').match(/versionName\s*=\s*"([^"]+)"/)[1];
  assert.equal(V.pinned['package.json'], upstream, 'the pinned package.json row disagrees with the manifest');
  assert.equal(V.pinned['android/app/build.gradle.kts'], android, 'the pinned Android row disagrees with versionName');
  assert.equal(V.pinned['desktop/package.json'], undefined, 'the fork manifest is the product version, not a pin');
});

test('the matrix builds exactly the two platforms the frozen container workflow builds', () => {
  const line = read('.github/workflows/docker.yml').match(/^\s*platforms:\s*(.+)$/m);
  assert.ok(line, 'docker.yml no longer states its platforms');
  const container = line[1].split(',').map((p) => p.trim()).sort();
  assert.deepEqual([...M.platforms].sort(), container, 'the matrix and docker.yml disagree, and docker.yml is frozen');
  for (const arch of container) {
    assert.ok(M.arches[arch.replace('linux/', '')], `matrix.json has no ${arch} row`);
  }
});

test('resolve names the artefact, its version and its architecture, and refuses what it does not know', () => {
  for (const arch of ['arm64', 'amd64']) {
    const server = resolve('server', { arch });
    assert.equal(server.package, 'videodyne-server');
    assert.equal(path.basename(server.file), `videodyne-server_${V.version}_${arch}.deb`);
    assert.equal(server.dpkgArch, arch);
    assert.equal(resolve('viewer', { arch }).dpkgArch, arch);
  }
  assert.throws(() => resolve('server', { arch: 'riscv64' }), UsageError);
  assert.throws(() => resolve('nope', { arch: 'arm64' }), UsageError);
  assert.throws(() => parseArgs(['--arch', 'riscv64']), UsageError);
  assert.throws(() => parseArgs(['--arc', 'arm64']), UsageError, 'a mistyped flag must not build the default silently');
  assert.throws(() => parseArgs([]), UsageError);
  assert.equal(parseArgs(['--arch=arm64', '--dry-run']).dryRun, true);
});

test('the control file is what dpkg reads, with the encoder declared and never bundled', () => {
  const text = control(resolve('server', { arch: 'arm64' }), { maintainer: 'A Person <a@example.test>' });
  for (const line of ['Package: videodyne-server', `Version: ${V.version}`, 'Architecture: arm64', 'Depends: ffmpeg']) {
    assert.ok(text.split('\n').includes(line), `the control file has no \`${line}\``);
  }
  assert.ok(!text.includes('Maintainer: (set'), 'a real build must not ship the placeholder maintainer');
  assert.match(control(resolve('server', { arch: 'arm64' })), /Maintainer: \(set VIDEODYNE_MAINTAINER/);
});

test('the payload installs under /usr/lib/videodyne, and the server ships the tools/ it is imported from', () => {
  const server = payload(resolve('server', { arch: 'arm64' }));
  const installed = server.map((row) => row.to);
  for (const row of installed) assert.ok(row.startsWith('/usr/lib/videodyne/'), `${row} installs outside the prefix`);
  assert.ok(installed.includes('/usr/lib/videodyne/tools'), 'src/imvdb.js imports mvlib.mjs, so tools/ is not optional');
  assert.ok(installed.includes('/usr/lib/videodyne/bin/node'), 'D3: Node is bundled, not taken from the distro');
  const viewer = payload(resolve('viewer', { arch: 'arm64' }));
  assert.equal(viewer.length, 1);
  assert.ok(viewer[0].to.endsWith('/videodyne/viewer'), 'the two packages install side by side');
});

test('both build scripts dry-run for both architectures, and refuse one they do not build', () => {
  for (const artefact of ['server', 'viewer']) {
    for (const arch of ['arm64', 'amd64']) {
      const out = build(artefact, '--arch', arch, '--dry-run');
      assert.equal(out.status, 0, `${artefact} ${arch} dry run failed: ${out.stderr}`);
      assert.ok(out.stdout.includes(`videodyne-${artefact}_${V.version}_${arch}.deb`), `no artefact named: ${out.stdout}`);
      assert.ok(out.stdout.includes('Depends: ffmpeg'), 'the control file is printed, so a reader sees it');
    }
    assert.equal(build(artefact, '--arch', 'riscv64', '--dry-run').status, 2, 'a bad --arch is exit 2, not a stack trace');
    assert.equal(build(artefact, '--help').status, 0);
  }
});

test('the skeleton adds no dependency: it imports Node and nothing else', () => {
  for (const file of ['packaging/build.mjs', 'packaging/build-server.mjs', 'packaging/build-viewer.mjs']) {
    for (const [, module] of read(file).matchAll(/from\s+'([^']+)'/g)) {
      assert.ok(module.startsWith('node:') || module.startsWith('./'), `${file} imports ${module}`);
    }
  }
  assert.deepEqual(Object.keys(JSON.parse(read('package.json')).dependencies).sort(),
    ['@fastify/static', 'fast-xml-parser', 'fastify', 'hls.js'], 'packaging added a runtime dependency');
});
