import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pack, checkPackage, readEntries } from '../scripts/roku-pack.mjs';
import { tempDir } from './temp-root.mjs';

// One directory for this file: the packed zips are named after the process, so a pack and the read that
// follows it have to land in the same place.
const zips = tempDir('roku-check-zips-');

// The packer's own read-back is the shape test, and it runs on bytes the packer just wrote - so it says a
// package it built is a package it built. What it cannot say is whether the package is the tree: a copy
// filled with the wrong build number, a stale `source/` from a staging folder somebody edited after the
// last pack, a preset whose key is a placeholder nobody noticed. This check is the one that reads a
// finished package against the tree beside it, entry by entry, and it is what a person runs before
// handing a zip over:
//
//   node scripts/roku-pack.mjs --check roku/roku.zip
//
// It answers with the version line and exits 0, or one sentence naming the first entry that disagrees and
// exits 1. Five conditions, in the order a reader would hit them: every entry under the four roots is a
// file the tree has; every file the tree has is in the package; every entry is the tree's bytes (a
// package packed before the last edit cannot be told from a fix that did nothing); the package's manifest
// is the tree's, or a staged one that is above it; and the preset it carries answers no server and no key.

/** A tree shaped like `roku/`, at the four roots a package is built from. */
function tree() {
  const root = tempDir('roku-check-');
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

const packTo = (root, name) => {
  const out = path.join(zips, `roku-check-${process.pid}-${name}.zip`);
  pack(root, out);
  return fs.readFileSync(out);
};

test('check: a package packed from this tree reads back as this tree', () => {
  const root = tree();
  const read = checkPackage(packTo(root, 'clean'), { root });
  assert.equal(read.ok, true, read.message);
  assert.match(read.message, /^roku 0\.2 build 47$/, 'the check does not print the version the package carries');
});

test('check: a source file edited after the pack is named, not counted green', () => {
  const root = tree();
  const bytes = packTo(root, 'stale');
  fs.writeFileSync(path.join(root, 'source', 'main.brs'), 'sub Main()\n    print "edited"\nend sub\n');
  const read = checkPackage(bytes, { root });
  assert.equal(read.ok, false, 'a package packed before the last edit passes, so a fix reads like a no-op');
  assert.match(read.message, /source\/main\.brs/, 'the sentence does not name the file that moved');
});

test('check: a source file the package skipped is named', () => {
  const root = tree();
  const bytes = packTo(root, 'missing');
  // The file arrives after the pack, which is the only way a package can leave one out: the packer walks
  // the tree it is given, so a skipped file is an edit that happened in the minute after.
  fs.writeFileSync(path.join(root, 'source', 'guide.brs'), "' a file the last pack did not see\n");
  const read = checkPackage(bytes, { root });
  assert.equal(read.ok, false, 'a package that leaves out a source file passes');
  assert.match(read.message, /source\/guide\.brs/, 'the sentence does not name the file the package left out');
});

test('check: a package packed from a different manifest is refused unless the number is a staged bump', () => {
  const root = tree();
  const older = fs.readFileSync(path.join(zips, `roku-check-${process.pid}-clean.zip`));
  fs.writeFileSync(path.join(root, 'manifest'), 'title=Videodyne\nid=dev_videodyne\nmajor_version=0\nminor_version=2\nbuild_version=48\n');
  const same = checkPackage(older, { root });
  assert.equal(same.ok, false, 'a package whose manifest is below the tree passes, so an install is declined in one line');
  assert.match(same.message, /build_version/, 'the sentence does not say which manifest disagrees');

  // A staged bump above the tree is the tester build: the packer writes it into a copy, and the check
  // reads it as a package that is the tree at a higher number.
  const above = packToWith(root, 'bumped', { buildVersion: 49 });
  const read = checkPackage(above, { root });
  assert.equal(read.ok, true, read.message);
  assert.match(read.message, /build 49$/, 'a staged bump is not read back as its own number');
});

function packToWith(root, name, options) {
  const out = path.join(zips, `roku-check-${process.pid}-${name}.zip`);
  pack(root, out, options);
  return fs.readFileSync(out);
}

test('check: a preset that answers a server is refused even when it is in the tree', () => {
  const root = tree();
  const bytes = packTo(root, 'preset');
  // The package is written first and the tree filled after, which is the one order a `pack()` refusal
  // cannot reach: a copy filled by hand and packed by an older tool.
  fs.writeFileSync(path.join(root, 'source', 'preset.brs'), [
    'function presetServer() as string',
    '    return "192.168.1.110"',
    'end function',
    '',
    'function presetKey() as string',
    '    return ""',
    'end function',
    '',
  ].join('\n'));
  const read = checkPackage(bytes, { root });
  assert.equal(read.ok, false, 'a package whose preset is filled passes the check');
  assert.match(read.message, /preset/i, 'the sentence does not name the preset');
});

test('check: every entry is read, so a package is compared to the tree and not to itself', () => {
  const root = tree();
  const bytes = packTo(root, 'entries');
  const entries = readEntries(bytes);
  const read = checkPackage(bytes, { root });
  assert.equal(read.ok, true, read.message);
  // The tree has six files and the package has six entries: a check that reads one side only passes both
  // of the cases above by accident.
  assert.equal(entries.length, 6, 'the package does not hold the tree it was packed from');
});
