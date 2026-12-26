import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkPackage } from '../scripts/roku-package-check.mjs';

// `roku/README.md` hands the reader a build and then a second, silent step: open the zip, read the
// `manifest` copy inside it, and compare that number to the one on `origin/main`. A package built before
// the last source edit reads exactly like a fix that did nothing, and nothing in the suite or the channel
// says so. This is the check that does say so, and a check is only worth its exit code if each of its
// no's can be reached: the five cases below are the four failures and the clean run.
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
} = {}) {
  const times = new Map([...tree.map(([rel, at]) => [`${ROOT}/${rel}`, at]), [`${ROOT}/roku/roku.zip`, zipMtime]]);
  const texts = new Map([['roku/manifest', treeManifest]]);

  return {
    root: ROOT,
    exists: (p) => slash(p) === `${ROOT}/roku/roku.zip` && zip,
    readText: (p) => {
      const text = texts.get(slash(p).slice(ROOT.length + 1));
      if (text === undefined) throw new Error(`no such file: ${p}`);
      return text;
    },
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

test('a build_version that is not above origin/main fails', () => {
  const result = checkPackage(world({ treeManifest: MANIFEST(27), zipManifest: MANIFEST(27), originManifest: MANIFEST(27) }));
  assert.equal(result.ok, false);
  assert.match(result.message, /^the package's build_version 27 is not above origin\/main's 27/);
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
