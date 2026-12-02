// The library as a catalogue, beside the schedule rather than inside it.
//
// Everything a channel does starts from a library item: the planner decides *when* it airs, and the
// guide only ever shows what is airing now or next. This module is the other reading of the same two
// tables - `shows` and `items` - and the reason it is its own file is that a channel filter is a
// predicate over a *channel*, so an On Demand view cannot be a chip in `public/app.js`'s FILTERS: it
// lists files, and a file has no channel, no start and no end.
//
// What it answers is deliberately small, because a second media server is what the scope ruling this
// replaced was protecting against: a list, a series, and the facets the client draws its own chips
// from. No schedule row is read and none is written (plan OND, Q2), so an on-demand play cannot
// disturb what is airing for everyone else.
//
// The routes live in a register function rather than in server.js for the reason src/guide.js gives:
// server.js listens at import, so a register function is the only shape a test can drive without
// binding a port.

/** The catalogue is paged: a library of thousands of films must not arrive in one answer. */
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 200;

// Genres are JSON arrays on the row (src/db.js), and node:sqlite cannot be assumed to carry JSON1, so
// the arrays are read here and the facets are counted in JS. A library large enough for that to hurt
// is a library that wants an index and SQL facets; until then one pass is the cheaper thing to keep
// correct.
const listOf = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []; } catch { return []; } };

/**
 * Every film and every series the catalogue holds, ungrouped by channel.
 * A film is one row; episodes collapse into the series they belong to, because that is the thing a
 * person picks ("Go to Series"), and the series page is what lists the episodes.
 */
function catalogue(db) {
  const movies = db.prepare(`SELECT i.id, i.title, i.year, i.genres, i.runtime, i.poster,
      s.title AS show_title, s.poster AS show_poster
    FROM items i LEFT JOIN shows s ON s.id=i.show_id WHERE i.kind='movie'`).all();

  const episodes = db.prepare(`SELECT i.id, i.title, i.year, i.genres, i.runtime, i.poster,
      s.id AS show_id, s.title AS show_title, s.year AS show_year, s.genres AS show_genres, s.poster AS show_poster
    FROM items i JOIN shows s ON s.id=i.show_id WHERE i.kind='episode'
    ORDER BY s.title COLLATE NOCASE, i.season, i.episode, i.id`).all();

  const rows = movies.map((r) => ({
    key: `m${r.id}`, kind: 'movie', id: r.id, title: r.title || r.show_title || 'Untitled',
    year: r.year, genres: listOf(r.genres), runtime: r.runtime || 0, episodes: 0,
    // `/api/art/:id` serves the item's poster and falls back to its show's, so a film names itself
    posterId: r.poster || r.show_poster ? r.id : null,
  }));

  const byShow = new Map();
  for (const e of episodes) {
    let s = byShow.get(e.show_id);
    if (!s) {
      s = {
        key: `s${e.show_id}`, kind: 'series', id: e.show_id, title: e.show_title || 'Untitled',
        year: e.show_year || e.year, genres: listOf(e.show_genres), runtime: 0, episodes: 0,
        // an **episode** id, never the show id: `/api/art/:id` looks up `items`, so a show id would
        // name an unrelated item and show the wrong picture
        posterId: null, _first: e.id,
      };
      byShow.set(e.show_id, s);
    }
    s.episodes++;
    s.runtime += e.runtime || 0;
    if (!s.genres.length) s.genres = listOf(e.genres);
    if (s.posterId == null && (e.poster || e.show_poster)) s.posterId = e.id;
  }
  for (const s of byShow.values()) { s.posterId ??= s._first; delete s._first; }
  rows.push(...byShow.values());
  return rows;
}

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id;

const SORTS = {
  title: byTitle,
  year: (a, b) => (b.year || 0) - (a.year || 0) || byTitle(a, b),
  // an untagged row sorts last rather than first: '\uffff' is past every real genre name
  genre: (a, b) => (a.genres[0] || '\uffff').localeCompare(b.genres[0] || '\uffff', undefined, { sensitivity: 'base' }) || byTitle(a, b),
};

const UNTAGGED = 'Uncategorised';

function tally(rows, of) {
  const n = new Map();
  for (const r of rows) for (const v of of(r)) n.set(v, (n.get(v) || 0) + 1);
  return n;
}

/**
 * The catalogue as the client asks for it.
 * `q`: { sort: title|year|genre, type: movie|series, genre, year, offset, limit }
 * -> { items, total, sort, type, offset, limit, facets: { genre, year, type } }
 *
 * The facets describe the **type-scoped** set, before the genre and year narrowing, so choosing a
 * genre does not collapse the chip row to one entry - the fault the channel chips avoid by counting
 * over `allChannels` rather than the visible list (public/app.js:74).
 */
export function browse(db, q = {}) {
  const type = q.type === 'series' ? 'series' : q.type === 'movie' ? 'movie' : null;
  const sort = SORTS[q.sort] ? q.sort : 'title';
  const scoped = catalogue(db).filter((r) => !type || r.kind === type);

  const years = tally(scoped, (r) => (r.year ? [r.year] : []));
  const genres = tally(scoped, (r) => (r.genres.length ? [r.genres[0]] : [UNTAGGED]));

  let rows = scoped;
  if (q.genre) rows = rows.filter((r) => (q.genre === UNTAGGED ? !r.genres.length : r.genres.includes(q.genre)));
  if (q.year) rows = rows.filter((r) => String(r.year || '') === String(q.year));
  rows = rows.slice().sort(SORTS[sort]);

  const offset = Math.max(0, Math.trunc(Number(q.offset)) || 0);
  // a limit that is not a positive integer is the default, not one and not none: `?limit=0` arrives
  // from a client that did not mean to ask for an empty page
  const asked = Math.trunc(Number(q.limit));
  const limit = Math.min(MAX_LIMIT, asked > 0 ? asked : DEFAULT_LIMIT);
  return {
    items: rows.slice(offset, offset + limit),
    total: rows.length, sort, type: type || 'all', offset, limit,
    facets: {
      genre: [...genres].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name)),
      year: [...years].map(([year, n]) => ({ year, n })).sort((a, b) => b.year - a.year),
      type: { movie: scoped.filter((r) => r.kind === 'movie').length, series: scoped.filter((r) => r.kind === 'series').length },
    },
  };
}

/**
 * One series with its seasons, for the page behind "Go to Series": the metadata the row already
 * carries, plus every episode in season/episode order. -> null when there is no such show.
 */
export function series(db, id) {
  const s = db.prepare('SELECT * FROM shows WHERE id=?').get(id);
  if (!s) return null;
  const eps = db.prepare(`SELECT id, title, plot, year, rating, mpaa, runtime, season, episode, aired, poster
    FROM items WHERE show_id=? AND kind='episode' ORDER BY season, episode, id`).all(s.id);
  const seasons = [];
  for (const e of eps) {
    const n = e.season ?? 0;
    let bucket = seasons.find((x) => x.season === n);
    if (!bucket) seasons.push(bucket = { season: n, episodes: [] });
    bucket.episodes.push({ id: e.id, title: e.title || 'Untitled', plot: e.plot || '', year: e.year, rating: e.rating, mpaa: e.mpaa, runtime: e.runtime || 0, season: e.season, episode: e.episode, aired: e.aired || '' });
  }
  const firstWithArt = eps.find((e) => e.poster) || eps[0];
  return {
    id: s.id, title: s.title || 'Untitled', plot: s.plot || '', year: s.year, rating: s.rating, mpaa: s.mpaa,
    genres: listOf(s.genres), studios: listOf(s.studios), episodes: eps.length,
    // `/api/art/:id` is item-keyed, so the page asks for an episode that carries art; when none does it
    // asks for the first one and the route falls back to the show poster
    posterId: firstWithArt?.id ?? null,
    seasons,
  };
}

/**
 * The two read routes. `/api/items/:id` and `/api/art/:id` already answer the detail page's metadata
 * and picture, so only what they cannot express is new here: a list, and a series with its seasons.
 * The position routes land with the table they read (OND O2), so nothing here guesses at one.
 */
export function registerOnDemand(app, db) {
  app.get('/api/ondemand', (req) => browse(db, req.query || {}));
  app.get('/api/shows/:id', (req, reply) => {
    const s = series(db, req.params.id);
    if (!s) return reply.code(404).send({ error: 'no such series' });
    return s;
  });
}

