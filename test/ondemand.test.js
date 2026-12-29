import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../src/db.js';
import { artReply, ART_WIDTHS, THUMB_MAX_AGE, thumbArgs } from '../src/art.js';
import { browse, rows, series, continueWatching, positionOf, recordProgress, registerOnDemand, dayOf, shuffled, watchlistOf, addToWatchlist, removeFromWatchlist } from '../src/ondemand.js';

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
  const film = (library, title, o = {}) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,year,runtime,probed,genres,actors,plot,poster,mtime)
    VALUES (?,'movie',?,?,?,?,1,?,?,?,?,?)`).run(library, `/film/${library}-${title}.mkv`, title, o.year ?? null, o.runtime ?? 5400, JSON.stringify(o.genres || []), JSON.stringify(o.actors || []), o.plot ?? null, o.poster ?? null, o.mtime ?? null).lastInsertRowid);
  // a series with its episodes; `o.genres` is the show's own tags, `o.plot` its plot, `o.poster` its art
  const show = (library, name, o = {}) => {
    const id = Number(db.prepare("INSERT INTO shows(library_id,path,title,year,genres,studios,plot,poster) VALUES(?,?,?,?,?,?,?,?)")
      .run(library, `/${name}`, name, o.year ?? null, JSON.stringify(o.genres || []), JSON.stringify(o.studios || []), o.plot ?? null, o.poster ?? null).lastInsertRowid);
    const episode = (title, season, episode, e = {}) => Number(db.prepare(`INSERT INTO items(library_id,show_id,kind,path,title,season,episode,runtime,probed,genres,actors,plot,rating,mpaa,poster,mtime)
      VALUES (?,?,'episode',?,?,?,?,?,1,?,?,?,?,?,?,?)`).run(library, id, `/${name}/${title}.mkv`, title, season, episode, e.runtime ?? 1800, JSON.stringify(e.genres || []), JSON.stringify(e.actors || []), e.plot ?? null, e.rating ?? null, e.mpaa ?? null, e.poster ?? null, e.mtime ?? null).lastInsertRowid);
    return { id, episode };
  };
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { db, lib, film, show, done };
}

const titles = (q) => q.items.map((r) => r.title);

// S1: the catalogue is searchable from the server. A term is matched case-insensitively against a
// row's title, show title, genres, cast, plot and year, and it narrows the same type-scoped shelf the
// facets count - so a genre chip cannot empty the row while a search is up.
test('a search matches title, genre, cast, plot, year and show name, case-insensitively', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-search-');
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    film(movies, 'Arrival', { year: 2016, genres: ['Sci-Fi'], actors: [{ name: 'Amy Adams', role: 'Louise' }], plot: 'A linguist meets a heptapod.' });
    film(movies, 'Nightshade', { year: 2021, genres: ['Horror'], actors: [{ name: 'Mara Voss' }], plot: 'A garden that remembers.' });
    const s = show(tv, 'Harbor Lights', { year: 2020, genres: ['Drama'], plot: 'A town keeps its lighthouse.' });
    s.episode('Pilot', 1, 1, { actors: [{ name: 'Theo Grant' }] });

    assert.deepEqual(titles(browse(db, { q: 'arriv' })), ['Arrival'], 'a film title, case-insensitively');
    assert.deepEqual(titles(browse(db, { q: 'sci-fi' })), ['Arrival'], 'a genre');
    assert.deepEqual(titles(browse(db, { q: 'mara' })), ['Nightshade'], 'a cast name');
    assert.deepEqual(titles(browse(db, { q: 'heptapod' })), ['Arrival'], 'a plot');
    assert.deepEqual(titles(browse(db, { q: '2016' })), ['Arrival'], 'a year');
    assert.deepEqual(titles(browse(db, { q: 'harbor' })), ['Harbor Lights'], 'a show title');
    assert.deepEqual(titles(browse(db, { q: 'theo' })), ['Harbor Lights'], 'an episode cast on its series row');
    assert.deepEqual(titles(browse(db, { q: 'lighthouse' })), ['Harbor Lights'], 'the show plot');
    assert.equal(browse(db, { q: 'zzz' }).total, 0, 'nothing matches');
    assert.deepEqual(titles(browse(db, { q: 'arriv', sort: 'year' })), ['Arrival'], 'a term survives a sort');
    assert.deepEqual(titles(browse(db, { q: 'a', offset: 1, limit: 1 })), ['Harbor Lights'], 'and is paged like any other shelf');
    assert.equal(browse(db, { q: 'horror' }).facets.genre.some((g) => g.name === 'Horror'), true, 'the facets describe the searched shelf');
    assert.equal(browse(db, { q: '' }).total, 3, 'an empty term is no narrowing at all');
  } finally { done(); }
});

test('the catalogue route carries a search term', async () => {
  const { db, lib, film, done } = fresh('videodyne-ond-search-route-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    film(lib('Films', 'movies'), 'Arrival', { year: 2016 });
    const found = await app.inject({ method: 'GET', url: '/api/ondemand?q=arriv' });
    assert.equal(found.statusCode, 200);
    assert.deepEqual(found.json().items.map((r) => r.title), ['Arrival']);
    assert.equal((await app.inject({ method: 'GET', url: '/api/ondemand?q=nomatch' })).json().total, 0);
  } finally { await app.close(); done(); }
});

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

test('a series sums its episodes in whole seconds, whatever the probe measured', () => {
  // `items.runtime` is REAL, so the probe stores the `1834.518` seconds ffprobe measured, and a sum of nine
  // of those drifts (`16510.660000000002`). A client that reads a runtime as an integer cannot decode such a
  // payload at all - it refuses the whole screen, not the field - so the fold stays whole.
  const { db, lib, show, done } = fresh('videodyne-ond-secs-');
  try {
    const tv = lib('Shows', 'tv');
    const s = show(tv, 'Drift', { year: 2024 });
    s.episode('One', 1, 1, { runtime: 1834.518 });
    s.episode('Two', 1, 2, { runtime: 1834.518 });
    s.episode('Three', 1, 3, { runtime: 1834.521 });

    const row = browse(db).items.find((r) => r.kind === 'series');
    assert.equal(row.runtime, 5505, 'each episode is whole seconds before it is added');
    assert.ok(Number.isInteger(row.runtime), 'and the series answers an integer');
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
    const s = show(tv, 'Nightshade', { genres: ['Horror'], studios: ['A24'], plot: 'A garden that remembers.', poster: '/covers/show.jpg' });
    const late = s.episode('Late', 2, 1, { actors: [{ name: 'Mara Voss' }] });
    const pilot = s.episode('Pilot', 1, 1, { poster: '/covers/pilot.jpg', plot: 'The first night.', rating: 8.1, mpaa: 'TV-MA', actors: [{ name: 'Theo Grant' }] });
    s.episode('Second', 1, 2);

    const page = series(db, s.id);
    assert.deepEqual(page.seasons.map((x) => x.season), [1, 2], 'season 1 before season 2, whatever the row ids');
    assert.deepEqual(page.seasons[0].episodes.map((e) => e.title), ['Pilot', 'Second']);
    assert.equal(page.episodes, 3);
    assert.deepEqual(page.genres, ['Horror']);
    assert.deepEqual(page.studios, ['A24'], 'the series page shows the studio the scanner stored');
    assert.deepEqual(page.cast, ['Theo Grant', 'Mara Voss'], 'the cast is folded from the episodes, in season order');
    assert.equal(page.runtime, 5400, 'the series runtime is its episodes summed in whole seconds');
    assert.equal(page.seasons[0].episodes[0].plot, 'The first night.');
    assert.equal(page.seasons[0].episodes[0].rating, 8.1);
    assert.equal(page.seasons[0].episodes[0].mpaa, 'TV-MA');
    assert.deepEqual(page.seasons[0].episodes[0].cast, ['Theo Grant']);

    // `/api/art/:id` looks the id up in `items`, so a show id here would name an unrelated film and
    // show the wrong picture - the one collision this page can cause by accident
    assert.equal(page.posterId, pilot, 'the episode that carries art');
    assert.notEqual(page.posterId, s.id, 'never the show id');
    assert.deepEqual(page.seasons[1].episodes.map((e) => e.title), ['Late'], 'season 2 keeps its own episode');
    assert.equal(series(db, 99999), null, 'a show that is not there is null, which the route answers as 404');
  } finally { done(); }
});

test('the shows route answers the series metadata and every episode field', async () => {
  const { db, lib, show, done } = fresh('videodyne-ond-shows-route-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    const s = show(lib('Shows', 'tv'), 'Nightshade', { genres: ['Horror'], studios: ['A24'], year: 2021 });
    s.episode('Pilot', 1, 1, { plot: 'The first night.', rating: 8.1, mpaa: 'TV-MA', actors: [{ name: 'Theo Grant' }] });
    const r = await app.inject({ method: 'GET', url: `/api/shows/${s.id}` });
    assert.equal(r.statusCode, 200);
    const body = r.json();
    assert.deepEqual(body.studios, ['A24']);
    assert.deepEqual(body.cast, ['Theo Grant']);
    assert.equal(body.runtime, 1800);
    assert.equal(body.seasons[0].episodes[0].plot, 'The first night.');
    assert.equal(body.seasons[0].episodes[0].rating, 8.1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/shows/99999' })).statusCode, 404);
  } finally { await app.close(); done(); }
});

test('a starter pack is a channel, not a shelf: its films and series are not on it', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-starter-');
  try {
    const movies = lib('Films', 'movies'), pack = lib('Dragnet', 'starter'), packFilms = lib('B-Movie Bunker', 'starter');
    film(movies, 'Arrival');
    const packFilm = film(packFilms, 'Plan 9 from Outer Space');
    db.prepare('UPDATE items SET path=? WHERE id=?').run('https://archive.org/download/plan9/plan9.mp4', packFilm);
    const s = show(pack, 'Dragnet'); s.episode('The Human Bomb', 1, 1);

    const q = browse(db);
    assert.deepEqual(titles(q), ['Arrival'], 'a pack row is drawn on its channel, not on the On Demand shelf');
    assert.equal(q.total, 1);
    assert.deepEqual(q.facets.genre.map((g) => g.name), ['Uncategorised'], 'the shelf\'s facets are the shelf\'s rows');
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
    // only because `openDb` turns the pragma on (`src/db.js:207`); a hand-built schema would pass this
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

// The screens (ODHM). Two rails are rulings rather than taste: "recently added" is the scan's own insert
// order, because the row that was just inserted is the newest thing the library holds, and "recently
// released" is everything from the current year on, because that is what a person means by recent.
// The cases pin those two, the four-tile floor, and the fact that a screen only ever shows its own medium.

const railOf = (q, id) => q.rows.find((r) => r.id === id);

test('recently added leads with the file the scan just inserted, and a series ranks by its newest episode', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-rails-');
  try {
    const movies = lib('Films', 'movies');
    for (const title of ['One', 'Two', 'Three', 'Four']) film(movies, title);
    film(movies, 'Five', { genres: ['Drama'] });

    const added = railOf(rows(db, { screen: 'movies' }), 'added');
    assert.deepEqual(added.items.map((r) => r.title), ['Five', 'Four', 'Three', 'Two', 'One'],
      'the file inserted last leads the rail');
    assert.equal(added.scope.sort, 'added', 'and its See all is the same order, paged');
    assert.equal(titles(browse(db, { sort: 'added' }))[0], 'Five', 'the grid agrees with the rail');

    // a series arrived when its newest episode did, not when its first one did
    const tv = lib('Shows', 'tv');
    const shows = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name) => ({ name, s: show(tv, name) }));
    for (const { s } of shows) s.episode('Pilot', 1, 1);
    const tvAdded = () => railOf(rows(db, { screen: 'tv' }), 'added').items.map((r) => r.title);
    assert.deepEqual(tvAdded(), ['Delta', 'Charlie', 'Bravo', 'Alpha'], 'the series inserted last leads');

    const first = shows[0].s; // Alpha, made first and now oldest
    first.episode('One More', 1, 2);
    assert.deepEqual(tvAdded(), ['Alpha', 'Delta', 'Charlie', 'Bravo'], 'a new episode lifts its own series, and only it');
  } finally { done(); }
});

test('recently released is the current year and later, and the calendar is the only threshold', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-released-');
  try {
    const year = new Date().getFullYear();
    const movies = lib('Films', 'movies');
    film(movies, 'This year', { year });
    film(movies, 'Next year', { year: year + 1 });
    film(movies, 'Last year', { year: year - 1 });
    film(movies, 'No year', { year: null });

    const released = railOf(rows(db, { screen: 'movies' }), 'released');
    assert.deepEqual(released.items.map((r) => r.title), ['Next year', 'This year'], 'newest first, and nothing older');
    assert.equal(released.scope.sort, 'year', 'and See all is the newest-first grid');
    assert.equal(railOf(rows(db, { screen: 'movies' }), 'added').items.some((r) => r.title === 'No year'), true,
      'a film with no year is still recently added - it is only released that needs a year');
  } finally { done(); }
});

test('the films screen and the TV screen are disjoint, and Home is the only screen that carries both', () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-screens-');
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    for (const title of ['A Film', 'B Film', 'C Film', 'D Film']) film(movies, title, { genres: ['Drama'] });
    for (const name of ['A Show', 'B Show', 'C Show', 'D Show']) show(tv, name, { genres: ['Drama'] }).episode('Pilot', 1, 1);

    const kinds = (screen) => [...new Set(rows(db, { screen }).rows.flatMap((r) => r.items.map((i) => i.kind)))];
    assert.deepEqual(kinds('movies'), ['movie'], 'a films screen carries films and nothing else');
    assert.deepEqual(kinds('tv'), ['series'], 'a TV screen carries series, not their episodes');

    const home = rows(db, { screen: 'home' });
    assert.deepEqual(home.rows.filter((r) => r.kind === 'movie' || r.kind === 'series').map((r) => r.id),
      ['movies', 'tv'], 'Home carries the two doorways, in that order');
    assert.equal(railOf(home, 'genre:Drama').items.length, 8, 'and a genre rail spans both mediums there');

    assert.equal(rows(db, { screen: 'nonsense' }).screen, 'home', 'a screen nobody knows is Home');
  } finally { done(); }
});

test('a genre or a decade under four titles is not a shelf, and a decade groups its years', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-floor-');
  try {
    const movies = lib('Films', 'movies');
    for (const title of ['One', 'Two', 'Three']) film(movies, title, { genres: ['Horror'] });
    [['Delta', 1994], ['Bravo', 1995], ['Charlie', 1998], ['Alpha', 1999]]
      .forEach(([title, year]) => film(movies, title, { year, genres: ['Action'] }));

    const ids = rows(db, { screen: 'movies' }).rows.map((r) => r.id);
    assert.equal(ids.includes('genre:Horror'), false, 'three films is a row, not a shelf');
    assert.equal(ids.includes('genre:Action'), true, 'four is a shelf');
    assert.equal(ids.includes('decade:1990'), true);

    const day = '2026-12-04';
    const nineties = railOf(rows(db, { screen: 'movies', day }), 'decade:1990');
    assert.deepEqual(nineties.items.map((r) => r.title).sort(), ['Alpha', 'Bravo', 'Charlie', 'Delta'],
      'a decade rail holds its own four, in whatever order the day gave them');
    assert.deepEqual(railOf(rows(db, { screen: 'movies', day }), 'decade:1990').items.map((r) => r.title),
      nineties.items.map((r) => r.title), 'and the same day answers the same shelf twice');
    assert.deepEqual(browse(db, { decade: 1990 }).items.map((r) => r.title), ['Alpha', 'Bravo', 'Charlie', 'Delta'],
      'and its See all narrows the grid to the same four, which the grid still sorts by title');
  } finally { done(); }
});

// The shelves a viewer browses are shuffled from the day (ODPL A2/D2), and the four rails whose order *is*
// their meaning are not: an "added" rail in a random order is a rail that has stopped being recently added.
test('the shelves shuffle from the day, and the rails with a meaning keep their order', () => {
  const { db, lib, film, done } = fresh('videodyne-ond-shuffle-');
  try {
    const movies = lib('Films', 'movies');
    const titles = Array.from({ length: 12 }, (_, i) => `Film ${String(i + 1).padStart(2, '0')}`);
    titles.forEach((t) => film(movies, t, { year: 1999, genres: ['Action'] }));

    const shelf = (day) => railOf(rows(db, { screen: 'movies', day }), 'decade:1990').items.map((r) => r.title);
    const one = shelf('2026-12-04');
    assert.deepEqual(shelf('2026-12-04'), one, 'the same day gives every viewer, and every reload, the same shelf');
    assert.notDeepEqual(shelf('2026-12-05'), one, 'and the next day gives another one');
    assert.deepEqual([...one].sort(), titles, 'while holding exactly the same titles, so nothing is gained or lost');

    const added = railOf(rows(db, { screen: 'movies', day: '2026-12-04' }), 'added').items.map((r) => r.title);
    assert.deepEqual(added, titles.slice().reverse(), 'recently added is still the scan order, newest file first');
    assert.deepEqual(railOf(rows(db, { screen: 'movies', day: '2026-12-05' }), 'added').items.map((r) => r.title), added,
      'and no day shuffles it');
  } finally { done(); }
});

test('a shuffle is decided by its seed, and never loses or reorders what it was given', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(shuffled(list, 'x'), shuffled(list, 'x'), 'one seed, one order - everywhere');
  assert.deepEqual([...shuffled(list, 'x')].sort(), list, 'every title survives it');
  assert.deepEqual(list, ['a', 'b', 'c', 'd', 'e'], 'and the list it was handed is not reordered in place');
  assert.deepEqual(shuffled([], 'x'), [], 'nothing shuffles to nothing');
  assert.deepEqual(shuffled(['only'], 'x'), ['only'], 'and one title has nowhere to go');
  assert.match(dayOf(new Date(2026, 11, 4, 23, 59).getTime()), /^2026-12-04$/, 'the day is the local date, not UTC');
});

test('the rails route answers a screen, and a continue rail holds only what that screen plays', async () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-rows-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    const f = film(movies, 'Arrival', { runtime: 6000, mtime: 100 });
    const ep = show(tv, 'Nightshade').episode('Pilot', 1, 1, { mtime: 100 });
    recordProgress(db, { viewer: 'ana', item: f, position: 60, duration: 6000 });
    recordProgress(db, { viewer: 'ana', item: ep, position: 60, duration: 1800 });
    const get = (q) => app.inject({ method: 'GET', url: `/api/ondemand/rows?${q}` });

    const home = await get('viewer=ana');
    assert.equal(home.statusCode, 200);
    assert.equal(home.json().screen, 'home');
    assert.deepEqual(railOf(home.json(), 'continue').items.map((r) => r.id).sort(), [f, ep].sort(),
      'Home resumes both mediums');

    assert.deepEqual(railOf((await get('screen=movies&viewer=ana')).json(), 'continue').items.map((r) => r.kind),
      ['movie'], 'the films screen never offers an episode');
    assert.deepEqual(railOf((await get('screen=tv&viewer=ana')).json(), 'continue').items.map((r) => r.kind),
      ['episode'], 'and the TV screen never offers a film');

    assert.equal((await get('screen=nowhere')).json().screen, 'home', 'an unknown screen is Home, not a 400');
    assert.equal((await get('screen=movies')).json().rows.some((r) => r.id === 'continue'), false,
      'no viewer, no place: the rail is absent rather than empty');
  } finally { await app.close(); done(); }
});




// S3: the watchlist is the household's by default and a named viewer keeps its own list beside it. It is
// keyed by the same opaque viewer id as watch_state, but the server defaults a missing viewer to `house`
// (the owner's ruling, 2026-12-23) so the On Demand client reaches one shared list without accounts.
test('a watchlist title round-trips, stays on a fresh server, and follows its viewer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-ond-watch-'));
  let db = openDb(dir);
  try {
    const movies = Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES (?,?,?)')
      .run('Films', '/films-watch', 'movies').lastInsertRowid);
    const film = (title) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,probed)
      VALUES (?,'movie',?,?,1)`).run(movies, `/film/${title}.mkv`, title).lastInsertRowid);
    const a = film('Arrival'), b = film('Heat');

    assert.deepEqual(watchlistOf(db), { items: [], total: 0 }, 'nothing saved yet');
    assert.deepEqual(addToWatchlist(db, { item: a }), { item: a, watchlisted: true });
    assert.deepEqual(addToWatchlist(db, { item: a }), { item: a, watchlisted: true }, 'adding twice is one save');
    assert.deepEqual(watchlistOf(db).items.map((r) => r.title), ['Arrival'], 'the default list is the household');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM watchlist').get().n, 1, 'a second add is not a second row');

    addToWatchlist(db, { viewer: 'ana', item: b });
    assert.deepEqual(watchlistOf(db, 'ana').items.map((r) => r.title), ['Heat'], 'a second viewer has a separate list');
    assert.deepEqual(watchlistOf(db).items.map((r) => r.title), ['Arrival'], 'and the household list is untouched');

    db.close();
    db = openDb(dir);
    assert.deepEqual(watchlistOf(db).items.map((r) => r.title), ['Arrival'], 'the save survives a fresh server');
    assert.deepEqual(watchlistOf(db, 'ana').items.map((r) => r.title), ['Heat']);

    assert.deepEqual(removeFromWatchlist(db, { item: a }), { item: a, watchlisted: false });
    assert.deepEqual(watchlistOf(db).items, [], 'removing takes it out');
    assert.deepEqual(removeFromWatchlist(db, { item: a }), { item: a, watchlisted: false }, 'a second remove is not an error');
  } finally {
    try { db.close(); } catch { /* closed before the reopen when the test ran through */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the watchlist routes add, list and remove, and the Watchlist rail folds into the screens', async () => {
  const { db, lib, film, show, done } = fresh('videodyne-ond-watch-route-');
  const app = Fastify();
  registerOnDemand(app, db);
  try {
    const movies = lib('Films', 'movies'), tv = lib('Shows', 'tv');
    const a = film(movies, 'Arrival', { runtime: 6000 });
    const b = film(movies, 'Heat', { runtime: 6000 });
    const ep = show(tv, 'Nightshade').episode('Pilot', 1, 1);
    const add = (payload) => app.inject({ method: 'POST', url: '/api/ondemand/watchlist', payload });
    const list = (q) => app.inject({ method: 'GET', url: `/api/ondemand/watchlist${q}` });
    const del = (q) => app.inject({ method: 'DELETE', url: `/api/ondemand/watchlist${q}` });

    assert.deepEqual((await list('')).json().items, [], 'the household list starts empty');
    const ok = await add({ item: a });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { ok: true, item: a, watchlisted: true });
    await add({ item: ep });
    assert.deepEqual((await list('')).json().items.map((r) => r.title), ['Pilot', 'Arrival'], 'newest save first');

    assert.equal((await add({ viewer: 'ana', item: b })).statusCode, 200);
    assert.deepEqual((await list('?viewer=ana')).json().items.map((r) => r.title), ['Heat'],
      'an explicit viewer gets a separate list');
    assert.deepEqual((await list('')).json().items.map((r) => r.title), ['Pilot', 'Arrival'],
      'and the household list stays its own');

    assert.equal((await add({ item: 'arrival' })).statusCode, 400, 'item must be an id');
    assert.equal((await add({ item: 987654 })).statusCode, 404, 'an item the library does not hold');
    assert.equal((await add({ viewer: 'x'.repeat(65), item: a })).statusCode, 400, 'a viewer id is 64 characters at most');

    const home = (await app.inject({ method: 'GET', url: '/api/ondemand/rows?screen=home' })).json();
    assert.deepEqual(railOf(home, 'watchlist').items.map((r) => r.title), ['Pilot', 'Arrival'],
      'the household watchlist is a rail on Home');
    const films = (await app.inject({ method: 'GET', url: '/api/ondemand/rows?screen=movies' })).json();
    assert.deepEqual(railOf(films, 'watchlist').items.map((r) => r.title), ['Arrival'],
      'the films screen keeps only its films');
    const anaHome = (await app.inject({ method: 'GET', url: '/api/ondemand/rows?screen=home&watchviewer=ana' })).json();
    assert.deepEqual(railOf(anaHome, 'watchlist').items.map((r) => r.title), ['Heat'],
      'an explicit watchviewer gets its own rail');
    const anaTv = (await app.inject({ method: 'GET', url: '/api/ondemand/rows?screen=tv&watchviewer=ana' })).json();
    assert.equal(anaTv.rows.some((r) => r.id === 'watchlist'), false, 'ana saved a film, so the TV screen has no watchlist rail');

    const rm = await del(`?item=${a}`);
    assert.equal(rm.statusCode, 200);
    assert.deepEqual(rm.json(), { ok: true, item: a, watchlisted: false });
    assert.deepEqual((await list('')).json().items.map((r) => r.title), ['Pilot'], 'removing takes it out');
    assert.equal((await del('?item=soon')).statusCode, 400, 'a removal names an item id');
  } finally { await app.close(); done(); }
});

test('the catalogue says whether each row has a file, by the rule the vod routes serve by', () => {
  // #198: a row whose file is gone, whose path is a stream address, or who never had one used to look
  // exactly like a playable one until the click came back `404`. The stamp is `/vod/:id`'s own rule
  // (`fileAt`), asked once per row, and it is additive - nothing that was in the row moved.
  const { db, lib, done } = fresh('videodyne-ond-file-');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-ond-shelf-'));
  try {
    fs.writeFileSync(path.join(root, 'there.mkv'), 'x');
    fs.writeFileSync(path.join(root, 'half-two.mkv'), 'x');
    const shelf = Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run('Shelf', root, 'movies').lastInsertRowid);
    const film = (name, title) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,probed)
      VALUES (?,'movie',?,?,1)`).run(shelf, name, title).lastInsertRowid);
    const there = film(path.join(root, 'there.mkv'), 'There');
    const gone = film(path.join(root, 'gone.mkv'), 'Gone');
    const elsewhere = film(path.join(os.tmpdir(), 'videodyne-ond-outside.mkv'), 'Outside');
    // a stream address in a library of its own: no file can sit behind one, whatever the folder holds
    const stream = Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,probed)
      VALUES (?,'movie','yt:dQw4w9WgXcQ','URL',1)`).run(lib('Streams', 'youtube')).lastInsertRowid);
    // a series plays when one of its episodes does, and is dead when none of them can
    const half = Number(db.prepare('INSERT INTO shows(library_id,path,title) VALUES(?,?,?)').run(shelf, path.join(root, 'half'), 'Half').lastInsertRowid);
    const none = Number(db.prepare('INSERT INTO shows(library_id,path,title) VALUES(?,?,?)').run(shelf, path.join(root, 'none'), 'None').lastInsertRowid);
    const episode = (showId, name, title) => db.prepare(`INSERT INTO items(library_id,show_id,kind,path,title,season,episode,probed)
      VALUES (?,?,'episode',?,?,1,1,1)`).run(shelf, showId, path.join(root, name), title);
    episode(half, 'half-one.mkv', 'One');
    episode(half, 'half-two.mkv', 'Two');
    episode(none, 'none-one.mkv', 'One');

    const byId = new Map(browse(db, { limit: 500 }).items.map((r) => [r.id, r]));
    assert.equal(byId.get(there).file, true, 'a file inside its own library plays');
    assert.equal(byId.get(gone).file, false, 'a file deleted since the scan does not');
    assert.equal(byId.get(elsewhere).file, false, 'and a path outside the shelf never does, even when it exists');
    assert.equal(byId.get(stream).file, false, 'a stream address is not a file');
    assert.equal(byId.get(half).file, true, 'a series plays when one episode does');
    assert.equal(byId.get(none).file, false, 'and not when none of them can');
    // the rest of the row is untouched: `newest` and `file` are additions, not a new shape
    assert.deepEqual(Object.keys(byId.get(there)).sort(),
      ['episodes', 'file', 'genres', 'id', 'key', 'kind', 'newest', 'posterId', 'runtime', 'title', 'year']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    done();
  }
});

function artFixture(prefix = 'videodyne-art-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const media = path.join(dir, 'media');
  fs.mkdirSync(media);
  const db = openDb(dir);
  const lib = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Films',?,'movies')").run(media).lastInsertRowid);
  const src = path.join(media, 'poster.jpg');
  fs.writeFileSync(src, Buffer.from('original-poster'));
  const film = Number(db.prepare("INSERT INTO items(library_id,kind,path,title,poster) VALUES (?,'movie',?,?,?)")
    .run(lib, path.join(media, 'film.mkv'), 'Film', src).lastInsertRowid);
  const show = Number(db.prepare('INSERT INTO shows(library_id,path,title,poster) VALUES (?,?,?,?)')
    .run(lib, path.join(media, 'Show'), 'Show', src).lastInsertRowid);
  const episode = Number(db.prepare("INSERT INTO items(library_id,show_id,kind,path,title,season,episode) VALUES (?,?,'episode',?,?,1,1)")
    .run(lib, show, path.join(media, 'episode.mkv'), 'Pilot').lastInsertRowid);
  const renderer = () => {
    let calls = 0;
    const render = async ({ width, out }) => {
      calls += 1;
      fs.writeFileSync(out, Buffer.from(`thumb-${width}-${calls}`));
      return true;
    };
    return { render, calls: () => calls };
  };
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, media, db, film, episode, src, renderer, done };
}

function artApp(db, opts) {
  const app = Fastify();
  app.get('/api/art/:id', (req, reply) => artReply(req, reply, db, opts));
  return app;
}

test('art serves the original without w, and a missing poster is 404', async () => {
  const { dir, db, film, episode, renderer, done } = artFixture();
  const r = renderer();
  const app = artApp(db, { configDir: dir, render: r.render });
  try {
    const plain = await app.inject({ method: 'GET', url: `/api/art/${film}` });
    assert.equal(plain.statusCode, 200);
    assert.equal(plain.headers['content-type'], 'image/jpeg');
    assert.equal(plain.headers['cache-control'], 'public, max-age=86400');
    assert.equal(plain.rawPayload.toString(), 'original-poster');
    assert.equal((await app.inject({ method: 'GET', url: '/api/art/99999' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: `/api/art/${episode}` })).statusCode, 200, 'an episode serves its show poster');
    assert.equal(r.calls(), 0, 'no width, no resize');
  } finally { await app.close(); done(); }
});

test('art?w=240 renders a thumbnail once, serves it from cache with an ETag, and re-renders when the source mtime changes', async () => {
  const { dir, db, film, src, renderer, done } = artFixture();
  const r = renderer();
  const app = artApp(db, { configDir: dir, render: r.render });
  try {
    assert.deepEqual([...ART_WIDTHS], [240, 480], 'the closed set is the two tile widths');
    const first = await app.inject({ method: 'GET', url: `/api/art/${film}?w=240` });
    assert.equal(first.statusCode, 200);
    assert.equal(first.headers['content-type'], 'image/jpeg');
    assert.equal(first.headers['cache-control'], `public, max-age=${THUMB_MAX_AGE}`);
    assert.ok(first.headers.etag, 'the thumbnail carries an ETag');
    assert.equal(first.rawPayload.toString(), 'thumb-240-1');
    assert.equal(r.calls(), 1, 'one ffmpeg render for the first request');
    const target = path.join(dir, 'covers', 'thumbs', `${film}-240.jpg`);
    assert.equal(fs.existsSync(target), true, 'the thumbnail is written under covers/thumbs');

    const second = await app.inject({ method: 'GET', url: `/api/art/${film}?w=240` });
    assert.equal(second.rawPayload.toString(), 'thumb-240-1');
    assert.equal(second.headers.etag, first.headers.etag);
    assert.equal(r.calls(), 1, 'the second request reuses the cached file');
    const notModified = await app.inject({ method: 'GET', url: `/api/art/${film}?w=240`, headers: { 'if-none-match': first.headers.etag } });
    assert.equal(notModified.statusCode, 304, 'a matching ETag answers 304');
    assert.equal(r.calls(), 1);

    fs.utimesSync(target, new Date(2000, 0, 1), new Date(2000, 0, 1));
    fs.utimesSync(src, new Date(2001, 0, 1), new Date(2001, 0, 1));
    const changed = await app.inject({ method: 'GET', url: `/api/art/${film}?w=240` });
    assert.equal(changed.rawPayload.toString(), 'thumb-240-2', 'a newer source mtime regenerates the thumbnail');
    assert.equal(r.calls(), 2);
    assert.notEqual(changed.headers.etag, first.headers.etag);
    // the ETag names the source the thumbnail was cut from, not the file's own mtime: touching the cache
    // file is not a new picture, and two renders in one millisecond are not one picture either
    fs.utimesSync(target, new Date(2010, 0, 1), new Date(2010, 0, 1));
    const stillFresh = await app.inject({ method: 'GET', url: `/api/art/${film}?w=240`, headers: { 'if-none-match': changed.headers.etag } });
    assert.equal(stillFresh.statusCode, 304, 'a cache file touched by something else is the same picture');
    await app.inject({ method: 'GET', url: `/api/art/${film}?w=240` });
    assert.equal(r.calls(), 2, 'and the fresh file is cached again until the next source change');
  } finally { await app.close(); done(); }
});

test('art ignores an unknown width and a failed resize falls back to the original, never a 404', async () => {
  const { dir, media, db, film, renderer, done } = artFixture();
  const r = renderer();
  const app = artApp(db, { configDir: dir, render: r.render });
  try {
    const unknown = await app.inject({ method: 'GET', url: `/api/art/${film}?w=999` });
    assert.equal(unknown.statusCode, 200);
    assert.equal(unknown.rawPayload.toString(), 'original-poster');
    assert.equal(r.calls(), 0, 'a width outside the closed set is not resized');

    const png = path.join(media, 'poster.png');
    fs.writeFileSync(png, Buffer.from('original-png'));
    const lib = db.prepare('SELECT library_id FROM items WHERE id=?').get(film).library_id;
    const broken = Number(db.prepare("INSERT INTO items(library_id,kind,path,title,poster) VALUES (?,'movie',?,?,?)")
      .run(lib, path.join(media, 'broken.mkv'), 'Broken', png).lastInsertRowid);
    const fail = artApp(db, { configDir: dir, render: async () => false });
    try {
      const fallback = await fail.inject({ method: 'GET', url: `/api/art/${broken}?w=240` });
      assert.equal(fallback.statusCode, 200, 'a failed resize is still a working poster');
      assert.equal(fallback.headers['content-type'], 'image/png', 'the original type is kept');
      assert.equal(fallback.rawPayload.toString(), 'original-png');
    } finally { await fail.close(); }
  } finally { await app.close(); done(); }
});

test('thumbnail args ask ffmpeg for one JPEG frame at the asked width', () => {
  const args = thumbArgs('in.jpg', 240, 'out.jpg');
  assert.ok(args.includes('scale=240:-2:flags=lanczos'));
  assert.equal(args[args.indexOf('-frames:v') + 1], '1');
  assert.equal(args.at(-1), 'out.jpg');
  assert.ok(args.includes('-nostdin'));
});

