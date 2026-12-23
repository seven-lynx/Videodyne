import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { nfoProviderIds, parseProviderIds, scanLibrary } from '../src/scanner.js';

// NFO wins over a name, and a Plex/Jellyfin name tag is the fallback when no NFO carries the id.
// The scan is real over a temp tree of empty video files: no ffprobe and no port are needed to read
// the name, the sidecar and the row it writes.

test('provider tags in names parse as tmdb, imdb and tvdb ids', () => {
  assert.deepEqual(parseProviderIds('Film (2020) {tmdb-123}'), { tmdb: '123' });
  assert.deepEqual(parseProviderIds('Show [imdbid-tt0372784] [tvdbid-81189]'), { imdb: 'tt0372784', tvdb: '81189' });
  assert.deepEqual(parseProviderIds('Film {IMDB-tt0133093}'), { imdb: 'tt0133093' });
  assert.deepEqual(parseProviderIds('Film (2020)'), {}, 'a year is not a provider id');
  assert.deepEqual(parseProviderIds('Film {tmdb-not-a-number}'), {}, 'an unusable id is ignored');
});

test('an NFO carries the same provider ids through uniqueid and prefixed elements', () => {
  const nfo = `<movie>
    <title>Film</title>
    <uniqueid type="tmdb" default="true">999</uniqueid>
    <uniqueid type="imdb">tt0133093</uniqueid>
    <tvdbid>81189</tvdbid>
    <uniqueid type="musicbrainz">not-ours</uniqueid>
  </movie>`;
  assert.deepEqual(nfoProviderIds(nfo), { tmdb: '999', imdb: 'tt0133093', tvdb: '81189' });
});

test('a scan stores name ids as fallback, lets NFO ids win, and leaves a plain file as before', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-provider-ids-'));
  const root = path.join(dir, 'Films');
  const write = (rel, text = '') => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  write(path.join('Provider Film (2020) {tmdb-123}', 'Provider Film (2020) {tmdb-123}.mkv'));
  write(path.join('Folder Tag Film (2018) {tvdb-555}', 'Folder Tag Film.mkv'));
  write(path.join('NFO Film (2021) {tmdb-456}', 'NFO Film.mkv'));
  write(path.join('NFO Film (2021) {tmdb-456}', 'NFO Film.nfo'),
    '<movie><title>NFO Film</title><year>2021</year><uniqueid type="tmdb">999</uniqueid><uniqueid type="imdb">tt0133093</uniqueid></movie>');
  write(path.join('Plain Film (2019)', 'Plain Film (2019).mkv'));

  const db = openDb(path.join(dir, 'config'));
  try {
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Films',?,'movies')").run(root).lastInsertRowid);
    await scanLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), { files: 0, dirs: 0, changed: 0 });
    const rows = db.prepare('SELECT title, year, kind, provider_ids FROM items ORDER BY title').all();
    assert.deepEqual(rows.map((r) => r.title), ['Folder Tag Film', 'NFO Film', 'Plain Film', 'Provider Film']);
    const byTitle = new Map(rows.map((r) => [r.title, r]));
    assert.deepEqual(JSON.parse(byTitle.get('Provider Film').provider_ids), { tmdb: '123' });
    assert.equal(byTitle.get('Provider Film').year, 2020);
    assert.deepEqual(JSON.parse(byTitle.get('Folder Tag Film').provider_ids), { tvdb: '555' });
    assert.equal(byTitle.get('Folder Tag Film').year, 2018);
    assert.deepEqual(JSON.parse(byTitle.get('NFO Film').provider_ids), { tmdb: '999', imdb: 'tt0133093' },
      'the NFO id outranks the folder and file tags');
    assert.equal(byTitle.get('Plain Film').provider_ids, null, 'a name without a tag writes no ids');
    assert.equal(byTitle.get('Plain Film').year, 2019);
    assert.equal(byTitle.get('NFO Film').year, 2021);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a show folder tag reaches its episodes as the fallback', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-provider-show-'));
  const root = path.join(dir, 'Shows');
  const episode = path.join(root, 'A Show (2020) {tvdb-81189}', 'Season 1', 'A Show S01E01.mkv');
  fs.mkdirSync(path.dirname(episode), { recursive: true });
  fs.writeFileSync(episode, '');
  fs.writeFileSync(path.join(root, 'A Show (2020) {tvdb-81189}', 'tvshow.nfo'),
    '<tvshow><title>A Show</title><year>2020</year></tvshow>');

  const db = openDb(path.join(dir, 'config'));
  try {
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Shows',?,'tv')").run(root).lastInsertRowid);
    await scanLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), { files: 0, dirs: 0, changed: 0 });
    const row = db.prepare("SELECT provider_ids FROM items WHERE kind='episode'").get();
    assert.deepEqual(JSON.parse(row.provider_ids), { tvdb: '81189' });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
