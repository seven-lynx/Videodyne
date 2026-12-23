import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { versions, matrix, parseArgs, resolve, control, payload, support, stage, deb, UsageError } from '../packaging/build.mjs';

// PI/P1 puts the Pi packaging skeleton in `packaging/`: one version file, one build script per deb, and the
// matrix the two architectures come from. Every case below pins the file against the surface it must not
// contradict - `desktop/package.json` for the release line, the two upstream-owned manifests it only
// records, and `docker.yml:48` for the platforms - because the plan gate that watches those is local-only,
// and a package is built by whoever clones the branch rather than by the machine that wrote it.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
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
  // The Pi's app package is not in this matrix: it is the desktop's own `deb` target (`dist:pi`), and a
  // second hand-built deb for the same payload was retired on 2026-12-05.
  assert.deepEqual(Object.keys(M.artefacts), ['server'], 'the matrix names the one deb built here');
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
    assert.throws(() => resolve('viewer', { arch }), UsageError, 'the retired kiosk artefact is gone, not renamed');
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
  for (const line of ['Package: videodyne-server', `Version: ${V.version}`, 'Architecture: arm64',
    'Depends: ffmpeg, ca-certificates, fonts-dejavu-core']) {
    assert.ok(text.split('\n').includes(line), `the control file has no \`${line}\``);
  }
  // The three the container installs for the same jobs (Dockerfile:11-13): `drawtext` needs a font a headless
  // Pi OS Lite does not carry, and every cover and manifest fetch is HTTPS. The encoder is the first of them
  // and the one D2 fixes: declared, never bundled.
  assert.match(text, /^Depends: ffmpeg,/m, 'the distribution encoder comes first, and there is never a copy inside');
  assert.ok(!text.includes('Maintainer: (set'), 'a real build must not ship the placeholder maintainer');
  assert.match(control(resolve('server', { arch: 'arm64' })), /Maintainer: \(set VIDEODYNE_MAINTAINER/);
});

test('the payload installs under /usr/lib/videodyne, with the tools/ the utilities ship in', () => {
  const server = payload(resolve('server', { arch: 'arm64' }));
  const installed = server.map((row) => row.to);
  for (const row of installed) assert.ok(row.startsWith('/usr/lib/videodyne/'), `${row} installs outside the prefix`);
  assert.ok(installed.includes('/usr/lib/videodyne/tools'), 'mvtool and mvdl are documented utilities, so tools/ ships');
  assert.ok(installed.includes('/usr/lib/videodyne/bin/node'), 'D3: Node is bundled, not taken from the distro');
  for (const name of ['LICENSE', 'NOTICE', 'THIRD-PARTY.md']) {
    assert.ok(installed.includes(`/usr/lib/videodyne/${name}`), `${name} ships in the headless deb`);
  }
  assert.equal(new Set(installed).size, installed.length, 'no row installs to the same place twice');
});

test('the build script dry-runs for both architectures, and refuses one it does not build', () => {
  for (const arch of ['arm64', 'amd64']) {
    const out = build('server', '--arch', arch, '--dry-run');
    assert.equal(out.status, 0, `server ${arch} dry run failed: ${out.stderr}`);
    assert.ok(out.stdout.includes(`videodyne-server_${V.version}_${arch}.deb`), `no artefact named: ${out.stdout}`);
    assert.ok(out.stdout.includes('Depends: ffmpeg'), 'the control file is printed, so a reader sees it');
  }
  assert.equal(build('server', '--arch', 'riscv64', '--dry-run').status, 2, 'a bad --arch is exit 2, not a stack trace');
  assert.equal(build('server', '--help').status, 0);
  assert.ok(build('server', '--arch', 'arm64', '--dry-run').stdout.includes('/lib/systemd/system/videodyne-server.service'),
    'the unit is part of the printed plan, so a reader sees what a Pi boots');
  assert.ok(build('server', '--arch', 'arm64', '--dry-run').stdout.includes('support  postinst'),
    'and the maintainer scripts dpkg runs around it');
  assert.equal(fs.existsSync(path.join(root, 'packaging', 'build-viewer.mjs')), false,
    'the kiosk artefact became the desktop deb, so no second script may reappear for that payload');
});

test('the skeleton adds no dependency: it imports Node and nothing else', () => {
  for (const file of ['packaging/build.mjs', 'packaging/build-server.mjs']) {
    for (const [, module] of read(file).matchAll(/from\s+'([^']+)'/g)) {
      assert.ok(module.startsWith('node:') || module.startsWith('./'), `${file} imports ${module}`);
    }
  }
  assert.deepEqual(Object.keys(JSON.parse(read('package.json')).dependencies).sort(),
    ['@fastify/static', 'fast-xml-parser', 'fastify', 'hls.js'], 'packaging added a runtime dependency');
});

test('the headless payload carries the license, attribution and dependency notices', () => {
  const server = payload(resolve('server', { arch: 'arm64' }));
  for (const file of ['LICENSE', 'NOTICE', 'THIRD-PARTY.md']) {
    const row = server.find((item) => item.what === file);
    assert.ok(row, `the payload has no ${file}`);
    assert.equal(row.from, path.join(root, file), `${file} comes from the repository root`);
    assert.equal(row.to, `/usr/lib/videodyne/${file}`, `${file} lands under the prefix`);
  }
});

// The Pi's package is not built by the scripts above: it is the desktop app's own `deb` target, and these
// three cases pin the parts of that a rename or a stray flag would quietly break. Nothing here builds a
// package - `dpkg` lives on Debian and in the container - so what is proved is the configuration a build
// would run, which is the most a Windows workstation can say.

test('the Pi installs the desktop app itself: an arm64 deb, a launcher, and no kiosk', () => {
  const yml = read('packaging/electron-builder.yml');
  const pkg = JSON.parse(read('desktop/package.json'));
  assert.match(pkg.scripts['dist:pi'], /--linux deb --arm64 --publish never/,
    'the Pi target is the deb alone, for arm64, and the workflow publishes, not this script');
  assert.match(yml, /^\s+category: AudioVideo$/m, 'the launcher groups under Sound & Video');
  assert.match(yml, /^executableName: videodyne$/m, 'the command the package installs is the one the docs name');
  assert.match(yml, /artifactName: Videodyne-Desktop-\$\{version\}-linux-\$\{arch\}\.\$\{ext\}/,
    'the architecture is in the name, or two Linux legs write one basename onto one release');
  assert.match(yml, /^deb:\n\s+depends:\n(?:[ ]+- [\w.-]+\n)*[ ]+- ffmpeg/m,
    'ruling 12: the distribution encoder is a dependency, never a 417 MB copy inside the package');
  assert.ok(!/--no-sandbox/.test(yml + JSON.stringify(pkg)), 'the Chromium sandbox stays on, on every platform');
  // electron-builder's own after-install template does the rest: /usr/bin via update-alternatives, the
  // .desktop entry, the hicolor icons, update-desktop-database, and 4755 on chrome-sandbox only where the
  // kernel refuses user namespaces. Nothing of that is written by hand here.
  assert.doesNotMatch(yml, /^\s*(afterInstall|afterRemove|preinst|postinst):/m, 'no hand-written package hooks: the target emits them');
});

test('the Pi leg is an arm64 host, and it uploads its deb without the x64 update metadata', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /- os: ubuntu-24\.04-arm\n\s+script: dist:pi/,
    'a cross-build from x64 would stage an x64 Node inside an arm64 package (prepare.cjs stages process.execPath)');
  assert.match(wf, /script: dist:pi\n\s+files: desktop\/dist\/Videodyne-Desktop-\*$/m,
    'the deb alone: latest*.yml is what an AppImage updates from, and a deb has no update path');
  assert.match(wf, /path: \$\{\{ matrix\.files \}\}/, 'each leg uploads the list its own row names');
  assert.equal((wf.match(/desktop\/dist\/latest\*\.yml/g) || []).length, 2,
    'the two legs that carry update metadata, and not the Pi');
});

// The headless package (PI/P2) is the one deb this tree assembles itself, and the parts a stale copy would
// break silently are the account it runs as, the unit name, and the executable bit dpkg demands. None of
// these builds a package - dpkg lives on Debian - so what is proved is the content and the modes a build
// would put inside it, which is the most a Windows workstation can say.

test('the headless package installs the unit a Pi boots, and the unit names what the plan promised', () => {
  const unit = support().find((row) => row.what === 'unit');
  assert.equal(unit.to, '/lib/systemd/system/videodyne-server.service', 'the path systemd reads a unit from');
  const text = read('packaging/deb/videodyne-server.service');
  const lines = text.split('\n');
  for (const line of [
    'User=videodyne',
    'Group=videodyne',
    'WorkingDirectory=/usr/lib/videodyne',
    'Environment=VIDEODYNE_CONFIG=/var/lib/videodyne',
    'Restart=on-failure',
    'WantedBy=multi-user.target',
    'ReadOnlyPaths=-/media',
  ]) assert.ok(lines.includes(line), `the unit has no \`${line}\``);
  assert.match(text, /^ExecStart=\/usr\/lib\/videodyne\/bin\/node --disable-warning=ExperimentalWarning src\/server\.js$/m,
    "the bundled runtime and the container's own command line (Dockerfile:50)");
  assert.match(text, /^Environment=PORT=8420$/m,
    '8420 is the port every client is given; the 8080 in src/config.js is the container inner port');
  // A unit file is world-readable, so it is the last place a key may appear; and the sandbox note in the
  // plan is about Chromium, which this package does not start - Node under a system account needs no easing.
  assert.doesNotMatch(text, /x-videodyne-key|videodyne_session|--no-sandbox/,
    'no key and no sandbox escape in a file every user on the box can read');
});

test('the maintainer scripts are the three dpkg runs, and each lands executable', () => {
  const rows = support().filter((row) => row.to.startsWith('DEBIAN/'));
  assert.deepEqual(rows.map((row) => row.to).sort(), ['DEBIAN/postinst', 'DEBIAN/postrm', 'DEBIAN/prerm']);
  for (const row of rows) assert.equal(row.mode, 0o755, `dpkg refuses ${row.what} without the executable bit`);
  const postinst = read('packaging/deb/postinst');
  assert.match(postinst, /useradd --system[\s\S]{0,200}videodyne/,
    'the account the unit runs as');
  assert.match(postinst, /install -d -o videodyne -g videodyne -m 0750 \/var\/lib\/videodyne/,
    'the config directory, owned by that account');
  assert.match(postinst, /\[ -d \/run\/systemd\/system \]/,
    'a chroot has no systemd, and failing the install over that would make the package unbuildable');
  assert.match(read('packaging/deb/prerm'), /systemctl stop videodyne-server\.service/,
    'the service stops before its files move');
  const postrm = read('packaging/deb/postrm');
  assert.match(postrm, /"\$1" = "purge"[\s\S]*rm -rf -- \/var\/lib\/videodyne/, 'purge is the one argument that deletes the data');
  assert.doesNotMatch(postrm, /rm -rf[^\n]*\/media/, "no package deletes the owner's library");
  assert.match(postrm, /daemon-reload/, 'and the unit it left behind is forgotten');
});

test('a build stages the payload and those files together, with the modes they carry', () => {
  // stage() takes its filesystem calls as options, so this writes nothing: what is asserted is the tree it
  // would describe - the payload under the prefix, the unit where systemd reads it, the scripts in DEBIAN.
  const written = [];
  const modes = new Map();
  const r = { ...resolve('server', { arch: 'arm64' }), dir: path.join(root, 'packaging', 'out', 'fake_0.0.0_arm64') };
  const rows = [...payload(r), ...support()];
  stage(r, rows, {
    rm: () => {}, mkdir: () => {}, cp: () => {}, say: () => {},
    write: (file) => written.push(path.relative(r.dir, file).replace(/\\/g, '/')),
    chmod: (file, mode) => modes.set(path.relative(r.dir, file).replace(/\\/g, '/'), mode),
  });
  assert.ok(written.includes('DEBIAN/control'), 'the control file is written after the rows');
  assert.deepEqual([...modes.keys()].sort(), ['DEBIAN/postinst', 'DEBIAN/postrm', 'DEBIAN/prerm']);
  for (const mode of modes.values()) assert.equal(mode, 0o755);
  assert.ok(rows.some((row) => row.to === '/lib/systemd/system/videodyne-server.service'),
    'the unit rides the same rows, or the package installs a service nothing starts');
});

test('a real build asks dpkg-deb for a root-owned tree', () => {
  let called = null;
  const done = deb({ dir: '/tmp/x', file: '/tmp/x.deb' }, { spawn: (command, argv) => { called = { command, argv }; return { status: 0 }; } });
  assert.equal(done.code, 0);
  assert.equal(called.command, 'dpkg-deb');
  assert.deepEqual(called.argv, ['--root-owner-group', '--build', '/tmp/x', '/tmp/x.deb'],
    'without it a normal user needs fakeroot, or ships their own ids inside the package');
});
