import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { channelSources, createCustomChannel, customChannelFor, finishCustomChannel, inferChannels, setCustomChannelSources, syncLiveChannels } from '../src/channels.js';
import { ensurePickLibrary, parsePick, previewSource, syncIptvLibrary } from '../src/iptv.js';

// A custom channel is the channel-group mechanism with a front door, so these cases are about the one
// thing that can go wrong with it: the channel the owner named has to survive a re-plan, because
// `inferChannels` rebuilds every channel from the libraries on each scan and zeroes any key it did not
// produce. Nothing here needs the network: a playlist is a file, and the one fetch is injected.
const LIST = `#EXTM3U
#EXTINF:-1 tvg-id="Fox.us@WTVT" tvg-logo="https://img.example/fox.png" group-title="General",Fox (United States) WTVT (1080p)
https://a.example/fox.m3u8
#EXTINF:-1 tvg-id="PBS.us@WEDQ" group-title="Education",PBS WEDQ (1080p)
https://c.example/wedq.m3u8
#EXTINF:-1 group-title="News",WFTS-TV 32.1 (1080p)
https://b.example/wfts.m3u8
`;

function setup() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-custom-')));
  setSettings(db, { minChannelMinutes: 1 });
  const lib = (name, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `/media/${name}`, type).lastInsertRowid);
  const item = (libraryId, kind, title, runtime = 1800) => Number(db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,?,?,?,?,1)')
    .run(libraryId, kind, `/media/${libraryId}/${title}.mkv`, title, runtime).lastInsertRowid);
  return { db, lib, item };
}

test('two folders become one channel, and a re-plan keeps it, its number and its name', () => {
  const { db, lib, item } = setup();
  const a = lib('Films A', 'movies');
  item(a, 'movie', 'The Brain Eaters');
  const b = lib('Films B', 'movies');
  item(b, 'movie', 'Carnival of Souls');
  const { channel } = createCustomChannel(db, { name: 'Late Night', kind: 'movies', libraryIds: [a, b] });
  assert.ok(channel, 'the planner builds the channel, nothing inserts one');
  assert.equal(channel.name, 'Late Night');
  assert.equal(channel.kind, 'movie');
  assert.equal(channel.item_count, 2);
  assert.deepEqual(db.prepare('SELECT id FROM libraries WHERE channel_group=? ORDER BY id').all('Late Night').map((r) => r.id), [a, b]);
  assert.equal(db.prepare('SELECT group_mode FROM libraries WHERE id=?').get(a).group_mode, 'single');

  db.prepare('UPDATE channels SET name_override=? WHERE id=?').run('Night Shift', channel.id);
  inferChannels(db); // what every scan does
  const again = db.prepare('SELECT * FROM channels WHERE id=?').get(channel.id);
  assert.equal(again.name_override, 'Night Shift', 'a rename survives the re-plan');
  assert.equal(again.number, channel.number, 'and so does the number');
  assert.equal(again.item_count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM channels WHERE key=?').get('group:late-night').n, 1, 'one channel, not two');
});

test('a folder added later joins the channel, and one taken away leaves it', () => {
  const { db, lib, item } = setup();
  const a = lib('Shows', 'tv');
  item(a, 'episode', 'Ep 1');
  const { channel, newLibraryIds } = createCustomChannel(db, { name: 'Mixed', kind: 'tv', libraryIds: [a], folders: ['/media/More Shows'] });
  assert.equal(newLibraryIds.length, 1, 'a folder that was no library becomes one');
  assert.equal(db.prepare('SELECT channel_group FROM libraries WHERE id=?').get(newLibraryIds[0]).channel_group, 'Mixed');
  const b = lib('Other Shows', 'tv');
  item(b, 'episode', 'Ep 2');
  const same = setCustomChannelSources(db, channel.id, { libraryIds: [a, b] });
  assert.equal(same.id, channel.id, 'the channel id survives its sources changing');
  assert.equal(same.item_count, 2);
  assert.equal(db.prepare('SELECT channel_group FROM libraries WHERE id=?').get(newLibraryIds[0]).channel_group, null, 'the dropped source leaves the group');
  assert.equal(db.prepare('SELECT group_mode FROM libraries WHERE id=?').get(newLibraryIds[0]).group_mode, 'inferred', 'and goes back to the default mode');
});

test('a custom channel starts without advert breaks, and the form can ask for them', () => {
  const { db, lib, item } = setup();
  const a = lib('Films A', 'movies'); item(a, 'movie', 'A Film');
  const quiet = createCustomChannel(db, { name: 'Quiet', kind: 'movies', libraryIds: [a] }).channel;
  assert.equal(quiet.ads, 0, 'a channel the owner made breaks for adverts by default');
  const b = lib('Films B', 'movies'); item(b, 'movie', 'B Film');
  const loud = createCustomChannel(db, { name: 'Loud', kind: 'movies', libraryIds: [b], ads: true }).channel;
  assert.equal(loud.ads, 1, 'asking for advert breaks on the form did not switch them on');
});

test('the three set chip names are reserved', () => {
  const { db, lib, item } = setup();
  const a = lib('Films', 'movies'); item(a, 'movie', 'A Film');
  assert.throws(() => createCustomChannel(db, { name: 'Custom', kind: 'movies', libraryIds: [a] }), (e) => e.statusCode === 409);
  assert.throws(() => createCustomChannel(db, { name: 'included', kind: 'movies', libraryIds: [a] }), (e) => e.statusCode === 409);
  assert.throws(() => createCustomChannel(db, { name: 'Antenna', kind: 'movies', libraryIds: [a] }), (e) => e.statusCode === 409 && /guide chip/.test(e.message));
});

test('a channel built from a folder that had to be scanned still starts without advert breaks', () => {
  const { db } = setup();
  const { channel, newLibraryIds, ads } = createCustomChannel(db, { name: 'Fresh', kind: 'movies', folders: ['/media/Fresh'] });
  assert.equal(channel, null, 'a folder that has not been read holds nothing to air');
  assert.equal(ads, false, 'the request is what says whether the breaks are wanted');
  // what the scan does next: the folder becomes a library with items, and the channel appears
  db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,'movie','/media/Fresh/a.mkv','A Film',5400,1)").run(newLibraryIds[0]);
  inferChannels(db);
  const done = finishCustomChannel(db, 'Fresh', ads);
  assert.equal(done.ads, 0, 'the advert switch did not survive the scan that built the channel');
});

test('a folder with no media yet is added, but there is no channel to air', () => {
  const { db } = setup();
  const { channel, newLibraryIds } = createCustomChannel(db, { name: 'Empty', kind: 'movies', folders: ['/media/Nothing Here'] });
  assert.equal(newLibraryIds.length, 1, 'the folder is still added');
  assert.equal(channel, null, 'inferChannels builds from items, and there are none');
  assert.equal(customChannelFor(db, 'Empty'), null);
  assert.equal(db.prepare('SELECT channel_group FROM libraries WHERE id=?').get(newLibraryIds[0]).channel_group, 'Empty', 'so the next scan builds the channel when a file appears');
});

test('removing the last source empties the channel instead of deleting it', () => {
  const { db, lib, item } = setup();
  const a = lib('Shows', 'tv');
  item(a, 'episode', 'Ep 1');
  const { channel } = createCustomChannel(db, { name: 'Solo', kind: 'tv', libraryIds: [a] });
  const emptied = setCustomChannelSources(db, channel.id, { libraryIds: [] });
  assert.equal(emptied.id, channel.id);
  assert.equal(emptied.item_count, 0, 'the row stays, so the name, number and logo come back with a folder');
  assert.equal(emptied.name, 'Solo');
});

test('a name or a folder another channel owns is refused, not taken', () => {
  const { db, lib, item } = setup();
  const a = lib('Shows', 'tv');
  item(a, 'episode', 'Ep 1');
  createCustomChannel(db, { name: 'One', kind: 'tv', libraryIds: [a] });
  assert.throws(() => createCustomChannel(db, { name: 'One', kind: 'tv', libraryIds: [lib('B', 'tv')] }), (e) => e.statusCode === 409);
  assert.throws(() => createCustomChannel(db, { name: 'Two', kind: 'tv', libraryIds: [a] }), (e) => e.statusCode === 409 && /channel group/.test(e.message));
  assert.throws(() => createCustomChannel(db, { name: '', kind: 'tv' }), (e) => e.statusCode === 400);
  assert.throws(() => createCustomChannel(db, { name: 'Three', kind: 'music' }), (e) => e.statusCode === 400);
  assert.throws(() => createCustomChannel(db, { name: 'Four', kind: 'tv' }), (e) => e.statusCode === 400, 'a channel needs a source');
});

test('the sources of a channel are the folders behind it', () => {
  const { db, lib, item } = setup();
  const a = lib('Films', 'movies');
  item(a, 'movie', 'A Film');
  const { channel } = createCustomChannel(db, { name: 'Grindhouse', kind: 'movies', libraryIds: [a] });
  const s = channelSources(db, channel.id);
  assert.equal(s.custom, true);
  assert.equal(s.group, 'Grindhouse');
  assert.deepEqual(s.libraries.map((l) => l.id), [a]);
  assert.deepEqual(s.live, []);
});

test('a preview tells a channel list from a single stream', async () => {
  const list = await previewSource('https://iptv-org.github.io/iptv/cities/ustpa.m3u', { doFetch: async () => ({ ok: true, text: async () => LIST }) });
  assert.equal(list.kind, 'list');
  assert.equal(list.total, 3);
  assert.deepEqual(list.entries.map((e) => e.name), ['Fox (United States) WTVT (1080p)', 'PBS WEDQ (1080p)', 'WFTS-TV 32.1 (1080p)']);
  assert.equal(list.entries[0].logo, 'https://img.example/fox.png');
  // a media playlist is its own channel: there are no entries to pick from
  const media = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1280000\nhttps://a.example/1.m3u8\n';
  const stream = await previewSource('https://a.example/master.m3u8', { doFetch: async () => ({ ok: true, text: async () => media }) });
  assert.equal(stream.kind, 'stream');
  assert.deepEqual(stream.entries.map((e) => e.url), ['https://a.example/master.m3u8']);
  // a YouTube or Twitch page is never fetched: it is one stream, resolved at tune-in
  const yt = await previewSource('https://www.youtube.com/@NASA/live', { doFetch: () => { throw new Error('should not fetch'); } });
  assert.equal(yt.kind, 'stream');
  await assert.rejects(() => previewSource('not a url'), /http/);
});

test('a playlist library keeps the picked entries and one pick is one channel', async () => {
  const { db } = setup();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-m3u-'));
  const file = path.join(dir, 'city.m3u');
  fs.writeFileSync(file, LIST);
  const id = Number(db.prepare("INSERT INTO libraries(name,path,type,live_pick) VALUES('City',?,'iptv',?)")
    .run(file, JSON.stringify(['https://a.example/fox.m3u8'])).lastInsertRowid);
  await syncIptvLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), {});
  assert.deepEqual(db.prepare('SELECT url FROM live_streams WHERE library_id=? ORDER BY id').all(id).map((r) => r.url), ['https://a.example/fox.m3u8']);
  syncLiveChannels(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM channels WHERE key LIKE 'live:%'").get().n, 1, 'a pick of one is one channel, not the whole city list');
});

test('two custom channels from one playlist share its library and each keeps its own entry', () => {
  const { db } = setup();
  const url = 'https://iptv-org.github.io/iptv/cities/ustpa.m3u';
  const first = ensurePickLibrary(db, url, ['https://a.example/fox.m3u8'], 'Fox Tampa');
  const second = ensurePickLibrary(db, url, ['https://b.example/wfts.m3u8'], 'WFTS Tampa');
  assert.equal(second.id, first.id, 'one library per address, because libraries.path is unique');
  assert.deepEqual(parsePick(second.live_pick), ['https://a.example/fox.m3u8', 'https://b.example/wfts.m3u8']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries WHERE path=?').get(url).n, 1);
  assert.throws(() => ensurePickLibrary(db, url, [], 'Nothing'), /pick at least one/);
});
