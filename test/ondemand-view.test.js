import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SORTS, TYPES, SCREENS, PAGE, BACK, newState, listUrl, rowsUrl, railState, clock, resumeLabel, progressFraction,
  chips, grid, rails, detail, seriesView, flatEpisodes,
} from '../public/ondemand.js';

// The library view is drawn by a module no browser test can reach - there is no browser here - so it is
// written to be importable by this one: `h` and `art` arrive as arguments, which leaves the whole view
// testable with a stub that builds plain objects instead of elements (the `public/keymap.js` precedent).
//
// The cases pin what a viewer would notice: the grid borrows no channel's words, a place under five
// seconds is not a "resume", a film with no poster, no plot and `runtime = 0` still renders (the plan's
// own done-means), and the series page lists its episodes in the order the route gave them.

/** The smallest `h` the view needs: a node is `{tag, props, kids}`, and a string stays a string. */
function h(tag, props = {}, ...kids) {
  return { tag, props: props || {}, kids: kids.flat(Infinity).filter((k) => k != null && k !== false) };
}
const art = (id) => h('img', { src: `/api/art/${id}` });
const text = (n) => (typeof n === 'string' ? n : `${n?.props?.class ?? ''} ${(n?.kids ?? []).map(text).join(' ')}`);
const nodes = (n, cls) => [
  ...(n && typeof n === 'object' && String(n.props?.class ?? '').split(' ').includes(cls) ? [n] : []),
  ...((n && typeof n === 'object' ? n.kids ?? [] : []).flatMap((k) => nodes(k, cls))),
];
const labels = (n, cls) => (nodes(n, cls)[0]?.kids ?? []).map((b) => (b?.kids ?? []).join(' '));
const tagged = (n, tag) => [
  ...(n && typeof n === 'object' && n.tag === tag ? [n] : []),
  ...((n && typeof n === 'object' ? n.kids ?? [] : []).flatMap((k) => tagged(k, tag))),
];
const handlers = () => ({
  sort: () => {}, type: () => {}, genre: () => {}, year: () => {},
  open: () => {}, play: () => {}, series: () => {}, episode: () => {}, back: () => {}, rail: () => {},
});

test('the module imports nothing, and touches no document it was not given', () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ondemand.js'), 'utf8');
  assert.equal(/^\s*import\s/m.test(src), false, 'public/ondemand.js stays dependency-free');
  assert.equal(/\bdocument\.|\bwindow\./.test(src), false, 'and neither lane builds an element outside the host');
});

test('a click builds the query the route reads', () => {
  assert.equal(listUrl(newState()), '/api/ondemand?sort=title&offset=0&limit=200');
  const picked = { ...newState(), sort: 'year', type: 'series', genre: 'Horror', year: '2021', offset: 200 };
  assert.equal(listUrl(picked), '/api/ondemand?sort=year&type=series&genre=Horror&year=2021&offset=200&limit=200');
  assert.equal(PAGE, 200, 'the page size is the route default, not a second opinion');
  assert.deepEqual(SORTS.map(([id]) => id), ['title', 'year', 'genre', 'added'], 'the grid can order by what the scan found last');
  assert.deepEqual(TYPES.map(([id]) => id), ['', 'movie', 'series']);
  assert.deepEqual(SCREENS.map(([id]) => id), ['home', 'movies', 'tv'], 'the three screens, in the order the toolbar draws them');
});

// ODHM: a screen is rails, so what a viewer notices is what is on which rail, which rail is lit, and
// where See all goes. The rails themselves arrive from `/api/ondemand/rows`; nothing here re-orders them.
const railSt = (over = {}) => ({
  ...newState(),
  loading: false,
  rows: [
    { id: 'continue', title: 'Continue watching', kind: 'continue', scope: { type: null }, total: 1,
      items: [{ id: 7, kind: 'episode', title: 'Pilot', showTitle: 'Nightshade', season: 1, episode: 1, runtime: 1800, posterId: 7, position: 300, duration: 1800 }] },
    { id: 'added', title: 'Recently added', kind: 'added', scope: { type: null, sort: 'added' }, total: 1,
      items: [{ id: 1, kind: 'movie', title: 'Arrival', year: 2016, runtime: 6900, posterId: 1 }] },
    { id: 'genre:Horror', title: 'Horror', kind: 'genre', scope: { type: null, genre: 'Horror' }, total: 1,
      items: [{ id: 9, kind: 'movie', title: 'No Art', year: null, runtime: 0, posterId: null }] },
  ],
  ...over,
});

test('a screen draws one rail per answer, and marks only the rail the cursor is on', () => {
  const st = railSt();
  const view = rails(h, art, st, handlers());
  const drawn = nodes(view, 'odrail');
  assert.equal(drawn.length, 3, 'three rails, in the order the server sent them');
  assert.deepEqual(tagged(view, 'h3').map((n) => (n.kids ?? []).join('')), ['Continue watching', 'Recently added', 'Horror']);
  assert.deepEqual(drawn.map((n) => String(n.props.class).includes('on')), [true, false, false], 'the first rail is lit');
  assert.equal(nodes(view, 'odtile').filter((n) => String(n.props.class).split(' ').includes('sel')).length, 1,
    'exactly one tile is selected, so eight rails do not look like eight selections');

  const moved = rails(h, art, railSt({ row: 2, sel: 0 }), handlers());
  const lit = nodes(moved, 'odrail').findIndex((n) => String(n.props.class).includes('on'));
  assert.equal(lit, 2, 'the cursor moves the whole rail, not just a tile in it');
  assert.equal(nodes(moved, 'odtile').filter((n) => String(n.props.class).split(' ').includes('sel')).length, 1);
});

test('a rail with no poster, no year and runtime = 0 still draws, and only what has more hides behind See all', () => {
  const view = rails(h, art, railSt({ row: 2, sel: 0 }), handlers());
  const seen = text(view);
  assert.match(seen, /No Art/, 'a tile is a title first and a poster second');
  assert.equal(nodes(view, 'odart').length, 1, 'the missing poster leaves the same 2:3 box a poster would fill');
  assert.doesNotMatch(text(nodes(view, 'odrail')[2]), /min/, 'runtime = 0 says nothing rather than "0 min"');

  const seeAll = nodes(view, 'odsee');
  assert.equal(seeAll.length, 2, 'the continue rail is all of itself, so it carries no See all');
  assert.deepEqual(seeAll.map((b) => (b.kids ?? []).join('')), ['See all ›', 'See all ›']);
});

test('See all carries the rail\'s own scope into the grid it opens', () => {
  const decade = { id: 'decade:1990', scope: { type: 'movie', decade: 1990, sort: 'title' } };
  const st = railState(newState(), decade);
  assert.equal(st.view, 'grid', 'a rail opens the page, not another rail');
  assert.deepEqual([st.type, st.decade, st.genre, st.sort], ['movie', 1990, '', 'title']);
  assert.equal(listUrl(st), '/api/ondemand?sort=title&type=movie&decade=1990&offset=0&limit=200',
    'and the query the route reads is built from it, decade included');

  const sorted = railState(newState(), { scope: { type: null, sort: 'added' } });
  assert.equal(listUrl(sorted), '/api/ondemand?sort=added&offset=0&limit=200', 'Recently added keeps its order');

  assert.equal(rowsUrl({ ...newState(), screen: 'movies' }, 'ana'), '/api/ondemand/rows?screen=movies&viewer=ana');
  assert.equal(rowsUrl(newState()), '/api/ondemand/rows?screen=home', 'no viewer is no viewer, not a blank one');
});

test('a clock is never NaN, and a place under five seconds is not a resume', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65), '1:05');
  assert.equal(clock(3725), '1:02:05');
  assert.equal(clock(undefined), '0:00');
  assert.equal(clock(-4), '0:00');
  assert.equal(clock('soon'), '0:00');

  assert.equal(BACK, 5);
  assert.equal(resumeLabel(0, 6000), 'Play from beginning');
  assert.equal(resumeLabel(4.9, 6000), 'Play from beginning');
  assert.equal(resumeLabel(5, 6000), 'Resume at 0:05');
  assert.equal(resumeLabel(1200, 6000), 'Resume at 20:00');
  assert.equal(resumeLabel(5997, 6000), 'Play from beginning', 'resuming at the end is a stop dressed as a button');
  assert.equal(resumeLabel(1200, 0), 'Resume at 20:00', 'runtime = 0 is ordinary: a place can still be known');
});

test('the bar is a fraction of a duration it actually has', () => {
  assert.equal(progressFraction(0, 6000), 0);
  assert.equal(progressFraction(3000, 6000), 0.5);
  assert.equal(progressFraction(9000, 6000), 1, 'clamped');
  assert.equal(progressFraction(3000, 0), 0, 'nothing knows the duration, so nothing is full');
  assert.equal(progressFraction(3000, undefined), 0);
});

test('the chips draw a facet row only when the catalogue reported one', () => {
  const st = { ...newState(), facets: { genre: [{ name: 'Horror', n: 2 }], year: [], type: { movie: 3, series: 1 } } };
  const c = chips(h, st, handlers());
  assert.equal(nodes(c, 'odrow').length, 3, 'sort, scope and one genre row - the empty year row draws nothing');
  const seen = text(c);
  assert.match(seen, /Horror/);
  assert.match(seen, /3/, 'the scope chip carries the count the facets gave it');
});

test('the grid draws a tile per film and says nothing about a channel', () => {
  const st = {
    ...newState(), loading: false, items: [
      { id: 1, kind: 'movie', title: 'Arrival', year: 2016, runtime: 6000, posterId: 1 },
      { id: 2, kind: 'series', title: 'Nightshade', episodes: 3, posterId: 7, position: 600, duration: 3600 },
    ],
  };
  const g = grid(h, art, st, handlers());
  assert.equal(nodes(g, 'odtile').length, 2);
  assert.equal(nodes(g, 'odbar').length, 1, 'only the tile with a place has a resume bar');
  assert.equal(nodes(g, 'odbar')[0].kids[0].props.style, 'width:17%', '600 of 3600 seconds');
  assert.equal(tagged(g, 'img')[0].props.src, '/api/art/1');
  const seen = text(g);
  assert.match(seen, /Arrival/);
  assert.match(seen, /3 episodes/);
  assert.match(seen, /1h 40m|100 min/);
  assert.equal(/channel/i.test(seen), false, 'the grid never names a channel');
});

test('an empty grid, a loading grid and a failed one each say which they are', () => {
  assert.match(text(grid(h, art, { ...newState(), loading: false, items: [] }, handlers())), /Nothing to show/);
  assert.match(text(grid(h, art, newState(), handlers())), /Reading the library/);
  assert.match(text(grid(h, art, { ...newState(), error: 'boom', items: [] }, handlers())), /Could not read the library: boom/);
});

test('a film with no poster, no plot and no runtime still renders, with the buttons that apply', () => {
  const bare = { id: 9, kind: 'movie', title: 'Untitled', posterId: null, plot: '', runtime: 0, cast: [], studios: [], sub: '', showId: null };
  const d = detail(h, art, bare, { position: 0, duration: null }, handlers());
  assert.deepEqual(labels(d, 'odacts'), ['Play from beginning'], 'nothing to resume, nothing to go to');
  assert.match(text(d), /No description for this one\./);
  assert.match(text(d), /Film/);
  assert.equal(/NaN|undefined/.test(text(d)), false);

  const resumed = detail(h, art, { ...bare, id: 10, title: 'Arrival', runtime: 6000 }, { position: 1200, duration: 6000 }, handlers());
  assert.deepEqual(labels(resumed, 'odacts'), ['Play from beginning', 'Resume at 20:00']);

  const ep = detail(h, art, { ...bare, kind: 'episode', season: 1, episode: 2, sub: 'Nightshade', showId: 4 }, { position: 0, duration: null }, handlers());
  const seen = text(ep);
  assert.match(seen, /Season 1 · Episode 2/);
  assert.match(seen, /Nightshade/);
  assert.match(seen, /Go to Series/);
});

test('the series page lists its seasons and every episode, in the order the route gave', () => {
  const s = {
    id: 4, title: 'Nightshade', episodes: 3, posterId: 7, year: 2021, seasons: [
      { season: 1, episodes: [{ id: 11, title: 'Pilot', episode: 1, runtime: 1800 }, { id: 12, title: 'Second', episode: 2, runtime: 1800 }] },
      { season: 2, episodes: [{ id: 13, title: 'Again', episode: 1, runtime: 1800 }] },
    ],
  };
  const v = seriesView(h, art, s, handlers());
  assert.equal(nodes(v, 'odep').length, 3);
  const seen = text(v);
  assert.match(seen, /Season 1/);
  assert.match(seen, /Season 2/);
  assert.match(seen, /Pilot/);
  assert.match(seen, /Again/);
  assert.match(seen, /3 episodes/);
});

// OND O6: the cursor is one index into one list, so the grid and the series page mark the row the arrows
// are on - and the flattening the series page draws in is exported, so the host cannot derive a second order.
test('the cursor marks one tile, and a series flattens to the order the page draws', () => {
  const st = {
    ...newState(), loading: false, sel: 1, items: [
      { id: 1, kind: 'movie', title: 'Arrival', runtime: 6000, posterId: null },
      { id: 2, kind: 'movie', title: 'Zulu', runtime: 6000, posterId: null },
    ],
  };
  const g = grid(h, art, st, handlers());
  const tiles = nodes(g, 'odtile');
  assert.equal(tiles.length, 2);
  assert.equal(tiles.filter((t) => String(t.props.class).includes('sel')).length, 1, 'exactly one tile is the cursor');
  assert.match(String(tiles[1].props.class), /\bsel\b/, 'and it is the second one');

  const s = {
    id: 4, title: 'Nightshade', seasons: [
      { season: 1, episodes: [{ id: 11, title: 'Pilot', episode: 1 }, { id: 12, title: 'Second', episode: 2 }] },
      { season: 2, episodes: [{ id: 13, title: 'Again', episode: 1 }] },
    ],
  };
  const flat = flatEpisodes(s);
  assert.deepEqual(flat.map((e) => e.id), [11, 12, 13], 'seasons in order, then episodes in order');
  assert.deepEqual(flat.map((e) => e.showId), [4, 4, 4], 'every episode knows the series it belongs to');
  assert.deepEqual(flat.map((e) => e.season), [1, 1, 2]);

  const v = seriesView(h, art, s, handlers(), 2);
  const rows = nodes(v, 'odep');
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((r) => String(r.props.class).includes('sel')).length, 1);
  assert.match(String(rows[2].props.class), /\bsel\b/, 'the third episode is the cursor');
});
