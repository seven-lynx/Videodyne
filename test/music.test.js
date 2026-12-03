import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels } from '../src/channels.js';
import { MUSIC_CHANNELS, musicChannel, musicCatalog, addMusicChannel } from '../src/music.js';

// The offer is a table of curators, and the two things it must not drift on are: a row's genre reaches a
// channel with that row's brand (`src/channels.js`), and a row is an address the owner adds rather than a
// pack the app pins. Nothing here reaches the network - what a fixture can prove is the wiring, and
// `tools/music.mjs --check` is what proves the curator still lists anything.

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
    assert.match(c.url, /^https:\/\/www\.youtube\.com\/@[\w.-]+$/, `${c.id} points at ${c.url}, not a channel`);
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
      assert.equal(hit.network, c.id, `${c.brand} is not the network ${c.id}`);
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

test('a URL another library already owns is not taken over', () => {
  const { db, done } = fresh();
  try {
    const c = MUSIC_CHANNELS[0];
    db.prepare("INSERT INTO libraries(name,path,type) VALUES('Mine',?,'youtube')").run(c.url);
    assert.throws(() => addMusicChannel(db, c.id), (e) => e.statusCode === 409 && /already a library/.test(e.message));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 1, 'a refused add left a library behind');
  } finally { done(); }
});
