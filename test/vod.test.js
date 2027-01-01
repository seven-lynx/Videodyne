import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import Fastify from 'fastify';
import { openDb, setSettings } from '../src/db.js';
import { initAuth } from '../src/auth.js';
import { choose, trackSubtitle } from '../src/streams.js';
import { CLIENT_PROFILE, HLS_LADDER, clampPos, decision, isLanAddress, ladderRung, negotiate, normalizeProfile, parseRange, pipeArgs, probeItem, registerVod, shiftVtt, sidecarsFor, srtToVtt, start, stopVod, tracksFor, uploadCapKbps, verdict, vodSessions } from '../src/vod.js';

// A file served straight off the owner's disk needs three things to be true at once, and each of them is a
// case here: the bytes a range names are the bytes that leave (so the fixture writes a real ten-byte file
// into a real temp folder and the route is driven through `app.inject` - no port, no ffmpeg), the file
// resolves inside its own library and nowhere else, and the route sits behind the password.
//
// `parseRange` is pinned harder than the route because it is the one function a careless edit makes
// generous: "serve whatever it asks for" is a quiet data leak, and a range the server cannot honour must
// come back as `null` rather than as a short read the client cannot tell from a truncated file.
//
// The pipe is the ladder's second half and it is an ffmpeg per viewer, so what its cases pin is that the
// child belongs to a *session* - counted, capped and killed - and that the ladder's own verdict decides the
// arguments. A fake child is enough for all of it, which is why `spawn` is injected: no encoder runs here.

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(tempDir(), prefix));
  const db = openDb(path.join(dir, 'db'));
  const root = path.join(dir, 'Films');
  fs.mkdirSync(root);
  const lib = (name, where = root) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)')
    .run(name, where, 'movies').lastInsertRowid);
  /** an item whose file really exists, so a 404 can only come from the rule and not from the disk */
  const put = (library, abs, bytes = 'ABCDEFGHIJ') => {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
    return Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,runtime,probed,size)
      VALUES (?,'movie',?,'A Film',0,1,?)`).run(library, abs, bytes.length).lastInsertRowid);
  };
  /** an item that only has a path: a `yt:` address, a file the scan lost, a file another folder holds */
  const row = (library, p) => Number(db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES (?,'movie',?,'A Film',0,1)")
    .run(library, p).lastInsertRowid);
  // A read stream the route opened can still hold its directory for a moment after the answer was
  // written, and Windows refuses to remove a tree with a handle in it: retry rather than fail a case
  // that has already passed its assertions.
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); };
  return { dir, root, db, lib, put, row, done };
}

test('a range names the bytes a player asks for: both ends, open-ended, and a suffix', () => {
  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 }, 'a suffix counts back from the end');
  assert.deepEqual(parseRange('bytes=0-999', 100), { start: 0, end: 99 }, 'an end past the file is clamped');
  assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 }, 'a suffix longer than the file is the file');
  assert.deepEqual(parseRange('bytes=0-0', 100), { start: 0, end: 0 }, 'one byte is a range');
  assert.deepEqual(parseRange(' Bytes = 5 - 7 ', 100), { start: 5, end: 7 }, 'the header is whitespace and case');
});

test('a range the server cannot honour is null, never a short read', () => {
  assert.equal(parseRange('bytes=100-', 100), null, 'a start at the size is past the end');
  assert.equal(parseRange('bytes=200-300', 100), null);
  assert.equal(parseRange('bytes=10-5', 100), null, 'a backwards range names nothing');
  assert.equal(parseRange('bytes=-0', 100), null, 'a zero-byte suffix is nothing, not the whole file');
  assert.equal(parseRange('bytes=-', 100), null);
  assert.equal(parseRange('bytes=', 100), null);
  assert.equal(parseRange('bytes=0-1,4-5', 100), null, 'two ranges are two requests, not a multipart body');
  assert.equal(parseRange('items=0-5', 100), null, 'only bytes are ranged here');
  assert.equal(parseRange('nonsense', 100), null);
  assert.equal(parseRange('bytes=0-5', 0), null, 'an empty file has no bytes to name');
  assert.equal(parseRange('bytes=0-5', undefined), null);
});

test('the ladder plays what a browser plays, remuxes a container it does not, and transcodes what it cannot name', () => {
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264', acodec: 'aac' }), 'direct');
  assert.equal(verdict({ container: 'MOV', vcodec: 'H264', acodec: 'MP3' }), 'direct', 'ffprobe names them in any case');
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264' }), 'direct', 'no audio track is still decodable');
  assert.equal(verdict({ container: 'mkv', vcodec: 'h264', acodec: 'aac' }), 'remux', 'the streams are fine, the box is not');
  assert.equal(verdict({ container: 'ts', vcodec: 'h264', acodec: 'mp3' }), 'remux');
  assert.equal(verdict({ container: 'mkv', vcodec: 'hevc', acodec: 'aac' }), 'transcode', 'hevc plays in half the browsers');
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264', acodec: 'truehd' }), 'transcode');
  assert.equal(verdict({}), 'transcode', 'a codec nobody has measured is never assumed to play');
  assert.equal(verdict(), 'transcode');
  assert.equal(verdict({ container: 'mp4', vcodec: null, acodec: null }), 'transcode');
});

test('a profile decision names its one reason, and a direct answer names none', () => {
  assert.deepEqual(decision({ container: 'mp4', vcodec: 'h264', acodec: 'aac' }), { mode: 'direct', transcodeReason: null });
  assert.deepEqual(decision({ container: 'mp4', vcodec: 'hevc', acodec: 'aac' }), { mode: 'transcode', transcodeReason: 'codec' });
  assert.deepEqual(decision({ container: 'mp4', vcodec: 'h264', acodec: 'aac', height: 1080 }, { ...CLIENT_PROFILE, maxHeight: 720 }),
    { mode: 'transcode', transcodeReason: 'resolution' });
  assert.deepEqual(decision({ container: 'mp4', vcodec: 'h264', acodec: 'aac', bitrate: 9000000 }, { ...CLIENT_PROFILE, maxBitrate: 5000000 }),
    { mode: 'transcode', transcodeReason: 'bitrate' });
  assert.deepEqual(decision({ container: 'mkv', vcodec: 'h264', acodec: 'aac' }), { mode: 'remux', transcodeReason: 'container' });
  assert.deepEqual(decision({ container: 'mp4', vcodec: 'h264', acodec: 'aac', subtitle: true }, { ...CLIENT_PROFILE, subtitles: 'burn' }),
    { mode: 'transcode', transcodeReason: 'subtitle' });
});

test('a client profile defaults what it omits and accepts singular codec names', () => {
  assert.deepEqual(normalizeProfile('not json'), CLIENT_PROFILE);
  assert.deepEqual(normalizeProfile({ container: 'MKV', vcodec: 'H264', acodec: 'AAC', maxHeight: '720', maxBitrate: '5e6' }), {
    containers: ['mkv'], vcodecs: ['h264'], acodecs: ['aac'], maxHeight: 720, maxBitrate: 5000000, subtitles: 'embed',
  });
});

test('remote playback caps at 80% of upload and picks the highest ladder rung under it', () => {
  assert.equal(uploadCapKbps(10), 8000);
  assert.equal(uploadCapKbps(50), 20000, 'the top rung stays at 20 Mbps');
  assert.equal(uploadCapKbps(0), 0, 'no configured upload means no cap');
  assert.deepEqual(HLS_LADDER.map((r) => r.height), [1080, 720, 576, 480]);
  assert.deepEqual(ladderRung({ height: 1080, capKbps: 4000 }), { height: 720, bitrate: 3000 });
  assert.deepEqual(ladderRung({ height: 576, capKbps: 8000 }), { height: 576, bitrate: 2000 });
  assert.deepEqual(ladderRung({ height: 1080, maxHeight: 720, capKbps: 8000 }), { height: 720, bitrate: 3000 });
});

test('a LAN client keeps the original file while a remote cap forces the HLS ladder', () => {
  const info = { ...INFO(), height: 1080, bitrate: 9000000 };
  const lan = negotiate({ container: 'mp4' }, info, CLIENT_PROFILE, { remote: false, uploadMbps: 5 });
  assert.deepEqual(lan, { mode: 'direct', transcodeReason: null, network: 'lan', uploadCapKbps: 0, rung: null });
  const remote = negotiate({ container: 'mp4' }, info, CLIENT_PROFILE, { remote: true, uploadMbps: 5 });
  assert.deepEqual(remote, {
    mode: 'hls', transcodeReason: 'bitrate', network: 'remote', uploadCapKbps: 4000,
    encode: 'transcode', rung: { height: 720, bitrate: 3000 },
  });
  const plenty = negotiate({ container: 'mp4' }, info, CLIENT_PROFILE, { remote: true, uploadMbps: 20 });
  assert.deepEqual(plenty, { mode: 'direct', transcodeReason: null, network: 'remote', uploadCapKbps: 16000, rung: null });
  const remux = negotiate({ container: 'mkv' }, { ...INFO(), height: 720, bitrate: 3000000 }, CLIENT_PROFILE, { remote: true, uploadMbps: 10 });
  assert.deepEqual(remux, {
    mode: 'hls', transcodeReason: 'container', network: 'remote', uploadCapKbps: 8000,
    encode: 'remux', rung: { height: 720, bitrate: 3000 },
  });
});

test('LAN addresses are loopback, private and link-local, and a public or documentation address is remote', () => {
  for (const ip of ['127.0.0.1', '10.0.0.4', '172.16.0.1', '172.31.2.3', '192.168.1.5', '169.254.1.1', '::1', 'fe80::1', 'fd00::2', '::ffff:192.168.0.2']) {
    assert.equal(isLanAddress(ip), true, ip);
  }
  for (const ip of ['203.0.113.5', '172.32.0.1', '8.8.8.8', '2001:db8::1', '']) assert.equal(isLanAddress(ip), false, ip);
});

test('the verdict route answers the rung a client must choose, and starts nothing', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-verdict-');
  const app = Fastify();
  let probes = 0;
  const logs = [];
  // a probe that counts, and a spawn that would fail the case: choosing a rung must not spend an encoder
  registerVod(app, db, {
    probe: async () => { probes++; return { container: 'mkv', vcodec: 'hevc', acodec: 'aac', duration: 90 }; },
    spawn: () => { throw new Error('a verdict must not start a child'); },
    log: (line) => logs.push(line),
  });
  try {
    const mkv = put(lib('Films'), path.join(root, 'film.mkv'));
    const r = await app.inject({ method: 'GET', url: `/vod/${mkv}/verdict` });
    assert.equal(r.statusCode, 200);
    // `container` rides along because a client that opens the file itself has to name what it is to its
    // own player before anything plays - a Roku sets `streamFormat` from it and sniffs nothing.
    assert.deepEqual(r.json(), { id: mkv, mode: 'transcode', transcodeReason: 'codec', network: 'lan', uploadCapKbps: 0, rung: null, container: 'mkv', duration: 90 });
    assert.match(logs[0], /item \d+ transcode: codec/, 'the log line names the decision and its reason');
    assert.equal(probes, 1, 'one probe answered it');
    const again = await app.inject({ method: 'GET', url: `/vod/${mkv}/verdict` });
    assert.equal(again.json().mode, 'transcode');
    assert.equal(probes, 1, 'and the second ask is the cached one, as the pipe caches its own');
    const gone = await app.inject({ method: 'GET', url: '/vod/999999/verdict' });
    assert.equal(gone.statusCode, 404, 'a file that is not there is a 404, not an empty verdict');
  } finally { await app.close(); done(); }
});

test('the verdict follows the client profile, answers its reason, and logs each non-direct decision', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-profile-');
  const app = Fastify();
  const logs = [];
  registerVod(app, db, {
    probe: async () => ({ ...INFO(), height: 1080, bitrate: 9000000 }),
    spawn: () => { throw new Error('a verdict must not start a child'); },
    log: (line) => logs.push(line),
  });
  const ask = async (url) => (await app.inject({ method: 'GET', url })).json();
  const profile = (p) => `profile=${encodeURIComponent(JSON.stringify(p))}`;
  try {
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    const direct = await ask(`/vod/${id}/verdict?${profile({ maxHeight: 1080, maxBitrate: 9000000 })}`);
    assert.equal(direct.mode, 'direct');
    assert.equal(direct.transcodeReason, null, 'a direct answer names no reason');

    const resolution = await ask(`/vod/${id}/verdict?${profile({ maxHeight: 720 })}`);
    assert.deepEqual([resolution.mode, resolution.transcodeReason], ['transcode', 'resolution']);
    const bitrate = await ask(`/vod/${id}/verdict?${profile({ maxBitrate: 5000000 })}`);
    assert.deepEqual([bitrate.mode, bitrate.transcodeReason], ['transcode', 'bitrate']);
    const container = await ask(`/vod/${id}/verdict?${profile({ containers: ['mkv'] })}`);
    assert.deepEqual([container.mode, container.transcodeReason], ['remux', 'container']);
    assert.deepEqual(logs.map((l) => l.match(/ (resolution|bitrate|container)$/)?.[1]), ['resolution', 'bitrate', 'container']);
  } finally { await app.close(); done(); }
});

test('the browser sends its capability profile with the verdict and stream requests', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(src.includes('function vodProfile()'));
  assert.ok(src.includes('/vod/${it.id}/verdict?${profile}'));
  assert.ok(src.includes('const q = new URLSearchParams({ pos: String(Math.round(at)), profile: JSON.stringify(vodProfile()) });'));
  assert.ok(src.includes('return `/vod/${p.id}/stream?${q}`;'));
});

test('the HLS route serves a master playlist at the chosen rung and the session files, while LAN gets the file', async () => {
  const { dir, db, root, lib, put, done } = fresh('videodyne-vod-hls-');
  stopVod();
  const child = fakeChild();
  const sp = recorder(child);
  const logs = [];
  const hlsRoot = path.join(dir, 'hls');
  const app = Fastify();
  registerVod(app, db, { probe: async () => ({ ...INFO(), height: 1080, bitrate: 9000000 }), spawn: sp, log: (l) => logs.push(l), hlsRoot });
  try {
    setSettings(db, { uploadMbps: 5, vodSessions: 2 });
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    const verdictAsk = async (remote) => (await app.inject({ method: 'GET', url: `/vod/${id}/verdict?remote=${remote}` })).json();
    const lan = await verdictAsk(0);
    assert.deepEqual([lan.mode, lan.network, lan.rung], ['direct', 'lan', null]);
    const remote = await verdictAsk(1);
    assert.deepEqual([remote.mode, remote.network, remote.transcodeReason, remote.uploadCapKbps], ['hls', 'remote', 'bitrate', 4000]);
    assert.deepEqual(remote.rung, { height: 720, bitrate: 3000 });

    const master = await app.inject({ method: 'GET', url: `/vod/${id}/hls/master.m3u8?remote=1` });
    assert.equal(master.statusCode, 200);
    assert.match(master.headers['content-type'], /^application\/vnd\.apple\.mpegurl/);
    assert.match(master.body, /#EXTM3U/);
    assert.match(master.body, /#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,NAME="720p"/);
    const sid = Number(new RegExp(`/vod/${id}/hls/(\\d+)/index\\.m3u8`).exec(master.body)[1]);
    assert.match(master.body, new RegExp(`/vod/${id}/hls/${sid}/index\\.m3u8`));
    const args = sp.calls[0].args;
    assert.ok(args.includes('-f') && args[args.indexOf('-f') + 1] === 'hls');
    assert.equal(args[args.indexOf('-hls_time') + 1], '6');
    assert.equal(args[args.indexOf('-hls_segment_type') + 1], 'fmp4');
    assert.match(args[args.indexOf('-vf') + 1], /scale=-2:720/);
    assert.ok(args.includes('3000k'), 'the chosen rung reached the encoder');
    assert.ok(logs.some((l) => /hls: bitrate rung 720p@3000k/.test(l)), 'the log names the chosen rung');

    const early = await app.inject({ method: 'GET', url: `/vod/${id}/hls/${sid}/index.m3u8` });
    assert.equal(early.statusCode, 503, 'a playlist not written yet says it is starting');
    const sessionDir = path.join(hlsRoot, `${id}_${sid}`);
    fs.writeFileSync(path.join(sessionDir, 'index.m3u8'), '#EXTM3U\n#EXT-X-ENDLIST\n');
    fs.writeFileSync(path.join(sessionDir, 'init.mp4'), 'INIT');
    const playlist = await app.inject({ method: 'GET', url: `/vod/${id}/hls/${sid}/index.m3u8` });
    assert.equal(playlist.statusCode, 200);
    assert.equal(playlist.body, '#EXTM3U\n#EXT-X-ENDLIST\n');
    const init = await app.inject({ method: 'GET', url: `/vod/${id}/hls/${sid}/init.mp4` });
    assert.equal(init.statusCode, 200);
    assert.equal(init.body, 'INIT');
    assert.match(init.headers['content-type'], /^video\/mp4/);

    const lanMaster = await app.inject({ method: 'GET', url: `/vod/${id}/hls/master.m3u8?remote=0` });
    assert.equal(lanMaster.statusCode, 409);
    assert.equal(JSON.parse(lanMaster.body).file, `/vod/${id}/file`, 'LAN keeps the original');
    setSettings(db, { uploadMbps: 20 });
    const noCap = await app.inject({ method: 'GET', url: `/vod/${id}/hls/master.m3u8?remote=1` });
    assert.equal(noCap.statusCode, 409, 'a remote link under the budget also direct-plays');
    assert.equal(sp.calls.length, 1, 'a direct answer starts no encoder');
  } finally { stopVod(); await app.close(); done(); }
});

test('the HLS door honours the audio track and the subtitle a viewer picked', async () => {
  // Issue #410: the master route read `audio` and `subs` and `startHls()` ignored both, so a client that
  // asked for the second audio track or for one subtitle was answered with the server's own default and
  // no error. A Roku cannot choose an audio track on a progressive file and cannot draw a WebVTT
  // sidecar, so the HLS door is the only shape in which its track menu can work: `audio` is the 0-based
  // audio stream, `subs=off` burns none, and `subs=<n>` / `subs=sidecar:<n>` name a track the way
  // `/vod/:id/tracks` lists it.
  const { dir, db, root, lib, put, done } = fresh('videodyne-vod-hls-tracks-');
  stopVod();
  const sp = recorder(fakeChild());
  const app = Fastify();
  registerVod(app, db, { probe: async () => TRACKED({ height: 1080, bitrate: 9000000 }), spawn: sp, log: () => {}, hlsRoot: path.join(dir, 'hls') });
  const encoded = (n = 1) => sp.calls[sp.calls.length - n].args;
  try {
    setSettings(db, { uploadMbps: 5, vodSessions: 6, subtitleMode: 'off' });
    const library = lib('Films');
    const id = put(library, path.join(root, 'film.mkv'));
    const ask = (q) => app.inject({ method: 'GET', url: `/vod/${id}/hls/master.m3u8?remote=1&${q}` });

    assert.equal((await ask('audio=1&subs=off')).statusCode, 200);
    const a = encoded();
    assert.deepEqual(a.slice(a.indexOf('-map'), a.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:1'],
      'the audio track the menu chose did not reach the encoder');
    assert.equal(/subtitles=/.test(a[a.indexOf('-vf') + 1] || ''), false, 'subs=off burned a subtitle anyway');

    // `subs=0` is the first text track the tracks route lists under `embedded`. A burn is a filter, so a
    // file the ladder would have remuxed is encoded instead of copied, and the conversion is what starts.
    assert.equal((await ask('audio=0&subs=0')).statusCode, 200);
    const b = encoded();
    assert.equal(b.includes('copy'), false,
      'the copy the ladder wanted would have dropped the subtitle the viewer asked for');
    assert.equal(b[b.indexOf('-c:a') + 1], 'aac', 'the file was copied rather than encoded');
    assert.ok(b.length > 0, 'the chosen track did not reach an encoder at all');

    // A sidecar beside the file is the other shape: `sidecar:<n>` is the nth file `/vod/:id/tracks`
    // lists, and its own conversion is what the door asks for.
    fs.writeFileSync(path.join(root, 'film.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
    assert.equal((await ask('audio=1&subs=sidecar:0')).statusCode, 200);
    assert.equal(encoded().includes('copy'), false, 'a named sidecar is burned, so the file cannot be copied');

    // A file the ladder answers with the file itself is still the file when nothing is chosen, and is
    // encoded when a track is: a choice a copy cannot carry is the reason to spend the encoder.
    const mp4 = put(library, path.join(root, 'plain.mp4'));
    setSettings(db, { uploadMbps: 20, subtitleMode: 'off' });
    const plain = await app.inject({ method: 'GET', url: `/vod/${mp4}/hls/master.m3u8?remote=1` });
    assert.equal(plain.statusCode, 409, 'a file with no track chosen no longer direct-plays');
    const chosen = await app.inject({ method: 'GET', url: `/vod/${mp4}/hls/master.m3u8?remote=1&audio=1` });
    assert.equal(chosen.statusCode, 200, 'a chosen audio track was answered with the file it cannot carry');
    assert.match(chosen.body, new RegExp(`/vod/${mp4}/hls/\\d+/index\\.m3u8`));
    const e = encoded();
    assert.deepEqual(e.slice(e.indexOf('-map'), e.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:1'],
      'the chosen track did not reach the encoder the door started for it');

    // A name that is not a track falls back to the server's own choice, the way an audio index past the
    // file already does - and a settings screen that burns subtitles still burns its default one.
    setSettings(db, { subtitleMode: 'always' });
    await ask('audio=7&subs=nonsense');
    const c = encoded();
    assert.deepEqual(c.slice(c.indexOf('-map'), c.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:0'],
      'an unusable index is mapped instead of falling back to the language choice');
    assert.equal(c.includes('copy'), false, 'the server\'s own subtitle setting no longer reaches the HLS stream');

    // A password puts the key in the query string, and a player does not pass it on to what a playlist
    // names: the master must carry it on its variant, and the media playlist on its init and every
    // segment, or the variant and each fragment are refused 401 - the live route's rule, learned here.
    const keyed = await app.inject({ method: 'GET', url: `/vod/${id}/hls/master.m3u8?remote=1&audio=1&subs=off&key=K3Y` });
    assert.match(keyed.body, /\/vod\/\d+\/hls\/\d+\/index\.m3u8\?key=K3Y/,
      'the variant the master names carries no key, so a passworded server refuses it');
    const sid = Number(/\/hls\/(\d+)\/index\.m3u8/.exec(keyed.body)[1]);
    const sessionDir = path.join(dir, 'hls', `${id}_${sid}`);
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.writeFileSync(path.join(sessionDir, 'index.m3u8'),
      '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6.0,\nseg000000.m4s\n#EXTINF:6.0,\nseg000001.m4s\n#EXT-X-ENDLIST\n');
    const media = await app.inject({ method: 'GET', url: `/vod/${id}/hls/${sid}/index.m3u8?key=K3Y` });
    assert.match(media.body, /URI="init\.mp4\?key=K3Y"/, 'the init segment a keyed playlist names has no key');
    assert.match(media.body, /^seg000000\.m4s\?key=K3Y$/m, 'a keyed playlist names a segment with no key');
    assert.match(media.body, /^seg000001\.m4s\?key=K3Y$/m, 'only the first segment line carries the key');
    const unkeyed = await app.inject({ method: 'GET', url: `/vod/${id}/hls/${sid}/index.m3u8` });
    assert.equal(unkeyed.body.includes('key='), false, 'a playlist asked with no key has one written into it');
  } finally { stopVod(); await app.close(); done(); }
});

test('a named track becomes the ASS file a burn needs, embedded or sidecar', () => {
  // The two shapes `/vod/:id/tracks` lists, which is what the HLS door's `subs` names: a stream inside
  // the file by its index, or a subtitle file beside it by its place among them. `convert` is injected,
  // so no ffmpeg runs here and what is pinned is the extraction each shape asks for.
  const calls = [];
  const pick = (p) => trackSubtitle('/films/film.mkv', 10, p, (args) => calls.push(args));
  assert.equal(pick({ source: 'embedded', index: 0 }), null, 'an extraction that has not finished answers a file');
  assert.deepEqual(calls[0], ['-i', '/films/film.mkv', '-map', '0:s:0', '-c:s', 'ass'],
    'the embedded track the viewer chose is extracted by another index, or as another codec');
  const file = path.join(tempDir(), `videodyne-sidecar-${process.pid}.srt`);
  fs.writeFileSync(file, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  try {
    assert.equal(pick({ source: 'sidecar', file }), null);
    assert.deepEqual(calls[1], ['-i', file], 'the sidecar the viewer chose is not the file being read');
  } finally { fs.rmSync(file, { force: true }); }
});

test('a play with no range is the whole file, and it says so', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-whole-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    const r = await app.inject({ method: 'GET', url: `/vod/${id}/file` });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body, 'ABCDEFGHIJ', 'ten bytes, the whole file');
    assert.equal(r.headers['content-length'], '10');
    assert.equal(r.headers['accept-ranges'], 'bytes', 'a player is told it may seek before it tries to');
    assert.match(r.headers['content-type'], /^video\/mp4\b/, 'served as a film, not as a download');
  } finally { await app.close(); done(); }
});

test('a download names the file the library holds, and a play does not', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-download-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'A Film (2016) [1080p].mp4'));
    const play = await app.inject({ method: 'GET', url: `/vod/${id}/file` });
    assert.equal(play.headers['content-disposition'], undefined,
      'a player is handed the bytes, not a file to save - the header is what would silently break its playback');
    const save = await app.inject({ method: 'GET', url: `/vod/${id}/file?download=1` });
    assert.equal(save.statusCode, 200);
    assert.equal(save.body, 'ABCDEFGHIJ', 'the same ten bytes, saved instead of played');
    assert.equal(save.headers['content-disposition'],
      'attachment; filename="A Film (2016) [1080p].mp4"; filename*=UTF-8\'\'A%20Film%20%282016%29%20%5B1080p%5D.mp4',
      'the name the library holds it under, and the same name spelled for a non-ASCII title');
    const gone = await app.inject({ method: 'GET', url: '/vod/999999/file?download=1' });
    assert.equal(gone.statusCode, 404, 'a download of nothing is still a 404');
  } finally { await app.close(); done(); }
});

test('a ranged GET answers exactly the bytes it names, with the range in the headers', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-range-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    const get = (range) => app.inject({ method: 'GET', url: `/vod/${id}/file`, headers: { range } });

    const both = await get('bytes=2-4');
    assert.equal(both.statusCode, 206);
    assert.equal(both.body, 'CDE');
    assert.equal(both.headers['content-range'], 'bytes 2-4/10');
    assert.equal(both.headers['content-length'], '3', 'the length is the range, not the file');

    const open = await get('bytes=7-');
    assert.equal(open.body, 'HIJ', 'open-ended runs to the last byte');
    assert.equal(open.headers['content-range'], 'bytes 7-9/10');

    const suffix = await get('bytes=-2');
    assert.equal(suffix.body, 'IJ', 'a suffix is the tail, which is how a player reads the atom of an MP4');
    assert.equal(suffix.headers['content-range'], 'bytes 8-9/10');

    const none = await get('bytes=50-60');
    assert.equal(none.statusCode, 416);
    assert.equal(none.headers['content-range'], 'bytes */10', '416 says the size, so the client can ask again');
  } finally { await app.close(); done(); }
});

test('only a file inside its own library is served: a sibling folder, a stream address and a lost file are all 404', async () => {
  const { dir, root, db, lib, put, row, done } = fresh('videodyne-vod-refuse-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const films = lib('Films');
    // a real file in a folder whose name merely starts the same way: `/Films2/film.mp4` is not inside `/Films`
    const sibling = put(films, path.join(`${root}2`, 'film.mp4'));
    // a real file outside the library altogether, so the 404 is the rule and not a missing disk
    const outside = put(films, path.join(dir, 'elsewhere', 'film.mp4'));
    // a library an item cannot escape into: the row's own library is a different folder
    const other = put(lib('Other', path.join(dir, 'Other')), path.join(root, 'film.mp4'));
    const remote = row(films, 'yt:dQw4w9WgXcQ');
    const lost = row(films, path.join(root, 'gone.mp4'));

    const status = async (id) => (await app.inject({ method: 'GET', url: `/vod/${id}/file` })).statusCode;
    assert.equal(await status(sibling), 404, 'a name that starts the same is not the same folder');
    assert.equal(await status(outside), 404, 'outside the shelf');
    assert.equal(await status(other), 404, 'the item is filed under a library that does not hold it');
    assert.equal(await status(remote), 404, 'a yt: address is not a file');
    assert.equal(await status(lost), 404, 'a file deleted since the scan');
    assert.equal(await status(987654), 404, 'an item that does not exist');
    assert.equal(await status('abc'), 404, 'an id that is not an id');
  } finally { await app.close(); done(); }
});

test('/vod/ is behind the password: a film is not public because its name is', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-auth-');
  const app = Fastify();
  // the server initialises auth before any route (src/server.js:63), and the hook only binds the routes
  // registered after it - so the order here is the order there
  const { getToken } = initAuth(app, db);
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/file` })).statusCode, 200, 'no password, no lock');

    const set = await app.inject({ method: 'POST', url: '/api/auth/password', payload: { password: 'hunter22' } });
    assert.equal(set.statusCode, 200);
    const key = getToken();
    assert.ok(key, 'a password mints the key a player logs in with');

    const anon = await app.inject({ method: 'GET', url: `/vod/${id}/file` });
    assert.equal(anon.statusCode, 401, 'the bytes are behind the lock the moment one exists');
    assert.match(anon.headers['www-authenticate'] || '', /Bearer/);

    const keyed = await app.inject({ method: 'GET', url: `/vod/${id}/file?key=${encodeURIComponent(key)}` });
    assert.equal(keyed.statusCode, 200, 'an IPTV player that logs in with ?key= can fetch the file');
    assert.equal(keyed.body, 'ABCDEFGHIJ');
  } finally { await app.close(); done(); }
});


// ---------------------------------------------------------------- the pipe (B in the ladder)

/** what ffprobe reports for a file whose streams a browser plays and whose container it does not */
const INFO = (over = {}) => ({
  duration: 600, size: 10, hasAudio: true, hasVideo: true, vcodec: 'h264', acodec: 'aac',
  audio: [{ lang: 'eng', title: '', default: true, forced: false, codec: 'aac' }], subs: [], ...over,
});

/** a child as the pipe uses one: a stdout to send, a kill that counts, and an `exit` a case can cause */
function fakeChild(body = 'PIPE') {
  const c = new EventEmitter();
  c.stdout = Readable.from([Buffer.from(body)]);
  c.kills = 0;
  c.kill = () => { c.kills += 1; };
  return c;
}

/** a `spawn` that records its argv and hands back the children in order */
function recorder(...children) {
  const calls = [];
  const sp = (cmd, args) => { calls.push({ cmd, args }); return children[Math.min(calls.length, children.length) - 1]; };
  sp.calls = calls;
  return sp;
}

test('a resume position is inside the file, or it is the start', () => {
  assert.equal(clampPos(0, 100), 0);
  assert.equal(clampPos(-5, 100), 0, 'a negative position is the beginning');
  assert.equal(clampPos('banana', 100), 0, 'junk is the beginning, not an error');
  assert.equal(clampPos(30, 100), 30);
  assert.equal(clampPos(500, 100), 100, 'past the end is the end');
  assert.equal(clampPos(30, 0), 30, 'a file of unknown length is not guessed at');
});

test('the ladder decides the pipe: a copy for a container it cannot take, an encode for streams it cannot', () => {
  const copy = pipeArgs({ real: '/films/a.mkv', pos: 12.5, mode: 'remux', info: INFO(), audio: 1 });
  assert.ok(copy.indexOf('-ss') < copy.indexOf('-i'), 'a seek comes before the input (D5)');
  assert.equal(copy[copy.indexOf('-ss') + 1], '12.500');
  assert.deepEqual(copy.slice(copy.indexOf('-map'), copy.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:1'], "select's audio track");
  assert.ok(copy.includes('copy') && copy[copy.indexOf('copy') - 1] === '-c', 'the streams are copied, not re-encoded');
  assert.ok(!copy.includes('-vf'), 'a copy has no filters');
  assert.deepEqual(copy.slice(-5), ['-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], 'a fragmented MP4 a player can follow');

  const enc = pipeArgs({ real: '/films/a.mkv', pos: 0, mode: 'transcode', info: INFO() });
  assert.ok(!enc.includes('-ss'), 'no position means no seek');
  assert.ok(enc.includes('libx264'), 'the CPU encoder the hardware check settled on');
  assert.match(enc[enc.indexOf('-vf') + 1], /^scale=-2:\d+,format=yuv420p/, 'the ladder height, pixels a player takes');

  const silent = pipeArgs({ real: '/films/a.mkv', mode: 'remux', info: INFO({ hasAudio: false }) });
  assert.ok(!silent.some((a) => a.startsWith('0:a')), 'a file with no audio maps no audio');

  const burn = pipeArgs({ real: '/films/a.mkv', mode: 'transcode', info: INFO(), subs: '/cfg/subs/x.ass' });
  assert.match(burn[burn.indexOf('-vf') + 1], /^subtitles=filename=.*x\.ass/, 'a pipe has no subtitle menu, so they are burned in');
});

test('a pipe session is counted, capped and killed: the third viewer is refused with the reason', async () => {
  const { root, db, done } = fresh('videodyne-vod-cap-');
  stopVod();
  const item = { real: path.join(root, 'film.mkv'), size: 10, mtime: 1, container: 'mkv' };
  try {
    setSettings(db, { vodSessions: 2 });
    const kids = [fakeChild(), fakeChild(), fakeChild()];
    const sp = recorder(...kids);
    const play = () => start({ db, item, spawn: sp, probe: async () => INFO() });

    const a = await play();
    const b = await play();
    assert.ok(a.id && b.id && a.id !== b.id, 'each viewer gets its own session, even of one file');
    assert.equal(a.mode, 'remux', 'an h264/aac MKV is rewrapped, not re-encoded');
    assert.equal(vodSessions(db).sessions.length, 2, 'both are counted');
    assert.equal(vodSessions(db).cap, 2, 'against the cap the setting gives');

    const third = await play();
    assert.match(third.refused, /at most 2 on-demand streams/, 'the refusal names the cap');
    assert.equal(sp.calls.length, 2, 'a refused play never reaches ffmpeg');

    kids[0].emit('exit');
    assert.equal(kids[0].kills, 1, 'an encoder that finished leaves its own slot free');
    assert.equal(vodSessions(db).sessions.length, 1);
    kids[1].emit('exit');
    kids[1].emit('exit');
    assert.equal(kids[1].kills, 1, 'and is killed once, not once per event');

    await play();
    assert.equal(vodSessions(db).sessions.length, 1, 'the freed slot is usable again');
    stopVod();
    assert.equal(kids[2].kills, 1, 'stopVod() takes every pipe with it, which is what stopAll() calls');
    assert.deepEqual(vodSessions(db).sessions, []);
  } finally { stopVod(); done(); }
});

test('a file is probed once, and a file replaced under its name is probed again', async () => {
  let calls = 0;
  const pr = async () => { calls += 1; return INFO(); };
  const item = { real: path.join(tempDir(), 'videodyne-probe-once.mkv'), size: 10, mtime: 1000 };
  await probeItem(item, pr);
  await probeItem(item, pr);
  assert.equal(calls, 1, 'the same path|mtime|size is measured once');
  await probeItem({ ...item, mtime: 2000 }, pr);
  assert.equal(calls, 2, 'a new modification time is a new file');
});

// ---------------------------------------------------------------- tracks and subtitles (S4)

/** what ffprobe reports for a file with two audio streams and one text plus one bitmap subtitle */
const TRACKED = (over = {}) => INFO({
  audio: [
    { lang: 'eng', title: '', default: true, forced: false, codec: 'aac' },
    { lang: 'jpn', title: 'Japanese', default: false, forced: false, codec: 'aac' },
  ],
  subs: [
    { lang: 'eng', title: 'English', codec: 'subrip', forced: false, default: true },
    { lang: 'eng', title: 'PGS', codec: 'hdmv_pgs_subtitle', forced: false, default: false },
  ],
  ...over,
});

/** a child that hands its stdout back and then exits, for the embedded-subtitle extraction */
function vttChild(body) {
  const c = new EventEmitter();
  c.stdout = Readable.from([Buffer.from(body)]);
  c.stderr = Readable.from([]);
  c.kill = () => {};
  setTimeout(() => c.emit('exit', 0), 10);
  return c;
}

test('a subtitle file converts to WebVTT and a pipe offset shifts its cues', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\n';
  const vtt = srtToVtt(srt);
  assert.match(vtt, /^WEBVTT\n\n/, 'the header a browser track requires');
  assert.match(vtt, /00:00:01\.000 --> 00:00:02\.500/, 'SubRip commas become WebVTT dots');
  assert.equal(srtToVtt(vtt), vtt, 'a file that is already WebVTT is passed through');
  assert.match(shiftVtt(vtt, 0.5), /00:00:00\.500 --> 00:00:02\.000/, 'a pipe starting at 0.5 moves the cue back');
  assert.equal(shiftVtt(vtt, 0), vtt, 'no offset is the same text');
  assert.match(shiftVtt(vtt, 10), /00:00:00\.000 --> 00:00:00\.000/, 'a cue before the offset clamps at zero');
});

test('a file lists its audio and subtitle tracks, sidecars first and embedded text streams after', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-tracks-');
  const app = Fastify();
  registerVod(app, db, { probe: async () => TRACKED() });
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    fs.writeFileSync(path.join(root, 'film.en.srt'), '1\n00:00:01,000 --> 00:00:02,500\nHello\n');
    fs.writeFileSync(path.join(root, 'film.vtt'), 'WEBVTT\n\n00:00:03.000 --> 00:00:04.000\nHi\n');
    setSettings(db, { subtitleMode: 'always' }); // so a spoken film still offers its preferred subtitle
    assert.deepEqual(sidecarsFor(path.join(root, 'film.mkv')).map((s) => [s.name, s.lang]), [['film.en.srt', 'eng'], ['film.vtt', '']]);

    const r = await app.inject({ method: 'GET', url: `/vod/${id}/tracks` });
    assert.equal(r.statusCode, 200);
    const t = r.json();
    assert.deepEqual(t.audio.map((a) => [a.index, a.lang, a.codec]), [[0, 'eng', 'aac'], [1, 'jpn', 'aac']]);
    assert.deepEqual(t.subs.map((s) => [s.source, s.index, s.title]),
      [['sidecar', 0, 'film.en.srt'], ['sidecar', 1, 'film.vtt'], ['embedded', 0, 'English']],
      'sidecar files first, the bitmap subtitle stream left out');
    assert.equal(t.subs[0].url, `/vod/${id}/subtitles/sidecar/0.vtt`);
    assert.equal(t.subs[2].url, `/vod/${id}/subtitles/embedded/0.vtt`);
    assert.deepEqual(t.defaults, { audio: 0, sub: 0 }, 'the preferred audio and the matching sidecar');
    assert.equal((await app.inject({ method: 'GET', url: '/vod/987654/tracks' })).statusCode, 404);
  } finally { await app.close(); done(); }
});

test('soft subtitles are never burned in, and a film still opens on the track it names', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-soft-');
  stopVod();
  const app = Fastify();
  registerVod(app, db, { probe: async () => TRACKED() });
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    fs.writeFileSync(path.join(root, 'film.en.srt'), '1\n00:00:01,000 --> 00:00:02,500\nHello\n');
    setSettings(db, { subtitleMode: 'soft' });
    assert.equal(choose(TRACKED(), { language: 'eng', subtitleMode: 'soft' }).sub, null,
      'soft names no track for the encoder');
    assert.notEqual(choose(TRACKED(), { language: 'eng', subtitleMode: 'always' }).sub, null,
      'always still burns one, so the two modes stay apart');
    const r = await app.inject({ method: 'GET', url: `/vod/${id}/tracks` });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().defaults.sub, 0, 'the film opens on its preferred subtitle instead of on Off');
  } finally { await app.close(); done(); }
});

test("a soft setting leaves the picture clean even when the client asks for nothing", async () => {
  const { root, db, done } = fresh('videodyne-vod-soft-pipe-');
  stopVod();
  const item = { real: path.join(root, 'film.mkv'), size: 10, mtime: 1, container: 'mkv' };
  try {
    setSettings(db, { subtitleMode: 'soft' });
    const sp = recorder(fakeChild());
    await start({ db, item, spawn: sp, probe: async () => TRACKED({ vcodec: 'hevc' }) });
    const args = sp.calls[0].args;
    assert.ok(args.includes('-vf'), 'the file still needs an encode');
    assert.equal(/subtitles=/.test(args[args.indexOf('-vf') + 1] || ''), false,
      'soft never burns text into the picture');
    stopVod();
  } finally { stopVod(); done(); }
});

test('a sidecar subtitle is served as WebVTT, and a bad or missing one is 404', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-subs-');
  const app = Fastify();
  registerVod(app, db, { probe: async () => TRACKED() });
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    fs.writeFileSync(path.join(root, 'film.en.srt'), '1\n00:00:01,000 --> 00:00:02,500\nHello\n');
    const r = await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/sidecar/0.vtt` });
    assert.equal(r.statusCode, 200);
    assert.match(r.headers['content-type'], /^text\/vtt/);
    assert.match(r.body, /^WEBVTT/);
    assert.match(r.body, /00:00:01\.000 --> 00:00:02\.500/);
    const shifted = await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/sidecar/0.vtt?pos=0.5` });
    assert.match(shifted.body, /00:00:00\.500 --> 00:00:02\.000/, 'a pipe resume point shifts the cue');
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/sidecar/9.vtt` })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/sidecar/soon.vtt` })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/elsewhere/0.vtt` })).statusCode, 404);
  } finally { await app.close(); done(); }
});

test('an embedded subtitle stream is extracted to WebVTT through ffmpeg, and a bitmap stream is refused', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-embed-');
  const app = Fastify();
  const sp = recorder(vttChild('WEBVTT\n\n00:00:05.000 --> 00:00:06.000\nEmbedded\n'));
  registerVod(app, db, { probe: async () => TRACKED(), spawn: sp });
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    const r = await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/embedded/0.vtt` });
    assert.equal(r.statusCode, 200);
    assert.match(r.headers['content-type'], /^text\/vtt/);
    assert.match(r.body, /Embedded/);
    const args = sp.calls[0].args;
    assert.deepEqual(args.slice(args.indexOf('-map'), args.indexOf('-map') + 2), ['-map', '0:s:0'], 'the subtitle stream the client asked for');
    assert.deepEqual(args.slice(-3), ['-f', 'webvtt', 'pipe:1'], 'WebVTT out of the pipe');
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/subtitles/embedded/1.vtt` })).statusCode, 404,
      'a bitmap subtitle is not a text track a browser can draw');
  } finally { await app.close(); done(); }
});

test('a pipe takes the chosen audio track and does not burn subtitles when the client draws the track itself', async () => {
  const { root, db, done } = fresh('videodyne-vod-pipe-audio-');
  stopVod();
  const item = { real: path.join(root, 'film.mkv'), size: 10, mtime: 1, container: 'mkv' };
  try {
    const sp1 = recorder(fakeChild());
    const a = await start({ db, item, spawn: sp1, probe: async () => TRACKED(), audio: 1, subs: 'off' });
    assert.ok(a.id, 'the pipe started');
    const args = sp1.calls[0].args;
    assert.deepEqual(args.slice(args.indexOf('-map'), args.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:1'], 'the audio track the menu chose');
    stopVod();

    // a transcode with a subtitle stream present still burns none when the client says `subs=off`
    setSettings(db, { subtitleMode: 'always' });
    const sp2 = recorder(fakeChild());
    await start({ db, item, spawn: sp2, probe: async () => TRACKED({ vcodec: 'hevc' }), audio: 0, subs: 'off' });
    const t = sp2.calls[0].args;
    assert.deepEqual(t.slice(t.indexOf('-map'), t.indexOf('-map') + 4), ['-map', '0:v:0', '-map', '0:a:0']);
    assert.equal(/subtitles=/.test(t[t.indexOf('-vf') + 1] || ''), false, 'the client draws the subtitle, so nothing is burned');
    stopVod();

    // an audio index past the file falls back to the language choice rather than mapping a stream that is not there
    const sp3 = recorder(fakeChild());
    await start({ db, item, spawn: sp3, probe: async () => TRACKED(), audio: 9 });
    const fallback = sp3.calls[0].args;
    assert.ok(fallback.includes('-map') && !fallback.some((x) => x.startsWith('0:a:9')), 'an unusable index is not mapped');
    stopVod();
  } finally { stopVod(); done(); }
});

test('the pipe route serves the bytes, refuses a direct file, and says why when the cap is full', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-stream-');
  stopVod();
  const child = fakeChild('PIPE');
  const sp = recorder(child);
  const app = Fastify();
  registerVod(app, db, { probe: async () => INFO(), spawn: sp });
  try {
    const films = lib('Films');
    const mkv = put(films, path.join(root, 'film.mkv'));
    setSettings(db, { vodSessions: 1 });

    const play = await app.inject({ method: 'GET', url: `/vod/${mkv}/stream?pos=30` });
    assert.equal(play.statusCode, 200);
    assert.equal(play.body, 'PIPE', 'the encoder’s bytes, straight through');
    assert.match(play.headers['content-type'], /^video\/mp4/, 'a fragmented MP4, whatever the file was');
    assert.equal(play.headers['cache-control'], 'no-store', 'a per-viewer encode is never cached');
    const args = sp.calls[0].args;
    assert.ok(args.indexOf('-ss') < args.indexOf('-i'), 'the resume position the client sent reached ffmpeg');
    assert.equal(args[args.indexOf('-ss') + 1], '30.000');

    stopVod(); // the response lifecycle may already have freed it, and the cap case needs a known count
    const held = await start({ db, item: { real: path.join(root, 'film.mkv'), size: 10, mtime: 1, container: 'mkv' }, spawn: recorder(fakeChild()), probe: async () => INFO() });
    assert.ok(held.id, 'a play is running');
    const full = await app.inject({ method: 'GET', url: `/vod/${mkv}/stream` });
    assert.equal(full.statusCode, 503);
    assert.match(JSON.parse(full.body).error, /at most 1 on-demand stream/, 'the refusal names the cap');
    stopVod();

    const mp4 = put(films, path.join(root, 'film.mp4'));
    const direct = await app.inject({ method: 'GET', url: `/vod/${mp4}/stream` });
    assert.equal(direct.statusCode, 409, 'a file a browser plays is not worth an encoder');
    assert.equal(JSON.parse(direct.body).file, `/vod/${mp4}/file`, 'and the cheaper route is named');

    assert.equal((await app.inject({ method: 'GET', url: '/vod/987654/stream' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/vod/abc/stream' })).statusCode, 404);
  } finally { stopVod(); await app.close(); done(); }
});
