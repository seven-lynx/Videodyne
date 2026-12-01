import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import update from '../desktop/update.js';
import localbuild from '../desktop/localbuild.js';

// None of the update channel can run here: a window needs Electron, an installer needs Windows, and a
// check needs a release that exists. What is provable without any of that is which artefact may replace
// its own bytes, which part of the build the release has to carry for anything to be found at all, and
// the order main.js installs in - the three ways this feature fails silently. The workflow's own shape
// (what a tag attaches, what the sums cover) stays in test/desktop-release.test.js.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const abs = (name) => path.join(path.parse(process.cwd()).root, name);

const { ability, feed, versionNote, manualUrl, RELEASES, panel } = update;

test('only the installer and the AppImage replace themselves; every other copy is told where to download', () => {
  assert.equal(ability({ packaged: true, platform: 'win32', env: {} }).mode, 'self',
    'the NSIS target is what electron-updater installs an update with');
  assert.equal(ability({ packaged: true, platform: 'win32', env: { PORTABLE_EXECUTABLE_DIR: 'D:\\Apps' } }).mode, 'manual',
    'a portable exe has no installed copy to replace - the same NSIS updater would install a second one');
  assert.equal(ability({ packaged: true, platform: 'linux', env: { APPIMAGE: '/home/me/Videodyne.AppImage' } }).mode, 'self',
    'AppImageUpdater unlinks the old file and moves the new one into its place');
  assert.equal(ability({ packaged: true, platform: 'linux', env: {} }).mode, 'manual',
    'the Deb/Rpm updaters shell out to dpkg/apt through sudo: a per-user window cannot, and must not try');
  assert.equal(ability({ packaged: false, platform: 'win32', env: {} }).mode, 'off',
    'a checkout is the code being edited, not a copy of a release');
  assert.equal(ability({ packaged: true, platform: 'darwin', env: {} }).mode, 'manual');

  for (const a of [ability({ packaged: true }), ability({ packaged: false }), ability({ packaged: true, platform: 'linux' })]) {
    assert.ok(a.why.length > 10, 'every answer carries the sentence the dialog shows');
  }
});

test('the check allows prereleases: every desktop release is one, so without it nothing is ever found', () => {
  assert.deepEqual(feed(), { allowPrerelease: true });
  const yml = read('.github/workflows/desktop.yml');
  // the fact feed() is written around: a release marked prerelease, and never GitHub's "latest"
  assert.match(yml, /prerelease: true/, 'the desktop releases really are prereleases');
  assert.match(yml, /make_latest: false/, 'and make_latest is never moved, so /releases/latest answers nothing');
});

test('a note names the newer version first, because that is the number being compared', () => {
  assert.match(versionNote('0.1.3', '0.1.4'), /^0\.1\.4 .*0\.1\.3/);
  assert.equal(versionNote('0.1.3', null), 'you have 0.1.3', 'up to date says the version and nothing else');
  assert.equal(manualUrl(), RELEASES, 'the download page is the release line, not a URL built twice');
  assert.match(RELEASES, /seven-lynx\/Videodyne\/releases$/);
});

test('the Settings line says one thing and offers one action, whichever state the last check left', () => {
  const self = { mode: 'self', why: 'the installer replaces this copy', version: '0.1.3' };
  const idle = panel(self);
  assert.equal(idle.action, 'check');
  assert.equal(idle.label, 'Check for updates');
  assert.equal(idle.busy, false);
  assert.match(idle.line, /Videodyne 0\.1\.3/, 'the version is on screen before any check has run');

  assert.equal(panel({ ...self, checking: true }).busy, true, 'a check in flight cannot be started again');
  assert.match(panel({ ...self, checking: true }).line, /Checking/);
  const after = panel({ ...self, checked: true });
  assert.match(after.line, /newest release/);
  assert.equal(after.action, 'check', 'the button stays after a check, so the next one needs no menu');

  const found = panel({ ...self, available: '0.1.4' });
  assert.equal(found.action, 'check', 'an installer fetches the update itself, in the background');
  assert.match(found.line, /^0\.1\.4 is available \(you have 0\.1\.3\)/, 'the newer version is named first');

  const manual = panel({ ...self, mode: 'manual', why: 'a .deb or .rpm is updated by the package that installed it', available: '0.1.4' });
  assert.equal(manual.action, 'open', 'a copy that cannot replace itself is sent to the download instead');
  assert.equal(manual.label, 'Open the download page');
  assert.match(manual.line, /installed it/);

  const ready = panel({ ...self, available: '0.1.4', downloaded: '0.1.4' });
  assert.equal(ready.action, 'install', 'a downloaded build outranks an available one: it is already on disk');
  assert.equal(ready.label, 'Restart and update');

  const off = panel({ mode: 'off', why: 'a checkout is not updated by the release line', version: '0.1.2' });
  assert.equal(off.action, 'open', 'a checkout is told where the releases are, and nothing else');
  assert.match(off.line, /does not update itself/);

  const failed = panel({ ...self, error: 'getaddrinfo ENOTFOUND api.github.com' });
  assert.match(failed.line, /^Could not check for updates: getaddrinfo/);
  assert.equal(failed.label, 'Try again');
  assert.equal(failed.busy, false, 'a failed check leaves the button pressable');

  // every state has both halves: a button with no sentence is the screen that looks like it worked
  const all = [self, { ...self, checked: true }, { ...self, checking: true }, { ...self, available: '0.1.4' },
    { ...self, mode: 'manual', available: '0.1.4' }, { ...self, downloaded: '0.1.4' }, off, failed];
  for (const s of all) {
    const p = panel(s);
    assert.ok(p.line.length > 15 && p.label && ['check', 'install', 'open'].includes(p.action),
      `no sentence, label or action for ${JSON.stringify(s)}`);
  }
});

test('the package carries every module main.js requires, so no installed window dies on a blank page', () => {
  const yml = read('packaging/electron-builder.yml');
  const block = (/^files:\n((?:\s+- .*\n|\s*# .*\n)+)/m.exec(yml) || [, ''])[1];
  const modules = fs.readdirSync(path.join(ROOT, 'desktop')).filter((f) => f.endsWith('.js'));
  assert.ok(modules.includes('update.js') && modules.includes('localbuild.js'), 'the two new modules exist');
  assert.deepEqual(modules.filter((f) => !block.includes(`- ${f}`)), [],
    'a desktop/*.js the package does not carry: main.js requires it and the window comes up empty');
});

test('the build publishes its update metadata, and the app carries the updater as a real dependency', () => {
  const yml = read('packaging/electron-builder.yml');
  // without this block electron-builder writes neither app-update.yml nor latest.yml, and every check
  // answers "up to date" for ever
  assert.match(yml, /publish:\n\s+provider: github\n\s+owner: seven-lynx\n\s+repo: Videodyne/);
  const pkg = JSON.parse(read('desktop/package.json'));
  assert.match(pkg.dependencies['electron-updater'], /^\^6\./, 'pinned to 6.x: 7 refuses an unsigned build');
  assert.equal('electron-updater' in (pkg.devDependencies || {}), false, 'a dev dependency is never packed');
  for (const script of ['dist:win', 'dist:linux']) {
    // the tag run publishes through the workflow's own step; a second uploader would race it for the
    // same release, and electron-builder would need a token this step does not have
    assert.match(pkg.scripts[script], /--publish never/, `${script} must not publish`);
  }
});

test('an update is installed only after the server has stopped, and a checkout never loads the updater', () => {
  const main = read('desktop/main.js');
  assert.match(main, /if \(updateState\.mode === OFF\) return;/, 'a checkout never requires electron-updater');
  assert.match(main, /VIDEODYNE_NO_UPDATE_CHECK/, 'the one way to stop the check on start');
  const at = main.indexOf('async function installUpdate()');
  assert.ok(at > 0, 'the installer path exists');
  const body = main.slice(at, main.indexOf('\n}\n', at));
  const stop = body.indexOf('server.stop()');
  const install = body.indexOf('quitAndInstall');
  assert.ok(stop > 0 && install > 0, 'it stops the child and hands over to the installer');
  assert.ok(stop < install, 'the child is stopped first: a live node.exe and its ffmpeg hold the files being replaced');
  assert.match(main, /Install a local build…/, 'and an untagged build can be installed from the same menu');
});

test('the guide reaches the updater only through the preload bridge, and only when there is a shell', () => {
  const preload = read('desktop/preload.js');
  const main = read('desktop/main.js');
  for (const ch of ['update:get', 'update:check', 'update:install', 'update:open']) {
    assert.match(preload, new RegExp(`'${ch}'`), `${ch} is exposed to the page`);
    assert.match(main, new RegExp(`ipcMain\\.handle\\('${ch}'`), `${ch} has a handler behind it`);
  }
  assert.match(preload, /onChange: \(cb\) =>/, 'the shell can push a state the page never asked for');
  assert.match(main, /return \{ \.\.\.state, panel: panel\(state\) \}/,
    'the sentence is decided in desktop/update.js, where this file can read it');
  assert.match(main, /win\.webContents\.send\('videodyne:update'/,
    'a download that lands in the background reaches the open Settings tab');

  const app = read('public/app.js');
  assert.match(app, /window\.videodyneDesktop && window\.videodyneDesktop\.updates/,
    'a browser tab draws no update block: there is no shell to update');
  assert.match(app, /if \(desktopUpdates\) body\.append\(desktopUpdatesBlock\(\)\)/, 'and the Settings tab adds it when there is one');
  assert.match(app, /note\.textContent = snap\.panel\.line/, 'the page places the sentence');
  assert.doesNotMatch(app, /does not update itself|newest release/,
    'and never writes one: the wording belongs to the shell');
});

test('a build that is absent, relative or not a build is refused with the sentence that fixes it', () => {
  const exists = () => true;
  const { checkBuild, installPlan } = localbuild;
  assert.match(checkBuild('', { exists }).error, /Choose the build/);
  assert.match(checkBuild(`dist${path.sep}Videodyne.exe`, { exists }).error, /Not a full path/);
  assert.match(checkBuild(abs('Videodyne.zip'), { exists }).error, /not one of the builds/);
  assert.match(checkBuild(abs('Videodyne.exe'), { exists: () => false }).error, /not there.*dist:win/);
  assert.equal(checkBuild(abs('Videodyne.exe'), { exists }).file, abs('Videodyne.exe'));
  assert.equal(installPlan({ file: '', platform: 'win32' }).error, 'Choose the build to install.');
});

test('the installer runs silently into the folder this copy lives in, and /D= comes last', () => {
  const appDir = abs('Programs');
  const execPath = path.join(appDir, 'Videodyne.exe');
  const setup = path.join(appDir, 'Videodyne-Desktop-0.1.3-win-setup.exe');
  const plan = localbuild.installPlan({ file: setup, platform: 'win32', execPath });
  assert.equal(plan.action, 'run');
  assert.deepEqual(plan.args.slice(0, 2), ['--updated', '/S'], 'silent, and an update of an installed copy');
  assert.equal(plan.args.length, 3);
  assert.ok(plan.args[2].startsWith('/D='), 'NSIS takes everything after /D= literally, spaces included');
  assert.equal(plan.args[2].slice('/D='.length), appDir, 'so the build replaces this copy instead of landing beside it');
  assert.equal(localbuild.installPlan({ file: abs('Videodyne.AppImage'), platform: 'linux', execPath }).action, 'open',
    'a .deb belongs to the package manager and an AppImage is just run: the desktop finishes it');
});
