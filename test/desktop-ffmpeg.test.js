import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ffmpeg from '../desktop/ffmpeg.js';
import { binFound } from '../src/config.js';

// Ruling 12 made the encoder pair a run-time download instead of an installer payload, so this file is what
// keeps that download honest: what it pins, what it refuses, and what it does when the machine already has
// the binaries. Nothing here fetches anything - desktop/ffmpeg.js takes its fetch, its `tar`, its filesystem
// and its clock as arguments for exactly this reason (the seam desktop/embedded.js established).

const asSet = (paths) => (p) => paths.includes(p);

test('the pin is one immutable tag, with the digest its publisher lists', () => {
  const win = ffmpeg.pin('win32', 'x64');
  assert.equal(win.archive, 'ffmpeg-n8.1.3-1018-g945159fc5b-win64-gpl-8.1.zip');
  assert.equal(win.sha256, '69f58130894c67902d03a475cc3faec8ed621118f803b32a954d430035762264');
  assert.ok(win.url.startsWith('https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/'), 'a release asset');
  assert.ok(win.url.includes('/autobuild-20'), 'a dated tag, which is never rewritten, not `latest`');
  assert.ok(win.url.endsWith(`/${win.archive}`), 'the name and the url agree');
  // FFmpeg-Builds deletes its daily tags after about a week and keeps the month-end snapshots, so the
  // pinned tag has to be a -30/-31 one or the downloader 404s when a user runs the setup days later.
  assert.match(win.url, /\/autobuild-\d{4}-\d{2}-(?:28|29|30|31)-/, 'a retained month-end snapshot, not a pruned daily');
  const linux = ffmpeg.pin('linux', 'x64');
  assert.equal(linux.archive, 'ffmpeg-n8.1.3-1018-g945159fc5b-linux64-gpl-8.1.tar.xz');
  assert.equal(linux.sha256, '3bd3f0fbc19de29dc1ab395ca8539cd4f202d6a95be6a7ff7a8e2ddb966f92da');
  // the GPL build is the one with libx264; a re-pin that reached for -lgpl would leave the encoder unable
  // to start a channel, which no test of this file could otherwise notice
  assert.ok(win.archive.includes('-gpl-') && !win.archive.includes('-lgpl-'), 'the encoder build');
  assert.equal(ffmpeg.pin('linux', 'arm64'), null, 'no asset of that tag: the caller degrades instead of guessing');
});

test('a digest is compared, and a short or unreadable one refuses rather than throws', () => {
  const buf = Buffer.from('a build, not really');
  assert.equal(ffmpeg.sha256(buf).length, 64, 'lowercase hex, the spelling a publisher writes');
  assert.equal(ffmpeg.verifyHash(buf, ffmpeg.sha256(buf)), true);
  assert.equal(ffmpeg.verifyHash(buf, ffmpeg.sha256(Buffer.from('another build'))), false);
  assert.equal(ffmpeg.verifyHash(buf, 'abc'), false, 'a truncated pin is a miss');
  assert.equal(ffmpeg.verifyHash(buf, ''), false);
  assert.equal(ffmpeg.verifyHash(buf, null), false);
});

test('the desktop PATH scan answers exactly what the server asks, for the same inputs', () => {
  // desktop/ffmpeg.js carries its own copy of src/config.js:82-92 because that module is ESM and the shell is
  // CJS. Two copies of one rule drift, so this case is the drift alarm: every row below must answer the same.
  const win = (name) => path.win32.join('C:\\Tools', name);
  const rows = [
    { platform: 'win32', pathEnv: 'C:\\Tools;C:\\Other', found: [win('ffmpeg.exe')], bin: 'ffmpeg' },
    { platform: 'win32', pathEnv: 'C:\\Tools', found: [], bin: 'ffmpeg' },
    { platform: 'win32', pathEnv: 'C:\\Tools', found: [win('ffprobe.exe')], bin: 'ffprobe' },
    { platform: 'linux', pathEnv: '/usr/bin:/bin', found: ['/usr/bin/ffprobe'], bin: 'ffprobe' },
    { platform: 'linux', pathEnv: '/usr/bin', found: ['/usr/bin/ffmpeg'], bin: 'ffmpeg' },
    { platform: 'linux', pathEnv: '', found: [], bin: 'ffmpeg' },
    { platform: 'linux', pathEnv: '/usr/bin', found: ['/opt/ff/ffmpeg'], bin: '/opt/ff/ffmpeg' },
    { platform: 'linux', pathEnv: '/usr/bin', found: [], bin: '/opt/ff/ffmpeg' },
  ];
  for (const row of rows) {
    const o = { platform: row.platform, pathEnv: row.pathEnv, exists: asSet(row.found) };
    const label = `${row.platform} ${row.bin} in [${row.pathEnv}] with ${row.found.length} match(es)`;
    assert.equal(ffmpeg.onPath(row.bin, o), binFound(row.bin, o), label);
  }
});


test('the pair is the shell\'s, then the profile\'s, then PATH\'s, and only then a download', () => {
  const profile = path.join(path.parse(process.cwd()).root, 'profile');
  const kept = { ffmpeg: path.join(profile, 'ffmpeg', 'ffmpeg'), ffprobe: path.join(profile, 'ffmpeg', 'ffprobe') };
  const base = { platform: 'linux', arch: 'x64', profileDir: profile, pathEnv: '' };
  // what the shell exports wins, so a viewer who installed the binaries somewhere odd is not overruled
  const exported = { FFMPEG_PATH: '/opt/enc/ffmpeg', FFPROBE_PATH: '/opt/enc/ffprobe' };
  assert.deepEqual(ffmpeg.plan({ ...base, env: exported, exists: asSet(Object.values(exported)) }),
    { source: 'env', ffmpeg: exported.FFMPEG_PATH, ffprobe: exported.FFPROBE_PATH, pin: null });
  // an export whose file has since moved is not an answer: it falls through like an unset one
  assert.equal(ffmpeg.plan({ ...base, env: exported, exists: asSet([]) }).source, 'fetch');
  // a previous run left the pair in the profile: no download, ever again
  assert.deepEqual(ffmpeg.plan({ ...base, env: {}, exists: asSet(Object.values(kept)) }),
    { source: 'profile', ...kept, pin: null });
  // a distribution ffmpeg answers on PATH, and the empty paths leave the server on its own defaults
  const onPath = asSet(['/usr/bin/ffmpeg', '/usr/bin/ffprobe']);
  assert.deepEqual(ffmpeg.plan({ ...base, env: {}, pathEnv: '/usr/bin', exists: onPath }),
    { source: 'path', ffmpeg: '', ffprobe: '', pin: null });
  // half a PATH hit is not a pair: ffmpeg without ffprobe still fetches both
  assert.equal(ffmpeg.plan({ ...base, env: {}, pathEnv: '/usr/bin', exists: asSet(['/usr/bin/ffmpeg']) }).source, 'fetch');
  const download = ffmpeg.plan({ ...base, env: {}, exists: asSet([]) });
  assert.equal(download.source, 'fetch');
  assert.equal(download.pin.archive, ffmpeg.pin('linux', 'x64').archive);
  // a platform with no pin degrades to the missing binary rather than reaching for some other build
  const none = ffmpeg.plan({ ...base, arch: 'arm64', env: {}, exists: asSet([]) });
  assert.deepEqual([none.source, none.pin], ['none', null]);
});

test('a download is checked before it is unpacked, and a mismatch unpacks nothing', async () => {
  const profile = path.join(path.parse(process.cwd()).root, 'profile');
  const dir = path.join(profile, 'ffmpeg');
  const bytes = Buffer.from('an archive that is only bytes here');
  const pin = { archive: 'pair.zip', sha256: ffmpeg.sha256(bytes), url: 'https://example.invalid/pair.zip' };
  const pair = [path.join(dir, 'pair', 'bin', 'ffmpeg'), path.join(dir, 'pair', 'bin', 'ffprobe')];
  const asked = [];
  const extracted = [];
  const wrote = [];
  // the machine starts with nothing where the pair will go: `tar` is what puts it there, as on a first run
  let unpackedYet = false;
  const common = {
    profileDir: profile, platform: 'linux', arch: 'x64', pin, env: {}, pathEnv: '',
    exists: (p) => pair.includes(p) && unpackedYet,
    readdir: () => (unpackedYet ? ['pair', 'pair.zip'] : []),
    mkdir: () => {}, chmod: () => {},
    writeFile: (p, b) => wrote.push([p, b]),
    rm: (p) => wrote.push(['rm', p]),
    fetchImpl: async (url) => { asked.push(url); return { ok: true, arrayBuffer: async () => bytes }; },
    tarImpl: async (archive, into) => { unpackedYet = true; extracted.push([archive, into]); },
  };
  const step = await ffmpeg.ensure(common);
  assert.equal(step.source, 'fetched');
  assert.deepEqual(asked, [pin.url], 'the pinned url, once');
  assert.deepEqual(extracted, [[path.join(dir, 'pair.zip'), dir]], 'the archive is unpacked beside the pair it holds');
  assert.deepEqual(wrote[0], [path.join(dir, 'pair.zip'), bytes], 'the bytes as downloaded');
  assert.equal(wrote[1][0], 'rm', 'the archive is removed once the pair is out');
  assert.deepEqual([step.ffmpeg, step.ffprobe], pair);

  // what a server would serve instead of the pinned build: refused, and never unpacked
  const tampered = Buffer.from('a build somebody else served');
  const unpacked = [];
  let touched = false;
  await assert.rejects(ffmpeg.ensure({
    ...common, exists: () => false, readdir: () => [],
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => tampered }),
    writeFile: () => { touched = true; },
    tarImpl: async (a, i) => unpacked.push([a, i]),
  }), /sha256 mismatch/);
  assert.equal(touched, false, 'nothing is written before the digest matches');
  assert.deepEqual(unpacked, [], 'and nothing is unpacked from it');

  // a second run does not fetch: the pair is already in the profile
  let fetched = 0;
  const again = await ffmpeg.ensure({
    ...common, exists: (p) => pair.includes(p),
    fetchImpl: async () => { fetched += 1; throw new Error('a second run must not download'); },
  });
  assert.equal(again.source, 'profile');
  assert.equal(fetched, 0);
});
