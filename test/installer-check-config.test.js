import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The check (scripts/installer-bin-check.mjs) installs a setup the way a user does, so its test build must
// not be the real app: NSIS derives the uninstall key from UUID.v5(appId), and the first version of the
// check exported, deleted and restored the owner's real registration and shortcuts to get out of its own
// way. These cases read the two YAML files as text - the repository has no YAML dependency, and the build
// itself is five minutes - and hold the identity apart: a check build with the real appId, or one that
// can leave a shortcut behind, fails here before anyone runs an installer.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const real = read('packaging/electron-builder.yml');
const check = read('packaging/electron-builder.check.yml');

/** The value of a top-level key, as the one line it is written on. */
function top(text, key) {
  const line = text.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
  return line ? line[1].trim() : null;
}

/** The value of `key` inside the block `section:` - an indented block, ended by the next top-level key. */
function nested(text, section, key) {
  const at = text.search(new RegExp(`^${section}:\\s*$`, 'm'));
  if (at === -1) return null;
  const rest = text.slice(at + section.length + 1);
  const end = rest.search(/^\S/m);
  const block = end === -1 ? rest : rest.slice(0, end);
  const line = block.match(new RegExp(`^\\s+${key}:\\s*(.*)$`, 'm'));
  return line ? line[1].trim() : null;
}

test('the check build extends the real one instead of restating it', () => {
  assert.equal(top(check, 'extends'), '../packaging/electron-builder.yml',
    'the check config must carry the real config\'s prepare hook, include script and extra resources');
  assert.equal(nested(check, 'nsis', 'include'), null,
    'the check config inherits installer.nsh; setting its own include is how it would lose the fix it proves');
});

test('the check build is a different app', () => {
  assert.equal(top(real, 'appId'), 'com.videodyne.desktop', 'the real app id moved; the release identity is not this test\'s to change');
  assert.equal(top(check, 'appId'), 'com.videodyne.desktop.installercheck',
    'NSIS derives the uninstall key from the app id, so a shared id makes a test install the real one');
  assert.notEqual(top(check, 'productName'), top(real, 'productName'));
  assert.equal(top(check, 'productName'), 'VideodyneCheck');
});

test('the real build still writes its own identity and directory', () => {
  assert.equal(top(real, 'productName'), 'Videodyne');
  assert.equal(nested(real, 'directories', 'output'), 'dist');
  assert.equal(nested(real, 'nsis', 'shortcutName'), null,
    'the release keeps its own shortcut naming; the check build is where a shortcut name is stated');
});

test('the check build writes a separate directory and only a setup', () => {
  assert.equal(nested(check, 'directories', 'output'), 'dist-check');
  const targets = check.slice(check.search(/^win:/m)).match(/^win:[\s\S]*?^[a-z]/m)[0];
  assert.match(targets, /-\s+nsis/, 'the check runs a setup; a portable exe would be a second, unproven artefact');
  assert.doesNotMatch(targets, /portable/);
  assert.match(nested(check, 'nsis', 'artifactName'), /^VideodyneCheck-/,
    'a file named like a release artefact is one a later run can mistake for one');
});

test('the check build leaves no shortcut to remove', () => {
  assert.equal(nested(check, 'nsis', 'shortcutName'), 'VideodyneCheck');
  assert.equal(nested(check, 'nsis', 'createStartMenuShortcut'), 'false',
    'a shortcut the check creates is a shortcut it has to delete, and the real one has that name');
  assert.equal(nested(check, 'nsis', 'createDesktopShortcut'), 'false');
  assert.equal(nested(check, 'nsis', 'runAfterFinish'), 'false',
    'the test installer must never launch an app - the owner\'s copy is installed on this machine');
});

test('dist-check is ignored the way dist is', () => {
  assert.match(read('.gitignore'), /^desktop\/dist-check\/$/m);
});

test('one command builds the check installer', () => {
  const scripts = JSON.parse(read('desktop/package.json')).scripts;
  assert.match(scripts['dist:check'] ?? '', /electron-builder --config \.\.\/packaging\/electron-builder\.check\.yml/,
    'the check build is passed as a config, never as flags on dist:win, so the release command stays byte-identical');
  assert.match(scripts['dist:win'] ?? '', /electron-builder\.yml/);
  assert.doesNotMatch(scripts['dist:win'] ?? '', /installercheck/);
});
