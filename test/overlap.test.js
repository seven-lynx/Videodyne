import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, getSettings, setSettings } from '../src/db.js';
import { inferChannels } from '../src/channels.js';

// Two settings decide where a title airs when more than one channel would take it (PLEX2/P5): whether a
// title that carries two genres sits on both channels or on the one whose tag is rarest, and whether the
// same film in two libraries is assigned twice or once. Both are applied to the assignment, never to the
// scan, so the item that loses keeps its row and a setting changed back finds it again on the next plan.

function fresh(settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-overlap-'));
  const db = openDb(dir);
  setSettings(db, { minChannelMinutes: 0, movieStudioChannels: false, movieDecadeChannels: false, ...settings });
  let n = 0;
  const lib = (name, type, p = null) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, p || `/mnt/${name}-${n++}`, type).lastInsertRowid);
  const film = (libId, title, genres, year = 1999, runtime = 5400) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,runtime,probed,studios,genres,actors,year)
    VALUES (?,'movie',?,?,?,1,'[]',?,'[]',?)`).run(libId, `/mnt/${libId}/${title}-${n++}.mkv`, title, runtime, JSON.stringify(genres), year).lastInsertRowid);
  const onChannels = (itemId) => db.prepare('SELECT c.key FROM channel_items ci JOIN channels c ON c.id=ci.channel_id WHERE ci.item_id=? ORDER BY c.key').all(itemId).map((r) => r.key);
  const ids = (key) => db.prepare('SELECT ci.item_id AS id FROM channel_items ci JOIN channels c ON c.id=ci.channel_id WHERE c.key=? ORDER BY ci.item_id').all(key).map((r) => r.id);
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { db, lib, film, onChannels, ids, done };
}

test('with "multi" (the default) a film tagged Horror and Comedy airs on both channels', () => {
  const { db, lib, film, onChannels, done } = fresh();
  try {
    const movies = lib('Films', 'movies');
    const both = film(movies, 'Funny Fright', ['Horror', 'Comedy']);
    inferChannels(db);
    assert.deepEqual(onChannels(both), ['movie:genre:comedy', 'movie:genre:horror']);
  } finally { done(); }
});

test('"single" gives a title one home, on the channel whose tag is rarest', () => {
  const { db, lib, film, onChannels, ids, done } = fresh({ channelOverlap: 'single' });
  try {
    const movies = lib('Films', 'movies');
    const both = film(movies, 'Funny Fright', ['Horror', 'Comedy']);
    // two comedy-only films: comedy now holds three pictures' worth of seconds against horror's one, so the
    // shared film belongs to horror and comedy keeps only its own two
    const c1 = film(movies, 'Gag One', ['Comedy']);
    const c2 = film(movies, 'Gag Two', ['Comedy']);
    inferChannels(db);
    assert.deepEqual(onChannels(both), ['movie:genre:horror']);
    assert.deepEqual(ids('movie:genre:comedy').sort(), [c1, c2].sort());
    // and the same answer on each rescan, because the tie-break and the totals are both stable
    for (let i = 0; i < 3; i++) inferChannels(db);
    assert.deepEqual(onChannels(both), ['movie:genre:horror']);
  } finally { done(); }
});

test('a tie between two equally rare tags is broken by key, so a rescan moves nothing', () => {
  const { db, lib, film, onChannels, done } = fresh({ channelOverlap: 'single' });
  try {
    const movies = lib('Films', 'movies');
    const both = film(movies, 'Funny Fright', ['Horror', 'Comedy']);
    inferChannels(db);
    const first = onChannels(both);
    assert.equal(first.length, 1, `one home, read ${first}`);
    assert.deepEqual(first, ['movie:genre:comedy'], 'the lower key wins the tie');
    inferChannels(db);
    assert.deepEqual(onChannels(both), first);
  } finally { done(); }
});

test('"preferLocal" assigns the folder copy of a film and leaves the media-server copy its row', () => {
  const { db, lib, film, onChannels, ids, done } = fresh({ duplicateItems: 'preferLocal' });
  try {
    const folder = lib('Films', 'movies');
    const plex = lib('Plex Films', 'movies', 'ms://7/1');
    const local = film(folder, 'The Same Film', ['Horror']);
    const remote = film(plex, 'The Same Film', ['Horror']);
    inferChannels(db);
    assert.deepEqual(onChannels(local), ['movie:genre:horror']);
    assert.deepEqual(onChannels(remote), [], 'the server copy is not assigned');
    assert.ok(db.prepare('SELECT 1 FROM items WHERE id=?').get(remote), 'and its row is still there for a later rescan');
    assert.deepEqual(ids('movie:genre:horror'), [local]);
  } finally { done(); }
});

test('"oneCopy" keeps the copy that was scanned first, and a copy in one library is one assignment', () => {
  const { db, lib, film, onChannels, ids, done } = fresh({ duplicateItems: 'oneCopy' });
  try {
    const a = lib('Films A', 'movies');
    const b = lib('Films B', 'movies');
    const first = film(a, 'Twice Over', ['Horror']);
    const second = film(b, 'Twice Over', ['Horror']);
    inferChannels(db);
    assert.deepEqual(onChannels(first), ['movie:genre:horror']);
    assert.deepEqual(onChannels(second), []);
    assert.deepEqual(ids('movie:genre:horror'), [first]);
    // changing the setting back assigns both again without a rescan of the library
    setSettings(db, { duplicateItems: 'keep' });
    inferChannels(db);
    assert.deepEqual(ids('movie:genre:horror').sort(), [first, second].sort());
  } finally { done(); }
});

test('an overlap or copy value the enums do not name is refused, and the previous setting survives', () => {
  const { db, done } = fresh({ channelOverlap: 'single', duplicateItems: 'preferLocal' });
  try {
    setSettings(db, { channelOverlap: 'everything', duplicateItems: 'newest' });
    const st = getSettings(db);
    assert.equal(st.channelOverlap, 'single');
    assert.equal(st.duplicateItems, 'preferLocal');
  } finally { done(); }
});
