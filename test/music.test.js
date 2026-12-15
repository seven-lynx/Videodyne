import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels, musicGenres } from '../src/channels.js';
import { MUSIC_CHANNELS, musicChannel, musicCatalog, addMusicChannel, channelUrl, addMusicLibrary, musicOwned } from '../src/music.js';

// The offer is a table of curators, and the two things it must not drift on are: a row's genre reaches a
// channel with that row's brand (`src/channels.js`), and a row is an address the owner adds rather than a
// pack the app pins. A row's address is a curator's channel page or a playlist, and a family may carry a
// second row - which names the family it airs on and the label it is offered under, so the two are one
// channel and two rows rather than one row overwritten. Nothing here reaches the network - what a fixture
// can prove is the wiring, and `tools/music.mjs --check` is what proves the source still lists anything.

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-music-'));
  const db = openDb(dir);
  setSettings(db, { minChannelMinutes: 1 });
  return { db, done: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('every row is an address, a brand, a curator and a genre nothing else claims', () => {
  const ids = new Set(), urls = new Set(), genres = new Set();
  for (const c of MUSIC_CHANNELS) {
    assert.match(c.id, /^[a-z][a-z0-9-]*$/, `${c.id} is not a slug`);
    assert.equal(ids.has(c.id), false, `${c.id} is offered twice`);
    ids.add(c.id);
    assert.equal(urls.has(c.url), false, `${c.url} is offered twice - one URL is one library`);
    urls.add(c.url);
    assert.match(c.url, /^https:\/\/www\.youtube\.com\/(?:@[\w.-]+|playlist\?list=[\w-]{2,64})$/, `${c.id} points at ${c.url}, not a channel page or a playlist`);
    assert.equal(channelUrl(c.url), c.url, `${c.id} is offered as ${c.url}, which is not the address a paste canonicalizes to`);
    assert.match(c.verified, /^\d{4}-\d{2}-\d{2}$/, `${c.id} has no date its curator last answered`);
    assert.equal(!!c.curator.trim(), true, `${c.id} does not name whose channel it is`);
    assert.equal(!!c.note.trim(), true, `${c.id} does not say what it airs`);
    assert.equal(c.genres.length > 0, true, `${c.id} carries no genre, so its videos would fall to the catch-all`);
    for (const g of c.genres) {
      assert.equal(genres.has(g), false, `${g} is claimed by two channels, and a genre reaches one brand`);
      genres.add(g);
    }
  }
});

test('a row genre reaches a channel of that row brand, in the music band', () => {
  const { db, done } = fresh();
  try {
    const lib = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Videos','/video','music')").run().lastInsertRowid);
    const ins = db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed,genres) VALUES(?,?,?,?,300,1,?)');
    MUSIC_CHANNELS.forEach((c, i) => ins.run(lib, 'musicvideo', `/video/${i}.mp4`, `${c.brand} ${i}`, JSON.stringify([c.genres[0]])));

    inferChannels(db);
    const ch = db.prepare('SELECT COALESCE(name_override, auto_name) AS name, network, number, kind FROM channels WHERE item_count>0').all();
    for (const c of MUSIC_CHANNELS) {
      const hit = ch.find((x) => x.name === c.brand);
      assert.ok(hit, `${c.genres[0]} did not reach ${c.brand} - the roster and the offer disagree`);
      assert.equal(hit.network, c.family || c.id, `${c.brand} is not the network ${c.family || c.id}`);
      assert.equal(hit.kind, 'music');
      assert.equal(hit.number >= 500 && hit.number <= 599, true, `${c.brand} sits outside the 5xx band: ${hit.number}`);
    }
  } finally { done(); }
});

test('a row becomes one library, and the offer says so afterwards', () => {
  const { db, done } = fresh();
  try {
    const c = MUSIC_CHANNELS[0];
    assert.equal(musicCatalog(db).find((r) => r.id === c.id).added, null, 'nothing is added before it is asked for');
    const lib = addMusicChannel(db, c.id);
    assert.equal(lib.type, 'youtube_music');
    assert.equal(lib.path, c.url);
    assert.equal(lib.name, c.brand);
    assert.equal(lib.genres, JSON.stringify(c.genres));
    assert.equal(lib.group_mode, 'inferred', 'a music channel is placed by genre, not made into a group of its own');
    assert.equal(lib.channel_group, null);
    const row = musicCatalog(db).find((r) => r.id === c.id);
    assert.equal(row.added, lib.id);
    assert.equal(row.enabled, true);

    assert.throws(() => addMusicChannel(db, c.id), (e) => e.statusCode === 409, 'a second press added a second library');
    assert.throws(() => addMusicChannel(db, 'no-such-channel'), (e) => e.statusCode === 404);
    assert.equal(musicChannel('no-such-channel'), null);
  } finally { done(); }
});

// A family carries one music-video channel, so a second row on it is offered and added as a row of its own:
// the label is what tells the two apart, and both file onto that one channel rather than a second brand.
test('a second row on a family is its own library on the same channel', () => {
  const { db, done } = fresh();
  try {
    const second = MUSIC_CHANNELS.find((c) => c.family);
    assert.ok(second, 'no row names a family, so a second row on one is unpinned');
    const canon = MUSIC_CHANNELS.find((c) => c.id === second.family);
    assert.ok(canon, `${second.id} names ${second.family}, which is no row of the offer`);
    assert.equal(second.brand, canon.brand, 'a second row on a family names a channel of its own');

    const first = addMusicChannel(db, canon.id);
    const other = addMusicChannel(db, second.id);
    assert.equal(first.name, canon.brand, "the family's own row is not named after the channel");
    assert.equal(other.name, second.name, "the second row was added under the first one's name");
    assert.equal(other.type, 'youtube_music');
    assert.equal(other.path, second.url);
    assert.equal(other.genres, JSON.stringify(second.genres), "the second row added the family's tags, not its own");
    assert.equal(musicCatalog(db).find((r) => r.id === second.id).added, other.id);
    assert.equal(musicCatalog(db).find((r) => r.id === canon.id).added, first.id);
  } finally { done(); }
});

// ---- a channel or playlist the owner pastes -------------------------------------------------------
// The offer is a table this repository vouches for; this is the other door, and the two things it must not
// get wrong are the address (a channel page or a playlist, never one upload) and the genre (one the roster
// names, or its videos fall to the catch-all and the owner is never told).

test('a pasted address is a channel page or a playlist, and nothing else', () => {
  assert.equal(channelUrl('https://www.youtube.com/playlist?list=PLabc-123&si=tracking'), 'https://www.youtube.com/playlist?list=PLabc-123');
  assert.equal(channelUrl('https://youtube.com/@Rhino/'), 'https://www.youtube.com/@Rhino');
  assert.equal(channelUrl('http://m.youtube.com/@Rhino'), 'https://www.youtube.com/@Rhino', 'the mobile host and the scheme are one channel');
  for (const bad of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com/playlist?list=', 'https://www.youtube.com/channel/UCabc',
    'https://www.youtube.com.evil.example/@a', 'ftp://www.youtube.com/@a', 'not a url', '']) {
    assert.equal(channelUrl(bad), null, `${bad || 'nothing'} was taken as a channel`);
  }
});

test('a pasted playlist becomes one library, filed under a genre the roster names', () => {
  const { db, done } = fresh();
  try {
    const lib = addMusicLibrary(db, { url: 'https://www.youtube.com/playlist?list=PLabc123&si=x', genre: 'Pop' });
    assert.equal(lib.type, 'youtube_music');
    assert.equal(lib.path, 'https://www.youtube.com/playlist?list=PLabc123', 'the tracking parameter is not part of the address');
    assert.equal(lib.genres, '["pop"]', 'the tag is folded, and it is the one the roster keys on');
    assert.equal(lib.group_mode, 'inferred', 'a pasted channel is placed by genre, not made into a group of its own');
    assert.equal(lib.name, 'Gloss', 'a playlist with no name is called after the channel it airs on');

    const named = addMusicLibrary(db, { url: 'https://www.youtube.com/@someone', genre: 'metal', name: 'My Metal' });
    assert.equal(named.name, 'My Metal');
    assert.equal(named.path, 'https://www.youtube.com/@someone');
    assert.equal(named.genres, '["metal"]');
  } finally { done(); }
});

test('an address the roster cannot place, or a second copy of one, is refused', () => {
  const { db, done } = fresh();
  try {
    assert.throws(() => addMusicLibrary(db, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', genre: 'pop' }), (e) => e.statusCode === 400);
    assert.throws(() => addMusicLibrary(db, { url: 'https://www.youtube.com/@a', genre: 'polka' }),
      (e) => e.statusCode === 400 && /genre channel/.test(e.message), 'a genre the roster never named filed the videos nowhere');
    addMusicLibrary(db, { url: 'https://www.youtube.com/playlist?list=PLabc123', genre: 'rock' });
    assert.throws(() => addMusicLibrary(db, { url: 'https://www.youtube.com/playlist?list=PLabc123&si=y', genre: 'metal' }),
      (e) => e.statusCode === 409, 'the same playlist was added twice');
    db.prepare("INSERT INTO libraries(name,path,type) VALUES('Mine','https://www.youtube.com/@taken','youtube')").run();
    assert.throws(() => addMusicLibrary(db, { url: 'https://www.youtube.com/@taken', genre: 'rock' }),
      (e) => e.statusCode === 409 && /already a library/.test(e.message), 'an address another library owns was taken over');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM libraries WHERE type='youtube_music'").get().n, 1, 'a refused add left a library behind');
  } finally { done(); }
});

test('a pasted library is listed as yours, and never as one of the offers', () => {
  const { db, done } = fresh();
  try {
    const offered = addMusicChannel(db, MUSIC_CHANNELS[0].id);
    assert.deepEqual(musicOwned(db), [], "an offered row is the offer's, not the owner's");
    const mine = addMusicLibrary(db, { url: 'https://www.youtube.com/@someone', genre: 'jazz', name: 'Late' });
    assert.deepEqual(musicOwned(db).map((r) => [r.added, r.name, r.genres]), [[mine.id, 'Late', ['jazz']]]);
    assert.equal(musicCatalog(db).some((r) => r.added === mine.id), false, 'a pasted library appeared in the offer');
    assert.equal(musicCatalog(db).find((r) => r.id === MUSIC_CHANNELS[0].id).added, offered.id);
  } finally { done(); }
});

test('every genre a pasted channel may be filed under reaches that brand in the music band', () => {
  const { db, done } = fresh();
  try {
    const lib = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Pasted','/video','music')").run().lastInsertRowid);
    const ins = db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed,genres) VALUES(?,?,?,?,300,1,?)');
    musicGenres().forEach((g, i) => ins.run(lib, 'musicvideo', `/video/p${i}.mp4`, g.brand, JSON.stringify([g.tag])));
    inferChannels(db);
    const ch = db.prepare('SELECT COALESCE(name_override, auto_name) AS name, number FROM channels WHERE item_count>0').all();
    for (const g of musicGenres()) {
      const hit = ch.find((x) => x.name === g.brand);
      assert.ok(hit, `${g.tag} reached no ${g.brand} channel - the roster and the picker disagree`);
      assert.equal(hit.number >= 500 && hit.number <= 599, true, `${g.brand} sits outside the 5xx band: ${hit.number}`);
    }
  } finally { done(); }
});

test('a URL another library already owns is not taken over', () => {
  const { db, done } = fresh();
  try {
    const c = MUSIC_CHANNELS[0];
    db.prepare("INSERT INTO libraries(name,path,type) VALUES('Mine',?,'youtube')").run(c.url);
    assert.throws(() => addMusicChannel(db, c.id), (e) => e.statusCode === 409 && /already a library/.test(e.message));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 1, 'a refused add left a library behind');
  } finally { done(); }
});
