import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { libraryUnits } from '../src/channels.js';

// The picker behind a custom channel reads the rows a scan wrote, grouped the way a channel airs them: one
// unit per show (its episodes together) and one per film. These cases are about that grouping, because a
// folder the picker offers is a folder `inferChannels` can match - the form never invents a path, and a unit
// that is not grouped here is a title the owner cannot pick.
function setup() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-units-')));
  const lib = (name, type, p = `/media/${name}`) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, p, type).lastInsertRowid);
  const file = (libraryId, kind, p, title, runtime = 1800, showId = null) => Number(db.prepare(
    'INSERT INTO items(library_id,show_id,kind,path,title,runtime,probed) VALUES(?,?,?,?,?,?,1)')
    .run(libraryId, showId, kind, p, title, runtime).lastInsertRowid);
  const show = (libraryId, p, title, year = 1999) => Number(db.prepare('INSERT INTO shows(library_id,path,title,year) VALUES(?,?,?,?)').run(libraryId, p, title, year).lastInsertRowid);
  return { db, lib, file, show };
}

test('a library is listed as the units a channel airs, with the folder each one lives in', () => {
  const { db, lib, file, show } = setup();
  const films = lib('Films', 'movies');
  file(films, 'movie', '/media/Films/bond/dr-no/dr-no.mkv', 'Dr. No', 3600);
  file(films, 'movie', '/media/Films/bond/goldfinger/goldfinger.mkv', 'Goldfinger', 3900);
  const tv = lib('Shows', 'tv');
  const s = show(tv, '/media/Shows/The Prisoner', 'The Prisoner', 1967);
  file(tv, 'episode', '/media/Shows/The Prisoner/S01E01.mkv', 'Arrival', 3000, s);
  file(tv, 'episode', '/media/Shows/The Prisoner/S01E02.mkv', 'The Chimes of Big Ben', 3000, s);
  // a film with no runtime is not a unit: it cannot air, so the picker does not offer it
  file(films, 'movie', '/media/Films/broken/broken.mkv', 'Broken', 0);

  const got = libraryUnits(db, films);
  assert.deepEqual(got.units.map((u) => [u.title, u.kind, u.items, u.folder]), [
    ['Dr. No', 'movie', 1, '/media/Films/bond/dr-no'],
    ['Goldfinger', 'movie', 1, '/media/Films/bond/goldfinger'],
  ]);
  assert.deepEqual(got.folders.map((f) => [f.name, f.units]), [['dr-no', 1], ['goldfinger', 1]]);
  const shows = libraryUnits(db, tv);
  assert.deepEqual(shows.units.map((u) => [u.title, u.kind, u.items, u.year]), [['The Prisoner', 'show', 2, 1967]]);
  assert.equal(shows.units[0].folder, '/media/Shows/The Prisoner', 'a show is picked by the folder it lives in');
});

test('a folder narrows the list, a query filters it, and a folder of another library narrows it to nothing', () => {
  const { db, lib, file } = setup();
  const films = lib('Films', 'movies');
  file(films, 'movie', '/media/Films/bond/dr-no.mkv', 'Dr. No', 3600);
  file(films, 'movie', '/media/Films/bond/goldfinger.mkv', 'Goldfinger', 3900);
  file(films, 'movie', '/media/Films/other/heat.mkv', 'Heat', 3600);
  const other = lib('Other', 'movies');
  file(other, 'movie', '/media/Other/spy/dr-no.mkv', 'Dr. No Again', 3600);

  assert.deepEqual(libraryUnits(db, films, { path: '/media/Films/bond' }).units.map((u) => u.title), ['Dr. No', 'Goldfinger']);
  assert.deepEqual(libraryUnits(db, films, { q: 'dr' }).units.map((u) => u.title), ['Dr. No']);
  assert.deepEqual(libraryUnits(db, films, { path: '/media/Other/spy' }).units, [], 'a folder that is not in this library selects nothing of it');
});

test('a media-server library answers units, and a show is picked by its own pseudo path', () => {
  const { db, lib, file, show } = setup();
  const plex = lib('Plex TV', 'tv', 'ms://1');
  const s = show(plex, 'ms://1/show/42', 'The Prisoner', 1967);
  file(plex, 'episode', 'ms://1/9001', 'Arrival', 3000, s);
  file(plex, 'episode', 'ms://1/9002', 'The Chimes of Big Ben', 3000, s);
  const got = libraryUnits(db, plex);
  assert.equal(got.units.length, 1);
  assert.equal(got.units[0].items, 2);
  assert.equal(got.units[0].folder, 'ms://1/show/42', 'the show path, not a folder above the episodes');
});

test('the list is capped and says how many there were, and a library that is not there is a 404', () => {
  const { db, lib, file } = setup();
  const films = lib('Films', 'movies');
  for (let i = 0; i < 12; i++) file(films, 'movie', `/media/Films/film-${i}.mkv`, `Film ${i}`, 3600);
  const page = libraryUnits(db, films, { limit: 5 });
  assert.equal(page.units.length, 5);
  assert.equal(page.total, 12);
  assert.equal(page.offset, 0);
  assert.equal(libraryUnits(db, films, { limit: 5, offset: 10 }).units.length, 2);
  assert.throws(() => libraryUnits(db, 999), (e) => e.statusCode === 404);
});
