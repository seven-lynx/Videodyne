// The library as a mode of the guide: films and series, browsed beside the schedule rather than in it.
//
// `public/app.js` owns the guide - chips over channels, the arrows, the player. This module owns the one
// view that is not about a channel, and it exists because a chip cannot be one: a chip is a predicate
// over a channel, and this lists files (plan OND, D9). It imports nothing: the host passes `h`, `art`
// and its own callbacks in, so `public/` stays dependency-free and every function here reads on its own.
//
// Three things it assumes, each measured rather than guessed:
//  1. Every row is a film or a series. `src/ondemand.js` filters by kind before it answers, so no
//     channel, track or clip can arrive - and there is no `tune()` anywhere in this file.
//  2. `runtime = 0` is ordinary (`src/media.js:113`). The resume bar divides only by a duration it
//     actually has, and the label falls back to a clock.
//  3. Which rung of the ladder plays a file is the server's answer (`GET /vod/:id/verdict`), never this
//     module's: `on.play(item, from)` is the host's, and the host picks `/file` or `/stream`.

/** The three orders the grid draws. The ids are what `GET /api/ondemand?sort=` takes. */
export const SORTS = [['title', 'A–Z'], ['year', 'Newest'], ['genre', 'Genre'], ['added', 'Recently added']];
/** The scopes. An empty id is the whole catalogue, which is what the route does with no `type`. */
export const TYPES = [['', 'Everything'], ['movie', 'Films'], ['series', 'Series']];
/** The three screens the toolbar switches between (`GET /api/ondemand/rows?screen=`). */
export const SCREENS = [['home', 'Home'], ['movies', 'Movies'], ['tv', 'TV Shows']];

/** `src/ondemand.js` DEFAULT_LIMIT: asking for a page asks for that many. */
export const PAGE = 200;
/** Under this many seconds a stored place is the beginning, not a resume. */
export const BACK = 5;
/** The tile poster width `GET /api/art/:id?w=` takes from its closed set (src/art.js). */
export const TILE_ART_WIDTH = 240;

/** A fresh view: Home, its rails empty and not drawn yet, cursor on the first tile of the first rail. */
export function newState() {
  return {
    sort: 'title', type: '', genre: '', year: '', decade: '', q: '', offset: 0, items: [], total: 0,
    view: 'rails', screen: 'home', rows: [], row: 0, from: 'rails',
    item: null, showId: null, loading: true, error: '', sel: 0, epSel: 0,
    hero: null, heroPlot: '', hbtn: 0, filters: false,
    page: {}, fit: {}, // per-rail page index and the measured fit that decides one (ODPL A1)
    facets: { genre: [], year: [], type: { movie: 0, series: 0 } },
  };
}

/** The catalogue URL a state asks for. Pure, so a click's query can be asserted with no page. */
export function listUrl(st) {
  const q = new URLSearchParams();
  q.set('sort', st.sort || 'title');
  if (st.q) q.set('q', st.q);
  if (st.type) q.set('type', st.type);
  if (st.genre) q.set('genre', st.genre);
  if (st.year) q.set('year', st.year);
  if (st.decade) q.set('decade', st.decade);
  q.set('offset', String(st.offset || 0));
  q.set('limit', String(PAGE));
  return `/api/ondemand?${q}`;
}

/** The rails URL a screen asks for: Home, the films or the series, plus whose places to show. */
export function rowsUrl(st, viewer) {
  const q = new URLSearchParams({ screen: st.screen || 'home' });
  if (viewer) q.set('viewer', viewer);
  return `/api/ondemand/rows?${q}`;
}

/**
 * The grid a rail's See all opens: that rail's scope, the first page, and the cursor on the first tile.
 * A rail carries its own scope so this needs no parsing of its id - "1990s" is a number again.
 */
export function railState(st, rail) {
  const scope = rail?.scope || {};
  return {
    ...st, view: 'grid', from: 'rails', offset: 0, sel: 0, epSel: 0, year: '',
    type: scope.type || '', genre: scope.genre || '', decade: scope.decade || '', sort: scope.sort || 'title',
  };
}


/** Seconds -> `1:02:03` or `2:05`. Anything that is not a positive number is `0:00`, never `NaN`. */
export function clock(seconds) {
  const n = Number(seconds);
  const s = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/**
 * What the resume button says.
 *
 * A place under five seconds is the beginning and a place within five seconds of the end is the end:
 * resuming either one is a stop dressed up as a button, so both read "Play from beginning".
 */
export function resumeLabel(position, duration) {
  const p = Number(position) || 0, d = Number(duration) || 0;
  if (p < BACK) return 'Play from beginning';
  if (d > 0 && d - p < BACK) return 'Play from beginning';
  return `Resume at ${clock(p)}`;
}

/** How full the resume bar is -> 0..1, and 0 when nothing knows the duration. */
export function progressFraction(position, duration) {
  const p = Number(position) || 0, d = Number(duration) || 0;
  if (!(d > 0) || p <= 0) return 0;
  return Math.min(1, p / d);
}

/**
 * What a rail has room for: the tile width, how many of them fit, and how many pages that makes (ODPL A1).
 *
 * The arrows take their room out of the row rather than out of the last poster - that is the difference
 * between "the strip runs off the end" and "the strip holds a whole number of them". `avail` less a gutter
 * at each edge is divided into as many whole tiles as fit, and the tile becomes the exact width that fills
 * what is left, clamped to 148..240 so a narrow window gets one poster of a usable size rather than a giant
 * one. Pure: the measurement is the caller's, which is what lets a test assert three widths without a
 * browser.
 *
 * `avail` of 0 - a hidden page, or a caller with nothing to measure - answers one page of everything. A
 * wrong measurement may make the shelf ugly; it must never make a title unreachable.
 */
export function fitStrip(avail, count, { tile = 200, gap = 20, arrow = 44, min = 148, max = 240 } = {}) {
  const n = Math.max(0, Number(count) || 0);
  const a = Number(avail) || 0;
  if (!(a > 0)) return { tile, per: Math.max(1, n), pages: 1 };
  const room = Math.max(min, a - 2 * arrow); // the arrow gutters, as `.odstrip.paged` pads them in style.css
  const per = Math.max(1, Math.floor((room + gap) / (tile + gap)));
  const width = Math.max(min, Math.min(max, Math.floor((room - (per - 1) * gap) / per)));
  return { tile: width, per, pages: Math.max(1, Math.ceil(n / per)) };
}

// ------------------------------------------------------------------ the views
// Each takes `h` and `art` from the host rather than importing them, so this file has no dependency and
// no module-scope state: what to draw is an argument, which is what makes a view re-drawable.

/** The thin bar under a tile that says how much of it has been watched. Nothing when nothing has. */
export function resumeBar(h, position, duration) {
  return h('div', { class: 'odbar' },
    h('i', { style: `width:${Math.round(progressFraction(position, duration) * 100)}%` }));
}

/**
 * Which item a screen's hero is built from, and the rail's own title as its eyebrow.
 *
 * Continue watching first - the streaming read of "you were watching this" - then Recently added, then
 * Recently released, and within each the first item that has art. An item with neither a poster nor a
 * backdrop cannot be a hero: a billboard with a hole in it is worse than the shelf alone, and `shows` and
 * `items` carry a poster only (ODHM Q1). `null` when nothing on the screen has art, and then no hero is
 * drawn at all.
 */
export function heroOf(rows) {
  const rails = rows || [];
  const pick = (kind) => {
    const rail = rails.find((r) => r.kind === kind);
    const item = (rail?.items || []).find((it) => it.posterId);
    return item ? { item, eyebrow: rail.title } : null;
  };
  return pick('continue') || pick('added') || pick('released');
}

/**
 * The hero (ODUI U2): the poster at 2:3 beside a blurred copy of itself under a scrim to the page's own
 * background - the only billboard this library can build, because there is no backdrop column and no
 * second art source. `opt` carries what the host knows and the row does not: `eyebrow` (the rail's title),
 * `plot` (one line from `/api/items/:id`), `lit` (the cursor is on it) and `btn` (which of the two is
 * chosen, 0 or 1) - so the hero is as drawable from a stub as every other view here.
 */
export function hero(h, art, it, place, on, opt = {}) {
  const at = Number(place?.position) || 0;
  const dur = Number(place?.duration) || Number(it.runtime) || 0;
  const resume = at >= BACK;
  const where = it.kind === 'episode' && it.season != null ? `S${it.season}E${it.episode ?? '?'}` : '';
  const bits = [where, it.sub || '', it.year ? String(it.year) : '', it.genre || '',
    it.runtime ? `${Math.round(it.runtime / 60)} min` : '',
    it.rating ? `★ ${Number(it.rating).toFixed(1)}` : ''].filter(Boolean);
  const left = dur > at ? Math.round((dur - at) / 60) : 0;
  const poster = it.posterId ? art(it.posterId) : null;
  return h('section', { class: `odhero ${opt.lit ? 'sel' : ''}` },
    h('div', { class: 'odwash', 'aria-hidden': 'true' }, poster),
    h('div', { class: 'odfade' }),
    h('div', { class: 'odherobody' },
      h('div', { class: 'odposter' }, poster),
      h('div', { class: 'odherotext' },
        h('div', { class: 'odeyebrow' }, opt.eyebrow || 'Continue watching'),
        h('h1', {}, it.title),
        bits.length ? h('div', { class: 'odhmeta' }, bits.join(' · ')) : null,
        opt.plot ? h('div', { class: 'odhplot' }, opt.plot) : null,
        resume ? h('div', { class: 'odhresume' },
          h('div', { class: 'odbar' }, h('i', { style: `width:${Math.round(progressFraction(at, dur) * 100)}%` })),
          left ? h('span', {}, `${left} min left`) : null) : null,
        h('div', { class: 'odhacts' },
          h('button', { class: `sm on ${opt.btn === 0 ? 'sel' : ''}`, onclick: () => on.play(it, resume ? at : 0) },
            resume ? `▶ ${resumeLabel(at, dur)}` : '▶ Play'),
          h('button', { class: `sm ${opt.btn === 1 ? 'sel' : ''}`, onclick: () => on.open(it) }, 'More info')))));
}

/**
 * One chip. The label and nothing else: a chip says *what it would show*, never how much of it there is
 * (ODUI D1). Six of these used to carry a facet count, which is a number about a shelf the viewer has not
 * opened yet - the one thing the library's chrome does not owe anybody.
 */
const chip = (h, label, on, click) => h('button', { class: `chip ${on ? 'on' : ''}`, onclick: click }, label);

/** What the page calls the scope a rail's See all opened: `Horror`, `1990s`, `Films · Horror`, `Everything`. */
export function scopeTitle(st) {
  const bits = [];
  if (st.genre) bits.push(st.genre);
  if (st.decade) bits.push(`${st.decade}s`);
  else if (st.year) bits.push(String(st.year));
  if (st.type === 'movie') bits.push('Films');
  else if (st.type === 'series') bits.push('Series');
  return bits.length ? bits.join(' · ') : 'Everything';
}

/**
 * The page's own header (ODUI D2): the three screens as tabs, in the page rather than in the channel
 * toolbar, sticky so a screen of eight rails never loses them. On the grid - the one page that is a list
 * rather than a shelf - it also carries the way back and the scope the list is scoped to.
 */
export function pageHeader(h, st, on) {
  return h('header', { class: 'odhead' },
    h('nav', { class: 'odtabs' }, ...SCREENS.map(([id, label]) => h('button', {
      class: `odtab ${st.screen === id ? 'on' : ''}`, onclick: () => on.screen(id),
    }, label))),
    st.view === 'grid'
      ? h('div', { class: 'odcrumb' },
        h('button', { class: 'odcrumbbtn', onclick: on.back }, '← Back'),
        h('span', { class: 'odtitle' }, scopeTitle(st)))
      : null);
}

/**
 * The grid's tools: the four orders as one segmented control, then the facets behind a single `Filters`
 * disclosure, closed until a viewer asks for it. A permanent wall of eight chip rows is what the library
 * looked like before; a filter is an act, not a banner.
 *
 * A facet row with nothing in it draws nothing, because 0 genres is a library nobody tagged - a lone
 * "Uncategorised" chip is noise.
 */
export function chips(h, st, on) {
  const facet = (title, rows, active, pick) => (rows.length ? h('div', { class: 'odrow' },
    h('span', { class: 'odlabel' }, title),
    ...rows.map((r) => chip(h, r.label ?? r.name, r.name === active, () => pick(r.name === active ? '' : r.name)))) : null);
  return h('div', { class: 'odtools' },
    h('div', { class: 'odtoolrow' },
      h('div', { class: 'odseg' }, ...SORTS.map(([id, label]) => h('button', {
        class: `odsegbtn ${st.sort === id ? 'on' : ''}`, onclick: () => on.sort(id),
      }, label))),
      h('button', { class: `chip odfilter ${st.filters ? 'on' : ''}`, onclick: on.filters },
        st.filters ? 'Hide filters' : 'Filters')),
    st.filters ? h('div', { class: 'odpanels' },
      h('div', { class: 'odrow' }, h('span', { class: 'odlabel' }, 'Show'),
        ...TYPES.map(([id, label]) => chip(h, label, st.type === id, () => on.type(id)))),
      facet('Genre', st.facets.genre, st.genre, on.genre),
      facet('Year', st.facets.year.map((y) => ({ name: String(y.year), label: String(y.year) })), st.year, on.year)) : null);
}

/** The second line under a tile: what it is, in the words a viewer uses for it. */
function tileSub(it) {
  if (it.kind === 'series') return `${it.episodes} episode${it.episodes === 1 ? '' : 's'}`;
  // an episode in a rail says which one it is and what it belongs to; a film just says what it is
  const where = it.kind === 'episode'
    ? [it.showTitle || '', it.season != null ? `S${it.season}E${it.episode ?? '?'}` : ''].filter(Boolean).join(' · ')
    : '';
  return [where, it.year ? String(it.year) : '', it.runtime ? `${Math.round(it.runtime / 60)} min` : '']
    .filter(Boolean).join(' · ');
}

/**
 * The title and year a tile or info card shows in a poster's 2:3 box when there is no art
 * (`odnoart`): centered, readable at the tile's size, and the same box a poster would fill.
 */
function noArtBox(h, it) {
  const title = it?.title || it?.showTitle || 'Untitled';
  const year = it?.year ? String(it.year) : '';
  return h('div', { class: 'odart odnoart' },
    h('span', { class: 'odnoart-title' }, title),
    year ? h('span', { class: 'odnoart-year' }, year) : null);
}

/**
 * One tile: the art, the title, what it is, and a resume bar when it has a place. A library with no art
 * still draws a tile - the poster is the only thing allowed to be missing (OND O5), and the box it leaves
 * is the same 2:3 a poster would fill, so a rail does not change height per title.
 */
function tile(h, art, it, selected, on) {
  // `file: false` is the catalogue saying the row has nothing to serve: the tile is drawn, and drawn as one
  // that will not play - the click still opens the detail page, and `odPlay` refuses it without a round trip
  const noFile = it.file === false ? ' nofile' : '';
  return h('div', { class: `odtile ${selected ? 'sel' : ''}${noFile}`, tabindex: '0', onclick: () => on.open(it) },
    it.posterId
      ? h('img', {
          src: `/api/art/${it.posterId}?w=${TILE_ART_WIDTH}`, loading: 'lazy', decoding: 'async',
          onerror: (e) => { e.target.replaceWith(noArtBox(h, it)); },
        })
      : noArtBox(h, it),
    h('div', { class: 't' }, it.title),
    h('div', { class: 's' }, tileSub(it)),
    it.position ? resumeBar(h, it.position, it.duration) : null);
}

/**
 * The grid: one tile per film or series. What a rail's See all opens, so it is the whole shelf at that
 * scope rather than the twenty a rail draws.
 */
export function grid(h, art, st, on) {
  if (st.error) return h('div', { class: 'odmsg' }, `Could not read the library: ${st.error}`);
  if (!st.items.length) {
    return h('div', { class: 'odmsg' }, st.loading ? 'Reading the library…'
      : st.q ? `Nothing matches "${st.q}".`
      : 'Nothing to show: add a library in Setup, or clear a chip.');
  }
  const sel = st.sel ?? 0;
  return h('div', { class: 'odgrid' }, ...st.items.map((it, i) => tile(h, art, it, i === sel, on)));
}

/**
 * A rail's two arrows (ODPL D1): `‹` and `›`, disabled at an end so the pair never moves under the pointer,
 * and absent entirely when the rail fits on one page - a button that is not drawn cannot be mistaken for a
 * scrollbar, and a rail of six titles has nothing to page. `page` is 0-based.
 */
export function railPager(h, page, pages, on) {
  if (!(pages > 1)) return null;
  const arrow = (dir, label) => {
    const off = dir < 0 ? page <= 0 : page >= pages - 1;
    return h('button', {
      class: `odpagebtn ${dir < 0 ? 'prev' : 'next'}`, 'aria-label': dir < 0 ? 'Earlier titles' : 'Later titles',
      disabled: off ? true : null, onclick: () => { if (!off) on(dir); },
    }, label);
  };
  return [arrow(-1, '‹'), arrow(1, '›')];
}

/**
 * The screens (ODHM): Home, Movies and TV Shows, each a stack of rails - Continue watching, Recently
 * added, Recently released, then one per genre and one per decade. The server composes them
 * (`GET /api/ondemand/rows`), so this draws what it is given and decides nothing about order.
 *
 * The cursor is a pair: `st.row` is the rail, `st.sel` the tile in it, so a rail's length is its own
 * `items.length` and nothing has to be measured in the DOM. Only the rail the cursor is on marks a tile,
 * which is what keeps a screen with eight rails from looking like eight selections.
 *
 * A rail holds one page of posters at a time (ODPL A1): `st.fit` is the measured fit and `st.page` the
 * rail's own page, so the strip is never scrolled - it is cut - and the arrows page exactly what was cut.
 * The page index rather than a pixel offset is what lets a re-render put the same tiles back, which
 * `odPaintSelection` in the host does on every cursor move.
 */
export function rails(h, art, st, on) {
  if (st.error) return h('div', { class: 'odmsg' }, `Could not read the library: ${st.error}`);
  if (!st.rows.length) {
    return h('div', { class: 'odmsg' }, st.loading ? 'Reading the library…'
      : 'Nothing to show: add a library in Setup, and the shelves fill in as the scan finds titles.');
  }
  const row = st.row ?? 0, sel = st.sel ?? 0;
  return h('div', { class: 'odrails' }, ...st.rows.map((rail, ri) => {
    const fit = st.fit?.[rail.id] || fitStrip(0, rail.items.length);
    const page = Math.min(Math.max(0, Number(st.page?.[rail.id]) || 0), Math.max(0, fit.pages - 1));
    const from = page * fit.per;
    const shown = rail.items.slice(from, from + fit.per);
    return h('section', { class: `odrail ${ri === row ? 'on' : ''}`, 'data-rail': rail.id },
      h('div', { class: 'odrailhead' },
        h('h3', {}, rail.title),
        // a continue rail and the watchlist are all of themselves, so there is nothing beyond them to open
        rail.kind === 'continue' || rail.kind === 'watchlist' ? null : h('button', { class: 'odsee', onclick: () => on.rail(rail) }, 'See all ›')),
      h('div', { class: 'odrailbody' },
        h('div', { class: `odstrip ${fit.pages > 1 ? 'paged' : ''}`, style: `--od-tile:${fit.tile}px` },
          ...shown.map((it, i) => tile(h, art, it, ri === row && from + i === sel, on))),
        ...(railPager(h, page, fit.pages, (dir) => on.page(rail.id, dir)) || [])));
  }));
}


/**
 * The library's reading of the guide header (ODPL A3/D6).
 *
 * `#info` exists to describe whatever the cursor is on - a programme while the guide is up, a file while
 * the library is - so this is the same box with the same words, built from a catalogue row: the poster, the
 * title, what it is, and one line of plot. It replaces the schedule's body rather than sitting beside it,
 * because a header naming a programme the viewer is not looking at is the one thing it must never do. The
 * classes are the ones `showInfo` already draws (`.sub`, `.meta`, `.plot`), so no theme block is edited and
 * every one of the twelve themes keeps its own type.
 *
 * The poster is the only thing allowed to be missing (`runtime = 0` is ordinary, `src/media.js`), and a
 * title with no art keeps the box the art would have filled rather than collapsing the header.
 */
export function odInfo(h, art, it, eyebrow) {
  const where = it.season != null && it.episode != null ? `S${it.season}E${it.episode}`
    : it.kind === 'series' ? 'Series' : 'Film';
  const bits = [it.sub || '', it.year ? String(it.year) : '', it.mpaa || '',
    it.runtime ? `${Math.round(it.runtime / 60)} min` : '',
    it.rating ? `★ ${Number(it.rating).toFixed(1)}` : ''].filter(Boolean);
  const fallback = () => noArtBox(h, it);
  return [
    it.posterId ? art(it.posterId, fallback) : fallback(),
    h('div', { style: 'min-width:0' },
      h('div', { class: 'sub' }, eyebrow || 'On demand'),
      h('h2', {}, it.title || 'Untitled'),
      h('div', { class: 'meta' }, [where, ...bits].filter(Boolean).join(' · ')),
      h('div', { class: 'plot' }, it.plot || '')),
  ];
}

/**
 * Every episode of a series in the order the page draws them, each carrying `showId` -> `[episode]`.
 *
 * The page draws seasons, but the cursor is one index into one list: flattening here means the arrows,
 * the page and the route all agree on what "the third episode" means without the host re-deriving it.
 */
export function flatEpisodes(s) {
  return (s?.seasons || []).flatMap((sea) => (sea.episodes || []).map((e) => ({ ...e, season: sea.season, showId: s.id })));
}

/**
 * The episode that follows `id` in the order the page draws, or `null` -> `[episode]`.
 *
 * `null` is the answer for the last episode of the last season, for an id the series does not hold, and
 * for no series at all - the three cases where the end of one file is the end, not a door to another.
 */
export function nextEpisode(s, id) {
  const flat = flatEpisodes(s);
  const at = flat.findIndex((e) => e.id === id);
  return at < 0 ? null : flat[at + 1] || null;
}

/** Playback speeds the film and episode player steps through (S5). */
export const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

/** The next speed in `dir` (+1 faster, -1 slower), clamped at the ends rather than wrapping past 2x to 0.5x. */
export function speedStep(current, dir = 1) {
  const now = Number(current) || 1;
  let at = 1;
  SPEEDS.forEach((s, i) => { if (Math.abs(s - now) < Math.abs(SPEEDS[at] - now)) at = i; });
  const next = Math.max(0, Math.min(SPEEDS.length - 1, at + (dir < 0 ? -1 : 1)));
  return SPEEDS[next];
}

/** What the transport's speed button says: `1x`, `1.25x`, `0.5x`. */
export const speedLabel = (s) => `${Number(s) || 1}x`;

/**
 * The resume prompt (S5): a partly-watched title opened at the start offers **Resume** at its saved place
 * or **Play from beginning**. The host decides when it is shown and what the two buttons do.
 */
export function resumePrompt(h, it, place, on) {
  const at = Number(place?.position) || 0;
  const dur = Number(place?.duration) || Number(it?.runtime) || 0;
  return h('div', { class: 'resumeprompt' },
    h('div', { class: 'rptitle' }, it?.title || 'Untitled'),
    h('div', { class: 'rpsub' }, `You stopped at ${clock(at)}`),
    h('div', { class: 'rpbtns' },
      h('button', { class: 'rp-resume', onclick: () => on.resume() }, resumeLabel(at, dur)),
      h('button', { class: 'rp-restart', onclick: () => on.restart() }, 'Play from beginning')));
}

/**
 * The next-episode countdown card (S5): the episode that follows, how many seconds until it plays, and
 * **Play now** / **Cancel** (Cancel keeps the stopped picture). The host owns the clock and the play.
 */
export function nextUpCard(h, next, left, on) {
  const where = next?.season != null && next?.episode != null ? `S${next.season}E${next.episode}` : '';
  const n = Math.max(0, Math.ceil(Number(left) || 0));
  return h('div', { class: 'nextup-card' },
    h('div', { class: 'nextup-sub' }, n > 0 ? `Up next in ${n}s` : 'Up next'),
    h('div', { class: 'nextup-title' }, [where, next?.title || 'Untitled'].filter(Boolean).join(' · ')),
    h('div', { class: 'nextup-btns' },
      h('button', { class: 'nextup-play', onclick: () => on.play() }, 'Play now'),
      h('button', { class: 'nextup-x', title: 'Not now', onclick: () => on.cancel() }, 'Cancel')));
}

/**
 * The audio and subtitle choice carried from one episode to the next (S5): matched by language and title
 * first, so a re-encode that reorders streams keeps the same track, and the same index when the next
 * file has no matching label. A chosen subtitle the next episode does not carry reads as Off.
 */
export function carryTracks(prev, nextTracks) {
  const sel = prev?.sel || {};
  const pick = (wasList, now, at) => {
    if (!now?.length) return 0;
    const was = wasList?.[at];
    if (was) {
      const hit = now.findIndex((t) => (t.lang || '') === (was.lang || '') && (t.title || '') === (was.title || ''));
      if (hit >= 0) return hit;
    }
    return Math.max(0, Math.min(now.length - 1, Number(at) || 0));
  };
  const audio = pick(prev?.tracks?.audio, nextTracks?.audio, sel.audio ?? 0);
  let sub = null;
  const wasSub = sel.sub != null ? prev?.tracks?.subs?.[sel.sub] : null;
  if (wasSub) {
    const hit = (nextTracks?.subs || []).findIndex((t) => t.source === wasSub.source && (t.lang || '') === (wasSub.lang || '') && (t.title || '') === (wasSub.title || ''));
    if (hit >= 0) sub = hit;
  }
  return { audio, sub };
}

/**
 * The player's Subtitles/Audio menu (S4): the file's subtitle tracks (Off first) and its audio tracks, as
 * one panel the transport can show over the picture. `tracks` is the answer from `GET /vod/:id/tracks`,
 * `sel` is `{audio, sub}` (a 0-based audio index and a 0-based index into `subs`, null for Off), and `on`
 * carries `sub(index|null)` and `audio(index)`. Nothing here plays anything: the host re-spawns the pipe
 * or attaches the `<track>`, which is what makes the panel drawable from a stub with no player.
 */
export function tracksMenu(h, tracks, sel, on) {
  const audio = tracks?.audio || [], subs = tracks?.subs || [];
  const row = (label, active, click) => h('button', { class: `trk ${active ? 'on' : ''}`, onclick: click }, label);
  const label = (t) => [t.title, t.lang].filter(Boolean).join(' · ') || `Track ${Number(t.index) + 1}`;
  return h('div', { class: 'trkmenu' },
    h('div', { class: 'trkcol' },
      h('h4', {}, 'Subtitles'),
      row('Off', sel?.sub == null, () => on.sub(null)),
      ...subs.map((t, i) => row(label(t), sel?.sub === i, () => on.sub(i)))),
    h('div', { class: 'trkcol' },
      h('h4', {}, 'Audio'),
      ...audio.map((t, i) => row(label(t), sel?.audio === i, () => on.audio(i)))));
}

/**
 * One film or one episode, with the buttons `OND` is done when they work.
 *
 * `it` is the host's normalised row: `{id, title, sub, plot, year, mpaa, rating, runtime, cast:[names],
 * studios, posterId, kind, season, episode, showId, file}`; `place` is `{position, duration}` from the
 * progress route. The resume button is not drawn when there is nothing to resume, which leaves "Play from
 * beginning" as the only button on a film nobody has started - and no button at all is hidden behind a
 * disabled state a viewer would have to interpret.
 *
 * `file === false` is the catalogue's own stamp for a title with nothing to serve - a starter-pack item, a
 * stream address, a file gone since the scan (#198) - and that page draws no Play and no Download, only the
 * sentence, so a button on this one is never a button that 404s. **Download** is an anchor rather than a
 * button because the browser is what saves the film: `/vod/:id/file?download=1` answers
 * `content-disposition: attachment` with the name the library holds it under, and the session cookie the
 * page already has is what authorizes the read, so no key rides in the link.
 */
/** The rail of titles sharing a page's first genre, drawn as tiles under its metadata. */
function relatedRail(h, art, items, on, genre) {
  if (!items || !items.length) return null;
  return h('section', { class: 'odrelated' },
    h('h3', {}, genre ? `More in ${genre}` : 'More like this'),
    h('div', { class: 'odgrid' }, ...items.map((it) => tile(h, art, it, false, on))));
}

export function detail(h, art, it, place, on) {
  const sub = it.kind === 'series' ? 'Series' : it.season != null
    ? `Season ${it.season}${it.episode != null ? ` · Episode ${it.episode}` : ''}` : 'Film';
  const bits = [sub, it.year ? String(it.year) : '', it.mpaa || '',
    it.rating ? `★ ${Number(it.rating).toFixed(1)}` : '', it.runtime ? `${Math.round(it.runtime / 60)} min` : '']
    .filter(Boolean);
  const at = Number(place?.position) || 0;
  const dur = Number(place?.duration) || Number(it.runtime) || 0;
  const serve = it.file !== false; // the server stamped `false` only where there is no file to fetch
  return h('div', { class: 'oddetail' },
    it.posterId ? h('div', { class: 'odwash', 'aria-hidden': 'true' }, art(it.posterId)) : null,
    it.posterId ? h('div', { class: 'odfade' }) : null,
    h('div', { class: 'odart' }, it.posterId ? art(it.posterId) : null),
    h('div', { class: 'odbody' },
      h('div', { class: 'odback' }, h('button', { class: 'sm', onclick: on.back }, '← Back')),
      h('h2', {}, it.title),
      it.sub ? h('div', { class: 'sub' }, it.sub) : null,
      h('div', { class: 'odmeta' }, ...bits.map((b) => h('span', { class: 'pill' }, b))),
      h('div', { class: 'plot' }, it.plot || 'No description for this one.'),
      it.cast?.length ? h('div', { class: 'cast' }, 'Starring: ' + it.cast.slice(0, 6).join(', ')) : null,
      it.studios?.length ? h('div', { class: 'cast' }, 'Studio: ' + it.studios.join(', ')) : null,
      it.genres?.length ? h('div', { class: 'cast' }, 'Genres: ' + it.genres.join(', ')) : null,
      h('div', { class: 'odacts' },
        serve
          ? [
            h('button', { class: 'sm on', onclick: () => on.play(it, 0, { choice: true }) }, 'Play from beginning'),
            at >= BACK ? h('button', { class: 'sm', onclick: () => on.play(it, at) }, resumeLabel(at, dur)) : null,
            h('a', { class: 'sm', href: `/vod/${it.id}/file?download=1` }, 'Download'),
            it.showId ? h('button', { class: 'sm', onclick: () => on.series(it.showId) }, 'Go to Series') : null,
          ]
          : h('div', { class: 'note' }, 'A channel airs this one - watch it there.'),
        h('button', { class: `sm ${it.watchlisted ? 'on' : ''}`, onclick: () => on.watchlist(it) },
          it.watchlisted ? 'Remove from Watchlist' : 'Add to Watchlist')),
      relatedRail(h, art, it.related, on, it.genres?.[0])));
}

/**
 * One series: its own page, then a row per episode in season order, each opening that episode. `sel` is
 * the cursor the arrows move, indexed in `flatEpisodes(s)` order - the same order this draws.
 */
export function seriesView(h, art, s, on, sel = 0) {
  const bits = [s.year ? String(s.year) : '', s.mpaa || '',
    s.rating ? `★ ${Number(s.rating).toFixed(1)}` : '', s.runtime ? `${Math.round(s.runtime / 60)} min` : '',
    `${s.episodes} episode${s.episodes === 1 ? '' : 's'}`]
    .filter(Boolean);
  let i = -1;
  return h('div', { class: 'oddetail wide' },
    s.posterId ? h('div', { class: 'odwash', 'aria-hidden': 'true' }, art(s.posterId)) : null,
    s.posterId ? h('div', { class: 'odfade' }) : null,
    h('div', { class: 'odart' }, s.posterId ? art(s.posterId) : null),
    h('div', { class: 'odbody' },
      h('div', { class: 'odback' }, h('button', { class: 'sm', onclick: on.back }, '← Back')),
      h('h2', {}, s.title),
      h('div', { class: 'odmeta' }, ...bits.map((b) => h('span', { class: 'pill' }, b))),
      h('div', { class: 'plot' }, s.plot || ''),
      s.cast?.length ? h('div', { class: 'cast' }, 'Starring: ' + s.cast.slice(0, 6).join(', ')) : null,
      s.studios?.length ? h('div', { class: 'cast' }, 'Studio: ' + s.studios.join(', ')) : null,
      s.genres?.length ? h('div', { class: 'cast' }, 'Genres: ' + s.genres.join(', ')) : null,
      ...s.seasons.map((sea) => h('div', { class: 'odsea' },
        h('h3', {}, sea.season ? `Season ${sea.season}` : 'Episodes'),
        ...sea.episodes.map((e) => {
          i += 1;
          const meta = [e.rating ? `★ ${Number(e.rating).toFixed(1)}` : '', e.runtime ? `${Math.round(e.runtime / 60)} min` : '']
            .filter(Boolean).join(' · ');
          return h('div', { class: `odep ${i === sel ? 'sel' : ''}`, tabindex: '0', onclick: () => on.episode(e, s.id) },
            h('span', { class: 'n' }, e.episode != null ? String(e.episode).padStart(2, '0') : '—'),
            h('div', { class: 'et' },
              h('span', { class: 't' }, e.title),
              e.plot ? h('div', { class: 'eplot' }, e.plot) : null),
            h('span', { class: 's' }, meta));
        }))),
      relatedRail(h, art, s.related, on, s.genres?.[0])));
}


