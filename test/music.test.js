import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels, musicGenres } from '../src/channels.js';
import { MUSIC_CHANNELS, musicChannel, musicCatalog, addMusicChannel, channelUrl, addMusicLibrary, musicOwned, seedPlaylistChannels, PLAYLIST_SEEDED } from '../src/music.js';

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
// the label is what tells the two apart, and the family still says which brand's tag its genre is. A row
// that names a `channel` goes one step further and airs as a channel of its own, which is why the two rows
// of one family are not placed the same way.
test('a second row on a family is its own library, filed under that family', () => {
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
    assert.equal(first.group_mode, 'inferred', "the family's own row became a channel of its own");
    assert.equal(other.name, second.name, "the second row was added under the first one's name");
    assert.equal(other.type, 'youtube_music');
    assert.equal(other.path, second.url);
    assert.equal(other.genres, JSON.stringify(second.genres), "the second row added the family's tags, not its own");
    assert.equal(other.channel_group, second.channel, 'a row that names a channel did not join it');
    assert.equal(other.group_mode, 'single');
    assert.equal(musicCatalog(db).find((r) => r.id === second.id).added, other.id);
    assert.equal(musicCatalog(db).find((r) => r.id === canon.id).added, first.id);
  } finally { done(); }
});

/** One item per library, so the planner has something to build a channel from: nothing here scans. */
function fill(db, lib, genre, title) {
  db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed,genres) VALUES(?,?,?,?,300,1,?)')
    .run(lib, 'musicvideo', `/video/${title}.mp4`, title, JSON.stringify([genre]));
}

// The three rotations the owner asked for by name are channels in the guide, not more videos on the brand
// their genre belongs to - which is the whole difference between these rows and the twenty-eight.
test('a row that names a channel airs as that channel, not on the brand its genre belongs to', () => {
  const { db, done } = fresh();
  try {
    const row = MUSIC_CHANNELS.find((c) => c.channel);
    assert.ok(row, 'no row names a channel, so no rotation is a channel of its own');
    const lib = addMusicChannel(db, row.id);
    assert.equal(lib.channel_group, row.channel, 'the row was not claimed into its own channel');
    assert.equal(lib.group_mode, 'single');
    fill(db, lib.id, row.genres[0], row.channel);
    inferChannels(db);

    const ch = db.prepare('SELECT COALESCE(name_override, auto_name) AS name, number, kind FROM channels WHERE item_count>0').all();
    const hit = ch.find((x) => x.name === row.channel);
    assert.ok(hit, `${row.channel} was not built: have ${ch.map((x) => x.name).join(', ')}`);
    assert.equal(hit.kind, 'music');
    assert.equal(hit.number >= 500 && hit.number <= 599, true, `${row.channel} sits outside the 5xx band: ${hit.number}`);
    assert.equal(ch.some((x) => x.name === row.brand), false, `${row.channel} airs on ${row.brand} as well`);
    assert.equal(musicCatalog(db).find((r) => r.id === row.id).channel, row.channel);
  } finally { done(); }
});

// Added for the owner on the boot of the upgrade, and exactly once: a second boot adds nothing, and a row
// the owner removed stays removed - the same promise the seeded packs make (`src/starter.js`).
test('the rows that name a channel are seeded once, and a removed one stays removed', () => {
  const { db, done } = fresh();
  try {
    const rows = MUSIC_CHANNELS.filter((c) => c.channel);
    assert.equal(rows.length, 3, `${rows.length} rows name a channel`);

    const first = seedPlaylistChannels(db);
    assert.deepEqual(first.channels, rows.map((c) => c.channel), 'the first boot did not add the three');
    const libs = db.prepare("SELECT id,name,channel_group,group_mode FROM libraries WHERE type='youtube_music' ORDER BY name").all();
    assert.deepEqual(libs.map((l) => l.name), ['Chilling', 'Night Out', 'Tripping']);
    assert.deepEqual(libs.map((l) => l.channel_group), libs.map((l) => l.name), 'a seeded row was not claimed into its channel');
    assert.equal(libs.every((l) => l.group_mode === 'single'), true);

    rows.forEach((c) => fill(db, libs.find((l) => l.name === c.channel).id, c.genres[0], c.channel));
    inferChannels(db);
    const chans = db.prepare('SELECT COALESCE(name_override, auto_name) AS name, kind, number FROM channels WHERE item_count>0').all();
    for (const c of rows) {
      const hit = chans.find((x) => x.name === c.channel);
      assert.ok(hit, `${c.channel} was seeded but no channel was built`);
      assert.equal(hit.kind, 'music');
      assert.equal(hit.number >= 500 && hit.number <= 599, true);
    }

    assert.deepEqual(seedPlaylistChannels(db).channels, [], 'a second boot added them again');
    assert.equal(db.prepare('SELECT value FROM settings WHERE key=?').get(PLAYLIST_SEEDED).value.length > 0, true, 'the marker was not written');

    db.prepare('DELETE FROM libraries WHERE name=?').run('Night Out');
    inferChannels(db);
    seedPlaylistChannels(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM libraries WHERE name='Night Out'").get().n, 0, 'a removed row came back');
    // the row stays in the channel table with nothing on it - a name and a number come back with the
    // library (docs/FEATURES.md); what must not happen is it still airing the row that was removed.
    assert.equal(db.prepare('SELECT item_count FROM channels WHERE key=?').get('group:night-out')?.item_count ?? 0, 0, 'the channel still airs the removed row');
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
