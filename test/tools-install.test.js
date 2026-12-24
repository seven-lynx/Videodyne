import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ffmpegDesktop from '../desktop/ffmpeg.js';
import { PINS, TOOLS, pin, verifyHash, locate, install, status, adopt } from '../src/tools.js';
import { cfg } from '../src/config.js';


// The button that installs a missing binary is the only place this server runs code it downloaded, so
// every rule that makes that safe is pinned here: a pin that is absent refuses, a digest that does not
// match is never unpacked, and an archive that unpacks to nothing is an error rather than a success.
//
// The seam is `desktop/ffmpeg.js`'s (`fetchImpl`, `tarImpl`), which is also what lets this file prove
// an install without a network. The filesystem is real, in a temp dir, because `install` only ever
// calls `fs` on paths it just made.

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vd-tools-'));
const PAYLOAD = Buffer.from('not really an archive, but the digest is what is checked');
const answer = (buf, status = 200) => async () => ({ ok: status >= 200 && status < 300, status, arrayBuffer: async () => buf });

/** A pin built from a buffer this test controls, so the happy path is a real digest match. */
const synthetic = (over = {}) => ({ archive: 'piper_windows_amd64.zip', sha256: sha256(PAYLOAD), mb: 21, url: 'https://example.invalid/p.zip', tag: 'test', single: null, ...over });

test('every tool pins the platforms this app ships for, and answers null where it does not', () => {
  for (const id of Object.keys(TOOLS)) {
    assert.ok(pin(id, 'win32', 'x64'), `${id} must be installable on Windows`);
    assert.ok(pin(id, 'linux', 'x64'), `${id} must be installable on Linux`);
    assert.equal(pin(id, 'linux', 'arm64') !== null, id !== 'ffmpeg', 'ffmpeg publishes no Linux arm64 asset, and that is an answer, not a crash');
    assert.equal(pin(id, 'darwin', 'arm64'), null, `${id} pins nothing for a platform this repo does not ship`);
  }
  assert.match(pin('piper', 'win32', 'x64').url, /^https:\/\/github\.com\/rhasspy\/piper\/releases\/download\/2023\.11\.14-2\/piper_windows_amd64\.zip$/);
  // a pin is only worth anything if it is a whole digest: 64 hex characters, per target
  for (const tool of Object.values(PINS)) {
    for (const target of Object.values(tool.targets)) assert.match(target.sha256, /^[0-9a-f]{64}$/);
  }
});

test('a digest either matches or refuses, and a truncated pin is a miss rather than a throw', () => {
  assert.equal(verifyHash(PAYLOAD, sha256(PAYLOAD)), true);
  assert.equal(verifyHash(PAYLOAD, sha256(Buffer.from('something else'))), false);
  assert.equal(verifyHash(PAYLOAD, sha256(PAYLOAD).slice(0, 32)), false, 'a short pin must not be compared as if it were whole');
  assert.equal(verifyHash(PAYLOAD, ''), false);
  assert.equal(verifyHash(PAYLOAD, undefined), false);
});

test('ffmpeg is found flat or one archive-top-level down, and only with both halves', () => {
  // `locate` joins with the host's `path`, the way it does in production, so the fixture's keys are
  // built the same way rather than hard-coded for one platform.
  const at = (...parts) => path.join(...parts);
  const existsIn = (paths) => (p) => paths.includes(p);
  const readdir = (names) => () => names;
  const flat = locate('/c/ffmpeg', { platform: 'linux', exists: existsIn([at('/c/ffmpeg', 'ffmpeg'), at('/c/ffmpeg', 'ffprobe')]), readdir: readdir([]) });
  assert.deepEqual(flat, { ffmpeg: at('/c/ffmpeg', 'ffmpeg'), ffprobe: at('/c/ffmpeg', 'ffprobe') });
  const nested = locate('/c/ffmpeg', { platform: 'linux', readdir: readdir(['build']), exists: existsIn([at('/c/ffmpeg', 'build', 'bin', 'ffmpeg'), at('/c/ffmpeg', 'build', 'bin', 'ffprobe')]) });
  assert.ok(nested, 'an archive with its own top dir still resolves');
  assert.equal(locate('/c/ffmpeg', { platform: 'linux', exists: existsIn([at('/c/ffmpeg', 'ffmpeg')]), readdir: readdir([]) }), null, 'half a pair is not an install');
});

test('an install downloads, verifies, unpacks, and leaves the binary where the server looks', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let tarred = null;
  const result = await install('piper', {
    platform: 'win32', configDir: dir, pin: synthetic(), fetchImpl: answer(PAYLOAD),
    tarImpl: async (archive, into) => {
      tarred = archive;
      fs.mkdirSync(path.join(into, 'piper'), { recursive: true });
      fs.writeFileSync(path.join(into, 'piper', 'piper.exe'), 'x');
    },
  });
  assert.equal(result.file, path.join(dir, 'piper', 'piper.exe'));
  assert.ok(tarred.endsWith('piper_windows_amd64.zip'), 'the archive is unpacked from the config folder, not from memory');
  assert.equal(fs.existsSync(tarred), false, 'the archive is removed once it has been unpacked');
});

test('an archive that does not match its pin is never unpacked', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let tarred = false;
  await assert.rejects(
    install('piper', { platform: 'win32', configDir: dir, pin: synthetic(), fetchImpl: answer(Buffer.from('a replaced upload')), tarImpl: async () => { tarred = true; } }),
    /is not the build this app pins/,
  );
  assert.equal(tarred, false, 'the digest is checked before a byte reaches tar');
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing is left behind for the next attempt to trip over');
});

test('a download that fails is a message on the row, not a crash', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(install('ytdlp', { platform: 'linux', configDir: dir, pin: synthetic({ archive: 'yt-dlp_linux' }), fetchImpl: answer(Buffer.alloc(0), 503) }), /answered HTTP 503/);
  assert.match(status({ platform: 'linux', configDir: dir }).ytdlp.error, /HTTP 503/, 'the failure is readable on the row that offered the button');
});

test('an ffmpeg archive this tar cannot read leaves an error on the row and nothing unpacked', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(
    install('ffmpeg', {
      platform: 'linux', arch: 'x64', configDir: dir,
      pin: synthetic({ archive: 'ffmpeg-n8.1.3-1018-g945159fc5b-linux64-gpl-8.1.tar.xz' }),
      fetchImpl: answer(PAYLOAD),
      tarImpl: async () => { throw new Error('xz is not supported here'); },
    }),
    /xz is not supported here/,
  );
  const row = status({ platform: 'linux', arch: 'x64', configDir: dir, exists: () => false, pathEnv: '' }).ffmpeg;
  assert.match(row.error, /xz is not supported here/, 'the failure is readable on the row that offered the button');
  assert.equal(row.installed, false, 'a tar that cannot unpack the archive installs nothing');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'ffmpeg')), [], 'no staged archive or half-unpacked tree is left behind');
});

test('a platform with no pinned build says so, and an unpack that yields nothing is an error', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(install('ffmpeg', { platform: 'linux', arch: 'arm64', configDir: dir }), /no pinned build for linux-arm64/);
  await assert.rejects(
    install('piper', { platform: 'win32', configDir: dir, pin: synthetic(), fetchImpl: answer(PAYLOAD), tarImpl: async () => {} }),
    /unpacked without .*piper\.exe/,
  );
});

test('a font family is reduced to the one file the captions name', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const single = PINS.font.single;
  const result = await install('font', {
    platform: 'win32', configDir: dir, pin: synthetic({ archive: 'dejavu-fonts-ttf-2.37.tar.bz2', single }),
    fetchImpl: answer(PAYLOAD),
    tarImpl: async (_a, into) => {
      fs.mkdirSync(path.join(into, path.dirname(single)), { recursive: true });
      fs.writeFileSync(path.join(into, single), 'ttf');
    },
  });
  assert.equal(result.file, path.join(dir, 'fonts', 'DejaVuSans-Bold.ttf'));
  assert.equal(fs.existsSync(path.join(dir, 'fonts', 'dejavu-fonts-ttf-2.37')), false, 'the rest of the family is removed');
});

test('the two ffmpeg pins - this one and the desktop downloader\'s - name the same build', () => {
  // `desktop/` is not shipped (`Dockerfile:36-38`), so the pair is pinned twice. Both copies exist to
  // make one launch work; a silent drift between them is a desktop that downloads one encoder and a
  // server that expects another.
  for (const key of Object.keys(ffmpegDesktop.PINS)) {
    const mine = PINS.ffmpeg.targets[key];
    assert.ok(mine, `ffmpeg ${key} is pinned on the desktop but not in src/tools.js`);
    assert.equal(mine.archive, ffmpegDesktop.PINS[key].archive, `ffmpeg ${key} names a different archive`);
    assert.equal(mine.sha256, ffmpegDesktop.PINS[key].sha256, `ffmpeg ${key} has a different digest`);
  }
  assert.equal(ffmpegDesktop.TAG, PINS.ffmpeg.tag);
});

test('adopt points cfg at an install, and never overrules a value that already resolves', (t) => {
  // adopt() is the whole of the server-side integration: `cfg` is a plain object every feature reads,
  // exactly as `applyStreamSize` re-points `cfg.height` (`src/server.js:94-95`).
  const before = { piperBin: cfg.piperBin, ytdlp: cfg.ytdlp, ffmpeg: cfg.ffmpeg, ffprobe: cfg.ffprobe, fontFile: cfg.fontFile };
  t.after(() => Object.assign(cfg, before));
  const configDir = '/cfg';
  const at = (...parts) => path.join(...parts);
  const present = [at(configDir, 'piper', 'piper'), at(configDir, 'bin', 'yt-dlp'), at(configDir, 'fonts', 'DejaVuSans-Bold.ttf')];
  const exists = (p) => present.includes(p);
  cfg.piperBin = '/not/here/piper'; cfg.ytdlp = 'yt-dlp'; cfg.ffmpeg = 'ffmpeg'; cfg.ffprobe = 'ffprobe'; cfg.fontFile = '';
  const moved = adopt({ platform: 'linux', configDir, exists, pathEnv: '/nowhere' });
  assert.deepEqual(moved.sort(), ['font', 'piper', 'ytdlp'], 'ffmpeg has no asset here, so nothing is claimed for it');
  assert.equal(cfg.piperBin, at(configDir, 'piper', 'piper'));
  assert.equal(cfg.ytdlp, at(configDir, 'bin', 'yt-dlp'));
  assert.equal(cfg.fontFile, at(configDir, 'fonts', 'DejaVuSans-Bold.ttf'));
  // a second run moves nothing, and a value the owner set is left alone
  assert.deepEqual(adopt({ platform: 'linux', configDir, exists, pathEnv: '/nowhere' }), []);
  cfg.ytdlp = '/owner/set/yt-dlp';
  assert.ok(!adopt({ platform: 'linux', configDir, exists: (p) => p === '/owner/set/yt-dlp' || present.includes(p), pathEnv: '/nowhere' }).includes('ytdlp'));
  assert.equal(cfg.ytdlp, '/owner/set/yt-dlp', 'an FFMPEG_PATH-style answer is not overruled by a download');
});


