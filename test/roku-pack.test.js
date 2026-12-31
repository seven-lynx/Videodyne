import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pack, readEntries, checkShape, SOURCES } from '../scripts/roku-pack.mjs';

// The build that was handed over on 2026-12-30 could not be installed. The box answered
// `Install Failure: Script directory "/source" does not exist in plugin.`, and the package it refused had
// 37 entries whose only forward slash was the manifest at the root: `source\keys.brs` is a file named
// `source\keys.brs` to an installer, so no `source/` directory exists in the package. Builds 50 and 51
// were packed with `/` and installed; build 52 was packed with a tool that writes the platform's own
// separator, and the only proof of the difference was a hand-run `zipcheck.mjs` in a local evidence
// folder. This is that packer, tracked, so the package a person hands over is built by the tree and read
// back by a test before anybody finds a television to try it on.
//
// `scripts/roku-package-check.mjs` reads a package somebody built; this one builds it, and `checkShape()`
// is the read-back that runs as the packer's last act. Five conditions, in the order an installer would
// hit them: the manifest is the first entry, every entry uses `/`, `source/` is there, `components/` is
// there, and a preset the build carries holds no owner key.

/** A tree shaped like `roku/`, at the four roots a package is built from. */
function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roku-pack-'));
  const put = (rel, text) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  put('manifest', 'title=Videodyne\nid=dev_videodyne\nmajor_version=0\nminor_version=2\nbuild_version=47\n');
  put('source/main.brs', 'sub Main()\nend sub\n');
  put('source/preset.brs', 'function presetServer() as string\n    return ""\nend function\n\nfunction presetKey() as string\n    return ""\nend function\n');
  put('components/MainScene.brs', 'sub init()\nend sub\n');
  put('components/MainScene.xml', '<component name="MainScene" extends="Scene" />\n');
  put('images/icon_hd.png', 'not really a png');
  return root;
}

test('packer: the package an installer takes, from the tree beside it', () => {
  const root = tree();
  const out = path.join(os.tmpdir(), `roku-pack-${process.pid}-a.zip`);
  pack(root, out);
  const entries = readEntries(fs.readFileSync(out));

  // The manifest is first, because a package whose first entry is a script is read as a script bundle.
  assert.equal(entries[0].name, 'manifest', 'the manifest is not the first entry in the package');

  // `/` on every entry. A separator taken from the platform is the install failure this packer exists for.
  for (const entry of entries) {
    assert.doesNotMatch(entry.name, /\\/, `${entry.name} uses a backslash, so no directory of that name exists in the package`);
  }

  // The shape: only the four roots, and the two the installer refuses a package without.
  const tops = new Set(entries.map((e) => (e.name === 'manifest' ? 'manifest' : e.name.split('/')[0])));
  assert.deepEqual([...tops].sort(), ['components', 'images', 'manifest', 'source'],
    'the package holds a root `roku/README.md` step 2 does not name');
  assert.ok(entries.some((e) => e.name === 'source/main.brs'), 'the package carries no source/main.brs');
  assert.ok(entries.some((e) => e.name.startsWith('components/')), 'the package carries no components/');
  assert.deepEqual(SOURCES, ['manifest', 'source', 'components', 'images'],
    'the four roots the packer reads are not the four `roku/README.md` packs');
});

test('packer: a preset that carries no owner key is one the repository can hand out', () => {
  const root = tree();
  const out = path.join(os.tmpdir(), `roku-pack-${process.pid}-b.zip`);
  pack(root, out);
  const read = checkShape(fs.readFileSync(out));
  assert.equal(read.ok, true, read.message);
  assert.match(read.message, /^roku \d+\.\d+ build \d+$/, 'the packer does not read its own build back out');
});

test('packer: a preset that carries an owner key is refused, not packed', () => {
  const root = tree();
  fs.writeFileSync(path.join(root, 'source', 'preset.brs'), [
    'function presetServer() as string',
    '    return "192.168.1.110"',
    'end function',
    '',
    'function presetKey() as string',
    '    return "k-3f9d2a7c1b"',
    'end function',
    '',
  ].join('\n'));
  const out = path.join(os.tmpdir(), `roku-pack-${process.pid}-c.zip`);
  assert.throws(() => pack(root, out), /preset/i,
    'a package whose preset answers a server and a key was packed, so a repository build can leak one');
  assert.equal(fs.existsSync(out), false, 'the refused package was still written');
});

test('packer: a build_version written into the staged copy is the one the package carries', () => {
  const root = tree();
  const out = path.join(os.tmpdir(), `roku-pack-${process.pid}-d.zip`);
  pack(root, out, { buildVersion: 53 });
  const read = checkShape(fs.readFileSync(out));
  assert.match(read.message, /build 53$/, 'the number the packer was asked for is not the number the package carries');
  // The tree beside it is untouched: a packer that rewrites `roku/manifest` makes the next package look
  // like a fix that shipped when nothing did, which is the defect `roku-package-check.mjs` was written for.
  assert.match(fs.readFileSync(path.join(root, 'manifest'), 'utf8'), /build_version=47/,
    'the packer rewrote roku/manifest instead of a staged copy');
});

test('checkShape: each condition a package can fail is one sentence', () => {
  const root = tree();
  const out = path.join(os.tmpdir(), `roku-pack-${process.pid}-e.zip`);
  pack(root, out);
  const good = fs.readFileSync(out);

  const noSource = checkShape(good, { entries: readEntries(good).filter((e) => !e.name.startsWith('source/')) });
  assert.equal(noSource.ok, false);
  assert.match(noSource.message, /source\//, 'a package with no source/ is accepted');

  const backslash = checkShape(good, { entries: readEntries(good).map((e) => ({ ...e, name: e.name.replace(/\//g, '\\') })) });
  assert.equal(backslash.ok, false);
  assert.match(backslash.message, /\\/, 'a package whose entries use a backslash is accepted');

  const reordered = checkShape(good, { entries: [...readEntries(good).slice(1), readEntries(good)[0]] });
  assert.equal(reordered.ok, false);
  assert.match(reordered.message, /manifest/, 'a package whose manifest is not first is accepted');
});
