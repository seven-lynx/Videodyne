import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkPackage, documentedTvBuild } from '../scripts/roku-package-check.mjs';

// `roku/README.md` hands the reader a build and then a second, silent step: open the zip, read the
// `manifest` copy inside it, and compare that number to the one on `origin/main`. A package built before
// the last source edit reads exactly like a fix that did nothing, and nothing in the suite or the channel
// says so. This is the check that does say so, and a check is only worth its exit code if each of its
// no's can be reached: the cases below are the failures and the clean run, and the last two are the byte
// check - a package is the tree only when every entry is the committed blob of the same path.
//
// The process runner and every file read are injected, so no zip, no git and no clock are needed here -
// `scripts/roku-package-check.mjs` is what supplies the real ones.

const ROOT = 'X';
const slash = (p) => p.split(path.sep).join('/');
const MANIFEST = (build) => [
  'title=Videodyne',
  'id=dev_videodyne',
  'major_version=0',
  'minor_version=2',
  `build_version=${build}`,
  'ui_resolutions=hd,fhd',
  '',
].join('\n');

/** A repository where the tree, the zip and `origin/main` say whatever the case needs. */
function world({
  zip = true,
  zipManifest = MANIFEST(28),
  treeManifest = MANIFEST(28),
  originManifest = MANIFEST(27),
  zipMtime = 2000,
  tree = [
    ['roku/manifest', 1000],
    ['roku/source/player.brs', 1000],
    ['roku/components/MainScene.xml', 1000],
    ['roku/images/icon_hd.png', 1000],
  ],
  gitStatus = 0,
  tvBuild = 26,
  zipEntries, // name -> Buffer; default: the tree's own bytes, so a package that is the tree
  zipBytes = null, // the one entry a case packs differently from its blob: [name, Buffer]
} = {}) {
  const times = new Map([...tree.map(([rel, at]) => [`${ROOT}/${rel}`, at]), [`${ROOT}/roku/roku.zip`, zipMtime]]);
  const texts = new Map([['roku/manifest', treeManifest]]);
  const packed = zipEntries || Object.fromEntries(tree.map(([rel]) => [rel.slice('roku/'.length), Buffer.from(`bytes of ${rel}`)]));
  packed.manifest = Buffer.from(zipManifest);
  const asPacked = new Map(Object.entries(packed));
  if (zipBytes) asPacked.set(zipBytes[0], zipBytes[1]);
  const blobs = new Map(Object.entries({ ...Object.fromEntries(tree.map(([rel]) => [rel.slice('roku/'.length), Buffer.from(`bytes of ${rel}`)])), manifest: Buffer.from(treeManifest) }));

  return {
    root: ROOT,
    exists: (p) => slash(p) === `${ROOT}/roku/roku.zip` && zip,
    readText: (p) => {
      const text = texts.get(slash(p).slice(ROOT.length + 1));
      if (text === undefined) throw new Error(`no such file: ${p}`);
      return text;
    },
    tvBuild: () => tvBuild,
    mtimeMs: (p) => {
      const at = times.get(slash(p));
      if (at === undefined) throw new Error(`no such file: ${p}`);
      return at;
    },
    files: (p) => {
      const at = slash(p);
      return at.endsWith('manifest') ? [p] : [...times.keys()].filter((f) => f.startsWith(`${at}/`));
    },
    run: (command, args) => {
      if (command === 'tar' && args[0] === '-tf') {
        assert.deepEqual(args.map(slash), ['-tf', `${ROOT}/roku/roku.zip`]);
        return { status: zip ? 0 : 1, stdout: [...asPacked.keys()].join('\n'), stderr: zip ? '' : 'no such file' };
      }
      if (command === 'tar') {
        assert.deepEqual(args.map(slash), ['-xOf', `${ROOT}/roku/roku.zip`, 'manifest']);
        return { status: zip ? 0 : 1, stdout: zip ? zipManifest : '', stderr: zip ? '' : 'no such file' };
      }
      if (command === 'git') {
        assert.deepEqual(args, ['show', 'origin/main:roku/manifest']);
        return { status: gitStatus, stdout: gitStatus === 0 ? originManifest : '', stderr: 'unknown revision' };
      }
      return { status: 1, stdout: '', stderr: `unexpected command: ${command}` };
    },
    // The byte read: the entry as packed, and the blob of the same path as committed.
    runBytes: (command, args) => {
      if (command === 'tar') {
        const bytes = asPacked.get(args[2]);
        return bytes ? { status: 0, stdout: bytes, stderr: '' } : { status: 1, stdout: Buffer.alloc(0), stderr: 'no such entry' };
      }
      if (command === 'git') {
        assert.deepEqual(args.slice(0, 2), ['cat-file', 'blob']);
        const bytes = blobs.get(String(args[2]).replace(/^HEAD:roku\//, ''));
        return bytes ? { status: 0, stdout: bytes, stderr: '' } : { status: 1, stdout: Buffer.alloc(0), stderr: 'unknown path' };
      }
      return { status: 1, stdout: Buffer.alloc(0), stderr: `unexpected command: ${command}` };
    },
  };
}

test('a package built from this tree at a raised build passes and prints its version', () => {
  const result = checkPackage(world());
  assert.deepEqual(result, { ok: true, message: 'roku 0.2 build 28' });
});

test('no zip fails and names that, before anything is read out of it', () => {
  const result = checkPackage(world({ zip: false }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^no roku\/roku\.zip, so there is no package to check/);
});

test('a zip whose manifest differs from the tree fails', () => {
  const result = checkPackage(world({ zipManifest: MANIFEST(27) }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^the manifest inside roku\/roku\.zip differs from roku\/manifest/);
});

// Changed 2026-12-26 with #421's package on main: a zip whose manifest equals main's is the
// shipped package, not a stale one. The old assertion refused exactly that state. A zip below
// main is the failure this case was reaching for, and it has its own test below.
test('a zip whose manifest equals origin/main is the shipped package and passes', () => {
  const result = checkPackage(world({ treeManifest: MANIFEST(31), zipManifest: MANIFEST(31), originManifest: MANIFEST(31) }));
  assert.deepEqual(result, { ok: true, message: 'roku 0.2 build 31' });
});

test('a zip older than origin/main fails', () => {
  const result = checkPackage(world({ treeManifest: MANIFEST(30), zipManifest: MANIFEST(30), originManifest: MANIFEST(31) }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^the package's build_version 30 is below origin\/main's 31/);
});

test('a new bump at or below the build the television holds fails', () => {
  const result = checkPackage(world({ treeManifest: MANIFEST(32), zipManifest: MANIFEST(32), originManifest: MANIFEST(31), tvBuild: 32 }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^the package's build_version 32 is not above the build the television holds \(32\), so the installer would decline it$/);
});

test('a new bump above the build the television holds passes', () => {
  const result = checkPackage(world({ treeManifest: MANIFEST(32), zipManifest: MANIFEST(32), originManifest: MANIFEST(31), tvBuild: 31 }));
  assert.deepEqual(result, { ok: true, message: 'roku 0.2 build 32' });
});

test('the documented television build is the number nearest the phrase that names it', () => {
  assert.equal(
    documentedTvBuild('Build 31 is one above build 30, the number on `origin/main` and the build the television holds.'),
    30,
  );
  assert.equal(documentedTvBuild('The television holds build 32.'), 32);
  assert.ok(Number.isNaN(documentedTvBuild('Nothing here names a build.')));
});

test('a source file newer than the zip fails and names that file', () => {
  const result = checkPackage(world({
    tree: [
      ['roku/manifest', 1000],
      ['roku/source/player.brs', 3000],
      ['roku/images/icon_hd.png', 1000],
    ],
  }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^roku\/source\/player\.brs is newer than roku\/roku\.zip, so the package was built before that edit$/);
});

test('a package whose entry carries different bytes from its blob fails, and names both', () => {
  const result = checkPackage(world({ zipBytes: ['source/player.brs', Buffer.from('packed from a tree that had a CR in it')] }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^the entry source\/player\.brs inside roku\/roku\.zip differs from the committed roku\/source\/player\.brs, so the package was packed from a tree that is not this commit$/);
});

test('an entry the tree does not hold fails rather than passing unread', () => {
  const result = checkPackage(world({ zipEntries: { manifest: Buffer.from(MANIFEST(28)), 'source/stowaway.brs': Buffer.from('x') } }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^roku\/roku\.zip carries source\/stowaway\.brs, which is not a committed file under roku\//);
});
