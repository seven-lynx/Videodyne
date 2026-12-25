import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SORTS, TYPES, SCREENS, PAGE, BACK, newState, listUrl, rowsUrl, railState, clock, resumeLabel, progressFraction,
  chips, grid, rails, detail, seriesView, flatEpisodes, nextEpisode, heroOf, hero, pageHeader, scopeTitle,
  fitStrip, railPager, odInfo, tracksMenu, SPEEDS, speedStep, speedLabel, resumePrompt, nextUpCard, carryTracks,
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
  sort: () => {}, type: () => {}, genre: () => {}, year: () => {}, filters: () => {}, screen: () => {},
  open: () => {}, play: () => {}, series: () => {}, episode: () => {}, back: () => {}, rail: () => {}, page: () => {},
  watchlist: () => {},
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

test('a search term stays in the state and the catalogue URL, across a sort or a page', () => {
  assert.equal(newState().q, '');
  assert.equal(listUrl({ ...newState(), q: 'horror' }), '/api/ondemand?sort=title&q=horror&offset=0&limit=200');
  const sorted = { ...newState(), q: 'horror', sort: 'year', offset: 200 };
  assert.equal(listUrl(sorted), '/api/ondemand?sort=year&q=horror&offset=200&limit=200');
  const seeAll = railState({ ...newState(), q: 'horror' }, { scope: { type: 'movie', decade: 1990 } });
  assert.equal(listUrl(seeAll), '/api/ondemand?sort=title&q=horror&type=movie&decade=1990&offset=0&limit=200', 'a rail keeps the term');
});

test('the On Demand screen draws a search box that asks for the narrowed page', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /type: 'search', class: 'odsearch'/);
  assert.match(app, /S\.ond\.q = odSearchInput\.value/);
  assert.match(app, /setTimeout\(odSearch, 250\)/);
  assert.match(app, /S\.ond = \{ \.\.\.S\.ond, q: S\.ond\.q \|\| '', offset: 0, view: 'grid'/);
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

test('a tile with no posterId shows its title and year centered in the poster box', () => {
  const st = { ...newState(), loading: false, items: [
    { id: 1, kind: 'movie', title: 'Arrival', year: 2016, runtime: 6000, posterId: null },
    { id: 2, kind: 'movie', title: 'Untitled Work', year: null, runtime: 0, posterId: null },
  ] };
  const g = grid(h, art, st, handlers());
  const boxes = nodes(g, 'odnoart');
  assert.equal(boxes.length, 2, 'one fallback box per tile without art');
  assert.equal(nodes(boxes[0], 'odnoart-title').length, 1);
  assert.match(text(boxes[0]), /Arrival/);
  assert.match(text(boxes[0]), /2016/);
  assert.equal(nodes(boxes[0], 'odnoart-year').length, 1);
  assert.match(text(boxes[1]), /Untitled Work/);
  assert.equal(nodes(boxes[1], 'odnoart-year').length, 0, 'year omitted when unknown');
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.odtile img \{[^}]*aspect-ratio: 2 \/ 3/);
  assert.match(css, /\.odtile > \.odart \{[^}]*aspect-ratio: 2 \/ 3/);
  assert.match(css, /\.odnoart \{[^}]*justify-content: center/);
});

test('a tile poster that fails swaps to the title and year text in place', () => {
  const st = { ...newState(), loading: false, items: [
    { id: 1, kind: 'movie', title: 'Arrival', year: 2016, runtime: 6000, posterId: 11 },
    { id: 2, kind: 'movie', title: 'No Year', year: null, runtime: 6000, posterId: 12 },
  ] };
  const g = grid(h, art, st, handlers());
  const imgs = tagged(g, 'img');
  assert.equal(imgs.length, 2);
  let swapped = null;
  imgs[0].props.onerror({ target: { replaceWith: (node) => { swapped = node; } } });
  assert.equal(nodes(swapped, 'odnoart').length, 1);
  assert.match(swapped.props.class, /\bodart\b/);
  assert.match(text(swapped), /Arrival/);
  assert.match(text(swapped), /2016/);
  let swapped2 = null;
  imgs[1].props.onerror({ target: { replaceWith: (node) => { swapped2 = node; } } });
  assert.match(text(swapped2), /No Year/);
  assert.equal(nodes(swapped2, 'odnoart-year').length, 0, 'year omitted when unknown');
});

test('the info card poster slot falls back to the title and year text too', () => {
  const it = { id: 7, kind: 'episode', title: 'Pilot', sub: 'Nightshade', season: 1, episode: 1, year: 2020, runtime: 1800, posterId: null };
  const rows = odInfo(h, art, it, 'Continue watching');
  assert.equal(nodes(rows[0], 'odnoart').length, 1);
  assert.match(text(rows[0]), /Pilot/);
  assert.match(text(rows[0]), /2020/);
  const withArt = (id, fallback) => h('img', { src: `/api/art/${id}`, onerror: (e) => e.target.replaceWith(fallback()) });
  const rows2 = odInfo(h, withArt, { ...it, posterId: 7 }, 'Continue watching');
  const img = rows2[0];
  assert.equal(img.props.src, '/api/art/7', 'info card keeps the original URL');
  let swapped = null;
  img.props.onerror({ target: { replaceWith: (node) => { swapped = node; } } });
  assert.match(text(swapped), /Pilot/);
  assert.match(text(swapped), /2020/);
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(fallback\) e\.target\.replaceWith\(fallback\(\)\)/);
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

// ODUI D1: a chip says what it would show, never how much of it there is. The counts that used to ride
// the scope and facet chips are the ask's own complaint - a total about a shelf nobody has opened.
test('the tools carry an order and a closed disclosure, and no chip carries a count', () => {
  const st = { ...newState(), facets: { genre: [{ name: 'Horror', n: 2 }], year: [], type: { movie: 3, series: 1 } } };
  const chipText = (n) => nodes(n, 'chip').map((c) => text(c)).join(' | ');
  const closed = chips(h, st, handlers());
  assert.equal(nodes(closed, 'odsegbtn').length, 4, 'the four orders are one control, not four chips');
  assert.deepEqual(nodes(closed, 'odsegbtn').map((b) => (b.kids ?? []).join('')), ['A–Z', 'Newest', 'Genre', 'Recently added']);
  assert.equal(nodes(closed, 'odrow').length, 0, 'nothing is filtered by until the viewer asks for it');
  assert.doesNotMatch(chipText(closed), /\d/, 'no chip prints a number');

  const open = chips(h, { ...st, filters: true }, handlers());
  assert.equal(nodes(open, 'odrow').length, 2, 'Show and Genre - the empty year row draws nothing');
  assert.match(chipText(open), /Horror/);
  assert.doesNotMatch(chipText(open), /\d/, 'and the counts stay gone when the panel is open');
});

// ODUI D2: the three screens are the page's tabs. The channel toolbar is the channel's, and a tab is not a
// filter - which is why they moved, and why a screen no longer needs a count beside its name to exist.
test('the page header is the three screens, and a grid says what it is scoped to', () => {
  const head = pageHeader(h, newState(), handlers());
  assert.deepEqual(nodes(head, 'odtab').map((b) => (b.kids ?? []).join('')), ['Home', 'Movies', 'TV Shows']);
  assert.deepEqual(nodes(head, 'odtab').map((b) => String(b.props.class).includes('on')), [true, false, false]);
  assert.equal(nodes(head, 'odcrumb').length, 0, 'a shelf is not a list: no back link and no scope');

  const gridHead = pageHeader(h, { ...newState(), view: 'grid', genre: 'Horror', type: 'movie' }, handlers());
  assert.equal(nodes(gridHead, 'odcrumb').length, 1);
  assert.equal(nodes(gridHead, 'odcrumbbtn').length, 1, 'and one way back to the rails');
  assert.match(text(gridHead), /Horror · Films/);
  assert.equal(scopeTitle({ genre: 'Horror', type: 'movie' }), 'Horror · Films');
  assert.equal(scopeTitle({ decade: 1990 }), '1990s');
  assert.equal(scopeTitle({ year: '2021', type: 'series' }), '2021 · Series');
  assert.equal(scopeTitle({}), 'Everything');
});

// ODUI U2: the hero is picked out of the rails the screen already has, so nothing asks the server a second
// question - and an item with no art is never the hero, because a billboard with a hole in it is worse than
// the shelf alone (ODHM Q1's default, unbuilt until now).
const heroRows = () => [
  { id: 'continue', title: 'Continue watching', kind: 'continue', items: [
    { id: 9, kind: 'movie', title: 'No Art', posterId: null },
    { id: 7, kind: 'episode', title: 'Pilot', season: 2, episode: 4, posterId: 7, position: 300, duration: 1800 },
  ] },
  { id: 'added', title: 'Recently added', kind: 'added', items: [{ id: 1, kind: 'movie', title: 'Arrival', posterId: 1 }] },
];

test('the hero is what was being watched, and a screen with no art has none', () => {
  const picked = heroOf(heroRows());
  assert.equal(picked.item.title, 'Pilot', 'the first item that has art, not the first item');
  assert.equal(picked.eyebrow, 'Continue watching', 'the rail it came from is what the eyebrow says');

  assert.equal(heroOf([{ id: 'continue', title: 'Continue watching', kind: 'continue', items: [{ id: 9, posterId: null }] }]), null,
    'no art anywhere is no hero, not a hero with an empty box');
  assert.equal(heroOf([heroRows()[1]]).item.title, 'Arrival', 'then Recently added');
  assert.equal(heroOf([{ id: 'released', title: 'Recently released', kind: 'released', items: [{ id: 3, posterId: 3 }] }]).eyebrow,
    'Recently released', 'and then Recently released');
  assert.equal(heroOf([]), null);
  assert.equal(heroOf(null), null);
});

test('the hero draws the poster, its blur, the resume label and two buttons', () => {
  const it = { id: 7, kind: 'episode', title: 'Pilot', sub: 'Nightshade', season: 2, episode: 4, runtime: 1800, posterId: 7 };
  const v = hero(h, art, it, { position: 1450, duration: 1800 }, handlers(), { eyebrow: 'Continue watching', plot: 'A deputy returns.' });
  assert.equal(nodes(v, 'odwash').length, 1, 'the wash is its own layer, under the scrim');
  assert.equal(tagged(v, 'img').length, 2, 'the poster, and a blurred copy of that same poster');
  assert.deepEqual(labels(v, 'odhacts'), ['▶ Resume at 24:10', 'More info']);
  const seen = text(v);
  assert.match(seen, /Continue watching/);
  assert.match(seen, /Nightshade/);
  assert.match(seen, /S2E4/);
  assert.match(seen, /A deputy returns\./);
  assert.match(seen, /6 min left/, '1800 - 1450 seconds, in whole minutes');
  assert.equal(/NaN|undefined/.test(seen), false);

  const bare = { id: 9, kind: 'movie', title: 'Untitled', posterId: null, runtime: 0 };
  const none = hero(h, art, bare, { position: 0, duration: null }, handlers(), {});
  assert.deepEqual(labels(none, 'odhacts'), ['▶ Play', 'More info'], 'nothing started, so nothing to resume');
  assert.equal(nodes(none, 'odbar').length, 0, 'and no bar to fill');
  assert.equal(tagged(none, 'img').length, 0, 'a hero without art still renders its words');
  assert.match(text(none), /No description|Untitled/);
});

test('the hero and the info card keep the original art, not the tile thumbnail', () => {
  const it = { id: 7, kind: 'episode', title: 'Pilot', sub: 'Nightshade', season: 2, episode: 4, runtime: 1800, posterId: 7 };
  const v = hero(h, art, it, { position: 0, duration: 1800 }, handlers());
  assert.deepEqual(tagged(v, 'img').map((n) => n.props.src), ['/api/art/7', '/api/art/7'], 'the hero uses the original');
  const info = odInfo(h, art, { ...it, plot: 'A deputy returns.' }, 'Continue watching').flatMap((n) => tagged(n, 'img'));
  assert.equal(info.length > 0, true);
  assert.equal(info.every((n) => n.props.src === '/api/art/7'), true, 'the info card uses the original');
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
  const img = tagged(g, 'img')[0];
  assert.equal(img.props.src, '/api/art/1?w=240');
  assert.equal(img.props.loading, 'lazy');
  assert.equal(img.props.decoding, 'async');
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

test('an empty search says Nothing matches', () => {
  const msg = text(grid(h, art, { ...newState(), loading: false, q: 'zzz', items: [] }, handlers()));
  assert.match(msg, /Nothing matches/);
  assert.match(msg, /zzz/);
});

test('a film with no poster, no plot and no runtime still renders, with the buttons that apply', () => {
  const bare = { id: 9, kind: 'movie', title: 'Untitled', posterId: null, plot: '', runtime: 0, cast: [], studios: [], sub: '', showId: null };
  const d = detail(h, art, bare, { position: 0, duration: null }, handlers());
  assert.deepEqual(labels(d, 'odacts'), ['Play from beginning', 'Download', 'Add to Watchlist'], 'nothing to resume, nothing to go to');
  assert.match(text(d), /No description for this one\./);
  assert.match(text(d), /Film/);
  assert.equal(/NaN|undefined/.test(text(d)), false);

  const resumed = detail(h, art, { ...bare, id: 10, title: 'Arrival', runtime: 6000 }, { position: 1200, duration: 6000 }, handlers());
  assert.deepEqual(labels(resumed, 'odacts'), ['Play from beginning', 'Resume at 20:00', 'Download', 'Add to Watchlist']);

  const ep = detail(h, art, { ...bare, kind: 'episode', season: 1, episode: 2, sub: 'Nightshade', showId: 4 }, { position: 0, duration: null }, handlers());
  const seen = text(ep);
  assert.match(seen, /Season 1 · Episode 2/);
  assert.match(seen, /Nightshade/);
  assert.match(seen, /Go to Series/);
});

// #198 from the other side: the catalogue stamps a row `file: false` where nothing can be served, so the page
// draws no Play and no Download - two buttons that would 404 - and says where the title can be watched instead.
test('a title the catalogue says has no file offers no play and no download', () => {
  const sig = { id: 21, kind: 'movie', title: 'Se7en', posterId: 21, plot: '', runtime: 0, cast: [], studios: [], sub: '', showId: null, file: false };
  const d = detail(h, art, sig, { position: 1200, duration: 6000 }, handlers());
  assert.equal(tagged(d, 'a').length, 0, 'no Download link: there is nothing to save');
  assert.equal(/Play from beginning|Resume at/.test(text(d)), false, 'and no play button to 404');
  assert.deepEqual(labels(d, 'odacts'), ['A channel airs this one - watch it there.', 'Add to Watchlist'], 'one sentence in their place');
  assert.equal(/NaN|undefined/.test(text(d)), false);

  // a server that sends no stamp answers as it always did: the page keeps the buttons rather than hiding them
  const unstamped = detail(h, art, { ...sig, file: undefined }, { position: 0, duration: null }, handlers());
  assert.deepEqual(labels(unstamped, 'odacts'), ['Play from beginning', 'Download', 'Add to Watchlist']);
});

test('the player tracks menu lists subtitles (Off first) and audio, and asks for a pick', () => {
  const picked = [];
  const tracks = {
    audio: [{ index: 0, title: '', lang: 'eng' }, { index: 1, title: 'Japanese', lang: 'jpn' }],
    subs: [
      { index: 0, source: 'sidecar', title: 'film.en.srt', lang: 'eng' },
      { index: 0, source: 'embedded', title: 'English', lang: 'eng' },
    ],
  };
  const on = { sub: (v) => picked.push(['sub', v]), audio: (v) => picked.push(['audio', v]) };
  const m = tracksMenu(h, tracks, { audio: 1, sub: null }, on);
  const rows = nodes(m, 'trk');
  assert.deepEqual(rows.map((b) => (b.kids ?? []).join('')),
    ['Off', 'film.en.srt · eng', 'English · eng', 'eng', 'Japanese · jpn'], 'Off first, then every track');
  assert.deepEqual(rows.filter((b) => String(b.props.class).includes('on')).map((b) => (b.kids ?? []).join('')),
    ['Off', 'Japanese · jpn'], 'Off is lit when no subtitle is chosen, and the chosen audio is lit');
  rows[1].props.onclick();
  rows[4].props.onclick();
  assert.deepEqual(picked, [['sub', 0], ['audio', 1]], 'the menu asks the host to make the pick');
  assert.match(text(m), /Subtitles/);
  assert.match(text(m), /Audio/);
  assert.match(text(m), /Off/);
});

test('the player asks for the file tracks, attaches a track, and tells the pipe subs=off', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /\/vod\/\$\{it\.id\}\/tracks/);
  assert.match(app, /q\.set\('subs', 'off'\)/, 'the client draws the subtitle, so the server burns none');
  assert.match(app, /h\('track', \{ kind: 'subtitles'/);
  assert.match(app, /od\.tracksMenu\(h, S\.playingVod\.tracks/);
});

test('the player steps its speed through the five settings and says which one it is on', () => {
  assert.deepEqual(SPEEDS, [0.5, 1, 1.25, 1.5, 2]);
  assert.equal(speedStep(1, 1), 1.25);
  assert.equal(speedStep(1.25, 1), 1.5);
  assert.equal(speedStep(2, 1), 2, 'the top does not wrap to the bottom');
  assert.equal(speedStep(0.5, -1), 0.5);
  assert.equal(speedStep(1, -1), 0.5);
  assert.equal(speedStep('nonsense', 1), 1.25, 'an unknown speed starts from 1x');
  assert.equal(speedLabel(1), '1x');
  assert.equal(speedLabel(0.5), '0.5x');
  assert.equal(speedLabel(1.25), '1.25x');
});

test('the resume prompt offers Resume or Play from beginning, and the countdown card offers Play now or Cancel', () => {
  const picked = [];
  const rp = resumePrompt(h, { title: 'Arrival', runtime: 6900 }, { position: 1200, duration: 6900 },
    { resume: () => picked.push('resume'), restart: () => picked.push('restart') });
  assert.match(text(rp), /Arrival/);
  assert.match(text(rp), /Resume at 20:00/);
  assert.match(text(rp), /Play from beginning/);
  nodes(rp, 'rp-resume')[0].props.onclick();
  nodes(rp, 'rp-restart')[0].props.onclick();
  assert.deepEqual(picked, ['resume', 'restart']);

  const next = { season: 2, episode: 3, title: 'The Garden' };
  const card = nextUpCard(h, next, 7, { play: () => picked.push('play'), cancel: () => picked.push('cancel') });
  assert.match(text(card), /Up next in 7s/);
  assert.match(text(card), /S2E3 · The Garden/);
  assert.match(text(card), /Play now/);
  assert.match(text(card), /Cancel/);
  nodes(card, 'nextup-play')[0].props.onclick();
  nodes(card, 'nextup-x')[0].props.onclick();
  assert.deepEqual(picked.slice(2), ['play', 'cancel']);
  assert.match(text(nextUpCard(h, next, 0, { play() {}, cancel() {} })), /Up next/);
});

test('the chosen audio and subtitle track carries into the next episode', () => {
  const prev = {
    tracks: {
      audio: [{ index: 0, lang: 'eng', title: '' }, { index: 1, lang: 'jpn', title: 'Japanese' }],
      subs: [{ index: 0, source: 'sidecar', lang: 'eng', title: 'film.en.srt' }],
    },
    sel: { audio: 1, sub: 0 },
  };
  const same = carryTracks(prev, {
    audio: [{ index: 0, lang: 'eng', title: '' }, { index: 1, lang: 'jpn', title: 'Japanese' }],
    subs: [
      { index: 0, source: 'sidecar', lang: 'eng', title: 'next.en.srt' },
      { index: 1, source: 'sidecar', lang: 'eng', title: 'film.en.srt' },
    ],
  });
  assert.deepEqual(same, { audio: 1, sub: 1 }, 'matched by language and title, not index alone');
  assert.deepEqual(carryTracks(prev, {
    audio: [{ index: 0, lang: 'jpn', title: 'Japanese' }, { index: 1, lang: 'eng', title: '' }],
    subs: [],
  }), { audio: 0, sub: null }, 'a subtitle the next episode does not carry reads as Off');
  assert.deepEqual(carryTracks(prev, { audio: [{ index: 0, lang: 'eng', title: '' }], subs: [] }),
    { audio: 0, sub: null }, 'a missing audio label falls back to the same index, clamped');
});

test('the player wires the speed button, the countdown and the resume prompt (S5)', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /transportEls\.speed = btn\('1x', 'Playback speed'/);
  assert.match(app, /od\.nextUpCard\(h, next, left/);
  assert.match(app, /od\.resumePrompt\(h, r\.it, r\.place/);
  assert.match(app, /od\.carryTracks\(carried, tracks\)/);
  assert.match(app, /applySpeed\(\)/);
});

test('the item page draws the watchlist button in both states, and the rail is hidden from See all', () => {
  const toggled = [];
  const on = { ...handlers(), watchlist: (it) => toggled.push(it.id) };
  const bare = { id: 9, kind: 'movie', title: 'Untitled', posterId: null, plot: '', runtime: 0, cast: [], studios: [], sub: '', showId: null };

  const off = detail(h, art, { ...bare, watchlisted: false }, { position: 0, duration: null }, on);
  assert.deepEqual(labels(off, 'odacts'), ['Play from beginning', 'Download', 'Add to Watchlist']);
  nodes(off, 'odacts')[0].kids.find((b) => (b.kids ?? []).join('') === 'Add to Watchlist').props.onclick();
  assert.deepEqual(toggled, [9], 'the button asks the host to toggle the title');

  const on2 = detail(h, art, { ...bare, watchlisted: true }, { position: 0, duration: null }, on);
  assert.deepEqual(labels(on2, 'odacts'), ['Play from beginning', 'Download', 'Remove from Watchlist']);

  const st = railSt({ rows: [
    { id: 'watchlist', title: 'Watchlist', kind: 'watchlist', scope: { type: null }, total: 1,
      items: [{ id: 1, kind: 'movie', title: 'Arrival', posterId: 1 }] },
    railSt().rows[0],
  ] });
  const view = rails(h, art, st, handlers());
  assert.deepEqual(tagged(view, 'h3').map((n) => (n.kids ?? []).join('')), ['Watchlist', 'Continue watching']);
  assert.deepEqual(nodes(view, 'odsee'), [], 'the watchlist is all of itself, so it has no See all');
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

test('a title page draws the full metadata the scanner holds and a rail of its first genre', () => {
  const opened = [];
  const on = { ...handlers(), open: (it) => opened.push(it.id) };
  const film = {
    id: 1, kind: 'movie', title: 'Arrival', posterId: 1, year: 2016, mpaa: 'PG-13', rating: 7.9, runtime: 6960,
    plot: 'A linguist meets a heptapod.', cast: ['Amy Adams', 'Jeremy Renner'], studios: ['Paramount'], genres: ['Sci-Fi', 'Drama'],
    sub: '', showId: null, related: [{ id: 2, kind: 'movie', title: 'Interstellar', posterId: 2 }],
  };
  const d = detail(h, art, film, { position: 0, duration: null }, on);
  const seen = text(d);
  assert.match(seen, /7\.9/, 'rating');
  assert.match(seen, /PG-13/, 'certification');
  assert.match(seen, /116 min/, 'runtime');
  assert.match(seen, /Sci-Fi, Drama/, 'genres');
  assert.match(seen, /Paramount/, 'studio');
  assert.match(seen, /Amy Adams/, 'cast');
  assert.match(seen, /More in Sci-Fi/, 'the related rail names the first genre');
  assert.equal(nodes(d, 'odtile').length, 1);
  nodes(d, 'odtile')[0].props.onclick();
  assert.deepEqual(opened, [2], 'the related tile opens a title that exists');
});

test('a series page draws its metadata, episode plot and rating, and the genre rail', () => {
  const s = {
    id: 4, title: 'Nightshade', episodes: 2, posterId: 7, year: 2021, mpaa: 'TV-MA', rating: 8.4, runtime: 3600,
    plot: 'A garden that remembers.', genres: ['Horror'], studios: ['A24'], cast: ['Theo Grant', 'Mara Voss'],
    seasons: [{ season: 1, episodes: [
      { id: 11, title: 'Pilot', episode: 1, runtime: 1800, plot: 'The first night.', rating: 8.1 },
      { id: 12, title: 'Second', episode: 2, runtime: 1800 },
    ] }],
    related: [{ id: 9, kind: 'series', title: 'Harbor Lights', posterId: 9 }],
  };
  const v = seriesView(h, art, s, handlers());
  const seen = text(v);
  assert.match(seen, /8\.4/, 'series rating');
  assert.match(seen, /TV-MA/, 'series certification');
  assert.match(seen, /60 min/, 'series runtime');
  assert.match(seen, /Horror/, 'genres');
  assert.match(seen, /A24/, 'studio');
  assert.match(seen, /Theo Grant/, 'cast');
  assert.match(seen, /The first night\./, 'episode plot');
  assert.match(seen, /8\.1/, 'episode rating');
  assert.match(seen, /More in Horror/);
  assert.equal(nodes(v, 'odtile').length, 1, 'the related rail draws a tile');
  assert.equal(nodes(v, 'odep').length, 2);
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

// ODPL A1: the scrollbar is gone, so the rail's own arithmetic has to be right - a wrong `per` cuts a
// N1: the end of an episode offers the one after it, so "the next one" is decided once, in the same order
// the page draws - a season boundary crosses into the next season, and the end of a series is an end.
test('the next episode is the neighbour in the order the page draws, and nothing past the last one', () => {
  const s = {
    id: 4, seasons: [
      { season: 1, episodes: [{ id: 11, title: 'Pilot', episode: 1 }, { id: 12, title: 'Second', episode: 2 }] },
      { season: 2, episodes: [{ id: 13, title: 'Again', episode: 1 }] },
    ],
  };
  assert.equal(nextEpisode(s, 11)?.id, 12, 'mid-season: the next episode of the same season');
  assert.equal(nextEpisode(s, 12)?.id, 13, 'a season boundary is the next season, not nothing');
  assert.equal(nextEpisode(s, 11)?.season, 1, 'and the neighbour carries the season it sits in');
  assert.equal(nextEpisode(s, 12)?.season, 2);
  assert.equal(nextEpisode(s, 13), null, 'the last episode of the last season offers nothing');
  assert.equal(nextEpisode(s, 999), null, 'an id the series does not hold offers nothing');
  assert.equal(nextEpisode(s, null), null, 'and neither does an id that is not there at all');
  assert.equal(nextEpisode({ id: 7, seasons: [{ season: 1, episodes: [{ id: 70, title: 'Only' }] }] }, 70), null,
    'a one-episode series is a series with no next');
  assert.equal(nextEpisode(null, 11), null, 'no series at all is the same end');
});


// poster in half or hides one, and there is no scrollbar left to reach it with.
test('the fit is arithmetic: a whole number of posters, inside the room the arrows leave', () => {
  const room = (w) => fitStrip(w - 56, 20); // a rail's content box: the guide less its 28px padding a side
  const wide = room(1920), mid = room(1400), narrow = room(1100);
  assert.ok(wide.per > mid.per && mid.per > narrow.per, 'a wider window holds more posters');
  for (const [w, f] of [[1920, wide], [1400, mid], [1100, narrow]]) {
    assert.ok(f.tile >= 148 && f.tile <= 240, `${w}px: a poster is still a poster`);
    assert.ok(f.pages * f.per >= 20, `${w}px: every one of the twenty titles is on some page`);
    assert.ok(f.per * f.tile + (f.per - 1) * 20 <= w - 56, `${w}px: and they fit the rail without being cut`);
  }
  assert.deepEqual(fitStrip(0, 7), { tile: 200, per: 7, pages: 1 }, 'nothing measured is one page, never a lost title');
  assert.equal(fitStrip(4000, 5).pages, 1, 'a rail shorter than a page has one page');
  assert.equal(railPager(h, 0, 1, () => {}), null, 'and then draws no arrows at all');
});

test('a rail pages: a page of posters, an arrow at each end, and nothing drawn past the page', () => {
  const many = {
    id: 'genre:Horror', title: 'Horror', kind: 'genre', scope: { genre: 'Horror' }, total: 12,
    items: Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, kind: 'movie', title: `Film ${i + 1}`, posterId: 100 + i })),
  };
  const short = {
    id: 'decade:1990', title: '1990s', kind: 'decade', scope: { decade: 1990 }, total: 2,
    items: [{ id: 1, kind: 'movie', title: 'One' }, { id: 2, kind: 'movie', title: 'Two' }],
  };
  const fit = { 'genre:Horror': { tile: 204, per: 4, pages: 3 }, 'decade:1990': { tile: 204, per: 4, pages: 1 } };
  const st = (page) => railSt({ rows: [many, short], row: 0, sel: 0, fit, page });
  // the tiles of one rail: a rail that fits draws all of its own, so the page is asserted per rail
  const titles = (view, ri = 0) => nodes(nodes(view, 'odrail')[ri], 'odtile').map((n) => (n.kids[1]?.kids ?? []).join(''));
  const arrows = (view) => nodes(view, 'odpagebtn');

  const first = rails(h, art, st({}), handlers());
  assert.deepEqual(titles(first), ['Film 1', 'Film 2', 'Film 3', 'Film 4'], 'one page of four, not all twelve');
  assert.deepEqual(titles(first, 1), ['One', 'Two'], 'and a rail that fits draws every tile it has');
  assert.equal(arrows(first).length, 2, 'the long rail pages; the short one has no arrows to draw');
  assert.deepEqual(arrows(first).map((b) => b.kids.join('')), ['‹', '›']);
  assert.equal(arrows(first)[0].props.disabled, true, 'nothing before the first page');
  assert.equal(arrows(first)[1].props.disabled, null, 'and somewhere to go after it');

  const last = rails(h, art, st({ 'genre:Horror': 2 }), handlers());
  assert.deepEqual(titles(last), ['Film 9', 'Film 10', 'Film 11', 'Film 12'], 'the third page is the rest of them');
  assert.equal(arrows(last)[1].props.disabled, true, 'and the last page has no next one');

  const moved = rails(h, art, { ...st({ 'genre:Horror': 2 }), sel: 8 }, handlers());
  assert.equal(nodes(moved, 'odtile').filter((n) => String(n.props.class).split(' ').includes('sel')).length, 1,
    'the cursor is marked on the page it is on, and only there');
});

// ODPL A3: the guide header used to keep describing whatever had aired last while the library was up.
test('the header describes the poster, and says something without a plot or a runtime', () => {
  const [poster, body] = odInfo(h, art, {
    title: 'Arrival', kind: 'movie', year: 2016, runtime: 6900, rating: 7.9, posterId: 1, plot: 'A linguist is asked to listen.',
  }, 'Recently added');
  assert.equal(poster.tag, 'img', 'the poster is the first thing in the box, as the guide draws it');
  assert.match(text(body), /Recently added/, 'the rail the tile came from is the eyebrow');
  assert.match(text(body), /Arrival/);
  assert.match(text(body), /Film · 2016 · 115 min · ★ 7\.9/, 'what it is, in one line');
  assert.match(text(body), /A linguist is asked to listen\./);

  const episode = odInfo(h, art, { title: 'Pilot', kind: 'episode', season: 1, episode: 2, showTitle: 'Nightshade' }, '')[1];
  assert.match(text(episode), /S1E2/, 'an episode says which one it is');

  const [none, plain] = odInfo(h, art, { title: 'No Art', kind: 'movie', runtime: 0, posterId: null }, '');
  assert.equal(none.tag, 'div', 'no poster fills the slot with the fallback box');
  assert.match(none.props.class, /\bodnoart\b/);
  assert.match(text(none), /No Art/, 'the title sits in the poster slot');
  assert.equal(nodes(none, 'odnoart-year').length, 0, 'no year, no year line');
  assert.match(text(plain), /Film/, 'and the box still says what it is');
  assert.doesNotMatch(text(plain), /0 min/, 'runtime = 0 says nothing rather than "0 min"');
  assert.match(text(plain), /On demand/, 'an eyebrow falls back to the mode, never to a rail that is not there');
});


test('a row the catalogue stamped as having no file is drawn as a tile that will not play', () => {
  // #198: the catalogue answers what `/vod/:id/verdict` would have said, so the grid can say it before a
  // click. A row that ignores the key - or a server too old to send it - draws the tile it always drew.
  const g = grid(h, art, { ...newState(), items: [
    { key: 'm1', kind: 'movie', id: 1, title: 'There', file: true },
    { key: 'm2', kind: 'movie', id: 2, title: 'Gone', file: false },
    { key: 'm3', kind: 'movie', id: 3, title: 'Unknown' },
  ] }, handlers());
  const tiles = nodes(g, 'odtile');
  assert.equal(tiles.length, 3, 'all three are drawn: a file that is gone is still a title in the library');
  assert.equal(tiles[0].props.class.includes('nofile'), false, 'a row with a file behind it is unchanged');
  assert.equal(tiles[1].props.class.includes('nofile'), true, 'and one without says so');
  assert.equal(tiles[2].props.class.includes('nofile'), false, 'an absent flag is unknown, which is not false');
});

