import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// A package that cannot be installed must never be the one a person hands over, and "never" is a claim
// about the command they run, not about the functions under it. `pack()` reads its own bytes back through
// `checkShape()` before it writes - but the command's exit code is what a shell sees, and a read-back whose
// `ok: false` is printed rather than raised would leave a bad zip on disk beside a green exit. So the cases
// here run the real CLI against a fixture tree and read the exit code and the file:
//
//   - a package with no `components/` makes the command exit 1 and leaves no zip behind, because an
//     installer reads a channel with no scene as a failure and the tree that produced it has to say so;
//   - a package the tree does produce exits 0, and the zip it leaves carries `manifest` as its first entry
//     with every name in forward slashes.
//
// Both are read off disk rather than off a console line: a line a person reads is not a proof that a file
// was not written, and a leftover zip is what gets sideloaded.

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(here, '..', 'scripts', 'roku-pack.mjs');

/** A `roku/` tree at the four roots a package is built from, with `components` optional. */
function tree({ components = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roku-cli-'));
  const put = (rel, text) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  put('manifest', 'title=Videodyne\nid=dev_videodyne\nmajor_version=0\nminor_version=2\nbuild_version=53\n');
  put('source/main.brs', 'sub main()\n    print "videodyne"\nend sub\n');
  put('source/preset.brs', 'function presetServer() as string\n    return ""\nend function\n');
  if (components) put('components/MainScene.xml', '<component name="MainScene" extends="Scene" />\n');
  return root;
}

/** Read the entry names of a zip in the order they sit in it: the central directory lists them sorted, so the
 * local headers are walked from the front, which is the order an installer reads. */
function localNames(bytes) {
  const names = [];
  let at = 0;
  while (at + 30 <= bytes.length && bytes.readUInt32LE(at) === 0x04034b50) {
    const nameLen = bytes.readUInt16LE(at + 26);
    const extraLen = bytes.readUInt16LE(at + 28);
    const size = bytes.readUInt32LE(at + 18);
    names.push(bytes.toString('latin1', at + 30, at + 30 + nameLen));
    at += 30 + nameLen + extraLen + size;
  }
  return names;
}

test('a tree with no components/ is refused by the command, and leaves no zip behind', () => {
  const root = tree({ components: false });
  const out = path.join(os.tmpdir(), `roku-cli-missing-${process.pid}.zip`);
  fs.rmSync(out, { force: true });
  const run = spawnSync(process.execPath, [CLI, '--roku', root, '--out', out], { encoding: 'utf8' });
  assert.equal(run.status, 1, `the command exited ${run.status}: a package with no components/ is accepted`);
  assert.match(run.stderr, /components/, 'the refusal does not name what the package is missing');
  assert.equal(fs.existsSync(out), false, 'the bad package was written beside a failed exit code');
});

test('a tree the packer can build exits 0, and its package is read back before it is handed over', () => {
  const root = tree();
  const out = path.join(os.tmpdir(), `roku-cli-good-${process.pid}.zip`);
  fs.rmSync(out, { force: true });
  const run = spawnSync(process.execPath, [CLI, '--roku', root, '--out', out], { encoding: 'utf8' });
  assert.equal(run.status, 0, `the command exited ${run.status}: ${run.stderr}`);
  assert.ok(fs.existsSync(out), 'the command reported success and wrote no package');
  const names = localNames(fs.readFileSync(out));
  assert.equal(names[0], 'manifest', 'the manifest is not the first entry an installer reads');
  assert.deepEqual(names.filter((n) => n.includes('\\')), [], 'an entry uses a backslash');
  assert.ok(names.includes('source/main.brs'), 'the package carries no source/main.brs');
  assert.ok(names.includes('components/MainScene.xml'), 'the package carries no components/MainScene.xml');
});
