import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseM3u, classifyPlaylist, isYoutube, isTwitch, isUrl, checkStreams, resolveTwitch, syncIptvLibrary } from '../src/iptv.js';
import { openDb } from '../src/db.js';
import { syncLiveChannels } from '../src/channels.js';

const LIST = `#EXTM3U x-tvg-url="http://epg.example/guide.xml"
#EXTINF:-1 tvg-id="BBC1.uk" tvg-logo="http://l/bbc.png" group-title="News, UK",BBC News (UK)
#EXTVLCOPT:http-user-agent=Foo
http://a.example/bbc.m3u8
#EXTINF:-1 group-title="Music",Some, Radio
https://b.example/radio.m3u8

#EXTINF:-1,No Url Entry
# a comment
#EXTINF:-1 tvg-name="Named",
rtmp://c.example/live
`;

test('parseM3u reads names, groups, logos and ids', () => {
  const r = parseM3u(LIST);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { name: 'BBC News (UK)', group: 'News, UK', logo: 'http://l/bbc.png', tvgId: 'BBC1.uk', url: 'http://a.example/bbc.m3u8' });
  assert.equal(r[1].name, 'Some, Radio');               // commas in the display name survive
  assert.equal(r[2].name, 'Named');                     // falls back to tvg-name
  assert.equal(r[2].url, 'rtmp://c.example/live');
});

test('an entry without a URL is dropped, not glued to the next one', () => {
  const r = parseM3u('#EXTINF:-1,Orphan\n#EXTINF:-1,Real\nhttp://x/y.m3u8\n');
  assert.deepEqual(r.map((e) => e.name), ['Real']);
});

test('classifyPlaylist tells a channel list from a single HLS stream', () => {
  assert.equal(classifyPlaylist(LIST), 'list');
  assert.equal(classifyPlaylist('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8\n'), 'stream');
  assert.equal(classifyPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg.ts\n'), 'stream');
});

test('url helpers', () => {
  assert.ok(isUrl('https://x/y') && !isUrl('/mnt/x.m3u'));
  assert.ok(isYoutube('https://www.youtube.com/watch?v=abc') && isYoutube('https://youtu.be/abc') && !isYoutube('https://example.com/youtube.com/'));
  assert.ok(isTwitch('https://www.twitch.tv/primevision') && isTwitch('https://twitch.tv/primevision') && !isTwitch('https://example.com/twitch.tv/primevision'));
});

test('a Twitch page is one live stream, and yt-dlp resolves it at tune-in', async () => {
  const calls = [];
  const live = async (cmd, args) => { calls.push(args); return { code: 0, out: 'https://video.example/live.m3u8\n', err: '' }; };
  assert.deepEqual(await resolveTwitch('https://www.twitch.tv/primevision', { exec: live }), ['https://video.example/live.m3u8']);
  assert.match(calls[0].at(-1), /twitch\.tv\/primevision$/, 'the channel page is what yt-dlp is asked about');

  const off = async () => ({ code: 1, out: '', err: 'The channel is offline' });
  assert.equal(await resolveTwitch('https://www.twitch.tv/primevision', { exec: off }), null, 'an offline channel is a dead stream, not a crash');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-twitch-'));
  const db = openDb(dir);
  try {
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Twitch','https://www.twitch.tv/primevision','iptv')").run().lastInsertRowid);
    const lib = { id, name: 'Twitch', path: 'https://www.twitch.tv/primevision', type: 'iptv' };
    await syncIptvLibrary(db, lib, {});
    assert.deepEqual(db.prepare('SELECT name,url,grp,src_kind FROM live_streams WHERE library_id=?').all(id).map((r) => ({ ...r })),
      [{ name: 'Twitch', url: lib.path, grp: 'Twitch', src_kind: 'twitch' }], 'a Twitch page became a playlist entry instead of one stream');
  } finally { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a dead Twitch event keeps its channel, while a dead 24/7 stream loses its programme', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-twitch-channel-'));
  const db = openDb(dir);
  try {
    const lib = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Twitch','https://www.twitch.tv/primevision','iptv')").run().lastInsertRowid);
    const ins = db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind,alive) VALUES(?,?,?,?,?,?)");
    ins.run(lib, 'Twitch event', 'https://www.twitch.tv/primevision', 'Twitch', 'twitch', 0);
    ins.run(lib, 'HLS channel', 'https://example.test/live.m3u8', '', 'hls', 0);
    syncLiveChannels(db);
    const rows = db.prepare("SELECT auto_name,item_count FROM channels WHERE kind='live' ORDER BY auto_name").all().map((r) => ({ ...r }));
    assert.deepEqual(rows, [
      { auto_name: 'HLS channel', item_count: 0 },
      { auto_name: 'Twitch event', item_count: 1 },
    ], 'a Twitch event disappeared between games, or a dead 24/7 stream stayed on');
  } finally { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the live-stream check binds the library id instead of splicing it', async () => {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-iptv-')));
  const seen = [];
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => { seen.push(sql); return prepare(sql); };
  assert.equal(await checkStreams(db, 7), 0); // an empty library, so no stream is probed and no ffprobe runs
  const sel = seen.find((sql) => sql.includes('FROM live_streams'));
  assert.match(sel, /AND library_id=\?$/);
  assert.doesNotMatch(sel, /library_id=\d/); // a digit here is the id written into the statement
});
