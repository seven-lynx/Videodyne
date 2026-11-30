import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels, setLibraryEnabled, syncLiveChannels } from '../src/channels.js';

// A library can be switched off without being removed: the row, the items and every channel name and number stay,
// and the channels simply stop airing. These cases cover the three ways that could quietly break - the switch
// itself, a channel two libraries share, and the re-plan that used to insert every new channel switched on.

const fresh = () => {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-off-')));
  setSettings(db, { minChannelMinutes: 1, movieStudioMinFilms: 1 });
  let n = 0;
  const lib = (name, type, group = null, mode = 'inferred') => Number(db.prepare('INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES(?,?,?,?,?)').run(name, `/mnt/${name}-${n++}`, type, group, mode).lastInsertRowid);
  const movie = (libId, title, genre = 'Comedy', studio = 'Acme') => db.prepare(`INSERT INTO items(library_id,kind,path,title,runtime,probed,studios,genres,actors,year)
    VALUES (?,'movie',?,?,5400,1,?,?,'[]',1999)`).run(libId, `/mnt/${libId}/${title}.mkv`, title, JSON.stringify([studio]), JSON.stringify([genre]));
  const stream = (libId, name = 'Channel', alive = 1) => db.prepare("INSERT INTO live_streams(library_id,name,url,grp,logo,tvg_id,src_kind,alive) VALUES(?,?,?,'','','','hls',?)").run(libId, name, `http://example.test/${name}`, alive);
  const channels = () => db.prepare('SELECT key, kind, COALESCE(name_override, auto_name) AS name, enabled FROM channels ORDER BY key').all();
  const byKey = (key) => channels().find((c) => c.key === key);
  return { db, lib, movie, stream, channels, byKey };
};

test('switching a library off keeps it, switches its channel off, and switching it back on restores it', () => {
  const { db, lib, movie, byKey } = fresh();
  const films = lib('Documentary Films', 'movies', null, 'single');
  movie(films, 'Doc 1'); movie(films, 'Doc 2');
  inferChannels(db);
  const [key] = db.prepare('SELECT key FROM channels').all().map((r) => r.key);
  assert.equal(byKey(key).enabled, 1, 'a library is on until it is switched off');

  setLibraryEnabled(db, films, false);
  assert.equal(db.prepare('SELECT enabled FROM libraries WHERE id=?').get(films).enabled, 0, 'the library row is kept, and marked off');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(films).n, 2, 'its items are kept');
  assert.equal(byKey(key).enabled, 0, 'its channel stops airing');

  setLibraryEnabled(db, films, true);
  assert.equal(byKey(key).enabled, 1, 'switching it on brings the same channel back');
  assert.equal(byKey(key).name, 'Documentary Films', 'with the name it already had');
});

test('a channel two libraries share only goes off when both are off', () => {
  const { db, lib, movie, channels } = fresh();
  const a = lib('Films A', 'movies'), b = lib('Films B', 'movies');
  movie(a, 'Funny 1'); movie(b, 'Funny 2');
  inferChannels(db);
  const shared = channels().filter((c) => c.key.startsWith('movie:genre:') || c.key.startsWith('movie:studio:'));
  assert.ok(shared.length, 'the two libraries share genre / studio channels');
  assert.ok(shared.every((c) => c.enabled === 1));

  setLibraryEnabled(db, a, false);
  const after = channels();
  assert.ok(after.filter((c) => c.key.startsWith('movie:genre:') || c.key.startsWith('movie:studio:')).every((c) => c.enabled === 1),
    'B still programmes them, so they keep airing');

  setLibraryEnabled(db, b, false);
  assert.ok(channels().filter((c) => c.key.startsWith('movie:genre:') || c.key.startsWith('movie:studio:')).every((c) => c.enabled === 0),
    'with both switched off nothing is left to air');
});

test('a re-plan does not switch back on a channel built only from a switched-off library', () => {
  const { db, lib, movie, byKey } = fresh();
  const films = lib('Movies', 'movies');
  movie(films, 'Funny 1', 'Comedy');
  inferChannels(db);
  const comedy = db.prepare("SELECT key FROM channels WHERE key LIKE 'movie:genre:%'").get().key;
  setLibraryEnabled(db, films, false);
  assert.equal(byKey(comedy).enabled, 0);

  movie(films, 'Scary 1', 'Horror'); // a genre channel that did not exist yet: the plan inserts it
  inferChannels(db);
  const horror = db.prepare("SELECT key, enabled FROM channels WHERE key LIKE 'movie:genre:%' AND key<>?").get(comedy);
  assert.ok(horror, 'the new genre channel was created');
  assert.equal(horror.enabled, 0, 'and it starts switched off, because its only library is off');
});

test('a switched-off live source stays off, and switching it on does not wake a dead stream', () => {
  const { db, lib, stream, channels, byKey } = fresh();
  const iptv = lib('Live pack', 'iptv');
  stream(iptv, 'Alive', 1); stream(iptv, 'Dead', 0);
  syncLiveChannels(db);
  const alive = byKey('live:1');
  assert.equal(alive.enabled, 1);

  setLibraryEnabled(db, iptv, false);
  assert.equal(byKey('live:1').enabled, 0, 'the whole source is off');
  assert.equal(byKey('live:2').enabled, 0, 'including a stream the health check found dead');

  syncLiveChannels(db);
  assert.equal(byKey('live:1').enabled, 0, 'a re-sync does not switch it back on');

  setLibraryEnabled(db, iptv, true);
  assert.equal(byKey('live:1').enabled, 1, 'switching on brings the working stream back');
  assert.equal(byKey('live:2').enabled, 0, 'a dead stream stays off: the health check owns that');
  assert.equal(channels().length, 2, 'no channel was created or lost by any of it');
});
