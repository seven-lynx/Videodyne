import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { browse, series } from '../src/ondemand.js';

// The On Demand view reads the same two tables the guide does, but nothing it shows ever went through
// `programmes`: a film is a row in `items`, and a series is the `shows` row its episodes hang from.
// So the things worth pinning are the ones a channel-shaped reading gets wrong - an episode listed as
// if it were a film, a show id used as an item id for the artwork, and a facet that collapses as soon
// as a chip is chosen (the bug `public/app.js:74` avoids by counting over `allChannels`).

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const db = openDb(dir);
  const lib = (name, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `/${type}-${name}`, type).lastInsertRowid);
  const film = (library, title, o = {}) => Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,year,runtime,probed,genres,poster)
    VALUES (?,'movie',?,?,?,?,1,?,?)`).run(library, `/film/${library}-${title}.mkv`, title, o.year ?? null, o.runtime ?? 5400, JSON.stringify(o.genres || []), o.poster ?? null).lastInsertRowid);
  // a series with its episodes; `o.genres` is the show's own tags, `o.poster` the show's art
  const show = (library, name, o = {}) => {
    const id = Number(db.prepare("INSERT INTO shows(library_id,path,title,year,genres,poster) VALUES(?,?,?,?,?,?)")
      .run(library, `/${name}`, name, o.year ?? null, JSON.stringify(o.genres || []), o.poster ?? null).lastInsertRowid);
    const episode = (title, season, episode, e = {}) => Number(db.prepare(`INSERT INTO items(library_id,show_id,kind,path,title,season,episode,runtime,probed,genres,poster)
      VALUES (?,?,'episode',?,?,?,?,?,1,?,?)`).run(library, id, `/${name}/${title}.mkv`, title, season, episode, e.runtime ?? 1800, JSON.stringify(e.genres || []), e.poster ?? null).lastInsertRowid);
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

