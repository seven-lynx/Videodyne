import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The defect this holds shut (2026-12-25): a silent update over an installed copy deleted
// `resources\bin` - ffmpeg, ffprobe, yt-dlp, Piper and its voices - because every install runs the
// previous build's uninstaller first (`installSection.nsh:52`), and that uninstaller removes `$INSTDIR`
// whole (`uninstaller.nsh:169`). `packaging/installer.nsh` now sets the directory aside before that call
// and puts it back after the new files land. These cases read the script as text: they prove the hooks
// exist, in that order, and that the script never deletes the install root itself. They do not compile a
// script and cannot - `scripts/installer-bin-check.mjs` is what proves a built installer keeps the
// directory. It is the opt-in command desktop/README.md documents (an install and an update, about ten
// minutes), not something a commit runs.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const nsh = read('packaging/installer.nsh');

function body(name) {
  const at = nsh.indexOf(`Function ${name}`);
  assert.notEqual(at, -1, `packaging/installer.nsh has no Function ${name}`);
  const end = nsh.indexOf('FunctionEnd', at);
  assert.notEqual(end, -1, `${name} is never closed`);
  return nsh.slice(at, end);
}

test('the installer sets resources\\bin aside before the old uninstaller runs', () => {
  const keep = body('DepKeepBin');
  assert.match(keep, /Rename\s+"\$INSTDIR\\resources\\bin"\s+"\$INSTDIR\\\.\.\\[^"]*"/,
    'the old uninstaller deletes $INSTDIR whole, so the directory has to leave it - a sibling is one volume, one rename');
  assert.match(nsh, /!macro customInit[\s\S]*?\$\{If\} \$\{Silent\}[\s\S]*?Call DepKeepBin/,
    'a silent install (/S, which electron-updater and the local-build install both use) reaches no page, so customInit is its only hook');
  assert.match(body('DepKeepInstallSection'), /Call DepKeepBin/,
    'the components page Leave runs after the folder chooser and before the install section');
});

test('the installer puts resources\\bin back before the presets look for it', () => {
  const install = nsh.match(/!macro customInstall\n([\s\S]*?)!macroend/);
  assert.ok(install, 'customInstall is gone');
  const text = install[1];
  const presets = text.indexOf('DepInstallPicks');
  assert.notEqual(presets, -1, 'the presets are gone, and the restore order cannot be stated');
  assert.notEqual(text.indexOf('Call DepRestoreBin'), -1, 'nothing restores what DepKeepBin set aside');
  assert.ok(text.indexOf('Call DepRestoreBin') < presets,
    'the restore runs before the Full preset, or its skip-if-present checks fetch 440 MB over the copy already there');
  const back = body('DepRestoreBin');
  assert.match(back, /Rename\s+"\$INSTDIR\\\.\.\\[^"]*"\s+"\$INSTDIR\\resources\\bin"/, 'the restore renames it back');
});

test('the installer never deletes the install root, because the binaries live in it', () => {
  // What electron-builder's own uninstaller does is its business and is left alone: a real uninstall
  // removes resources\bin, which is what docs/ENVIRONMENT.md:129 tells the owner. What this script must
  // not do is repeat that on every install.
  assert.doesNotMatch(nsh, /RMDir\s+\/r\s+"?\$INSTDIR"?\s*$/m,
    'a delete of $INSTDIR here would remove what was just preserved');
  assert.doesNotMatch(nsh, /RMDir\s+\/r\s+"\$INSTDIR\\resources(\\bin)?"\s*$/m,
    'and so would a recursive one of resources\\ or resources\\bin - a piece inside it may go, the directory may not');
});

test('electron-builder still compiles that script into the installer', () => {
  assert.match(read('packaging/electron-builder.yml'), /^\s+include: \.\.\/packaging\/installer\.nsh$/m,
    'without nsis.include the hooks above are a file no build reads');
});

test('the README documents the installer check as an opt-in command', () => {
  const readme = read('desktop/README.md');
  assert.match(readme, /node scripts\\installer-bin-check\.mjs/, 'the command a reader types');
  assert.match(readme, /npm --prefix desktop run dist:check/, 'the build it needs, one command');
  assert.match(readme, /VideodyneCheck/, 'the copy it runs, named so a reader knows which app is being installed');
  assert.match(readme, /uninstall key/, 'the sentence that says the installed copy\'s registration is not touched');
  assert.match(readme, /refuses/i, 'and what makes it stop before anything is installed');
});
