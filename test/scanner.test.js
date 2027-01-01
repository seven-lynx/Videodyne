import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { scanLibrary } from '../src/scanner.js';

// Where a show's picture comes from. The scanner used to read only `poster.*`, `folder.*`, `cover.*` and
// `<base>-poster.*`, so a series that arrived the way Plex lays one out - `season01-poster.jpg` beside
// `tvshow.nfo` - had no show art, its tile fell back to an episode row with none, and `/api/art/`
// answered 404. Sixteen series and 722 episode pages drew blank on 2026-12-29 for exactly that reason.

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(tempDir(), prefix));
  const root = path.join(dir, 'Shows');
  fs.mkdirSync(root);
  const db = openDb(path.join(dir, 'config'));
  const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Shows',?,'tv')").run(root).lastInsertRowid);
  const put = (rel, bytes = Buffer.alloc(64, 1)) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
    return full;
  };
  const scan = async () => {
    const p = { files: 0, dirs: 0, changed: 0, removed: 0, moved: 0 };
    await scanLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), p);
    return p;
  };
  const show = (name) => db.prepare('SELECT * FROM shows WHERE path=?').get(path.join(root, name));
  const done = () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { root, db, scan, put, show, done };
}

test('a Plex-shaped series takes its show poster from the lowest season file', async () => {
  const { root, db, scan, put, show, done } = fresh('videodyne-show-art-');
  try {
    put(path.join('12 Monkeys', 'tvshow.nfo'), '<tvshow><title>12 Monkeys</title><thumb>https://artworks.thetvdb.com/banners/person/370945/65c5764624de4.jpg</thumb></tvshow>');
    put(path.join('12 Monkeys', 'season02-poster.jpg'));
    put(path.join('12 Monkeys', 'season01-poster.jpg'));
    put(path.join('12 Monkeys', 'Season 1', 'S01E01.mkv'));
    await scan();
    const s = show('12 Monkeys');
    assert.ok(s, 'the folder is a show');
    assert.equal(s.poster, path.join(root, '12 Monkeys', 'season01-poster.jpg'), 'the first season stands in for the show');
    const ep = db.prepare('SELECT poster FROM items WHERE kind=? AND path=?').get('episode', path.join(root, '12 Monkeys', 'Season 1', 'S01E01.mkv'));
    assert.equal(ep.poster, null, 'the episode keeps no poster of its own; the art route falls back to the show');
  } finally { done(); }
});

test('a season file is a last-resort before a folder poster', async () => {
  const { root, scan, put, show, done } = fresh('videodyne-show-art-order-');
  try {
    put(path.join('Lanterns', 'tvshow.nfo'), '<tvshow><title>Lanterns</title></tvshow>');
    put(path.join('Lanterns', 'poster.jpg'));
    put(path.join('Lanterns', 'season01-poster.jpg'));
    put(path.join('Lanterns', 'S01E01.mkv'));
    await scan();
    assert.equal(show('Lanterns').poster, path.join(root, 'Lanterns', 'poster.jpg'), 'a poster named for the show wins');
  } finally { done(); }
});

test('a tvshow.nfo thumb that names a file beside it is the show poster', async () => {
  const { root, scan, put, show, done } = fresh('videodyne-show-thumb-');
  try {
    put(path.join('PLUR1BUS', 'tvshow.nfo'), '<tvshow><title>PLUR1BUS</title><thumb>folder.jpg</thumb></tvshow>');
    put(path.join('PLUR1BUS', 'folder.jpg'));
    put(path.join('PLUR1BUS', 'S01E01.mkv'));
    await scan();
    assert.equal(show('PLUR1BUS').poster, path.join(root, 'PLUR1BUS', 'folder.jpg'));
  } finally { done(); }
});

test('a remote thumb is not stored as a show poster, and an NFO naming no existing file leaves it null', async () => {
  const { scan, put, show, done } = fresh('videodyne-show-thumb-remote-');
  try {
    // the shape measured on this library: a Plex export whose thumb is a thetvdb *person* portrait
    put(path.join('Rooster', 'tvshow.nfo'), '<tvshow><title>Rooster</title><thumb>https://artworks.thetvdb.com/banners/person/296970/631f8a161cf32.jpg</thumb></tvshow>');
    put(path.join('Rooster', 'S01E01.mkv'));
    put(path.join('Marshals', 'tvshow.nfo'), '<tvshow><title>Marshals</title><thumb>missing.jpg</thumb></tvshow>');
    put(path.join('Marshals', 'S01E01.mkv'));
    await scan();
    assert.equal(show('Rooster').poster, null, 'a remote portrait is not the show\'s picture');
    assert.equal(show('Marshals').poster, null, 'a name with no file behind it is no art');
  } finally { done(); }
});
