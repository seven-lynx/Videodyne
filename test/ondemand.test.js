import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../src/db.js';
import { browse, series, continueWatching, positionOf, recordProgress, registerOnDemand } from '../src/ondemand.js';

// The On Demand view reads the same two tables the guide does, but nothing it shows ever went through
// `programmes`: a film is a row in `items`, and a series is the `shows` row its episodes hang from.
// So the things worth pinning are the ones a channel-shaped reading gets wrong - an episode listed as
// if it were a film, a show id used as an item id for the artwork, and a facet that collapses as soon
// The position table (O2) is pinned for the same reason, one level down: a place belongs to a *viewer*
// and to a *file*, so the cases are a second viewer, a file that changed under the row, and the file
// being deleted - the three ways a column on `items` would get it wrong.

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const db = openDb(dir);
  const lib = (name, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `/${type}-${name}`, type).lastInsertRowid);
  const film = (library, title, o = {}) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,year,runtime,probed,genres,poster,mtime)
    VALUES (?,'movie',?,?,?,?,1,?,?,?)`).run(library, `/film/${library}-${title}.mkv`, title, o.year ?? null, o.runtime ?? 5400, JSON.stringify(o.genres || []), o.poster ?? null, o.mtime ?? null).lastInsertRowid);
  // a series with its episodes; `o.genres` is the show's own tags, `o.poster` the show's art
  const show = (library, name, o = {}) => {
    const id = Number(db.prepare("INSERT INTO shows(library_id,path,title,year,genres,poster) VALUES(?,?,?,?,?,?)")
      .run(library, `/${name}`, name, o.year ?? null, JSON.stringify(o.genres || []), o.poster ?? null).lastInsertRowid);
    const episode = (title, season, episode, e = {}) => Number(db.prepare(`INSERT INTO items(library_id,show_id,kind,path,title,season,episode,runtime,probed,genres,poster,mtime)
      VALUES (?,?,'episode',?,?,?,?,?,1,?,?,?)`).run(library, id, `/${name}/${title}.mkv`, title, season, episode, e.runtime ?? 1800, JSON.stringify(e.genres || []), e.poster ?? null, e.mtime ?? null).lastInsertRowid);
    return { id, episode };
  };
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { db, lib, film, show, done };
}

const titles = (q) => q.items.map((r) => r.title);

test('a film is one row and its episodes fold into the series they belong to', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    film(movies, 'Arrival', { year: 2016, genres: ['Sci-Fi'] });
    const s = show(tv, 'Nightshade', { year: 2021, genres: ['Horror'] });
    s.episode('Pilot', 1, 1); s.episode('Second', 1, 2); s.episode('Again', 2, 1);

    const q = browse(db);
    assert.equal(q.total, 2, 'a film and a series, not a film and three episodes');
    assert.deepEqual(titles(q).sort(), ['Arrival', 'Nightshade']);
    const seriesRow = q.items.find((r) => r.kind === 'series');
    assert.equal(seriesRow.episodes, 3, 'the series counts its episodes');
    assert.equal(seriesRow.year, 2021, 'and its own year, not an episode year');
    assert.deepEqual(seriesRow.genres, ['Horror']);
  } finally { done(); }
});

test('the three sorts hold: A-Z, newest year first, and the untagged genre last', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies');
    film(movies, 'zulu', { year: 1964, genres: ['War'] });
    film(movies, 'Alpha', { year: 1998, genres: ['Comedy'] });
    film(movies, 'Bravo', { year: 2010, genres: [] });

    assert.deepEqual(titles(browse(db, { sort: 'title' })), ['Alpha', 'Bravo', 'zulu'], 'a capital does not outrank a lowercase title');
    assert.deepEqual(titles(browse(db, { sort: 'year' })), ['Bravo', 'Alpha', 'zulu'], 'newest first');
    assert.deepEqual(titles(browse(db, { sort: 'genre' })), ['Alpha', 'zulu', 'Bravo'], 'an untagged film sorts after every tagged one');
    assert.equal(browse(db, { sort: 'nonsense' }).sort, 'title', 'an unknown sort falls back rather than answering in table order');
  } finally { done(); }
});

test('the genre facet counts the shelf before the narrowing, so a chip never empties the row', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies');
    film(movies, 'One', { genres: ['Action'] }); film(movies, 'Two', { genres: ['Action', 'Thriller'] });
    film(movies, 'Three', { genres: ['Comedy'] }); film(movies, 'Four', { genres: [] });

    const all = browse(db);
    assert.deepEqual(all.facets.genre, [
      { name: 'Action', n: 2 }, { name: 'Comedy', n: 1 }, { name: 'Uncategorised', n: 1 },
    ], 'a film is counted under its first tag, once');

    const comedy = browse(db, { genre: 'Comedy' });
    assert.deepEqual(titles(comedy), ['Three'], 'the narrowing is by any tag the film carries');
    assert.equal(comedy.facets.genre.length, 3, 'and the facets still describe everything, not just the one result');

    assert.deepEqual(titles(browse(db, { genre: 'Uncategorised' })), ['Four'], 'the untagged films share one facet');
    assert.deepEqual(titles(browse(db, { genre: 'Thriller' })), ['Two'], 'the second tag still finds the film');
  } finally { done(); }
});

test('type is the two shelves, and the facets describe the shelf that is showing', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    film(movies, 'Arrival', { year: 2016 }); film(movies, 'Heat', { year: 1995 });
    const s = show(tv, 'Nightshade', { year: 2021 }); s.episode('Pilot', 1, 1);

    const all = browse(db);
    assert.deepEqual(all.facets.type, { movie: 2, series: 1 });
    assert.equal(all.type, 'all');

    const onlySeries = browse(db, { type: 'series' });
    assert.deepEqual(titles(onlySeries), ['Nightshade']);
    assert.equal(onlySeries.facets.type.movie, 0, 'the facets are the shelf, not the whole catalogue');

    assert.deepEqual(titles(browse(db, { type: 'movie' })), ['Arrival', 'Heat']);
    assert.deepEqual(titles(browse(db, { year: 2016 })), ['Arrival'], 'a year narrows in either shelf');
  } finally { done(); }
});

test('paging is reported, and a limit past the cap is clamped rather than honoured', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies');
    for (const t of ['A', 'B', 'C', 'D']) film(movies, t);
    const page = browse(db, { offset: 1, limit: 2 });
    assert.deepEqual(titles(page), ['B', 'C']);
    assert.equal(page.total, 4, 'the total is the whole shelf, not the page');
    assert.equal(browse(db, { limit: 9999 }).limit, 500, 'the cap holds');
    assert.equal(browse(db, { limit: 0 }).limit, 200, 'a nonsense limit is the default page, not an empty one');
    assert.equal(browse(db, { limit: -5 }).limit, 200, 'and so is a negative one');
  } finally { done(); }
});

test('a series page lists its seasons in order, and names an episode for the artwork', () => {
  const { db, lib, show, done } = fresh('videodyne-ond-');
  try {
    const tv = lib('Shows', 'tv');
    const s = show(tv, 'Nightshade', { genres: ['Horror'], poster: '/covers/show.jpg' });
    const late = s.episode('Late', 2, 1);
    const pilot = s.episode('Pilot', 1, 1, { poster: '/covers/pilot.jpg' });
    s.episode('Second', 1, 2);

    const page = series(db, s.id);
    assert.deepEqual(page.seasons.map((x) => x.season), [1, 2], 'season 1 before season 2, whatever the row ids');
    assert.deepEqual(page.seasons[0].episodes.map((e) => e.title), ['Pilot', 'Second']);
    assert.equal(page.episodes, 3);
    assert.deepEqual(page.genres, ['Horror']);

    // `/api/art/:id` looks the id up in `items`, so a show id here would name an unrelated film and
    // show the wrong picture - the one collision this page can cause by accident
    assert.equal(page.posterId, pilot, 'the episode that carries art');
    assert.notEqual(page.posterId, s.id, 'never the show id');
    assert.deepEqual(page.seasons[1].episodes.map((e) => e.title), ['Late'], 'season 2 keeps its own episode');
    assert.equal(series(db, 99999), null, 'a show that is not there is null, which the route answers as 404');
  } finally { done(); }
});

test('only films and episodes are in the catalogue: a track, clip, music video or talk slot is not a film', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-');
  try {
    const movies = lib('Films', 'movies'), radio = lib('Radio', 'radio'), tv = lib('Shows', 'tv');
    film(movies, 'Arrival');
    const other = (kind, i) => db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES (?,?,?,?,60,1)")
      .run(radio, kind, `/${kind}/${i}.mp4`, `${kind} ${i}`);
    other('track', 1); other('clip', 2); other('musicvideo', 3); other('talk', 4); other('ident', 5);
    const s = show(tv, 'Nightshade'); s.episode('Pilot', 1, 1);

    const q = browse(db);
    assert.deepEqual(titles(q).sort(), ['Arrival', 'Nightshade'], 'a channel-only item never becomes a film in the catalogue');
    assert.equal(q.total, 2);
  } finally { done(); }
});


test('a place round-trips for one viewer, and 95% finishes the file', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-pos-');
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { runtime: 6000, mtime: 100 });

    assert.deepEqual(recordProgress(db, { viewer: 'ana', item: id, position: 1200, duration: 6000 }),
      { position: 1200, done: false });
    const c = continueWatching(db, 'ana');
    assert.equal(c.total, 1);
    assert.deepEqual(c.items.map((r) => [r.id, r.kind, r.position, r.duration]), [[id, 'movie', 1200, 6000]]);

    // a place past the end is the end, not a second file
    assert.deepEqual(recordProgress(db, { viewer: 'ana', item: id, position: 7000, duration: 6000 }),
      { position: 6000, done: true });
    assert.equal(continueWatching(db, 'ana').total, 0, 'a finished file leaves the row');

    // watching it again from the start is the same row, and the flag comes back off
    assert.equal(recordProgress(db, { viewer: 'ana', item: id, position: 60, duration: 6000 }).done, false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM watch_state').get().n, 1);
    assert.equal(continueWatching(db, 'ana').items[0].position, 60);

    // no duration is no percentage: it stores the place and claims nothing
    assert.deepEqual(recordProgress(db, { viewer: 'ana', item: id, position: 90 }), { position: 90, done: false });
  } finally { done(); }
});

test('a second viewer keeps its own place on the same file', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-viewers-');
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { runtime: 6000, mtime: 100 });
    recordProgress(db, { viewer: 'ana', item: id, position: 1200, duration: 6000 });
    recordProgress(db, { viewer: 'ben', item: id, position: 400, duration: 6000 });

    assert.equal(continueWatching(db, 'ana').items[0].position, 1200);
    assert.equal(continueWatching(db, 'ben').items[0].position, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM watch_state').get().n, 2, 'one row each, not one row');
    assert.deepEqual(continueWatching(db, 'cy'), { items: [], total: 0 }, 'and nobody else has a row');
  } finally { done(); }
});

test('deleting the file takes its places with it', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-cascade-');
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { mtime: 100 });
    recordProgress(db, { viewer: 'ana', item: id, position: 100, duration: 6000 });
    db.prepare('DELETE FROM items WHERE id=?').run(id);
    // only because `openDb` turns the pragma on (`src/db.js:148`); a hand-built schema would pass this
    // test by leaving the row behind and proving nothing
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM watch_state').get().n, 0, 'the foreign key cascades');
  } finally { done(); }
});


test('a file that changed under the row reads back as unstarted, and keeps its place', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-mtime-');
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { runtime: 6000, mtime: 100 });
    recordProgress(db, { viewer: 'ana', item: id, position: 1200, duration: 6000 });
    assert.equal(continueWatching(db, 'ana').items[0].position, 1200);

    // the file was replaced: the stamped mtime no longer names the file the client was watching (Q3)
    db.prepare('UPDATE items SET mtime=200 WHERE id=?').run(id);
    const c = continueWatching(db, 'ana');
    assert.equal(c.total, 1, 'the row stays: it is something not started, not something that vanished');
    assert.equal(c.items[0].position, 0, 'and it does not pretend to know a place in a file it never saw');

    // a fresh report stamps the new mtime, so a place holds again
    recordProgress(db, { viewer: 'ana', item: id, position: 900, duration: 6000 });
    assert.equal(continueWatching(db, 'ana').items[0].position, 900);
  } finally { done(); }
});

test('the row is the eight newest unfinished files, and an episode is named as itself', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-continue-');
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    const ids = [];
    for (let i = 1; i <= 9; i++) ids.push(film(movies, `Film ${i}`, { runtime: 6000, mtime: 100 + i }));
    // seeded straight into the table: this case is about the read's order and its cap, not the write
    const put = db.prepare('INSERT INTO watch_state(viewer,item_id,position,duration,mtime,updated,done) VALUES (?,?,?,?,?,?,0)');
    ids.forEach((id, n) => put.run('ana', id, 60, 6000, 101 + n, 1000 + n));

    const c = continueWatching(db, 'ana');
    assert.equal(c.items.length, 8, 'eight, not nine');
    assert.equal(c.total, 9, 'and the count is the whole row, not the page');
    assert.deepEqual(c.items.map((r) => r.title),
      ['Film 9', 'Film 8', 'Film 7', 'Film 6', 'Film 5', 'Film 4', 'Film 3', 'Film 2'], 'newest first');

    // an episode resumes as the episode, with the series it belongs to named beside it
    const ep = show(tv, 'Nightshade').episode('Pilot', 1, 1, { mtime: 500 });
    recordProgress(db, { viewer: 'ana', item: ep, position: 300, duration: 1800 });
    const top = continueWatching(db, 'ana').items[0];
    assert.deepEqual([top.id, top.kind, top.title, top.showTitle, top.season, top.episode],
      [ep, 'episode', 'Pilot', 'Nightshade', 1, 1], 'not folded into the series, the way the catalogue folds it');

    // and something a client once played that is not a film or an episode is never offered to resume
    const radio = lib('Radio', 'radio');
    const track = Number(db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES (?,'track',?,'A Song',240,1)")
      .run(radio, '/track/1.mp4').lastInsertRowid);
    recordProgress(db, { viewer: 'ana', item: track, position: 30, duration: 240 });
    assert.equal(continueWatching(db, 'ana').items.some((r) => r.id === track), false);
  } finally { done(); }
});

test('the routes store a place, refuse a broken body, and answer 404 for a file that is not here', async () => {
  const { db, lib, film, done } = fresh('videodyne-ond-routes-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { runtime: 6000, mtime: 100 });
    const post = (payload) => app.inject({ method: 'POST', url: '/api/ondemand/progress', payload });
    const list = (query) => app.inject({ method: 'GET', url: `/api/ondemand/continue${query}` });

    const ok = await post({ viewer: 'ana', item: id, position: 1200, duration: 6000 });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { ok: true, position: 1200, done: false });

    assert.equal((await post({ item: id, position: 10 })).statusCode, 400, 'no viewer');
    assert.equal((await post({ viewer: '  ', item: id, position: 10 })).statusCode, 400, 'a blank viewer');
    assert.equal((await post({ viewer: 'ana', item: 'arrival', position: 10 })).statusCode, 400, 'no item id');
    assert.equal((await post({ viewer: 'ana', item: id, position: -1 })).statusCode, 400, 'a negative place');
    assert.equal((await post({ viewer: 'ana', item: id, position: 'soon' })).statusCode, 400, 'a place that is not a number');
    assert.equal((await post({ viewer: 'ana', item: 987654, position: 10 })).statusCode, 404, 'a file that is not here');

    const got = await list('?viewer=ana');
    assert.equal(got.statusCode, 200);
    assert.deepEqual(got.json().items.map((r) => [r.id, r.position, r.duration]), [[id, 1200, 6000]]);
    assert.equal((await list('')).statusCode, 400, 'the row needs a viewer too');
  } finally { await app.close(); done(); }
});

// A detail page opens one item, and the item may be the ninth one played: the continue list cannot answer
// that, so the single-row read is its own route with the same rules one level down (OND O5).
test('one item\'s place is read on its own, and a file nobody started is zeroes', async () => {
  const { db, lib, film, done } = fresh('videodyne-ond-place-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    const id = film(lib('Films', 'movies'), 'Arrival', { runtime: 6000, mtime: 100 });
    assert.deepEqual(positionOf(db, 'ana', id), { position: 0, duration: null, done: false }, 'nothing played yet');

    recordProgress(db, { viewer: 'ana', item: id, position: 1200, duration: 6000 });
    assert.deepEqual(positionOf(db, 'ana', id), { position: 1200, duration: 6000, done: false });
    assert.equal(positionOf(db, 'bo', id).position, 0, 'a place belongs to one viewer');

    const r = await app.inject({ method: 'GET', url: `/api/ondemand/progress?viewer=ana&item=${id}` });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { item: id, position: 1200, duration: 6000, done: false });

    assert.equal((await app.inject({ method: 'GET', url: `/api/ondemand/progress?item=${id}` })).statusCode, 400, 'a viewer is required, as on the write');
    assert.equal((await app.inject({ method: 'GET', url: '/api/ondemand/progress?viewer=ana&item=soon' })).statusCode, 400, 'an item id is required');

    // Q3, the same rule the list follows: the file changed under the row, so the row is not started
    db.prepare('UPDATE items SET mtime=? WHERE id=?').run(200, id);
    assert.equal(positionOf(db, 'ana', id).position, 0, 'a replaced file reads as not started');
  } finally { await app.close(); done(); }
});

