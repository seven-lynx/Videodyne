import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import deps from '../desktop/deps.js';

// The container and the desktop installer both put yt-dlp on a machine, and until #212 only one of them
// named a version: `Dockerfile` took `releases/latest` with no digest, so a published image carried
// whatever was newest on the day it was built and nothing said which build that was. `packaging/versions.json`
// is the row both now read, and this file is what keeps a second literal from appearing beside it.
//
// The container cannot be built from this test - no Docker, and CI builds the image - so every case here
// reads the files a build consumes: the row, the Dockerfile that interpolates it, and the pin table the
// installer compiles in.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const V = JSON.parse(read('packaging/versions.json'));
const DOCKERFILE = read('Dockerfile');

// The two assets the image can install, by platform key, exactly as `desktop/deps.js` names them.
const ASSETS = { 'linux-x64': 'yt-dlp_linux', 'linux-arm64': 'yt-dlp_linux_aarch64' };

test('one release tag, and the installer and the container read it from the same row', () => {
  assert.ok(V.ytdlp, 'versions.json has no ytdlp row, so the container has nothing to pin');
  assert.match(V.ytdlp.tag, /^\d{4}\.\d{2}\.\d{2}$/, `not a release tag: ${V.ytdlp.tag}`);
  assert.equal(V.ytdlp.tag, deps.YTDLP_TAG, 'the container and the installer disagree about the release');
});

test('every asset the container fetches carries the digest the installer already checks', () => {
  assert.deepEqual(Object.keys(V.ytdlp.sha256).sort(), Object.values(ASSETS).sort(),
    'the pins are the two assets the Dockerfile selects, and no others');
  for (const [platform, asset] of Object.entries(ASSETS)) {
    assert.equal(V.ytdlp.sha256[asset], deps.YTDLP[platform].sha256,
      `${asset} carries one digest, in one table`);
  }
});

test('the Dockerfile names its tag and verifies the asset before it installs it', () => {
  assert.doesNotMatch(DOCKERFILE, /releases\/latest/,
    'a floating tag is what #212 fixed: the image would carry a build nothing recorded');
  assert.match(DOCKERFILE, /COPY packaging\/versions\.json/,
    'the row has to be in the image before the download runs');
  assert.match(DOCKERFILE, /releases\/download\/\$YT_TAG\/\$YT/,
    'the URL is built from the tag the row carries');
  assert.match(DOCKERFILE, /sha256sum -c -/,
    'the download is checked against the row, not trusted because it arrived');
  for (const asset of Object.values(ASSETS)) {
    assert.ok(DOCKERFILE.includes(asset), `the image can install ${asset}, so it names it`);
  }
});

test('the version row is not a second copy that a bump forgets', () => {
  const pinned = V.pinned ?? {};
  assert.equal(pinned['ytdlp'], undefined,
    'yt-dlp is not a manifest: it belongs in the ytdlp row, where the digests are');
  assert.ok(V.ytdlp.tag > '2020.01.01', 'a tag that predates the project is a placeholder, not a pin');
});
