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

import { fileAt } from './vod.js';

/** The catalogue is paged: a library of thousands of films must not arrive in one answer. */
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 200;

// Genres are JSON arrays on the row (src/db.js), and node:sqlite cannot be assumed to carry JSON1, so
// the arrays are read here and the facets are counted in JS. A library large enough for that to hurt
// is a library that wants an index and SQL facets; until then one pass is the cheaper thing to keep
// correct.
const listOf = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []; } catch { return []; } };
// `actors` is `{name, role}` on a scanned row and a bare name on a hand-written one (src/nfo.js, src/scanner.js).
const namesOf = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.map((x) => (typeof x === 'string' ? x : x?.name)).filter((x) => typeof x === 'string' && x) : []; } catch { return []; } };

/**
 * The words a catalogue row answers a search with. Kept out of the row's own keys so the JSON the
 * routes answer is unchanged: an entry still parses to the same shape a client already reads.
 */
const searchable = (row, parts) => {
  const text = parts.flat(Infinity).filter((x) => x != null && x !== '').join(' ').toLowerCase();
  Object.defineProperty(row, '_search', { value: text, enumerable: false });
  return row;
};


/**
 * Every film and every series the catalogue holds, ungrouped by channel.
 * A film is one row; episodes collapse into the series they belong to, because that is the thing a
 * person picks ("Go to Series"), and the series page is what lists the episodes.
 */
function catalogue(db) {
  // `l.path` comes along with every row so the catalogue can answer "is there a file behind this?" with the
  // rule `/vod/` serves by (`fileAt`, src/vod.js) rather than a second copy of it (#198). It costs one
  // `statSync` per row, on a join the row already had.
  //
  // A starter pack is a channel, not a shelf (`docs/STARTER.md:1-14`): its rows are archive.org URLs, and
  // `/vod/` serves a path inside a library root, so a pack row on this shelf is a card with Artwork, no
  // plot and no Play. Excluded rather than given a URL play path - the pack already airs on its channel,
  // and the phone app plays its own catalog without a server at all. The join keeps a row whose library
  // row is gone (`l` NULL), which is a scan's business to reconcile, not the shelf's to hide.
  const movies = db.prepare(`SELECT i.id, i.title, i.year, i.genres, i.runtime, i.poster, i.path, i.plot, i.actors,
      l.path AS lib_root, s.title AS show_title, s.poster AS show_poster
    FROM items i LEFT JOIN shows s ON s.id=i.show_id LEFT JOIN libraries l ON l.id=i.library_id
    WHERE i.kind='movie' AND (l.type IS NULL OR l.type <> 'starter')`).all();

  const episodes = db.prepare(`SELECT i.id, i.title, i.year, i.genres, i.runtime, i.poster, i.path, i.plot, i.actors,
      l.path AS lib_root, s.id AS show_id, s.title AS show_title, s.year AS show_year, s.genres AS show_genres,
      s.plot AS show_plot, s.poster AS show_poster
    FROM items i JOIN shows s ON s.id=i.show_id LEFT JOIN libraries l ON l.id=i.library_id
    WHERE i.kind='episode' AND (l.type IS NULL OR l.type <> 'starter')
    ORDER BY s.title COLLATE NOCASE, i.season, i.episode, i.id`).all();

  const rows = movies.map((r) => searchable({
    key: `m${r.id}`, kind: 'movie', id: r.id, title: r.title || r.show_title || 'Untitled',
    year: r.year, genres: listOf(r.genres), runtime: r.runtime || 0, episodes: 0,
    // the row's own id is the scan's insert order - `items` is an INTEGER PRIMARY KEY - so it is what
    // "recently added" can sort on without a column the scanner would have to stamp (ODHM D2)
    newest: r.id,
    // `/api/art/:id` serves the item's poster and falls back to its show's, so a film names itself
    posterId: r.poster || r.show_poster ? r.id : null,
    // what `/vod/:id/verdict` would say, answered before a client asks: a row with nothing to serve is a
    // 404 the client need not spend a round trip on (D6 - additive, so a reader that ignores it is unaffected)
    file: !!fileAt(r.path, r.lib_root),
  }, [r.title, r.show_title, listOf(r.genres), namesOf(r.actors), r.plot, r.year]));

  const byShow = new Map();
  // A series' row has no cast column of its own: the cast and the plot it searches come from its
  // episodes, folded in below. The show's own plot wins when the scanner stored one.
  const casts = new Map(), plots = new Map();
  for (const e of episodes) {
    let s = byShow.get(e.show_id);
    if (!s) {
      s = {
        key: `s${e.show_id}`, kind: 'series', id: e.show_id, title: e.show_title || 'Untitled',
        year: e.show_year || e.year, genres: listOf(e.show_genres), runtime: 0, episodes: 0,
        // an **episode** id, never the show id: `/api/art/:id` looks up `items`, so a show id would
        // name an unrelated item and show the wrong picture
        posterId: null, newest: 0, _first: e.id, file: false,
      };
      byShow.set(e.show_id, s);
    }
    s.episodes++;
    { const seen = casts.get(e.show_id) || new Set(); for (const n of namesOf(e.actors)) seen.add(n); casts.set(e.show_id, seen); }
    if (!plots.has(e.show_id) && (e.show_plot || e.plot)) plots.set(e.show_id, e.show_plot || e.plot);
    // whole seconds, one episode at a time: the probe stores what ffprobe measured (`6087.518`), and a sum of
    // those drifts (`60870.21000000001`), which a client reading an integer refuses outright
    s.runtime += Math.round(e.runtime || 0);
    // a series is what a person picks and an episode is what plays, so the row says it can play when any
    // one of its episodes can
    s.file ||= !!fileAt(e.path, e.lib_root);
    // a series arrived when its newest episode did, which is the file the scan inserted last
    s.newest = Math.max(s.newest, e.id);
    if (!s.genres.length) s.genres = listOf(e.genres);
    if (s.posterId == null && (e.poster || e.show_poster)) s.posterId = e.id;
  }
  for (const s of byShow.values()) {
    s.posterId ??= s._first; delete s._first;
    searchable(s, [s.title, s.genres, [...(casts.get(s.id) || [])], plots.get(s.id), s.year]);
  }
  rows.push(...byShow.values());
  return rows;
}

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id;

const SORTS = {
  title: byTitle,
  year: (a, b) => (b.year || 0) - (a.year || 0) || byTitle(a, b),
  // an untagged row sorts last rather than first: '\uffff' is past every real genre name
  genre: (a, b) => (a.genres[0] || '\uffff').localeCompare(b.genres[0] || '\uffff', undefined, { sensitivity: 'base' }) || byTitle(a, b),
  // "recently added" is the scan's own insert order rather than a timestamp: `items.id` is the rowid, so
  // the file a scan has just found carries the highest one, and a series ranks by its newest episode
  // because that is the file that arrived (ODHM D2, D6)
  added: (a, b) => (b.newest ?? b.id) - (a.newest ?? a.id) || byTitle(a, b),
};

const UNTAGGED = 'Uncategorised';

function tally(rows, of) {
  const n = new Map();
  for (const r of rows) for (const v of of(r)) n.set(v, (n.get(v) || 0) + 1);
  return n;
}

/**
 * The chip counts a shelf reports: genre (by the item's first tag), year, and how many of each kind.
 * Counted before the genre and year narrowing, so choosing a chip cannot empty the chip row - the fault
 * the channel chips avoid by counting over `allChannels` rather than the visible list (public/app.js:81).
 * Shared with `rows()`, which draws the same shelf as rails, so the two answers cannot disagree.
 */
function facetsOf(scoped) {
  const years = tally(scoped, (r) => (r.year ? [r.year] : []));
  const genres = tally(scoped, (r) => (r.genres.length ? [r.genres[0]] : [UNTAGGED]));
  return {
    genre: [...genres].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name)),
    year: [...years].map(([year, n]) => ({ year, n })).sort((a, b) => b.year - a.year),
    type: { movie: scoped.filter((r) => r.kind === 'movie').length, series: scoped.filter((r) => r.kind === 'series').length },
  };
}

/** The decade a year belongs to, as the number a rail's See all passes back: 1994 -> 1990. */
const decadeOf = (year) => (year ? Math.floor(year / 10) * 10 : null);

/**
 * The catalogue as the client asks for it.
 * `q`: { sort: title|year|genre|added, type: movie|series, genre, year, decade, q: term, offset, limit }
 * -> { items, total, sort, type, offset, limit, facets: { genre, year, type } }
 *
 * `q.q` is a case-insensitive substring match over a row's title, show title, genres, cast, plot and
 * year. The facets describe the **type- and search-scoped** set, before the genre and year narrowing
 * (see `facetsOf`).
 */
export function browse(db, q = {}) {
  const type = q.type === 'series' ? 'series' : q.type === 'movie' ? 'movie' : null;
  const sort = SORTS[q.sort] ? q.sort : 'title';
  const term = typeof q.q === 'string' ? q.q.trim().toLowerCase() : '';
  const scoped = catalogue(db).filter((r) => (!type || r.kind === type) && (!term || r._search.includes(term)));

  let rows = scoped;
  if (q.genre) rows = rows.filter((r) => (q.genre === UNTAGGED ? !r.genres.length : r.genres.includes(q.genre)));
  if (q.year) rows = rows.filter((r) => String(r.year || '') === String(q.year));
  // a decade is what a rail's See all can carry when it grouped `year` into tens
  if (q.decade) rows = rows.filter((r) => decadeOf(r.year) === Number(q.decade));
  rows = rows.slice().sort(SORTS[sort]);

  const offset = Math.max(0, Math.trunc(Number(q.offset)) || 0);
  // a limit that is not a positive integer is the default, not one and not none: `?limit=0` arrives
  // from a client that did not mean to ask for an empty page
  const asked = Math.trunc(Number(q.limit));
  const limit = Math.min(MAX_LIMIT, asked > 0 ? asked : DEFAULT_LIMIT);
  return {
    items: rows.slice(offset, offset + limit),
    total: rows.length, sort, type: type || 'all', offset, limit,
    facets: facetsOf(scoped),
  };
}

// ------------------------------------------------------------------ the screens
//
// The library drawn the way a streaming service draws it: a stack of rails, one screen per medium
// (ODHM). Two of those rails are the owner's rulings rather than taste - "recently added" is the scan's
// own insert order and "recently released" is everything from the current year on - so each is expressed
// once, here, and both are answered from the same `catalogue()` pass `browse()` reads. A rail is capped,
// and a rail under four titles does not draw: a row of one film is a row that has stopped being a shelf.
// Recently released is the exception, because the current year is its own bound.

/** How many tiles a rail draws. */
const RAIL = 20;
/** Under this many titles a rail is not a shelf. */
const MIN_RAIL = 4;
/** How many genre and decade rails a screen carries before it stops being a screen. */
const MAX_GENRES = 12;
const MAX_DECADES = 6;
/** The three screens; anything else is Home. */
const SCREENS = new Set(['home', 'movies', 'tv']);

/** One rail: what it is called, the scope its See all opens, and the tiles. */
const rail = (id, title, kind, scope, items) => ({ id, title, kind, scope, total: items.length, items });

/**
 * The day a screen is shuffled for, in the server's own timezone -> `YYYY-MM-DD` (ODPL A2).
 *
 * A shelf that reorders on every request is a shelf nobody can find anything on twice, so the seed is the
 * date: one order for a whole day, for every viewer and every reload, and another one tomorrow. The local
 * date rather than UTC, because "today" is the day the rest of the guide uses.
 */
export function dayOf(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A 32-bit seed from a string: FNV-1a, so the same day and rail name seed the same shuffle everywhere. */
function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** mulberry32: one state word and four lines of arithmetic, and the same sequence for the same seed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A copy of `list` in an order only `seed` decides (ODPL A2): Fisher-Yates, so every arrangement is as likely
 * as any other. Sorting by a hash would be one line shorter and worse - ties fall back to the order the
 * catalogue happened to arrive in, which reads as an A-titled shelf with a few titles moved.
 */
export function shuffled(list, seed) {
  const a = list.slice(), next = rng(typeof seed === 'number' ? seed : seedOf(String(seed)));
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The screens a client asks for.
 * `q`: { screen: home|movies|tv, viewer, day }
 * -> { screen, now, year, rows: [{id, title, kind, scope, total, items}], facets }
 *
 * `day` is the server's own - a shelf is shuffled for a date, and the route passes today - and exists as an
 * argument only so a test can ask for two of them (ODPL A2).
 */
export function rows(db, q = {}) {
  const screen = SCREENS.has(q.screen) ? q.screen : 'home';
  const type = screen === 'movies' ? 'movie' : screen === 'tv' ? 'series' : null;
  const shelf = catalogue(db).filter((r) => !type || r.kind === type);
  const year = new Date().getFullYear();
  const day = q.day || dayOf();
  const out = [];

  // Continue watching is the one rail that is not the catalogue: a place belongs to a file, so an
  // episode is listed as itself, and the films screen never offers a series' episode (OND O2).
  const place = continueWatching(db, q.viewer).items
    .filter((r) => (type === 'movie' ? r.kind === 'movie' : type === 'series' ? r.kind === 'episode' : true))
    .map((r) => ({ ...r, key: `c${r.id}`, episodes: 0, newest: 0 }));
  if (place.length) out.push(rail('continue', 'Continue watching', 'continue', { type }, place));

  // Watchlist is the household's shelf by default, folded into every screen the way Continue watching
  // is: an explicit `watchviewer` names another viewer's list, and the screen's medium decides what
  // the rail can hold (films on Movies, episodes on TV, both on Home).
  const saved = watchlistOf(db, watchViewerOf(q.watchviewer) || HOUSE_VIEWER).items
    .filter((r) => (type === 'movie' ? r.kind === 'movie' : type === 'series' ? r.kind === 'episode' : true));
  if (saved.length) out.push(rail('watchlist', 'Watchlist', 'watchlist', { type }, saved.slice(0, RAIL)));

  // Recently added: the scan's insert order, so the file it has just found leads the rail (D2, D6).
  const added = shelf.slice().sort(SORTS.added);
  if (added.length >= MIN_RAIL) out.push(rail('added', 'Recently added', 'added', { type, sort: 'added' }, added.slice(0, RAIL)));

  // Recently released: everything from the current year on, newest first (D3). Uncapped because the
  // year is the bound, and computed per request so it follows the calendar with nothing stamped.
  const released = shelf.filter((r) => (r.year || 0) >= year)
    .sort((a, b) => (b.year || 0) - (a.year || 0) || byTitle(a, b));
  if (released.length) out.push(rail('released', 'Recently released', 'released', { type, sort: 'year' }, released));

  // Home's two doorways into the other screens, newest first.
  if (!type) {
    for (const [kind, id, title] of [['movie', 'movies', 'Movies'], ['series', 'tv', 'TV Shows']]) {
      const items = shelf.filter((r) => r.kind === kind).sort(SORTS.added).slice(0, RAIL);
      if (items.length >= MIN_RAIL) out.push(rail(id, title, kind, { type: kind === 'movie' ? 'movie' : 'series' }, items));
    }
  }

  // One rail per genre, biggest first, then one per decade (Q2). A genre is the item's own first tag,
  // as the chip row counts it, so a film tagged Action/Sci-Fi appears in Action alone. The shelves are
  // shuffled from the day (ODPL D2/D3), so a viewer meets a different twenty each day and the same twenty
  // within it; the slice comes after the shuffle, or the seed would only reorder the same A-titled list.
  const genres = [...tally(shelf, (r) => (r.genres.length ? [r.genres[0]] : []))]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_GENRES);
  for (const [name, n] of genres) {
    if (n < MIN_RAIL) continue;
    out.push(rail(`genre:${name}`, name, 'genre', { type, genre: name },
      shuffled(shelf.filter((r) => r.genres.includes(name)), `${day}|genre:${name}`).slice(0, RAIL)));
  }
  const decades = [...tally(shelf, (r) => (r.year ? [decadeOf(r.year)] : []))]
    .sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, MAX_DECADES);
  for (const [d, n] of decades) {
    if (n < MIN_RAIL) continue;
    out.push(rail(`decade:${d}`, `${d}s`, 'decade', { type, decade: d },
      shuffled(shelf.filter((r) => decadeOf(r.year) === d), `${day}|decade:${d}`).slice(0, RAIL)));
  }

  return { screen, now: Math.floor(Date.now() / 1000), year, rows: out, facets: facetsOf(shelf) };
}

/**
 * One series with its seasons, for the page behind "Go to Series": the metadata the row already
 * carries, plus every episode in season/episode order. -> null when there is no such show.
 */
export function series(db, id) {
  const s = db.prepare('SELECT * FROM shows WHERE id=?').get(id);
  if (!s) return null;
  const eps = db.prepare(`SELECT id, title, plot, year, rating, mpaa, runtime, season, episode, aired, poster, actors
    FROM items WHERE show_id=? AND kind='episode' ORDER BY season, episode, id`).all(s.id);
  const seasons = [];
  let runtime = 0;
  const cast = new Set();
  for (const e of eps) {
    const n = e.season ?? 0;
    const names = namesOf(e.actors);
    for (const name of names) cast.add(name);
    runtime += Math.round(e.runtime || 0);
    let bucket = seasons.find((x) => x.season === n);
    if (!bucket) seasons.push(bucket = { season: n, episodes: [] });
    bucket.episodes.push({ id: e.id, title: e.title || 'Untitled', plot: e.plot || '', year: e.year, rating: e.rating, mpaa: e.mpaa, runtime: e.runtime || 0, season: e.season, episode: e.episode, aired: e.aired || '', cast: names });
  }
  const firstWithArt = eps.find((e) => e.poster) || eps[0];
  return {
    id: s.id, title: s.title || 'Untitled', plot: s.plot || '', year: s.year, rating: s.rating, mpaa: s.mpaa,
    genres: listOf(s.genres), studios: listOf(s.studios), cast: [...cast], runtime, episodes: eps.length,
    // `/api/art/:id` is item-keyed, so the page asks for an episode that carries art; when none does it
    // asks for the first one and the route falls back to the show poster
    posterId: firstWithArt?.id ?? null,
    seasons,
  };
}

/** How many files a "continue watching" row can draw before it stops being a row. */
const CONTINUE_LIMIT = 8;

/** A viewer id is a short opaque string the client keeps for itself; anything else is not one. */
const viewerOf = (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= 64 ? s : null;
};

/**
 * Store a viewer's place in a file -> { position, done }, or null when there is no such item.
 *
 * The body carries no mtime on purpose: the file's own is stamped here, so the row records what was
 * played rather than what the client believed it was playing, and the *read* is what decides whether
 * the two still describe one file (Q3). `done` is set at 95% and cleared again by a later write below
 * it, because a rewatch is the same row and not a second one. The item is looked up before the write,
 * so a resume point for a file the library does not hold answers 404 instead of tripping the foreign
 * key: that is a client bug and say so.
 */
export function recordProgress(db, { viewer, item, position, duration } = {}) {
  const file = db.prepare('SELECT mtime FROM items WHERE id=?').get(item);
  if (!file) return null;
  const dur = Number.isFinite(duration) && duration > 0 ? duration : null;
  const pos = Number.isFinite(position)
    ? Math.max(0, dur == null ? position : Math.min(position, dur))
    : 0;
  const done = dur != null && pos >= dur * 0.95 ? 1 : 0;
  db.prepare(`INSERT INTO watch_state (viewer, item_id, position, duration, mtime, updated, done)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(viewer, item_id) DO UPDATE SET
      position=excluded.position, duration=excluded.duration, mtime=excluded.mtime,
      updated=excluded.updated, done=excluded.done`)
    .run(viewer, item, pos, dur, file.mtime ?? null, Math.floor(Date.now() / 1000), done);
  return { position: pos, done: Boolean(done) };
}

/**
 * The last few files this viewer has not finished -> { items, total }, newest first.
 *
 * A row is one *file*, so an episode is listed as itself and not folded into its series the way
 * `catalogue` folds it: the thing being resumed is the episode. The kind rule is the catalogue's, so a
 * track, clip or talk slot cannot appear here even if a client once played one. A position stamped
 * against an older mtime reads back as 0 and keeps its place in the list, which is Q3's answer: the
 * file changed under the row, so the row is something not started rather than something that vanished.
 */
export function continueWatching(db, viewer) {
  const who = viewerOf(viewer);
  if (!who) return { items: [], total: 0 };
  const rows = db.prepare(`SELECT w.item_id AS id, w.position, w.duration, w.mtime AS stamped, w.updated,
      i.kind, i.title, i.year, i.genres, i.runtime, i.poster, i.season, i.episode, i.mtime AS file_mtime,
      s.title AS show_title, s.poster AS show_poster
    FROM watch_state w
    JOIN items i ON i.id=w.item_id
    LEFT JOIN shows s ON s.id=i.show_id
    WHERE w.viewer=? AND w.done=0 AND i.kind IN ('movie','episode')
    ORDER BY w.updated DESC, w.item_id DESC`).all(who);
  const items = rows.map((r) => ({
    id: r.id, kind: r.kind, title: r.title || r.show_title || 'Untitled',
    showTitle: r.kind === 'episode' ? r.show_title || null : null,
    season: r.season ?? null, episode: r.episode ?? null, year: r.year ?? null,
    genres: listOf(r.genres), runtime: r.runtime || 0,
    // the catalogue's rule: the item names itself for art whenever there is any to serve
    posterId: r.poster || r.show_poster ? r.id : null,
    position: (r.stamped ?? null) === (r.file_mtime ?? null) ? r.position : 0,
    duration: r.duration ?? null, updated: r.updated,
  }));
  return { items: items.slice(0, CONTINUE_LIMIT), total: items.length };
}

/**
 * One viewer's place in one file -> { position, duration, done }, or zeroes when there is none.
 *
 * `continueWatching` answers a list of eight, and a detail page opens one item that may be the ninth:
 * it cannot learn its own place from a list, so this is the single-row read of the same table with the
 * same rule (Q3) - a position stamped against an older `mtime` reads back as 0, because the file changed
 * under the row. A viewer with nothing stored and an item nobody played are the same answer, 0.
 */
export function positionOf(db, viewer, item) {
  const none = { position: 0, duration: null, done: false };
  const who = viewerOf(viewer);
  const id = Number(item);
  if (!who || !Number.isInteger(id)) return none;
  const r = db.prepare(`SELECT w.position, w.duration, w.done, w.mtime AS stamped, i.mtime AS file_mtime
    FROM watch_state w JOIN items i ON i.id=w.item_id
    WHERE w.viewer=? AND w.item_id=?`).get(who, id);
  if (!r) return none;
  return {
    position: (r.stamped ?? null) === (r.file_mtime ?? null) ? r.position : 0,
    duration: r.duration ?? null,
    done: Boolean(r.done),
  };
}

/** The viewer a watchlist belongs to when the request names none: one household, one list. */
export const HOUSE_VIEWER = 'house';

/**
 * The watchlist viewer id: the explicit one when the request names one, `house` when it names none.
 * A blank value is "none" (an untouched form field), and an id the progress routes would refuse is
 * refused here too - null, which the route answers as 400.
 */
function watchViewerOf(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return HOUSE_VIEWER;
  return viewerOf(s);
}

/** How many saved titles one watchlist read answers; the rail draws its own cap on top. */
const WATCHLIST_LIMIT = 200;

/**
 * One viewer's saved titles, newest save first -> { items, total }.
 *
 * A saved thing is a catalogue title: a film is its own item, and an episode is listed as itself with
 * its series beside it - the two kinds the On Demand catalogue draws. The `file` stamp is the rule
 * `/vod/` serves by (`fileAt`), so a saved title whose file is gone still draws as a tile that will
 * not play rather than as a button that 404s.
 */
export function watchlistOf(db, viewer) {
  const who = watchViewerOf(viewer);
  if (!who) return { items: [], total: 0 };
  const rows = db.prepare(`SELECT w.item_id AS id, w.added,
      i.kind, i.title, i.year, i.genres, i.runtime, i.poster, i.path, i.season, i.episode,
      l.path AS lib_root, s.title AS show_title, s.poster AS show_poster
    FROM watchlist w
    JOIN items i ON i.id=w.item_id
    LEFT JOIN shows s ON s.id=i.show_id
    LEFT JOIN libraries l ON l.id=i.library_id
    WHERE w.viewer=? AND i.kind IN ('movie','episode')
    ORDER BY w.added DESC, w.item_id DESC`).all(who);
  const items = rows.map((r) => ({
    key: `w${r.id}`, kind: r.kind, id: r.id, title: r.title || r.show_title || 'Untitled',
    showTitle: r.kind === 'episode' ? r.show_title || null : null,
    season: r.season ?? null, episode: r.episode ?? null, year: r.year ?? null,
    genres: listOf(r.genres), runtime: r.runtime || 0, episodes: 0, newest: 0,
    posterId: r.poster || r.show_poster ? r.id : null,
    file: !!fileAt(r.path, r.lib_root),
    added: r.added,
  }));
  return { items: items.slice(0, WATCHLIST_LIMIT), total: items.length };
}

/**
 * Add one title to a viewer's watchlist -> { item, watchlisted: true }, or null when the library
 * does not hold a film or episode with that id. The write is idempotent: saving a title twice keeps
 * the first save, because `added` is what the rail orders by.
 */
export function addToWatchlist(db, { viewer, item } = {}) {
  const who = watchViewerOf(viewer);
  const id = Number(item);
  if (!who || !Number.isInteger(id)) return null;
  const row = db.prepare('SELECT kind FROM items WHERE id=?').get(id);
  if (!row || !['movie', 'episode'].includes(row.kind)) return null;
  db.prepare(`INSERT INTO watchlist (viewer, item_id, added) VALUES (?,?,?)
    ON CONFLICT(viewer, item_id) DO NOTHING`).run(who, id, Math.floor(Date.now() / 1000));
  return { item: id, watchlisted: true };
}

/**
 * Remove one title from a viewer's watchlist -> { item, watchlisted: false }. Idempotent: removing a
 * title nobody saved is not an error, so a second click answers the same thing as the first.
 */
export function removeFromWatchlist(db, { viewer, item } = {}) {
  const who = watchViewerOf(viewer);
  const id = Number(item);
  if (!who || !Number.isInteger(id)) return null;
  db.prepare('DELETE FROM watchlist WHERE viewer=? AND item_id=?').run(who, id);
  return { item: id, watchlisted: false };
}

/**
 * The read routes, plus the position pair. `/api/items/:id` and `/api/art/:id` already answer the
 * detail page's metadata and picture, so only what they cannot express is here: a list, a series with
 * its seasons, and a place to resume from.
 *
 * The body is checked in the route rather than in `recordProgress`, so that "the request was
 * malformed" (400) and "that item is not here" (404) stay two answers a client can act on differently.
 */
export function registerOnDemand(app, db) {
  app.get('/api/ondemand', (req) => browse(db, req.query || {}));
  // The same shelf read as rails, for the Home / Movies / TV Shows screens: bounded per rail, so a
  // library of thousands answers a screen rather than a dump (ODHM). `day` is deliberately not taken from
  // the query - a shelf's order belongs to the server's calendar, not to a client's (ODPL A2).
  app.get('/api/ondemand/rows', (req) => {
    const q = req.query || {};
    return rows(db, { screen: q.screen, viewer: q.viewer, watchviewer: q.watchviewer });
  });
  app.get('/api/shows/:id', (req, reply) => {
    const s = series(db, req.params.id);
    if (!s) return reply.code(404).send({ error: 'no such series' });
    return s;
  });

  app.post('/api/ondemand/progress', (req, reply) => {
    const b = req.body || {};
    const viewer = viewerOf(b.viewer);
    const item = Number(b.item);
    const position = Number(b.position);
    const duration = b.duration == null ? null : Number(b.duration);
    if (!viewer) return reply.code(400).send({ error: 'a viewer id is required' });
    if (!Number.isInteger(item)) return reply.code(400).send({ error: 'item must be an item id' });
    if (!Number.isFinite(position) || position < 0) return reply.code(400).send({ error: 'position must be seconds' });
    const r = recordProgress(db, { viewer, item, position, duration });
    if (!r) return reply.code(404).send({ error: 'no such item' });
    return { ok: true, position: r.position, done: r.done };
  });

  app.get('/api/ondemand/continue', (req, reply) => {
    const viewer = viewerOf(req.query?.viewer);
    if (!viewer) return reply.code(400).send({ error: 'a viewer id is required' });
    return continueWatching(db, viewer);
  });

  // The single-row read of the pair above: a detail page opens one item and cannot learn its own place
  // from a list of eight, so it asks here. Same 400 for a missing viewer as the write, so a client that
  // forgets its id hears the same thing from every route in the group.
  app.get('/api/ondemand/progress', (req, reply) => {
    const viewer = viewerOf(req.query?.viewer);
    const item = Number(req.query?.item);
    if (!viewer) return reply.code(400).send({ error: 'a viewer id is required' });
    if (!Number.isInteger(item)) return reply.code(400).send({ error: 'item must be an item id' });
    return { item, ...positionOf(db, viewer, item) };
  });

  // The watchlist is the household's by default: a request that names no viewer reads and writes the
  // `house` list, and an explicit `viewer=` keeps a list of its own beside it.
  app.get('/api/ondemand/watchlist', (req, reply) => {
    const who = watchViewerOf(req.query?.viewer);
    if (!who) return reply.code(400).send({ error: 'a viewer id is 64 characters at most' });
    return watchlistOf(db, who);
  });

  app.post('/api/ondemand/watchlist', (req, reply) => {
    const b = req.body || {};
    const who = watchViewerOf(b.viewer);
    const item = Number(b.item);
    if (!who) return reply.code(400).send({ error: 'a viewer id is 64 characters at most' });
    if (!Number.isInteger(item)) return reply.code(400).send({ error: 'item must be an item id' });
    const r = addToWatchlist(db, { viewer: who, item });
    if (!r) return reply.code(404).send({ error: 'no such film or episode' });
    return { ok: true, ...r };
  });

  app.delete('/api/ondemand/watchlist', (req, reply) => {
    const q = req.query || {}, b = req.body || {};
    const who = watchViewerOf(q.viewer ?? b.viewer);
    const item = Number(q.item ?? b.item);
    if (!who) return reply.code(400).send({ error: 'a viewer id is 64 characters at most' });
    if (!Number.isInteger(item)) return reply.code(400).send({ error: 'item must be an item id' });
    return { ok: true, ...removeFromWatchlist(db, { viewer: who, item }) };
  });
}

