import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appId, identityProblem, inside, refusalFor, realInstall, uninstallGuid } from '../scripts/installer-bin-check.mjs';

// The check installs a setup the way a user does, so the one machine it must be unable to disturb is the
// one where Videodyne is installed. The first version of it exported, deleted and restored the owner's
// real uninstall key, app key and shortcuts to get out of its own way, and one run destroyed them. These
// cases hold the refusals that replaced that care: the real directory in any spelling, a config whose
// appId is the real one or absent, and a Videodyne process running from the real install. The rest of
// the file reads the script as text, because what is absent from it is the point - no registry export,
// delete, import or add, no shortcut copy, and no mention of the real key's GUID. The installed copy it
// describes is a Windows one, and this file runs on the Linux runner too, so every path below is
// Windows-shaped on purpose: a comparison that read them with the host's own separator would pass here
// on Windows and call the same directory something else on Linux.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL = 'C:\\Users\\Seito\\AppData\\Local\\Programs\\Videodyne';
const script = fs.readFileSync(path.join(root, 'scripts/installer-bin-check.mjs'), 'utf8');

function configs(t, { check, real }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-configs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'electron-builder.check.yml'), check);
  fs.writeFileSync(path.join(dir, 'electron-builder.yml'), real);
  return dir;
}

test('the real install directory is refused in any spelling', () => {
  for (const dir of [
    REAL,
    `${REAL}\\`,
    `${REAL}/`,
    REAL.toUpperCase(),
    REAL.toLowerCase(),
    `${REAL.toLowerCase()}\\resources\\bin`,
    'c:/users/seito/appdata/local/programs/videodyne/resources/bin',
    `${REAL}\\..\\Videodyne\\resources`,
  ]) {
    assert.equal(inside(dir, REAL), true, `${dir} is the real install or inside it`);
  }
  assert.equal(inside(REAL, REAL.toUpperCase()), true, 'and the base folds to the same spelling as the target');
});

test('a sibling that only starts with the same letters is not the real install', () => {
  assert.equal(inside(`${REAL}Check`, REAL), false);
  assert.equal(inside(`${REAL}X`, REAL), false);
  assert.equal(inside('C:\\Users\\Seito\\AppData\\Local\\Programs\\VideodyneCheck\\resources', REAL), false);
  assert.equal(inside(path.join(os.tmpdir(), 'videodyne-installercheck', 'install'), REAL), false);
});

test('the real install is the per-user Programs directory', () => {
  assert.equal(realInstall({ LOCALAPPDATA: 'C:\\Users\\Seito\\AppData\\Local' }), REAL);
  assert.equal(realInstall({ USERPROFILE: 'C:\\Users\\Seito' }), REAL, 'with no LOCALAPPDATA, the profile names it');
  const real = realInstall();
  assert.equal(path.win32.basename(real), 'Videodyne');
  assert.equal(path.win32.basename(path.win32.dirname(real)), 'Programs',
    'built under Programs, spelled the Windows way, whatever separator the host has');
});

test('a real install directory, a running copy from it, or a shared app id is refused before anything runs', () => {
  const ok = refusalFor({
    dir: path.join(os.tmpdir(), 'videodyne-installercheck', 'install'),
    real: REAL,
    processPaths: [],
    configDir: path.join(root, 'packaging'),
  });
  assert.deepEqual(ok, [], 'a temp directory, nothing running and the shipped configs must be allowed');

  assert.equal(refusalFor({ dir: REAL, real: REAL, processPaths: [], configDir: path.join(root, 'packaging') }).length, 1);
  const under = refusalFor({ dir: `${REAL}\\resources`, real: REAL, processPaths: [], configDir: path.join(root, 'packaging') });
  assert.match(under[0], /real install/i);

  const running = refusalFor({
    dir: path.join(os.tmpdir(), 'x'),
    real: REAL,
    processPaths: [`${REAL}\\videodyne.exe`],
    configDir: path.join(root, 'packaging'),
  });
  assert.equal(running.length, 1);
  assert.match(running[0], /running/i);
});

test('a check config that shares or drops the app id is refused', (t) => {
  const same = configs(t, {
    check: 'appId: com.videodyne.desktop\nproductName: VideodyneCheck\n',
    real: 'appId: com.videodyne.desktop\nproductName: Videodyne\n',
  });
  assert.match(identityProblem(same), /same app id|real app id/i);

  const absent = configs(t, {
    check: 'productName: VideodyneCheck\n',
    real: 'appId: com.videodyne.desktop\nproductName: Videodyne\n',
  });
  assert.match(identityProblem(absent), /no appId/i);

  const apart = configs(t, {
    check: 'appId: com.videodyne.desktop.installercheck\nproductName: VideodyneCheck\n',
    real: 'appId: com.videodyne.desktop\nproductName: Videodyne\n',
  });
  assert.equal(identityProblem(apart), '');
});

test('the shipped configs are apart, and the refusal list is empty for them', () => {
  assert.equal(identityProblem(path.join(root, 'packaging')), '');
  assert.equal(appId(path.join(root, 'packaging/electron-builder.check.yml')), 'com.videodyne.desktop.installercheck');
  assert.equal(appId(path.join(root, 'packaging/electron-builder.yml')), 'com.videodyne.desktop');
});

test('the uninstall key is derived from the app id, so two ids cannot share one', () => {
  assert.equal(uninstallGuid('com.videodyne.desktop'), '7a373430-6397-5038-838f-6c212ac8dbcd',
    'this is the key the installed copy registers under on this machine');
  assert.notEqual(uninstallGuid('com.videodyne.desktop.installercheck'), uninstallGuid('com.videodyne.desktop'));
});

test('the check installer cannot close the installed app', () => {
  const check = fs.readFileSync(path.join(root, 'packaging/electron-builder.check.yml'), 'utf8');
  assert.match(check, /^executableName:\s*videodyne-check\s*$/m,
    'the NSIS installer looks for, and hands taskkill, the executable name it was built with - a shared one closes the real app');
});

test('the check never writes a registry key, and copies no shortcut', () => {
  const calls = [...script.matchAll(/run\('reg',\s*\[([^\]]*)\]/g)].map((m) => m[1]);
  for (const call of calls) assert.match(call, /^\s*'query'/, `the check reads a key and never writes one: ${call}`);
  for (const verb of ['reg export', 'reg delete', 'reg import', 'reg add', 'CreateShortcut', 'cpSync']) {
    assert.equal(script.includes(verb), false, `the check must not ${verb}`);
  }
  assert.equal(script.includes('7a373430'), false, 'the real uninstall key\'s id belongs in no script');
});

test('the check runs only the check build, and only the update it knows', () => {
  assert.match(script, /VideodyneCheck/);
  assert.match(script, /dist-check/);
  assert.match(script, /--updated/);
  assert.match(script, /\/D=/);
  assert.match(script, /Uninstall/);
  assert.equal(script.includes('--first'), false,
    'an older build carries the real app id, and installing it is installing the real app');
});
