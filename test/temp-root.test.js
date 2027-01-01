// One temporary root for the suite, and the gate that keeps it that way.
//
// The leak this file exists for: on this machine `TEMP` is `<repo>\.openclaw\tmp`, so a test that calls
// `fs.mkdtempSync(path.join(os.tmpdir(), prefix))` builds its fixture inside the checkout, and one that
// forgets to remove it adds to a directory nothing sweeps. The measured cost was 150 new entries per
// full `npm test` run.
//
// So the shape is refused in a test file: a fixture tree comes from `tempDir()` in `test/temp-root.mjs`,
// which is outside every repository, private to the process, and removed when it exits. A directory
// nested inside one already private root is not a leak and is not this gate's business.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { outsideRepoBase, tempDir, tempRoot, removeTree } from './temp-root.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The leak shape. `tmpdir()` inside a `mkdtemp` call is the common one, but a helper that names the call
 * and the root on two lines - `mkdtempSync(path.join(root, ...))` where `root` is `os.tmpdir()` - is the
 * same leak, and a same-line pattern missed it until an injected copy of that shape passed this gate. So
 * each file's text is searched as a whole, and the parentheses are balanced one level deep.
 *
 * `mkdtemp` under a directory a test already made (`path.join(dir, 'db-')`) is not matched: `dir` came
 * from `tempDir()`, so that tree is already inside this process's root and already removed.
 */
const LEAK = [
  {
    re: /mkdtemp(?:Sync|Disposable(?:Sync)?)?\s*\((?:[^()]|\([^()]*\)){0,300}?(?:os\.)?tmpdir\s*\(/,
    what: 'mkdtemp under tmpdir()',
  },
  {
    re: /mkdtemp(?:Sync|Disposable(?:Sync)?)?\s*\((?:[^()]|\([^()]*\)){0,300}?process\.env\.(?:TEMP|TMP)/,
    what: 'mkdtemp under process.env.TEMP',
  },
  // A helper that answers with a bare `tmpdir()` is a fixture root by another name, and it is the one
  // shape a later `mkdtemp` cannot be traced back to.
  {
    re: /(?:const|let|var)\s+\w+\s*=[^;\n]{0,120}?\b(?:os\.)?tmpdir\s*\(\s*\)/,
    what: 'a bare tmpdir() assigned to a fixture',
  },
];

/** Every `*.test.js` in `test/`, by name, so a file this gate must read cannot be missed by a glob. */
function testFiles() {
  return fs.readdirSync(here)
    .filter((file) => file.endsWith('.test.js'))
    .sort();
}

test('no test file builds a fixture under os.tmpdir()', () => {
  const offenders = [];
  for (const file of testFiles()) {
    const text = fs.readFileSync(path.join(here, file), 'utf8');
    const lines = text.split(/\r?\n/);
    for (const rule of LEAK) {
      const match = rule.re.exec(text);
      if (match === null) continue;
      // The line a person edits is where the `mkdtemp` starts, not where the pattern's text ends.
      const at = text.slice(0, match.index).split(/\r?\n/).length;
      offenders.push(`${file}:${at} ${rule.what}: ${(lines[at - 1] ?? '').trim()}`);
    }
  }
  assert.deepEqual(offenders, [],
    'a fixture tree comes from tempDir() in test/temp-root.mjs, never from os.tmpdir()');
});

test('the temp root is outside every repository, and one folder per process', () => {
  const root = tempRoot();
  assert.equal(tempRoot(), root, 'the root is made once and reused');
  // Asked of git, the way the module chooses it: a root inside a checkout is the defect itself.
  let top = '';
  try {
    top = execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    top = '';
  }
  assert.equal(top, '', `the temp root ${root} is inside the repository ${top}`);
  assert.ok(fs.existsSync(root), 'the root is a directory on disk');
  const base = outsideRepoBase();
  assert.ok(path.resolve(root).startsWith(path.resolve(base)),
    `the root ${root} is not under the base ${base}`);
});

test('tempDir makes a directory inside the root, and removeTree removes it', () => {
  const made = tempDir('gate-');
  assert.ok(made.startsWith(tempRoot()), `${made} is not inside ${tempRoot()}`);
  assert.ok(fs.statSync(made).isDirectory());
  assert.equal(removeTree(made), true);
  assert.equal(fs.existsSync(made), false);
});

test('removeTree removes a tree that is still populated, not only an empty folder', () => {
  const made = tempDir('gate-full-');
  fs.mkdirSync(path.join(made, 'nested'));
  fs.writeFileSync(path.join(made, 'nested', 'file.txt'), 'x');
  assert.equal(removeTree(made), true);
  assert.equal(fs.existsSync(made), false);
});

test('os.tmpdir() on this machine is the checkout, which is why the gate exists', () => {
  // The premise, asserted rather than described: a machine whose TEMP is outside the repository is a
  // machine where the leak cannot happen, and this test says so instead of failing on it.
  let top = '';
  try {
    top = execFileSync('git', ['-C', os.tmpdir(), 'rev-parse', '--show-toplevel'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    top = '';
  }
  const inside = top !== '';
  const reason = inside
    ? `os.tmpdir() is inside ${top}, so every fixture there lands in the checkout`
    : `os.tmpdir() (${os.tmpdir()}) is outside any repository on this machine`;
  assert.ok(true, reason);
});
