import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels } from '../src/channels.js';
import { entriesFrom, artistAndTitle, libraryGenres, scanYoutubeLibrary, scanUrl } from '../src/youtube.js';

// A music channel is the same listing as a YouTube one, read differently: every upload becomes a
// `musicvideo` filed under the genres its source carries, and the artist comes out of the title. yt-dlp is
// injected, so nothing here spawns it and nothing needs the network - what a fixture can show is that a
// listing of real-shaped titles becomes rows the planner turns into a genre channel. Whether a given
// curator still lists enough is `tools/music.mjs --check`, which needs yt-dlp and the network.

const URL = 'https://www.youtube.com/@SMTOWN';

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ytmusic-'));
  const db = openDb(dir);
  return { db, done: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const execOf = (json) => async () => ({ code: 0, out: JSON.stringify(json), err: '' });

function addLib(db, genres = ['k-pop']) {
  const id = Number(db.prepare("INSERT INTO libraries(name,path,type,genres) VALUES('Hallyu',?,'youtube_music',?)")
    .run(URL, JSON.stringify(genres)).lastInsertRowid);
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(id);
}

const LISTING = {
  entries: [
    { id: 'aaaaaaaaaaa', title: 'Aespa - Supernova (Official Video)', duration: 200, timestamp: 1700000000 },
    { id: 'bbbbbbbbbbb', title: 'A station ident', duration: 12 },
    { id: 'ccccccccccc', title: 'Live now', duration: 0, is_live: true },
  ],
};

test('an upload title becomes an artist and a song, and the decoration is dropped', () => {
  assert.deepEqual(artistAndTitle('Aespa - Supernova (Official Video)'), { artist: 'Aespa', title: 'Supernova' });
  assert.deepEqual(artistAndTitle('Aespa \u2013 Supernova [4K]'), { artist: 'Aespa', title: 'Supernova' }, 'an en dash separates an artist as a hyphen does');
  assert.deepEqual(artistAndTitle('Aespa - Supernova (Lyric Video)'), { artist: 'Aespa', title: 'Supernova' });
  assert.deepEqual(artistAndTitle('Some  channel   live'), { artist: '', title: 'Some channel live' }, 'a title that is not Artist - Song stays whole');
  assert.deepEqual(artistAndTitle('Song (Audio)'), { artist: '', title: 'Song' });
  assert.deepEqual(artistAndTitle(''), { artist: '', title: '' });
});

test('a bare MV or a quoted title is decoration too, and a song named MTV is not', () => {
  assert.deepEqual(artistAndTitle("EXO-KASE - 'Waking Up The City' MV"), { artist: 'EXO-KASE', title: 'Waking Up The City' });
  assert.deepEqual(artistAndTitle('Aespa - Supernova MV'), { artist: 'Aespa', title: 'Supernova' });
  assert.deepEqual(artistAndTitle('Aespa - Supernova music video'), { artist: 'Aespa', title: 'Supernova' });
  assert.deepEqual(artistAndTitle('Aespa - MTV'), { artist: 'Aespa', title: 'MTV' }, 'a title that ends in a word is still a title');
  assert.deepEqual(artistAndTitle('Aespa - "Supernova"'), { artist: 'Aespa', title: 'Supernova' });
  // a K-pop or label channel writes most of its titles this way, and the marker is what licenses it
  assert.deepEqual(artistAndTitle("TAEYEON 'Unspecial' MV"), { artist: 'TAEYEON', title: 'Unspecial' });
  assert.deepEqual(artistAndTitle("PLAVE X RIIZE 'Lowkey' MV"), { artist: 'PLAVE X RIIZE', title: 'Lowkey' });
  assert.deepEqual(artistAndTitle("[SM Classics] '  (Orchestra Ver.)' MV"), { artist: '', title: "[SM Classics] ' (Orchestra Ver.)' MV" },
    'a bracketed section is not an artist, so nothing is guessed, and the title is left as uploaded');
  assert.deepEqual(artistAndTitle("Someone said 'hello' there"), { artist: '', title: "Someone said 'hello' there" },
    'without the video marker a quoted phrase is just a sentence');
});

test('a channel is read at its Videos tab, because a bare channel page answers with tabs', () => {
  // Measured 2026-12-06 against yt-dlp 2026.12.06: `@handle` returns three entries named
  // "… - Videos", "… - Live" and "… - Shorts", none with a duration, so every one was refused and a
  // channel listing hundreds of videos read as empty. `/videos` is the listing itself.
  assert.equal(scanUrl('https://www.youtube.com/@UKFDrumandBass'), 'https://www.youtube.com/@UKFDrumandBass/videos');
  assert.equal(scanUrl('https://youtube.com/@SMTOWN/'), 'https://www.youtube.com/@SMTOWN/videos');
  assert.equal(scanUrl('https://www.youtube.com/channel/UCr8oc-LOaApCXWLjL7vdsgw'), 'https://www.youtube.com/channel/UCr8oc-LOaApCXWLjL7vdsgw/videos');
  assert.equal(scanUrl('https://www.youtube.com/playlist?list=PLabc-123'), 'https://www.youtube.com/playlist?list=PLabc-123', 'a playlist is already a listing');
  assert.equal(scanUrl('https://www.youtube.com/watch?v=aaaaaaaaaaa'), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(scanUrl('https://www.youtube.com/@SMTOWN/videos'), 'https://www.youtube.com/@SMTOWN/videos');
});

test('a scan asks yt-dlp for the Videos tab, and still stores the library address it was given', async () => {
  const { db, done } = fresh();
  try {
    const lib = addLib(db);
    const seen = [];
    const exec = async (bin, args) => { seen.push(args[args.length - 1]); return { code: 0, out: JSON.stringify(LISTING), err: '' }; };
    await scanYoutubeLibrary(db, lib, {}, { exec, kind: 'musicvideo', genres: libraryGenres(lib), splitArtist: true });
    assert.equal(seen[0], `${URL}/videos`);
    assert.equal(db.prepare('SELECT path FROM libraries WHERE id=?').get(lib.id).path, URL, 'the library keeps the address the owner gave');
  } finally { done(); }
});

test('a music listing is stored as music videos, with the artist and the source genres', async () => {
  const { db, done } = fresh();
  try {
    const lib = addLib(db);
    const first = {};
    await scanYoutubeLibrary(db, lib, first, { exec: execOf(LISTING), kind: 'musicvideo', genres: libraryGenres(lib), splitArtist: true });
    const rows = db.prepare('SELECT kind,title,artist,runtime,aired,genres,year FROM items ORDER BY path').all().map((r) => ({ ...r }));
    assert.deepEqual(rows.map((r) => r.kind), ['musicvideo', 'musicvideo'], 'a music channel is not a clip feed');
    assert.equal(rows[0].artist, 'Aespa', 'the artist came out of the upload title');
    assert.equal(rows[0].title, 'Supernova');
    assert.equal(rows[0].genres, '["k-pop"]', 'every video carries the tags its source was added for');
    assert.equal(rows[0].year, null, 'an upload date is not a release year, so no era channel is invented from it');
    assert.equal(first.files, 2, 'a live entry is not a programme');

    const again = {};
    await scanYoutubeLibrary(db, lib, again, { exec: execOf(LISTING), kind: 'musicvideo', genres: libraryGenres(lib), splitArtist: true });
    assert.equal(again.changed, 0, 'a rescan of the same listing counted changes');
  } finally { done(); }
});

test('the videos land on their genre channel, with the brand the roster names', async () => {
  const { db, done } = fresh();
  try {
    setSettings(db, { minChannelMinutes: 1 });
    const lib = addLib(db);
    const listing = { entries: [1, 2, 3, 4].map((n) => ({ id: `video000000${n}`, title: `Artist ${n} - Song ${n}`, duration: 300 })) };
    await scanYoutubeLibrary(db, lib, {}, { exec: execOf(listing), kind: 'musicvideo', genres: libraryGenres(lib), splitArtist: true });
    inferChannels(db);

    const ch = db.prepare("SELECT key, kind, COALESCE(name_override, auto_name) AS name, number, network, item_count FROM channels WHERE item_count>0").all();
    assert.equal(ch.length, 1, 'a music channel has one genre channel and no era channel without a year');
    assert.equal(ch[0].key, 'music:genre:k-pop');
    assert.equal(ch[0].name, 'Hallyu', 'the roster brand, not a name made from the URL');
    assert.equal(ch[0].network, 'hallyu');
    assert.equal(ch[0].kind, 'music');
    assert.equal(ch[0].number >= 500 && ch[0].number <= 599, true, `a music channel sits in the 5xx band: ${ch[0].number}`);
    assert.equal(ch[0].item_count, 4);
  } finally { done(); }
});

test('a source genres column is read defensively', () => {
  assert.deepEqual(libraryGenres({ genres: '["k-pop"," pop ","k-pop"]' }), ['k-pop', 'pop']);
  assert.deepEqual(libraryGenres({ genres: null }), []);
  assert.deepEqual(libraryGenres({ genres: 'not json' }), []);
  assert.deepEqual(libraryGenres({}), []);
  assert.deepEqual(entriesFrom({ entries: [] }), []);
});
