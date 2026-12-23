import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import deps from '../desktop/deps.js';
import ffmpeg from '../desktop/ffmpeg.js';

// DEPI/S2: the installer may fetch the optional binaries, and Diagnostics may finish the job later, so
// this file is what keeps that download honest - what is pinned, what a mismatch refuses, and what a
// second run does. Nothing here fetches anything: desktop/deps.js takes its fetch, its `tar`, its
// filesystem and its digest check as arguments for that reason (the seam desktop/ffmpeg.js established).

const root = path.parse(process.cwd()).root;
const profile = path.join(root, 'profile');
const resources = path.join(root, 'app', 'resources');
const win = { platform: 'win32', arch: 'x64', profileDir: profile, resourcesDir: resources };
const asSet = (paths) => (p) => paths.includes(p);

test('every component is pinned to one immutable name, with the digest its publisher lists', () => {
  const yt = deps.files('ytdlp', win);
  assert.equal(yt.length, 1);
  assert.equal(yt[0].name, 'yt-dlp.exe');
  assert.ok(yt[0].url.includes(`/releases/download/${deps.YTDLP_TAG}/`), 'a release tag, never `latest`');
  assert.equal(yt[0].sha256, '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6');
  const arm = deps.files('ytdlp', { ...win, arch: 'arm64' });
  assert.equal(arm[0].name, 'yt-dlp_arm64.exe', 'ARM64 runs its own build rather than x64 emulation');
  assert.notEqual(arm[0].sha256, yt[0].sha256, 'one digest per asset, never one for the pair');

  const piper = deps.files('piper', win);
  assert.equal(piper[0].name, 'piper_windows_amd64.zip');
  assert.ok(piper[0].url.includes(`/releases/download/${deps.PIPER_TAG}/`), 'the release the container uses');
  const voices = piper.filter((f) => f.kind === 'voice');
  assert.deepEqual(voices.map((v) => v.name), ['en_GB-alan-medium.onnx', 'en_GB-alan-medium.onnx.json'],
    'the default voice (src/db.js:308) in both halves Piper needs');
  assert.ok(voices.every((v) => v.url.includes(`/resolve/${deps.VOICES_REV}/`)),
    'a commit, not a branch: a branch would move the bytes out from under the digest');
  assert.equal(new Set(piper.map((p) => p.sha256)).size, piper.length, 'one digest each');

  assert.deepEqual(deps.files('piper', { ...win, arch: 'arm64' }), [],
    'no ARM64 Piper build: offered in Custom, never installed as a binary that cannot run');
});

test('a Raspberry Pi is offered the aarch64 builds rather than told there is no pin', () => {
  // The Pi installs the desktop app as an arm64 deb, and Diagnostics inside it is the only way that machine
  // can add these: the server's own install path is not wired to a route yet. Without a row here the page
  // answered "no piper build is pinned for linux-arm64" on the one platform the package targets.
  const pi = { platform: 'linux', arch: 'arm64' };
  const [yt] = deps.files('ytdlp', pi);
  assert.equal(yt.name, 'yt-dlp_linux_aarch64', 'the aarch64 executable from the same tag');
  assert.equal(yt.sha256, '13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a', 'that tag\'s sum');
  assert.equal(yt.size, 40853744, 'a size, so the Full preset is a number the page can add up');
  const piper = deps.files('piper', pi);
  assert.deepEqual(piper.map((f) => f.name), ['piper_linux_aarch64.tar.gz', 'en_GB-alan-medium.onnx', 'en_GB-alan-medium.onnx.json'],
    'the archive and the one voice, as on every other platform');
  assert.equal(piper[0].sha256, 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb');
  // The Linux archive carries its own `piper/piper` and `place()` already expects that, so the Pi needs no
  // second unpack path - and `tar -xf` is what the default tarImpl runs.
  assert.deepEqual(deps.files('ffmpeg', pi), [],
    'no arm64 encoder pin: the deb declares Depends: ffmpeg and apt supplies it (packaging/electron-builder.yml)');
});

test('the bundled voice is the dated revision whose config this Piper can load', () => {
  // Measured 2026-12-03: the library's 2026-11-09/12-01 retrains gave `en_GB-alan-medium` five
  // diphthong keys in `phoneme_id_map` (aɪ aʊ ɔɪ eɪ oʊ), and piper 2023.11.14-2 aborts on any config
  // whose keys are not one codepoint ("Phonemes must be one codepoint"), exit -1073740791. These are
  // the bytes of the last revision before those retrains: hashed on disk, then spoken by the pinned
  // piper (exit 0, 9.98 s of audio for the sample sentence). A "refresh" of this pin re-breaks the
  // announcer, so it is meant to fail here first - see the comment above VOICES_REV.
  assert.equal(deps.VOICES_REV, 'e7229f7d33a10e145e109b886d661984201ac3c4');
  assert.deepEqual(deps.VOICE.files.map((f) => [f.ext, f.size]), [['onnx', 63201294], ['onnx.json', 4888]]);
  assert.equal(deps.VOICE.files[0].sha256, '0a309668932205e762801f1efc2736cd4b0120329622adf62be09e56339d3330',
    'the onnx digest is the hub LFS oid of the bytes that were proved to speak');
  assert.equal(deps.VOICE.files[1].sha256, 'c0f0d124e5895c00e7c03b35dcc8287f319a6998a365b182deb5c8e752ee8c1e');
});

test('the pair is the table desktop/ffmpeg.js already owns, not a second copy of that pin', () => {
  const [pair] = deps.files('ffmpeg', win);
  const owned = ffmpeg.pin('win32', 'x64');
  assert.equal(pair.kind, 'pair');
  assert.equal(pair.url, owned.url);
  assert.equal(pair.sha256, owned.sha256, 'one digest, in one file');
  assert.equal(pair.size, owned.size, 'and one measured size, which is what the page adds up');
});

test('a component is found in the profile, in the installer\'s bin, on PATH, or not at all', () => {
  const file = path.join(profile, 'bin', 'yt-dlp.exe');
  assert.deepEqual(deps.locate('ytdlp', { ...win, exists: asSet([file]), pathEnv: '' }), { where: 'profile', file });
  const installed = path.join(resources, 'bin', 'yt-dlp.exe');
  assert.deepEqual(deps.locate('ytdlp', { ...win, exists: asSet([installed]), pathEnv: '' }), { where: 'installer', file: installed });
  const onPathFile = path.win32.join('C:\\Windows', 'yt-dlp.exe');
  assert.equal(deps.locate('ytdlp', { ...win, exists: asSet([onPathFile]), pathEnv: 'C:\\Windows' }).where, 'path');
  const bare = { ...win, exists: () => false, pathEnv: '', readdir: () => [] };
  assert.equal(deps.locate('ytdlp', bare).where, 'missing');
  // Piper without a voice is not a working announcer, so the pair of them is what counts
  const piper = path.join(profile, 'piper', 'piper.exe');
  assert.equal(deps.locate('piper', { ...win, exists: asSet([piper]), pathEnv: '', readdir: () => [] }).where, 'missing');
  assert.equal(deps.locate('piper', { ...win, exists: asSet([piper]), pathEnv: '', readdir: () => ['en_GB-alan-medium.onnx'] }).where, 'missing',
    'a voice model without its json is half a voice, and Piper refuses to load it');
  assert.deepEqual(deps.locate('piper', { ...win, exists: asSet([piper]), pathEnv: '', readdir: () => ['en_GB-alan-medium.onnx', 'en_GB-alan-medium.onnx.json'] }),
    { where: 'profile', file: piper, voiceDir: path.join(profile, 'voices') });
});

test('the rows are the three the page draws, and the missing list is what the install buttons act on', () => {
  const state = deps.state({ ...win, exists: () => false, pathEnv: '', readdir: () => [] });
  assert.deepEqual(state.rows.map((r) => r.name), ['ffmpeg', 'ytdlp', 'piper']);
  assert.deepEqual(state.missing, ['ffmpeg', 'ytdlp', 'piper']);
  assert.equal(state.rows[0].about, 'nothing can play', 'the cost of an absence is worded once, here');
  assert.ok(state.megabytes > 250, 'Full is the encoder archive plus the tools, not a few files');
});


test('a download is verified, written where src/config.js already looks, and the archive is not kept', async () => {
  const fsFake = fakeFs();
  const seen = [];
  const done = await deps.install(['ytdlp'], {
    ...win, ...fsFake, verify: () => true, fetchImpl: fetchFake(Buffer.from('a build'), seen),
  });
  assert.deepEqual(seen, [deps.files('ytdlp', win)[0].url], 'one request, to the pinned url');
  assert.equal(done[0].ok, true);
  assert.equal(done[0].where, 'profile');
  const landed = path.join(profile, 'bin', 'yt-dlp.exe');
  assert.deepEqual(fsFake.files.get(landed), Buffer.from('a build'), 'the executable, in bin\\');
});

test('a mismatch writes nothing at all', async () => {
  const fsFake = fakeFs();
  const done = await deps.install(['ytdlp'], { ...win, ...fsFake, fetchImpl: fetchFake(Buffer.from('not the build')) });
  assert.equal(done[0].ok, false);
  assert.match(done[0].error, /sha256 mismatch/, 'the real check, not an injected one');
  assert.equal(fsFake.files.size, 0, 'not even a partial file');
});

test('a component that is already there is not downloaded again', async () => {
  const landed = path.join(profile, 'bin', 'yt-dlp.exe');
  let calls = 0;
  const done = await deps.install(['ytdlp'], {
    ...win, ...fakeFs([landed]), fetchImpl: async () => { calls += 1; throw new Error('no network in a test'); },
  });
  assert.deepEqual(done, [{ name: 'ytdlp', ok: true, skipped: true, where: 'profile' }]);
  assert.equal(calls, 0, 'a repair run does not re-fetch what a previous one installed');
});

test('Piper unpacks at the profile root, because the archive carries its own piper directory', async () => {
  const fsFake = fakeFs();
  const tars = [];
  const voices = path.join(profile, 'voices');
  const done = await deps.install(['piper'], {
    ...win, ...fsFake, verify: () => true, fetchImpl: fetchFake(Buffer.from('a zip')),
    readdir: (p) => (p === voices ? ['en_GB-alan-medium.onnx', 'en_GB-alan-medium.onnx.json'] : []),
    tarImpl: async (archive, into) => {
      tars.push([archive, into]);
      fsFake.mkdir(path.join(profile, 'piper'));
      fsFake.writeFile(path.join(profile, 'piper', 'piper.exe'), Buffer.from('piper'));
    },
  });
  assert.equal(done[0].ok, true);
  assert.deepEqual(tars, [[path.join(profile, 'downloads', 'piper_windows_amd64.zip'), profile]],
    'unpacked into the profile, which is exactly `<config>\\piper\\piper.exe` (src/config.js:52)');
  assert.equal(fsFake.files.has(tars[0][0]), false, 'the archive is removed once it is unpacked');
  assert.ok(fsFake.files.has(path.join(voices, 'en_GB-alan-medium.onnx')), 'the voice Piper reads');
  assert.ok(fsFake.files.has(path.join(voices, 'en_GB-alan-medium.onnx.json')), 'and its config, or it cannot load');
  assert.equal(done[0].where, 'profile');
});

test('a failed fetch is retried, and the retry installs the component', async () => {
  const fsFake = fakeFs();
  let calls = 0;
  const done = await deps.install(['ytdlp'], {
    ...win, ...fsFake, verify: () => true, retries: 1, pathEnv: '',
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503, arrayBuffer: async () => Buffer.alloc(0) };
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('a build') };
    },
  });
  assert.equal(done[0].ok, true, 'the second attempt carries it');
  assert.equal(done[0].attempts, 2, 'and the result says it took a retry');
  assert.equal(calls, 2);
  assert.equal(fsFake.files.has(path.join(profile, 'bin', 'yt-dlp.exe')), true);
});

test('a fetch that keeps failing reports its reason after the last attempt and writes nothing', async () => {
  const fsFake = fakeFs();
  const done = await deps.install(['ytdlp'], {
    ...win, ...fsFake, retries: 1, pathEnv: '',
    fetchImpl: async () => ({ ok: false, status: 503, arrayBuffer: async () => Buffer.alloc(0) }),
  });
  assert.equal(done[0].ok, false);
  assert.match(done[0].error, /HTTP 503/, 'the failure line names the HTTP status');
  assert.match(done[0].error, /after 2 attempts/);
  assert.equal(fsFake.files.size, 0, 'a component that never arrived leaves no file behind');
});

test('a Piper download that fails on its last file places nothing, so no half voice survives', async () => {
  const fsFake = fakeFs();
  let calls = 0;
  const done = await deps.install(['piper'], {
    ...win, ...fsFake, verify: () => true, retries: 0, pathEnv: '',
    readdir: () => [],
    fetchImpl: async () => {
      calls += 1;
      if (calls === 3) return { ok: false, status: 500, arrayBuffer: async () => Buffer.alloc(0) };
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('bytes') };
    },
  });
  assert.equal(done[0].ok, false);
  assert.match(done[0].error, /en_GB-alan-medium\.onnx\.json/, 'the missing config is named');
  assert.equal(fsFake.files.size, 0, 'nothing is placed until every item is downloaded and verified');
});

test('the installer is handed the same digests, so setup and the app cannot disagree about a build', () => {
  const nsh = deps.nsisDefines();
  const grab = (name) => (nsh.match(new RegExp(`!define ${name} "([^"]*)"`)) || [])[1];
  assert.equal(grab('DEP_FFMPEG_X64_SHA256'), ffmpeg.pin('win32', 'x64').sha256, 'the pair comes from ffmpeg.js');
  assert.equal(grab('DEP_YTDLP_X64_SHA256'), deps.YTDLP['win32-x64'].sha256);
  assert.equal(grab('DEP_YTDLP_X64_FILE'), 'yt-dlp.exe');
  assert.equal(grab('DEP_YTDLP_ARM64_FILE'), 'yt-dlp_arm64.exe');
  assert.equal(grab('DEP_PIPER_X64_SHA256'), deps.PIPER['win32-x64'].sha256);
  assert.equal(grab('DEP_PIPER_ARM64_FILE'), '', 'empty is how the page learns ARM64 has no Piper');
  assert.equal(grab('DEP_VOICE_ONNX_SHA256'), deps.VOICE.files[0].sha256);
  assert.equal(grab('DEP_VOICE_ONNX_JSON_SHA256'), deps.VOICE.files[1].sha256);
  assert.ok(grab('DEP_VOICE_URL').endsWith(`/resolve/${deps.VOICES_REV}/en/en_GB/alan/medium`), 'pinned by commit');
  assert.equal(grab('DEP_FULL_MB'), String(deps.megabytes(deps.PRESETS.full, { platform: 'win32', arch: 'x64' })));
  assert.ok(Number(grab('DEP_FULL_MB')) >= 290, 'the encoder archive alone is 188 MB');
  assert.match(nsh, /do not edit/, 'the file says it is generated');
});

/** A filesystem in a Map: no writes outside the test, and every path is the string the module computed. */
function fakeFs(initial = []) {
  const files = new Map(initial.map((f) => [f, Buffer.from('x')]));
  const dirs = new Set();
  return {
    files,
    exists: (p) => files.has(p) || dirs.has(p),
    mkdir: (p) => { dirs.add(p); },
    writeFile: (p, b) => { files.set(p, Buffer.from(b)); },
    rm: (p) => { files.delete(p); },
    chmod: () => {},
  };
}

/** A fetch that answers with fixed bytes and records the URLs it was asked for. */
const fetchFake = (bytes, seen = []) => async (url) => {
  seen.push(url);
  return { ok: true, status: 200, arrayBuffer: async () => bytes };
};
