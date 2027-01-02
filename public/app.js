import { resolveKey, VOLUME_STEP, classifyControl } from './keymap.js'; // the key table, the volume step it dispatches, and what a focused control is (#551)
import { playLabel, fmtClock } from './playstate.js'; // the badge's one word, from the two facts the element cannot say
import * as od from './ondemand.js';
import { hm } from './clock.js'; // the library view: the grid, its detail pages and the series page
import { MUSIC_PX, BAND_TICK, BAND_BEFORE, BAND_AFTER, bandChannels, bandCells, isStation, isStationPage, musicNowX } from './guideband.js'; // the station page's own scale
import { GUIDE_PX, defaultScrollLeft } from './guidescroll.js'; // the guide's default view: the now line at one x
import { audioRows, audioLabel, trackBody, undoAction, subtitleMenu, subtitleRowLabel, subtitleLabel, subtitleRows, panelLimit, panelRow } from './player-tracks.js'; // the audio list and the subtitle list

// replaceChildren stringifies null/arrays; make it behave like h() children
const _rc = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...k) { return _rc.apply(this, k.flat(Infinity).filter((x) => x != null && x !== false).map((x) => (x.nodeType ? x : String(x)))); };
const $ = (s, el = document) => el.querySelector(s);
const PX = GUIDE_PX; // px per minute; the cells are positioned inline, the arithmetic lives in guidescroll.js
const viewer = Math.random().toString(36).slice(2);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') {
      el.className = v;
      // A declared focus row for the Setup dialog's remote walk (#220): the controls in one of these
      // rows are walked left/right, and the rows themselves up/down.
      if (/\b(row2|tabs|themes|sectindex)\b/.test(v)) el.setAttribute('data-focus-row', '');
    }
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (v !== false && v != null) { if (k in el) el[k] = v; else el.setAttribute(k, v); }
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
const api = async (url, opt = {}) => {
  const r = await fetch(url, { ...opt, headers: opt.body ? { 'Content-Type': 'application/json' } : undefined, body: opt.body ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401 && !url.startsWith('/api/auth/')) { location.reload(); return new Promise(() => {}); } // session expired: show the login again
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};
const fmtTime = hm; // the channel's h:mm AM/PM, never the device's 24-hour setting (step 202)
const fmtDur = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };

// ------------------------------------------------------------------ state
// The three stored preferences changed key with the product name (BRAND/B3). A viewer who chose a
// theme, a filter or auto-fullscreen before the rename keeps it: the new key is read first, the old
// one is still honoured, and every write goes to the new key.
const stored = (key, fallback) => localStorage.getItem(`videodyne-${key}`) ?? localStorage.getItem(`wbtv-${key}`) ?? fallback;
const remember = (key, value) => localStorage.setItem(`videodyne-${key}`, value);
// `mode` is what the middle of the page is showing: the channel guide, or the library (OND O5). A mode
// and not a chip, because `applyFilter` resets an empty filter back to `all` (plan D9) - and `ond` is
// that view's own state: its chips, its page of rows, and which of its three pages is up.
const S = { allChannels: [], channels: [], epg: null, selCh: 0, selProg: null, selT: null, playing: null, hls: null, card: false, detail: new Map(), digits: '', filter: stored('filter', 'all'), mode: 'guide', ond: od.newState(), playingVod: null };
const video = $('#video');
// AirPlay: Safari exposes remote playback on the element (`video.remote`) and the attribute in index.html.
const remotePlayback = 'remote' in video ? video.remote : null;
remotePlayback?.addEventListener?.('connect', () => say('Playing on the remote screen.', 2500));
remotePlayback?.addEventListener?.('disconnect', () => say('Playing here again.', 2500));
let epgFrom = 0;
let bandFrom = 0;
// The default view holds the now line at one x until the viewer scrolls the guide sideways themselves:
// the wheel, a drag, or an arrow that moves the cursor. A redraw nobody steered is that same view.
let guidePinned = true;
let guideDrag = null;
// station logos: one background job on the server (src/logodl.js), polled while it runs
let logoJob = null;
let logoTimer = null;
const logoChipText = () => !logoJob?.running ? '' : `Logos ${logoJob.done}/${logoJob.total}${logoJob.current ? ` · ${logoJob.current}` : ''}`;

// filter chips: which channels the guide lists. A music or radio station answers only the two station
// chips: every other chip, including a server group and a media-server source, rejects it.
const FILTERS = [
  ['all', 'All channels', (c) => !isStation(c)],
  ['tv', 'TV', (c) => !isStation(c) && (c.kind === 'tv' || c.kind === 'clips')], // clips and interviews are scheduled back to back, but they sit with TV
  ['movie', 'Movies', (c) => !isStation(c) && c.kind === 'movie'],
  ['music', 'Music Videos', (c) => (c.medium || c.kind) === 'music'],
  ['radio', 'Radio', (c) => isStation(c) && (c.medium || c.kind) === 'radio'],
  ['live', 'Live', (c) => !isStation(c) && c.kind === 'live'],
  // a roster channel names the network it shares with its siblings (`network`, sent with every row); a studio
  // channel is outside the roster and has no network, but is a brand too, so it keeps the place it had here.
  // Radio answers neither chip: a station carries its brand as its `network` and its genre as `radio:genre:*`,
  // so without the medium check the two video chips listed the stations as well, and Radio listed them alone.
  ['network', 'Networks', (c) => !isStation(c) && (!!c.network || (c.key || '').startsWith('tv:studio:'))],
  ['genre', 'Genres', (c) => !isStation(c) && (c.key || '').includes(':genre:')],
];
// one chip per channel group (set on a library in Setup), added to the fixed ones above, then one per media
// server: a folder guide and a Plex guide can both hold a "Horror", and the source chip is how a viewer asks
// for one of them (PLEX2/P4)
const filters = () => [...FILTERS,
  ...[...new Set((S.allChannels || []).map((c) => c.grp).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((g) => [`g:${g}`, g, (c) => !isStation(c) && c.grp === g]),
  ...[...new Set((S.allChannels || []).map((c) => c.source_name).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((s) => [`s:${s}`, s, (c) => !isStation(c) && c.source_name === s])];
const filterFn = () => (filters().find((f) => f[0] === S.filter) || FILTERS[0])[2];

function applyFilter() {
  S.channels = S.allChannels.filter(filterFn());
  if (!S.channels.length && S.filter !== 'all') {
    // The chip stopped holding a channel: land on All when it holds one, otherwise on a station page,
    // and never on the old fallback that put a station back under All.
    const fallback = [FILTERS[0], ...FILTERS.filter(([id]) => id === 'music' || id === 'radio')]
      .find(([, , fn]) => S.allChannels.some(fn));
    S.filter = fallback ? fallback[0] : 'all';
    remember('filter', S.filter);
    S.channels = S.allChannels.filter(filterFn());
  }
  S.selCh = Math.max(0, Math.min(S.channels.length - 1, S.selCh));
}
function setFilter(id) {
  S.filter = id; remember('filter', id);
  guidePinned = true; // a different list is a different view: the default one
  applyFilter(); renderToolbar(); renderGuide(); selectNow(0, true);
  $('#guide').scrollTop = 0;
}
function cycleFilter(dir) {
  const vis = filters().filter(([id, , fn]) => id === 'all' || S.allChannels.some(fn));
  const i = Math.max(0, vis.findIndex((f) => f[0] === S.filter));
  setFilter(vis[(i + dir + vis.length) % vis.length][0]);
}
function renderToolbar() {
  // On Demand is pinned rather than filtered: a chip that nothing answers is hidden by the rule below,
  // and a library with no films in it yet is exactly that case (plan OND, O5).
  const entry = h('button', { class: `chip odentry ${S.mode === 'ondemand' ? 'on' : ''}`, onclick: () => setMode(S.mode === 'ondemand' ? 'guide' : 'ondemand') },
    S.mode === 'ondemand' ? '← Guide' : 'On Demand');
  if (S.mode === 'ondemand') {
    // The library's chrome is the page's, not the channel toolbar's (ODUI D1/D2): the entry chip and
    // the search box. The three screens are tabs inside the page, and no chip in the library carries a
    // count - a total of a shelf nobody has opened yet is a number nobody asked for. The search box is
    // kept in place across the loads a query triggers, so typing does not lose focus mid-term.
    const bar = $('#toolbar');
    if (bar.dataset.mode !== 'ondemand') {
      bar.dataset.mode = 'ondemand';
      bar.replaceChildren(entry, odSearchBox());
    } else {
      bar.querySelector('.odentry')?.replaceWith(entry);
    }
    $('#gname').textContent = (od.SCREENS.find(([id]) => id === S.ond.screen) || od.SCREENS[0])[1].toUpperCase();
    return;
  }
  $('#toolbar').dataset.mode = 'guide';
  $('#toolbar').replaceChildren(
    entry,
    filters().filter(([id, , fn]) => id === 'all' || id === S.filter || S.allChannels.some(fn)).map(([id, label, fn]) => h('button', { class: `chip ${id === S.filter ? 'on' : ''}`, onclick: () => setFilter(id) }, label, h('small', {}, String(S.allChannels.filter(fn).length)))),
    h('span', { class: 'hint' }, '[ ] to switch'),
    h('span', { class: 'logochip', id: 'logochip', hidden: !logoJob?.running }, logoChipText()));
  $('#gname').textContent = (filters().find((f) => f[0] === S.filter) || FILTERS[0])[1].toUpperCase();
}

// ------------------------------------------------------------------ station logos
// The server owns the job (src/logodl.js); this only polls it. Closing Setup does not cancel it, and
// the toolbar chip is what says it is still working while the guide plays.
function logoStatusLine(s) {
  if (!s) return '';
  // A count says how many channels still have no logo; the names say which ones to look at.
  const named = s.unmatchedNames?.length
    ? ` · no match: ${s.unmatchedNames.slice(0, 6).join(', ')}${s.unmatchedNames.length > 6 ? `, +${s.unmatchedNames.length - 6}` : ''}`
    : '';
  if (s.phase === 'error') return `Could not download logos: ${s.error || 'unknown error'}`;
  if (s.running) return `${s.done}/${s.total}${s.current ? ` · ${s.current}` : ''}`;
  if (s.phase === 'cancelled') return `Stopped after ${s.done}/${s.total}; ${s.added} added.${named}`;
  if (s.phase === 'done') return `${s.added} added${s.parent ? `, ${s.parent} used the parent network's logo` : ''}${s.unmatched ? `, ${s.unmatched} no match` : ''}${s.failed ? `, ${s.failed} failed` : ''}.${named}`;
  return s.candidates ? `${s.candidates} channel${s.candidates === 1 ? '' : 's'} without a logo.` : 'Every channel has a logo.';
}

function drawLogoPanel(panel, s) {
  const running = !!s?.running;
  panel.replaceChildren(
    h('div', { class: 'row2' },
      h('button', { disabled: running || !s?.candidates, onclick: startLogoDownload }, running ? 'Downloading…' : `Download missing logos (${s?.candidates ?? 0})`),
      running ? h('button', { class: 'danger', onclick: stopLogoDownload }, 'Stop') : null,
      h('span', { class: 'note' }, 'Station logos from tv-logos: the US, Canada and UK listings and the streaming services. IPTV, YouTube and Signature channels are skipped, and neither a network\'s own mark nor a logo you added is ever replaced.')),
    running ? h('progress', { max: Math.max(1, s.total), value: s.done, style: 'width:240px' }) : null,
    h('div', { class: 'note' }, logoStatusLine(s)));
}

async function startLogoDownload() {
  try {
    await api('/api/channels/logos', { method: 'POST' });
    await refreshLogoJob();
  } catch (e) { alert(e.message); }
}

async function stopLogoDownload() {
  await api('/api/channels/logos/cancel', { method: 'POST' }).catch(() => {});
  await refreshLogoJob();
}

async function refreshLogoJob() {
  const s = await api('/api/channels/logos').catch(() => null);
  if (!s) return;
  const was = !!logoJob?.running;
  logoJob = s;
  const chip = $('#logochip');
  if (chip) { chip.hidden = !s.running; chip.textContent = logoChipText(); }
  const panel = $('#logoPanel');
  if (panel) drawLogoPanel(panel, s);
  if (s.running) {
    if (!logoTimer) logoTimer = setInterval(() => refreshLogoJob().catch(() => {}), 1500);
  } else if (logoTimer) {
    clearInterval(logoTimer);
    logoTimer = null;
  }
  if (was && !s.running) {
    const line = s.phase === 'error' ? `Station logos: ${s.error || 'failed'}`
      : s.phase === 'cancelled' ? `Station logos stopped after ${s.added} added`
      : `Station logos: ${s.added} added${s.parent ? `, ${s.parent} used the parent network's logo` : ''}${s.unmatched ? `, ${s.unmatched} no match` : ''}${s.failed ? `, ${s.failed} failed` : ''}`;
    say(line);
    if (setupTab === 'channels' && !$('#modal').classList.contains('hidden')) renderSetup();
    else if (s.added) loadGuide(true).catch(() => {});
  }
}

// A channel can exist before its schedule does: a fresh scan, a rebuild, a first run. `/api/epg` asks the
// server to plan a channel it finds bare (src/guide.js), and the plan takes a moment, so ask again in
// seconds instead of waiting for the five-minute refresh below.
let guideRetry = null, guideTries = 0;
const guideEmpty = () => S.allChannels.length > 0 && !S.allChannels.some((c) => progsFor(c).length);
function retryEmptyGuide() {
  clearTimeout(guideRetry);
  if (!guideEmpty()) { guideTries = 0; return; }
  if (guideTries >= 3) return; // the periodic refresh takes over from here
  guideRetry = setTimeout(() => { guideTries++; loadGuide(true).catch(() => {}); }, [5000, 15000, 60000][guideTries]);
}

async function loadGuide(keepSel = true) {
  S.allChannels = await api('/api/channels');
  applyFilter();
  const now = Date.now() / 1000;
  epgFrom = Math.floor(now / 1800) * 1800 - 2 * 3600;
  S.epg = await api(`/api/epg?from=${epgFrom}&to=${epgFrom + 14 * 3600}`);
  renderToolbar();
  renderGuide();
  if (!keepSel || !S.selProg) selectNow(S.selCh, true);
  else paintSel();
  retryEmptyGuide();
}

function progsFor(ch) { return S.epg?.programmes[ch.id] || []; }
/** A channel's name, with the server it came from on a dim line beneath when there is one (PLEX2/P4). */
const chanName = (ch) => h('span', { class: 'nm' }, ch.name, ch.source_name ? h('span', { class: 'src' }, ch.source_name) : null);
function currentOf(ch, t = Date.now() / 1000) { return progsFor(ch).find((p) => p.start <= t && p.end > t); }
function nextOf(ch, t = Date.now() / 1000) { return progsFor(ch).find((p) => p.start > t); }
/** A channel is always "on air": between programmes it is showing adverts / the "coming up next" slot, so it can still be tuned. */
function tunable(ch, p, t = Date.now() / 1000) { return !!p && (p.start <= t && p.end > t || !currentOf(ch, t)); }

function renderGuide() {
  if (S.mode === 'ondemand') return renderOnDemand(); // the library draws itself (public/ondemand.js)
  const g = $('#guide');
  const scroll = { x: g.scrollLeft, y: g.scrollTop };
  g.replaceChildren();
  if (!S.channels.length) {
    g.append(h('div', { style: 'padding:40px;text-align:center;color:var(--dim)' },
      h('h2', {}, 'No channels yet'), h('p', {}, 'Open Setup, add a library folder, and Videodyne will build the channels from your NFO tags.'),
      h('button', { onclick: openSetup }, '⚙ Open Setup')));
    return;
  }
  const now = Date.now() / 1000;
  // a station chip is a page of its own: its rows run on the station scale, with no television rows
  // above them and no pinned band under them
  if (isStationPage(S.filter)) {
    g.append(renderMusicPage(now));
    if (scroll.x || scroll.y) { g.scrollLeft = scroll.x; g.scrollTop = scroll.y; }
    else { g.scrollLeft = 0; g.scrollTop = 0; }
    return;
  }
  const total = (S.epg.to - S.epg.from) / 60 * PX;
  const inner = h('div', { class: 'inner', style: `width:calc(var(--chw) + ${total}px)` });
  const ticks = h('div', { class: 'ticks', style: `width:${total}px` });
  for (let t = epgFrom; t < S.epg.to; t += 1800) ticks.append(h('div', { class: 'tick', style: `left:${(t - epgFrom) / 60 * PX}px` }, fmtTime(t)));
  inner.append(h('div', { class: 'thead' }, h('div', { class: 'corner' }, 'Channel'), ticks));
  S.channels.forEach((ch, ci) => {
    const cells = h('div', { class: 'cells', style: `width:${total}px` });
    for (const p of progsFor(ch)) {
      const left = Math.max(0, (p.start - epgFrom) / 60 * PX), right = Math.min(total, (p.end - epgFrom) / 60 * PX);
      cells.append(h('div', {
        class: `cell ${p.end <= now ? 'past' : ''} ${p.start <= now && p.end > now ? 'now' : ''}`, 'data-p': p.id, style: `left:${left}px;width:${Math.max(4, right - left - 1)}px`,
        onclick: () => { S.selCh = ci; S.selProg = p; S.selT = null; paintSel(); }, // a click only selects: the header beside the player already describes it, and the card is one Enter away (K2)
      }, h('div', { class: 't' }, p.title), h('div', { class: 's' }, subline(p))));
    }
    inner.append(h('div', { class: 'row', 'data-ch': ci },
      h('div', { class: `chan ${S.playing === ch.id ? 'playing' : ''}`, title: `${ch.number ?? ''} ${ch.name}`.trim(), onclick: () => tune(ci) }, h('span', { class: 'num' }, ch.number ?? ''), chanName(ch)), cells));
  });
  inner.append(h('div', { class: 'nowline', id: 'nowline', style: `left:calc(var(--chw) + ${(now - epgFrom) / 60 * PX}px)` }));
  g.append(inner);
  g.scrollTop = scroll.y;
  g.scrollLeft = guidePinned ? defaultScrollLeft({ from: epgFrom, at: now }) : scroll.x;
}

/** The station page: every music and radio channel on the chip, one box per song on its own 24 px scale. */
function renderMusicPage(now) {
  const bch = bandChannels(S.channels);
  if (!bch.length) return h('div', { style: 'padding:40px;text-align:center;color:var(--dim)' }, h('h2', {}, 'No stations yet'));
  bandFrom = now - BAND_BEFORE;
  const bandTo = now + BAND_AFTER;
  const bandTotal = (bandTo - bandFrom) / 60 * MUSIC_PX;
  const label = (filters().find((f) => f[0] === S.filter) || ['', 'Stations'])[1];
  const band = h('section', { class: 'band musicpage', style: `width:calc(var(--chw) + ${bandTotal}px)` });
  const bticks = h('div', { class: 'ticks', style: `width:${bandTotal}px` });
  for (let t = Math.ceil(bandFrom / BAND_TICK) * BAND_TICK; t < bandTo; t += BAND_TICK) bticks.append(h('div', { class: 'tick', style: `left:${(t - bandFrom) / 60 * MUSIC_PX}px` }, fmtTime(t)));
  band.append(h('div', { class: 'thead bandhead' }, h('div', { class: 'corner' }, label), bticks));
  bch.forEach((ch) => {
    const ci = S.channels.findIndex((x) => x.id === ch.id);
    const cells = h('div', { class: 'cells', style: `width:${bandTotal}px` });
    for (const p of progsFor(ch)) {
      for (const c of bandCells(p, bandFrom, bandTo, MUSIC_PX)) {
        cells.append(h('div', {
          class: `bandcell ${c.end <= now ? 'past' : ''} ${c.start <= now && c.end > now ? 'now' : ''}`, 'data-p': c.p, 'data-t': c.t,
          style: `left:${c.left}px;width:${Math.max(4, c.width - 1)}px`, title: c.title,
          onclick: () => { if (ci >= 0) S.selCh = ci; S.selProg = p; S.selT = c.t; paintSel(); openCard(); },
        }, h('div', { class: 't' }, c.title)));
      }
    }
    band.append(h('div', { class: 'row', 'data-band': ch.id },
      h('div', { class: `chan ${S.playing === ch.id ? 'playing' : ''}`, title: `${ch.number ?? ''} ${ch.name}`.trim(), onclick: () => { if (ci >= 0) tune(ci); } }, h('span', { class: 'num' }, ch.number ?? ''), chanName(ch)), cells));
  });
  band.append(h('div', { class: 'bandnowline', id: 'bandnowline', style: `left:calc(var(--chw) + ${musicNowX(now, bandFrom, MUSIC_PX)}px)` }));
  return band;
}

// ------------------------------------------------------------------ on demand (OND O5)
// The library, beside the guide rather than instead of it: a mode, its own chips, and three pages - the
// grid, one film or episode, and one series. Nothing in this section calls `tune()`: "no channel appears
// in it" is a property of the code here rather than a hope. `S.ond` holds the state, `public/ondemand.js`
// draws it, and this is the part that talks to the server.

/** Enter or leave the mode. Leaving keeps the screen and its cursor, so coming back is not starting over. */
function setMode(mode) {
  const next = mode === 'ondemand' ? 'ondemand' : 'guide';
  if (next === S.mode) return;
  S.mode = next;
  if (next === 'ondemand') { S.ond.view = 'rails'; S.ond.screen = S.ond.screen || 'home'; renderToolbar(); odLoad(); }
  else { guidePinned = true; renderToolbar(); renderGuide(); selectNow(S.selCh, false); } // back to the guide: its default view again
}

/** The library's search box: one term, kept in the state and asked for with the next page. */
let odSearchInput = null;
let odSearchTimer = null;
function odSearchBox() {
  if (!odSearchInput) {
    odSearchInput = h('input', {
      type: 'search', class: 'odsearch', placeholder: 'Search titles, genres, cast',
      'aria-label': 'Search the library',
      oninput: () => {
        S.ond.q = odSearchInput.value;
        clearTimeout(odSearchTimer);
        odSearchTimer = setTimeout(odSearch, 250);
      },
      onkeydown: (e) => { if (e.key === 'Enter') { clearTimeout(odSearchTimer); odSearch(); } e.stopPropagation(); },
    });
  }
  if (odSearchInput.value !== (S.ond.q || '')) odSearchInput.value = S.ond.q || '';
  return odSearchInput;
}

/** A search narrows the catalogue page: the term stays in the state, and the grid asks for it. */
function odSearch() {
  S.ond = { ...S.ond, q: S.ond.q || '', offset: 0, view: 'grid', from: 'grid', sel: 0, epSel: 0 };
  renderToolbar(); odLoad();
}

/** A chip was clicked: back to the first page under the new order or scope, and ask again. */
const odChipFx = () => ({
  sort: (v) => odReset({ sort: v || 'title' }),
  type: (v) => odReset({ type: v }),
  genre: (v) => odReset({ genre: v }),
  year: (v) => odReset({ year: v }),
  filters: () => { S.ond.filters = !S.ond.filters; renderGuide(); }, // a disclosure, not a query: no reload
});
function odReset(patch) {
  S.ond = { ...S.ond, ...patch, decade: '', offset: 0, view: 'grid', from: 'grid', sel: 0, epSel: 0 };
  renderToolbar(); odLoad();
}

/** The ticket that decides whose answer lands: a slow page must not overwrite a later click's page. */
let odTicket = 0;

/** The hero's one line of plot, fetched once per item and kept for the session: no rail carries a plot. */
const heroPlots = new Map();
async function odHeroPlot(hero, ticket) {
  const id = hero?.item?.id;
  if (id == null) return '';
  if (!heroPlots.has(id)) {
    const meta = await api(`/api/items/${id}`).catch(() => null);
    if (ticket !== odTicket) return '';
    heroPlots.set(id, meta?.plot || '');
  }
  return heroPlots.get(id) || '';
}

async function odLoad() {
  const st = S.ond, ticket = ++odTicket;
  st.loading = true; st.error = '';
  renderGuide();
  try {
    if (st.view === 'grid') {
      const page = await api(od.listUrl(st));
      if (ticket !== odTicket) return;
      Object.assign(st, { items: page.items, total: page.total, facets: page.facets || st.facets, loading: false });
      st.sel = Math.min(st.sel || 0, Math.max(0, st.items.length - 1)); // a shorter page cannot keep the cursor past its end
      // The resume bars come from the continue list - one call for the whole grid, and the eight most
      // recent places are the ones being looked for. The detail page asks for its own row, which is exact.
      const c = await api(`/api/ondemand/continue?viewer=${encodeURIComponent(viewer)}`).catch(() => null);
      const places = new Map((c?.items || []).map((r) => [r.id, r]));
      for (const it of st.items) {
        const p = places.get(it.id);
        if (p) { it.position = p.position; it.duration = p.duration; }
      }
    } else {
      // A screen is one answer: the rails and the year the "released" rail was read against, so a client
      // never composes the shelves itself (ODHM D1). The hero is picked from those same rails (ODUI D5),
      // so nothing here asks the server a second question about what is on the screen.
      const page = await api(od.rowsUrl(st, viewer));
      if (ticket !== odTicket) return;
      Object.assign(st, { rows: page.rows || [], facets: page.facets || st.facets, year: page.year, loading: false });
      st.hero = od.heroOf(st.rows);
      // The hero keeps the cursor when it already had it; otherwise the rails re-clamp against what arrived.
      st.row = st.row === -1 && st.hero ? -1 : Math.max(0, Math.min(st.row || 0, Math.max(0, st.rows.length - 1)));
      st.sel = st.row === -1 ? 0 : Math.min(st.sel || 0, Math.max(0, (st.rows[st.row]?.items.length || 1) - 1));
      st.heroPlot = await odHeroPlot(st.hero, ticket);
    }
  } catch (e) {
    if (ticket !== odTicket) return;
    st.loading = false; st.error = e.message;
  }
  renderToolbar(); renderGuide();
}

/**
 * Which page of the mode is up: a screen of rails (its hero above them), the grid behind it, one film or
 * episode, one series. The page header is drawn here rather than by the view, so every page has the
 * three screens in the same place (ODUI D2).
 */
function renderOnDemand() {
  const st = S.ond, g = $('#guide');
  odInfoPanel(); // the header describes the poster under the cursor, on every page (ODPL A3)
  const head = od.pageHeader(h, st, odHeadFx());
  if (st.view === 'series' && st.series) return g.replaceChildren(head, od.seriesView(h, art, st.series, odViewFx(), st.epSel || 0));
  if (st.view === 'detail' && st.item) return g.replaceChildren(head, od.detail(h, art, st.item, st.place, odViewFx()));
  if (st.view === 'rails') {
    st.fit = odFit(); // measured before the draw: the fit decides which posters are on a page (ODPL A1)
    const hero = st.hero && !st.error
      ? od.hero(h, art, st.hero.item, { position: st.hero.item.position, duration: st.hero.item.duration }, odViewFx(),
        { eyebrow: st.hero.eyebrow, plot: st.heroPlot, lit: st.row === -1, btn: st.hbtn || 0 })
      : null;
    return g.replaceChildren(...[head, hero, od.rails(h, art, st, odViewFx())].filter(Boolean));
  }
  return g.replaceChildren(head, od.chips(h, st, odChipFx()), od.grid(h, art, st, odViewFx()));
}

/** What the page header does: switch screens, and step off a grid. Built per render, like `odViewFx`. */
const odHeadFx = () => ({ screen: odScreen, back: odBack });

/** What a tile, a button or an episode row does. Built per render, so a stale closure cannot survive. */
const odViewFx = () => ({ open: odOpen, play: odPlay, series: odOpenSeries, episode: odOpenEpisode, back: odBack, rail: odOpenRail, page: odPage, watchlist: odWatchlistToggle });

/**
 * One screen of the library: Home, the films or the series. The cursor goes back to the first tile of
 * the first rail, because a rail's length belongs to the screen that just loaded.
 */
function odScreen(id) {
  const st = S.ond;
  st.screen = od.SCREENS.some(([s]) => s === id) ? id : 'home';
  st.view = 'rails'; st.row = 0; st.sel = 0; st.epSel = 0; st.hbtn = 0;
  st.page = {}; // a rail's page belongs to the screen that loaded it (ODPL A1)
  $('#guide').scrollTop = 0;
  renderToolbar(); odLoad();
}

/** `[` / `]`: the next or previous screen. */
function odScreenStep(dir) {
  const ids = od.SCREENS.map(([id]) => id);
  const i = Math.max(0, ids.indexOf(S.ond.screen));
  odScreen(ids[(i + dir + ids.length) % ids.length]);
}

/**
 * A rail's See all. Home's two doorways open the screen they name; every other rail opens the grid at
 * that rail's own scope, which the server sent with it, so nothing here guesses what "1990s" means.
 */
function odOpenRail(rail) {
  if (rail.kind === 'movie') return odScreen('movies');
  if (rail.kind === 'series') return odScreen('tv');
  S.ond = od.railState(S.ond, rail);
  $('#guide').scrollTop = 0;
  renderToolbar(); odLoad();
}

/**
 * One catalogue row plus what `/api/items/:id` adds, in one shape so the view reads one thing: the
 * catalogue carries what a tile needs, the detail route carries what a page needs, and neither carries
 * all of it. `cast` is the actors' names, because a page shows names and not rows.
 */
function odItem(it, meta) {
  return {
    id: it.id, kind: it.kind, title: it.title || meta?.title || 'Untitled',
    year: it.year || meta?.year || null, mpaa: meta?.mpaa || null, rating: meta?.rating ?? null,
    runtime: it.runtime || meta?.runtime || 0, season: it.season ?? meta?.season ?? null,
    episode: it.episode ?? meta?.episode ?? null, posterId: it.posterId ?? null,
    plot: meta?.plot || '',
    cast: (meta?.actors || []).map((a) => (typeof a === 'string' ? a : a.name)).filter(Boolean),
    studios: meta?.studios || [],
    genres: meta?.genres || [],
    sub: it.kind === 'episode' ? meta?.showTitle || it.showTitle || '' : '',
    showId: it.showId || null,
    // the catalogue's stamp for "there is a file behind this": `false` is a starter-pack item, a stream
    // address or a file gone since the scan, and the page draws no Play and no Download for it (#198)
    file: it.file,
  };
}

/** One viewer's place in one file, or zeroes. Nothing stored is an ordinary answer, not an error. */
const odPlace = (id) => api(`/api/ondemand/progress?viewer=${encodeURIComponent(viewer)}&item=${id}`).catch(() => null);

/** The household's watchlist (the routes default `viewer` to `house`), and whether one title is on it. */
const odWatchlist = () => api('/api/ondemand/watchlist').catch(() => null);
const odIsSaved = (saved, id) => !!(saved?.items || []).some((r) => r.id === id);

/** The rail under a title page: other catalogue rows sharing its first genre, the page itself left out. */
async function odRelated(genre, self) {
  if (!genre) return [];
  const page = await api(`/api/ondemand?genre=${encodeURIComponent(genre)}&limit=12`).catch(() => null);
  return (page?.items || []).filter((r) => !(r.kind === self?.kind && r.id === self?.id));
}

/** A tile: a series opens its own page, a film (or an episode row) its detail page. */
async function odOpen(it) {
  if (it.kind === 'series') return odOpenSeries(it.id);
  const [meta, place, saved] = await Promise.all([
    api(`/api/items/${it.id}`).catch(() => null), odPlace(it.id), odWatchlist(),
  ]);
  S.ond.from = S.ond.view === 'rails' ? 'rails' : 'grid'; // where Back returns to
  S.ond.item = odItem(it, meta);
  S.ond.item.watchlisted = odIsSaved(saved, it.id);
  S.ond.place = place || { position: 0, duration: null };
  S.ond.item.related = await odRelated(S.ond.item.genres?.[0], { kind: S.ond.item.kind, id: S.ond.item.id });
  S.ond.view = 'detail';
  renderGuide();
}

/**
 * The On Demand button (PLYR C4): the library's page for one item, asked for by whatever is describing it -
 * the player's info box or the guide's header. One `/api/items/:id` (the guide's own cache answers when it
 * has already described the item), then the series page or the film's own, with the guide left behind and a
 * fullscreen picture collapsed first: a detail page cannot be read behind a fullscreen video.
 */
async function odShowItem(id) {
  const item = Number(id) || 0;
  if (!item) return;
  const meta = S.detail.get(item) || await api(`/api/items/${item}`).catch(() => null);
  if (!meta) { say('That one is not in the library.'); return; }
  S.detail.set(item, meta);
  exitFullscreen();
  setMode('ondemand');
  if (meta.kind === 'series') return odOpenSeries(item);
  S.ond.from = S.ond.view === 'rails' ? 'rails' : 'grid'; // where Back returns to
  const [place, saved] = await Promise.all([odPlace(item), odWatchlist()]);
  S.ond.item = odItem({ id: item, kind: meta.kind, posterId: item }, meta);
  S.ond.item.watchlisted = odIsSaved(saved, item);
  S.ond.place = place || { position: 0, duration: null };
  S.ond.item.related = await odRelated(S.ond.item.genres?.[0], { kind: S.ond.item.kind, id: S.ond.item.id });
  S.ond.view = 'detail';
  renderGuide();
}

/** Add or remove one title on the household watchlist, then redraw; the rails behind refresh too. */
async function odWatchlistToggle(it) {
  const want = !it.watchlisted;
  try {
    if (want) await api('/api/ondemand/watchlist', { method: 'POST', body: { item: it.id } });
    else await api(`/api/ondemand/watchlist?item=${it.id}`, { method: 'DELETE' });
    it.watchlisted = want;
    odLoad(); // redraws this page and refreshes the screen behind it, so Back is not stale
  } catch (e) { say(`Cannot update the watchlist: ${e.message}`); }
}

/** Go to Series: its own page, with the seasons and episodes the route returned. */
async function odOpenSeries(showId) {
  let s;
  try { s = await api(`/api/shows/${showId}`); } catch (e) { say(`Cannot open that series: ${e.message}`); return; }
  S.ond.from = S.ond.view === 'series' ? S.ond.from : (S.ond.view === 'rails' ? 'rails' : 'grid');
  S.ond.series = s;
  S.ond.series.related = await odRelated(s.genres?.[0], { kind: 'series', id: s.id });
  S.ond.view = 'series';
  S.ond.epSel = 0;
  renderGuide();
}

/** One episode from the series page: its own detail, with the way back to its series (`showId`). */
async function odOpenEpisode(e, showId) {
  const [meta, place, saved] = await Promise.all([
    api(`/api/items/${e.id}`).catch(() => null), odPlace(e.id), odWatchlist(),
  ]);
  S.ond.item = odItem({ ...e, kind: 'episode', posterId: S.ond.series?.posterId ?? null, showId }, meta);
  S.ond.item.watchlisted = odIsSaved(saved, e.id);
  S.ond.place = place || { position: 0, duration: null };
  S.ond.item.related = await odRelated(S.ond.item.genres?.[0], { kind: S.ond.item.kind, id: S.ond.item.id });
  S.ond.view = 'detail';
  renderGuide();
}

/**
 * Back, one page at a time: an episode to its series, a page to whatever opened it (the rails or the
 * grid), the grid to the rails, and the rails out to the guide. Escape never skips a level.
 */
function odBack() {
  const st = S.ond;
  if (st.view === 'detail' && st.item?.showId) st.view = 'series';
  else if (st.view === 'detail' || st.view === 'series') { st.view = st.from || 'rails'; st.item = null; st.place = null; }
  else if (st.view === 'grid') { st.view = 'rails'; }
  else { setMode('guide'); return; }
  renderGuide();
  odPaintSelection();
}

/**
 * Move the cursor (OND O6, ODHM X3). On a screen the cursor is a pair - the rail and the tile in it - so
 * a step within a rail is `move` and a step between rails is `move-row`, and a rail's length is its own
 * `items.length` rather than a measurement. In the grid a row step is a whole line of tiles, and how wide
 * a line is belongs to the viewport rather than this file, so the rendered column count is read back. A
 * series page moves through one flat list of episodes, in `od.flatEpisodes` order.
 */
function odMove(step, row = false) {
  const st = S.ond;
  if (st.view === 'series') {
    const n = od.flatEpisodes(st.series).length;
    if (!n) return;
    st.epSel = Math.max(0, Math.min(n - 1, (st.epSel || 0) + step));
    return odPaintSelection();
  }
  if (st.view === 'rails') {
    if (!st.rows.length) return;
    // `row === -1` is the hero (ODUI D6): Up from the first rail stands on it, Down comes back, and
    // Left/Right pick between its two buttons. A billboard a remote cannot reach is a picture, not a control.
    if (row) {
      if (st.hero && (st.row ?? 0) <= 0 && step < 0) { st.row = -1; st.hbtn = 0; return odPaintSelection(); }
      if ((st.row ?? 0) < 0) { st.row = 0; st.hbtn = 0; return odPaintSelection(); }
      st.row = Math.max(0, Math.min(st.rows.length - 1, (st.row || 0) + step));
      st.sel = Math.min(st.sel || 0, Math.max(0, st.rows[st.row].items.length - 1)); // a shorter rail cannot keep the tile index
    } else if ((st.row ?? 0) < 0) {
      st.hbtn = Math.max(0, Math.min(1, (st.hbtn || 0) + step));
    } else {
      st.sel = Math.max(0, Math.min((st.rows[st.row]?.items.length || 1) - 1, (st.sel || 0) + step));
    }
    if ((st.row ?? 0) >= 0) odPageTo(st.rows[st.row]); // the cursor may have walked off the page it was on
    return odPaintSelection();
  }
  if (st.view !== 'grid' || !st.items.length) return; // a detail page has nothing to move around
  const cols = row ? getComputedStyle($('#guide .odgrid')).gridTemplateColumns.split(' ').filter(Boolean).length || 1 : 1;
  st.sel = Math.max(0, Math.min(st.items.length - 1, (st.sel || 0) + step * cols));
  odPaintSelection();
}

/** Re-draw the page and bring the cursor into view, the way the guide's `paintSel` does. */
function odPaintSelection() {
  renderGuide();
  $('#guide .odhero.sel, #guide .odrail.on, #guide .odtile.sel, #guide .odep.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * How much room a rail has, and so how many posters it holds (ODPL A1). Measured from `#guide` at render
 * rather than assumed, because a whole number of posters is the point of the change: the rail's own padding
 * comes off here - 28px a side, 16px under the 900px breakpoint (`style.css` `.odrail`) - and `fitStrip`
 * divides what is left into tiles and arrows. The page is as wide as the guide, so a narrow window and a
 * closed Setup dialog each measure themselves.
 */
function odFit() {
  const wide = $('#guide').clientWidth || 0;
  const pad = wide < 900 ? 16 : 28;
  const avail = Math.max(0, wide - pad * 2);
  const fit = {};
  for (const r of S.ond.rows || []) fit[r.id] = od.fitStrip(avail, r.items.length);
  return fit;
}

/**
 * A rail's arrow (ODPL D1): one page of posters, and the cursor comes with it - a shelf that pages out from
 * under a cursor left behind shows a selection nobody can see. A rail the cursor is not on pages alone.
 */
function odPage(railId, dir) {
  const st = S.ond;
  const ri = (st.rows || []).findIndex((r) => r.id === railId);
  const fit = st.fit?.[railId];
  if (ri < 0 || !fit) return;
  const rail = st.rows[ri];
  const page = Math.max(0, Math.min(fit.pages - 1, (Number(st.page[railId]) || 0) + dir));
  st.page[railId] = page;
  if ((st.row ?? 0) === ri) st.sel = Math.max(0, Math.min(rail.items.length - 1, page * fit.per));
  odPaintSelection();
}

/** Keep the cursor's own tile on the page its rail shows, so the selection is never paged out of sight. */
function odPageTo(rail) {
  const st = S.ond, fit = st.fit?.[rail?.id];
  if (!rail || !fit || fit.pages < 2) return;
  st.page[rail.id] = Math.min(fit.pages - 1, Math.floor((st.sel || 0) / fit.per));
}

/**
 * The guide's header while the library is up (ODPL A3): `#info` describes whatever the cursor is on, and
 * what it is on here is a poster - the hero counts as one, because the cursor can stand on it. Leaving the
 * mode hands the box back to `showInfo`, so the header never describes a film the viewer has walked away from.
 *
 * The one line of plot is not in a catalogue row, so it comes from `/api/items/:id` once per item and stays
 * in `heroPlots`, the cache the hero already fills. A cursor that moves before the answer lands asks about
 * the next title rather than the same one twice, and an answer repaints the header only while it is still
 * describing that title.
 */
let odShown = null;            // the item the header is describing: a late plot lands on the right one
const odAsking = new Set();    // items already asked about, so a held arrow key is not a request per press
function odPlot(it) {
  const id = it?.id;
  if (id == null) return '';
  if (!heroPlots.has(id) && !odAsking.has(id)) {
    odAsking.add(id);
    api(`/api/items/${id}`).then((m) => {
      heroPlots.set(id, m?.plot || '');
      if (S.mode === 'ondemand' && odShown?.id === id) odInfoPanel();
    }).catch(() => {}).finally(() => odAsking.delete(id));
  }
  return heroPlots.get(id) || '';
}

/** Write the header for the page that is up, and say nothing when there is nothing to describe. */
function odInfoPanel() {
  const st = S.ond, info = $('#info');
  if (!info) return;
  const tile = (items, i, eyebrow) => ({ it: items?.[i], eyebrow });
  const pick = st.view === 'rails'
    ? (st.row === -1 ? { it: st.hero?.item, eyebrow: st.hero?.eyebrow }
      : tile(st.rows?.[st.row]?.items, st.sel ?? 0, st.rows?.[st.row]?.title))
    : st.view === 'grid' ? tile(st.items, st.sel ?? 0, od.scopeTitle(st))
      : st.view === 'detail' ? { it: st.item, eyebrow: st.item?.sub || 'Film' }
        : st.view === 'series' ? { it: st.series, eyebrow: 'Series' } : {};
  const it = pick.it;
  if (!it) return;
  odShown = it;
  info.replaceChildren(...od.odInfo(h, art, { ...it, plot: it.plot || odPlot(it) }, pick.eyebrow).filter(Boolean));
}

/** Enter: open the tile the cursor is on, open the selected episode, or play the page already open. */
function odEnter() {
  const st = S.ond;
  // The hero's two buttons: resume what it describes, or open its page (ODUI D6).
  if (st.view === 'rails' && (st.row ?? 0) < 0 && st.hero) {
    const it = st.hero.item;
    if (st.hbtn) odOpen(it); else odPlay(it, Number(it.position) || 0);
    return;
  }
  if (st.view === 'series') {
    const e = od.flatEpisodes(st.series)[st.epSel || 0];
    if (e) odOpenEpisode(e, e.showId);
    return;
  }
  if (st.view === 'detail' && st.item) { odPlay(st.item, 0); return; }
  const it = st.view === 'rails' ? st.rows[st.row || 0]?.items[st.sel || 0] : st.items[st.sel || 0];
  if (it) odOpen(it);
}

// ---- the Subtitles/Audio menu (S4): one `<track>` child the client draws, and the pipe told `subs=off`
let odTrackEl = null, tracksOpen = false, trackMenuEl = null;

/** The pipe URL: the position, the audio track the menu chose, and `subs=off` because the client draws. */
function odStreamUrl(p, at) {
  const q = new URLSearchParams({ pos: String(Math.round(at)), profile: JSON.stringify(vodProfile()) });
  if (p.tracks) { q.set('audio', String(p.sel.audio ?? 0)); q.set('subs', 'off'); }
  return `/vod/${p.id}/stream?${q}`;
}

/** Attach the selected subtitle as one `<track>` on the video; Off removes it. A pipe's cue clock starts at 0. */
function applySubTrack() {
  const p = S.playingVod;
  if (odTrackEl) { odTrackEl.remove(); odTrackEl = null; }
  const t = p?.sel?.sub != null ? p.tracks?.subs?.[p.sel.sub] : null;
  if (!t) return;
  const url = p.mode === 'direct' ? t.url : `${t.url}${t.url.includes('?') ? '&' : '?'}pos=${Math.round(p.base)}`;
  odTrackEl = h('track', { kind: 'subtitles', src: url, srclang: t.lang || '', label: t.title || 'Subtitles', default: true });
  video.appendChild(odTrackEl);
  const tt = video.textTracks?.[video.textTracks.length - 1];
  if (tt) tt.mode = 'showing'; // a dynamically added track's starting mode is the browser's to guess
}

/** Re-spawn a pipe at the same place with the menu's audio track and the client-drawn subtitle. */
function odRespawn() {
  const p = S.playingVod;
  if (!p || p.mode === 'direct') return;
  const at = vodPos();
  p.base = at;
  p.url = odStreamUrl(p, at);
  video.src = p.url;
  applySubTrack();
  wantPlay();
  paintTransport();
}

function trackMenu() {
  if (trackMenuEl) return trackMenuEl;
  trackMenuEl = h('div', { class: 'trkmenuwrap', id: 'trackmenu' });
  $('#player').append(trackMenuEl);
  return trackMenuEl;
}

/** The menu's two callbacks: a subtitle index (null for Off) and an audio index. */
function odPickSub(i) {
  const p = S.playingVod;
  if (!p) return;
  p.sel.sub = i;
  applySubTrack();
  paintTransport();
}
function odPickAudio(i) {
  const p = S.playingVod;
  if (!p) return;
  p.sel.audio = i;
  if (p.mode === 'direct') {
    const list = video.audioTracks;
    if (list) for (let k = 0; k < list.length; k++) list[k].enabled = k === i;
    else say('This file plays directly; its audio track is the browser\'s.');
  } else odRespawn();
  paintTransport();
}
function toggleTracksMenu() {
  if (!S.playingVod) return;
  tracksOpen = !tracksOpen;
  paintTransport();
}
const odTracksFx = () => ({ sub: odPickSub, audio: odPickAudio });

/** Apply the chosen playback speed to the element; called at every start and resume, so a pause keeps it (S5). */
function applySpeed() {
  if (S.playingVod) video.playbackRate = Number(S.playingVod.speed) || 1;
}
/** Step the film's speed through SPEEDS (+1 faster, -1 slower) and say where it landed. */
function odSetSpeed(dir) {
  const p = S.playingVod;
  if (!p) return;
  p.speed = od.speedStep(p.speed || 1, dir);
  applySpeed();
  say(`Speed ${od.speedLabel(p.speed)}`, 1500);
  paintTransport();
}

// ---- the resume prompt (S5): a partly-watched title opened at the start asks first
let resumePrompt = null;
const resumePromptEl = h('div', { class: 'resumepromptwrap hidden' });
$('#player').append(resumePromptEl);
function paintResumePrompt() {
  if (!resumePrompt) { resumePromptEl.classList.add('hidden'); resumePromptEl.replaceChildren(); return; }
  const r = resumePrompt;
  resumePromptEl.replaceChildren(od.resumePrompt(h, r.it, r.place, {
    resume: () => chooseResume(true),
    restart: () => chooseResume(false),
  }));
  resumePromptEl.classList.remove('hidden');
}
function chooseResume(usePlace) {
  const r = resumePrompt;
  if (!r) return;
  resumePrompt = null;
  paintResumePrompt();
  odPlay(r.it, usePlace ? Number(r.place.position) || 0 : 0, { ...r.opts, choice: true });
}

/**
 * Play one file. The server decides the rung of the ladder (`GET /vod/:id/verdict`, answered from the
 * same cached probe the pipe uses): `direct` is the file itself, so the browser seeks with `Range` and no
 * encoder ever starts; `remux`/`transcode` is the pipe, which begins where it is told. A refusal - the
 * cap, or a file that went away - is said out loud rather than shown as a black picture.
 */
function vodProfile() {
  const probe = document.createElement('video');
  const can = (type) => !!probe.canPlayType(type);
  const p = { containers: ['mp4', 'm4v', 'mov'], vcodecs: ['h264'], acodecs: ['aac', 'mp3'],
    maxHeight: 0, maxBitrate: 0, subtitles: 'embed' };
  if (can('video/webm')) p.containers.push('webm');
  if (can('video/x-matroska')) p.containers.push('mkv');
  if (can('video/mp4; codecs="hev1.1.6.L93.B0"')) p.vcodecs.push('hevc');
  if (can('video/webm; codecs="vp9"')) p.vcodecs.push('vp9');
  if (can('video/mp4; codecs="av01.0.05M.08"')) p.vcodecs.push('av1');
  if (can('audio/mp4; codecs="ac-3"')) p.acodecs.push('ac3');
  if (can('audio/mp4; codecs="ec-3"')) p.acodecs.push('eac3');
  if (can('audio/webm; codecs="opus"')) p.acodecs.push('opus');
  if (can('audio/flac')) p.acodecs.push('flac');
  return p;
}

const vodProfileQuery = () => `profile=${encodeURIComponent(JSON.stringify(vodProfile()))}`;

async function odPlay(it, from, opts = {}) {
  // A row the catalogue stamped `file: false` has nothing to serve - a stream address, a path outside its
  // shelf, a file deleted since the scan - so the verdict for it is a 404 and this is the round trip the
  // stamp exists to save (#198). A server that sends no stamp answers exactly as it did.
  if (it.file === false) { say('Cannot play that: there is no file for it.'); return; }
  const profile = vodProfileQuery();
  const startAt = Math.max(0, Math.round(Number(from) || 0));
  // Opened at the start with a saved place, the player asks first: **Resume** or **Play from beginning**
  // (S5). A carried episode, a chosen start or an explicit from-beginning skips the prompt.
  if (!opts.choice && !opts.carry && startAt === 0) {
    const place = await odPlace(it.id);
    if (place && (Number(place.position) || 0) >= od.BACK && !place.done) {
      resumePrompt = { it, place, opts };
      paintResumePrompt();
      showOsd();
      return;
    }
  }
  let v, tracks = null;
  try {
    [v, tracks] = await Promise.all([
      api(`/vod/${it.id}/verdict?${profile}`),
      api(`/vod/${it.id}/tracks`).catch(() => null),
    ]);
  } catch (e) { say(`Cannot play that: ${e.message}`); return; }
  const at = startAt;
  if (autoFullscreen()) goFullscreen(); // before any await: this needs the click it came from
  leave(); // the guide's channel, if one was playing: this file is its own source
  S.playing = null;
  const carried = opts.carry;
  const p = {
    id: it.id, title: it.title, mode: v.mode, url: '',
    // an episode keeps the series it belongs to and where it sits in it, so its end can offer the next one
    // (N1) - `odItem` already carries all three, and a film carries none of them
    showId: it.showId ?? null, season: it.season ?? null, episode: it.episode ?? null,
    // a `direct` file keeps its own clock, so its position is `currentTime`; a pipe restarts at 0 every time
    // it is re-spawned, so it counts from the position it was asked for (ODPL D8)
    base: v.mode === 'direct' ? 0 : at,
    dur: Number(v.duration) || 0, // the probe's, from the verdict: the pipe itself reports `Infinity`
    tracks,
    sel: carried ? od.carryTracks(carried, tracks) : {
      audio: Number.isInteger(tracks?.defaults?.audio) ? tracks.defaults.audio : 0,
      sub: tracks?.defaults?.sub ?? null,
    },
    speed: Number(carried?.speed) || 1, // S5: the speed carries into the next episode too
  };
  p.url = v.mode === 'direct' ? `/vod/${it.id}/file` : odStreamUrl(p, at);
  S.playingVod = p;
  resumePrompt = null;
  paintResumePrompt();
  document.querySelectorAll('.chan').forEach((e) => e.classList.remove('playing'));
  $('#nosignal').classList.add('hidden');
  S.hls?.destroy(); S.hls = null; // hls.js is the live guide's, never a file's
  video.src = p.url;
  applySubTrack();
  applySpeed();
  paintTransport();
  if (at > 0 && v.mode === 'direct') video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
  wantPlay();
  showOsd();
}

/**
 * Report the place this viewer has reached: the row is what a later play resumes from (the pipe cannot
 * seek). The position comes from `vodPos()`/`vodDur()` rather than the element, because a remuxed or
 * transcoded file reports `Infinity` for one and restarts the other at 0 - which is why this wrote nothing
 * at all for those files before (ODPL A4).
 */
function odReport() {
  const p = S.playingVod;
  const d = vodDur(), t = vodPos();
  if (!p || !(d > 0) || !Number.isFinite(t)) return;
  api('/api/ondemand/progress', { method: 'POST', body: { viewer, item: p.id, position: t, duration: d } }).catch(() => {});
}

// One pair of listeners for the whole page: every play sets `S.playingVod`, and these do nothing while a
// channel is on screen. Ten seconds apart, plus the moment a viewer pauses or finishes, so a closed tab
// loses at most ten seconds of a film rather than all of it.
let odLastWrite = 0;
video.addEventListener('timeupdate', () => {
  if (!S.playingVod) return;
  const now = Date.now();
  if (now - odLastWrite < 10000) return;
  odLastWrite = now; odReport();
});
video.addEventListener('pause', () => { if (S.playingVod) odReport(); });
video.addEventListener('ended', () => { if (S.playingVod) { odReport(); offerNext(); } });

// ---- Next up: the card an episode draws when it ends (N1). `nextEpisode` (public/ondemand.js) is the only
// definition of "the one after it", and the series comes from the page the viewer already opened - or from
// one cached `GET /api/shows/:id` when the episode was opened from a rail instead. Nothing plays by itself:
// a file is something the viewer asks for, so the end of a film is the end.
const nextUpEl = h('div', { class: 'nextup hidden' });
$('#player').append(nextUpEl);
let nextUpFor = null; // the item whose end already offered its next episode, so a seek back cannot ask twice
let nextUpSeries = null; // the one answer the route gave for an episode opened off the series page
/** `S2E3 · Second` - where the episode sits in its season and its own title, never a bare "Untitled". */
function nextUpName(e) {
  const where = e.season != null && e.episode != null ? `S${e.season}E${e.episode}` : '';
  return [where, e.title || 'Untitled'].filter(Boolean).join(' · ');
}
// The countdown (S5): the card counts down `NEXTUP_SECONDS`, starts the next episode at zero, and Cancel
// keeps the stopped picture - the end card stays hidden because `nextUpFor` already remembers this stop.
const NEXTUP_SECONDS = 10;
let nextUpTimer = null, nextUpOpen = false, nextUpNext = null;
function clearNextUpTimer() { clearInterval(nextUpTimer); nextUpTimer = null; }
function hideNextUp() { clearNextUpTimer(); nextUpOpen = false; nextUpNext = null; nextUpEl.classList.add('hidden'); nextUpEl.replaceChildren(); }
function cancelNextUp() { hideNextUp(); } // Cancel keeps the stopped picture and the end card hidden
function startNextEpisode() {
  const p = S.playingVod, next = nextUpNext;
  clearNextUpTimer();
  nextUpEl.classList.add('hidden'); nextUpEl.replaceChildren(); nextUpOpen = false; nextUpNext = null;
  if (!p || !next) return;
  odPlay(next, 0, { carry: p }); // the chosen audio, subtitle and speed carry into the next episode (S5)
}
function paintNextUp(next) {
  nextUpOpen = true; nextUpNext = next;
  let left = NEXTUP_SECONDS;
  const draw = () => {
    nextUpEl.replaceChildren(od.nextUpCard(h, next, left, { play: startNextEpisode, cancel: cancelNextUp }));
    nextUpEl.classList.remove('hidden');
  };
  draw();
  clearNextUpTimer();
  nextUpTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { clearNextUpTimer(); startNextEpisode(); return; }
    draw();
  }, 1000);
}
/** The series behind this stop: `S.ond.series` when the page asked for it, else the one answer held here. */
async function seriesFor(showId) {
  if (!showId) return null;
  if (S.ond.series?.id === showId) return S.ond.series;
  if (nextUpSeries?.id === showId) return nextUpSeries;
  try { nextUpSeries = await api(`/api/shows/${showId}`); } catch { return null; }
  return nextUpSeries?.id === showId ? nextUpSeries : null; // a series deleted since the scan answers nothing
}
/** Offer the episode after the one that just ended: once per stop, and only for an episode of a series. */
async function offerNext() {
  const p = S.playingVod;
  if (!p?.showId || nextUpFor === p.id) return; // a film, an episode with no series, or one already offered
  nextUpFor = p.id;
  const s = await seriesFor(p.showId);
  if (S.playingVod?.id !== p.id) return; // the viewer moved on while the answer was on its way
  const next = od.nextEpisode(s, p.id); // one order, from the module that draws the series page
  if (next) paintNextUp(next); // a last episode draws nothing: the end of a series is an end too
}

function subline(p) {
  const bits = [];
  if (p.subtitle) bits.push((p.season != null && p.episode != null ? `S${p.season}E${p.episode} · ` : '') + p.subtitle);
  else if (p.year) bits.push(String(p.year));
  return bits.join('');
}

/** The box on air on a station page, so the cursor lands on a track rather than a whole half hour. */
function stationNowT(ch) {
  const p = ch && (currentOf(ch) || nextOf(ch) || progsFor(ch).at(-1));
  if (!p) return null;
  const now = Date.now() / 1000;
  const cells = bandCells(p, bandFrom, bandFrom + BAND_BEFORE + BAND_AFTER, MUSIC_PX);
  return (cells.find((c) => c.start <= now && c.end > now) || cells[0])?.t ?? null;
}

function selectNow(ci, scrollTo) {
  S.selCh = Math.max(0, Math.min(S.channels.length - 1, ci));
  const ch = S.channels[S.selCh];
  // between programmes (adverts / announcement slot) nothing "airs now", so land on what is coming next
  S.selProg = ch && (currentOf(ch) || nextOf(ch) || progsFor(ch).at(-1)) || null;
  S.selT = isStationPage(S.filter) ? stationNowT(ch) : null;
  paintSel(scrollTo);
}

function paintSel(scrollTo = true) {
  document.querySelectorAll('.cell.sel, .bandcell.sel').forEach((e) => e.classList.remove('sel'));
  document.querySelectorAll('.row.selrow').forEach((e) => e.classList.remove('selrow'));
  document.querySelector(`.row[data-ch="${S.selCh}"]`)?.classList.add('selrow');
  document.querySelector(`.row[data-band="${S.channels[S.selCh]?.id}"]`)?.classList.add('selrow');
  const p = S.selProg;
  if (!p) return;
  const el = $(`.cell[data-p="${p.id}"]`);
  if (el) { el.classList.add('sel'); if (scrollTo) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  const b = S.selT != null ? $(`.bandcell[data-p="${p.id}"][data-t="${S.selT}"]`) : null;
  if (b) { b.classList.add('sel'); if (scrollTo) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  showInfo(p, S.channels[S.selCh]);
  if (S.card) renderInfoCard(true); // the card Enter opened describes the row the arrows are on now
}

/**
 * A poster for an item, or nothing when it has none.
 *
 * A row with no poster of its own answers `404` (`src/art.js` `GET /api/art/:id`), and the starter packs write
 * no poster at all (`src/starter.js`), so "Open Movies" was a row that 404'd on every single tick: the banner is
 * rebuilt once a second, the image's own `onerror` hid it, and the box it sat in collapsed and grew back. One
 * request per item per session - and a scan that could have found a poster clears the memory, so a rescan is not
 * refused for the rest of the session.
 */
const noArt = new Set();
let artScanAt = 0;
const art = (item, fallback) => {
  // an empty text node, never `null`: two of the three call sites hand the result straight to `replaceChildren`,
  // which writes a `null` argument out as the word "null"
  if (item && fallback && noArt.has(item)) return fallback();
  if (!item || noArt.has(item)) return document.createTextNode('');
  return h('img', { src: `/api/art/${item}`, onerror: (e) => { noArt.add(item); if (fallback) e.target.replaceWith(fallback()); else e.target.style.display = 'none'; } });
};

/**
 * One programme as both the guide header and the info card describe it: title, subtitle, a meta line and the
 * plot, plus what the detail request adds (genres, cast, studio). They draw the same row from the same
 * source, so a viewer who presses I reads the same words the guide was already showing.
 * `o.channel: false` drops the "110 Name · " lead - the card's own channel line says it above.
 * `o.ondemand` adds the button that opens the library's page for that item (PLYR C4): the guide's header asks
 * for it, the info card and the fullscreen box do not.
 */
function entryBody(p, ch, d, o = {}) {
  const now = Date.now() / 1000;
  const tag = p.start <= now && p.end > now ? h('span', { class: 'badge' }, 'NOW') : p.end <= now ? h('span', { class: 'badge' }, 'EARLIER') : h('span', { class: 'badge' }, 'NEXT');
  const lead = o.channel === false ? '' : `${ch?.number ?? ''} ${ch?.name ?? ''} · `;
  return h('div', { style: 'min-width:0' },
    h('h2', {}, p.title), p.subtitle ? h('div', { class: 'sub' }, `${p.season != null && p.episode != null ? `S${p.season} E${p.episode} – ` : ''}${p.subtitle}`) : null,
    h('div', { class: 'meta' }, tag, `${lead}${fmtTime(p.start)}–${fmtTime(p.end)}`,
      p.year ? ` · ${p.year}` : '', p.mpaa ? ` · ${p.mpaa}` : '', p.rating ? ` · ★ ${p.rating.toFixed(1)}` : '',
      (d?.genres?.length ? ` · ${d.genres.join(', ')}` : p.genres.length ? ` · ${p.genres.join(', ')}` : '')),
    h('div', { class: 'plot' }, d?.plot || p.plot || ''),
    d?.actors?.length ? h('div', { class: 'cast' }, 'Starring: ' + d.actors.slice(0, 6).map((a) => a.name).join(', ')) : null,
    d?.studios?.length ? h('div', { class: 'cast' }, 'Studio: ' + d.studios.join(', ')) : null,
    o.ondemand ? h('div', { class: 'infacts' }, h('button', { class: 'osdbtn', onclick: () => odShowItem(o.ondemand) }, 'On Demand')) : null);
}

async function showInfo(p, ch) {
  const info = $('#info');
  // a music slot is half an hour of tracks: the picture and description belong to the track playing now, not the slot's first track
  const nowT = Date.now() / 1000, tr = p.trk?.find((x) => x[0] <= nowT && x[1] > nowT);
  if (tr?.[3] && tr[3] !== p.item) p = { ...p, item: tr[3], title: tr[2], plot: '' };
  // the header is the guide's top info box, so it carries the library's door for the programme it describes
  const render = (d) => info.replaceChildren(art(p.item), entryBody(p, ch, d, { ondemand: p.item }));
  render(S.detail.get(p.item));
  if (!S.detail.has(p.item)) {
    const d = await api(`/api/items/${p.item}`).catch(() => null);
    if (d) { S.detail.set(p.item, d); if (S.selProg?.id === p.id) render(d); }
  }
}

// ------------------------------------------------------------------ playback
// ---------------------------------------------------------------- autoplay
/**
 * One keypress is enough to start a channel, however long its first frame takes.
 *
 * `video.play()` resolves only while the page still holds Chromium's transient activation - about five
 * seconds from the keypress that tuned the channel. A cold channel is slower than that: `GET
 * /live/:id/index.m3u8` holds the first playlist for up to 25 s while the encoder fills its first segments
 * (`src/server.js`), and a YouTube live channel resolves two source URLs through yt-dlp before ffmpeg starts
 * at all (`src/iptv.js`). So the single `play()` on `MANIFEST_PARSED` used to come back `NotAllowedError` a
 * minute after the key that asked for it, and the promise was discarded: the first frame sat where it was.
 *
 * The rule is one flag. While a frame is wanted, every event that says data has arrived tries again, with a
 * backoff; a refusal is answered by muting and asking once more, because a muted element may always play;
 * and only the viewer's own pause takes the want away.
 */
const PLAY_BACKOFF = [1000, 2000, 4000, 8000]; // four tries after the first refusal; the media events keep asking
let wantFrame = false, wantTries = 0, wantTimer = 0, wantSaid = false;
let soundBlocked = false; // the browser refused sound, so the picture plays muted until a key gives it back
let viewerPaused = false; // the viewer's own pause: the only one the badge may call by that name
let started = false; // a frame has moved since this source was chosen, so "still tuning" is no longer the truth

/** Ask for a frame now, and again while the source is still arriving. */
function wantPlay() {
  clearTimeout(wantTimer); wantTimer = 0;
  wantFrame = true; wantTries = 0; wantSaid = false; // a new tune is a new thing to say
  viewerPaused = false; // a frame is being asked for, so a pause from here on is not the viewer's
  tryPlay();
}

/** Put the want away: the viewer paused, or the channel is gone. */
function stopWanting() {
  wantFrame = false; wantTries = 0;
  clearTimeout(wantTimer); wantTimer = 0;
}

/** Give the sound back after a browser refused it: the element, the flag the keys read, and one line. */
function soundBack() {
  if (!soundBlocked) return;
  soundBlocked = false; video.muted = false;
  say('Sound is back on.', 2000);
}

async function tryPlay() {
  if (!wantFrame || !video.paused) return;
  applySpeed(); // a pause or a source change never resets the chosen speed (S5)
  try {
    await video.play();
  } catch (e) {
    if (!wantFrame) return;
    if (e?.name === 'NotAllowedError' && !video.muted) {
      // the key is older than the picture. A muted element is always allowed to play, so the frame moves and
      // the words below say why it is quiet; the next key turns the sound back on.
      video.muted = true; soundBlocked = true;
      say('Sound is off: this browser blocked it. Press any key to turn it on.');
      if (wantFrame) setTimeout(tryPlay, 250);
      return;
    }
    // A tune changes the source under a pending request, so `AbortError` is the ordinary case and not a
    // failure: say nothing about it. Any other refusal is said once, with the reason the browser gave,
    // because a retry loop that never speaks is the silence this rule exists to end.
    if (!wantSaid && e?.name !== 'AbortError') {
      wantSaid = true;
      say(`The channel did not start: ${e?.name || 'the browser refused it'}.`);
    }
    if (wantTries < PLAY_BACKOFF.length) wantTimer = setTimeout(tryPlay, PLAY_BACKOFF[wantTries++]);
    else wantTries = PLAY_BACKOFF.length; // the timers stop here; a late `canplay` still asks
  }
}

video.addEventListener('canplay', () => { if (wantFrame) tryPlay(); });
video.addEventListener('loadeddata', () => { if (wantFrame) tryPlay(); });
video.addEventListener('playing', () => {
  clearTimeout(wantTimer); wantTimer = 0;
  wantFrame = false; // a frame is moving, so the want is answered
  started = true; // and the badge can stop saying it is still tuning
  stallSince = 0; // the picture moves again, so any stall it was in is over
});

// ---- stalled at the live edge -------------------------------------------------
/**
 * A live picture that stops for a moment and then resumes somewhere else reads as a skip: the player shows
 * its buffering state, and what it does next decides whether the viewer sees the same instant continue or a
 * jump. hls.js is only asked to recover from a FATAL error, so an ordinary stall - a segment that arrived
 * late, an encoder a segment behind real time - makes no error at all and the picture waits where it stopped
 * until the media element fills. On a channel whose playlist moves on under it, that wait ends with the
 * player at a place the stream has already passed.
 *
 * The rule here is the one the transport's own Live button follows: if the picture is still stalled after
 * `STALL_RESYNC_SEC` during play, put it back at the live edge once. One nudge per stall, never a loop: the
 * mark is cleared when a frame moves again, and a picture the viewer paused is never moved.
 *
 * The grace is measured, not guessed. The edge of the owner's channel stood still for 9 s across an
 * ad-to-content boundary on 2027-01-01 19:58 (last segment 19:58:42, next one 19:58:51, against a 4 s target),
 * because the next run is spawned only after the previous one closes. A grace under that gap would move a
 * picture that is only waiting for the encoder to come back, so it sits just past it: a stall inside the
 * boundary is waited out, and one that outlasts it is a stall the stream is not going to cover.
 */
const STALL_RESYNC_SEC = 10;
let stallSince = 0; // when the current stall started, or 0 while the picture moves
let stallNudges = 0; // resyncs since the picture last moved, so one stall cannot be nudged twice
video.addEventListener('waiting', () => {
  if (S.playing == null || S.playingVod || video.paused) return; // a file, or a picture the viewer paused
  if (!stallSince) { stallSince = Date.now(); stallNudges = 0; }
  wake();
});
video.addEventListener('stalled', () => {
  if (S.playing == null || S.playingVod || video.paused) return;
  if (!stallSince) { stallSince = Date.now(); stallNudges = 0; }
  wake();
});
/** Called on the tick: a stall that outlasts the grace is put back at the edge, once. */
function checkStall(now = Date.now()) {
  if (!stallSince || S.playing == null || S.playingVod || video.paused) return;
  if (now - stallSince < STALL_RESYNC_SEC * 1000) return;
  if (stallNudges >= 1) return; // one nudge per stall: a second would be a loop over a channel that is down
  stallNudges++;
  stallSince = 0; // a fresh stall is timed from when the picture stops again
  if (S.hls) goLive(); // the edge, through the transport's own path
}
// `timeupdate` stops while the picture is stalled, so the clock is a tick of its own: it does nothing at all
// while the picture moves, and `checkStall` is the only thing that reads it.
const stallTimer = setInterval(checkStall, 1000);

// ---- holding a paused channel -------------------------------------------------
// A viewer is counted by the playlist request the server answers (`src/server.js`), and a channel nobody has
// asked about for 25 seconds is stopped and its folder deleted (`src/broadcaster.js`) - taking the pause
// window with it. A paused picture makes no request at all, so it asks once, with `hold`: the server keeps
// this viewer for `pauseBufferMinutes`, its own "how long you can pause live TV", and that outlives a hidden
// tab, where a timer of ours would be throttled to nothing. The resume is an ordinary playlist request, and
// that is what ends the hold.
let liveUrl = ''; // the playlist the picture is playing, or '' for nothing playing and for a file
function holdLive() {
  if (!liveUrl) return;
  fetch(`${liveUrl}&hold=1`).catch(() => {});
}
video.addEventListener('pause', () => { if (S.playing != null && !S.playingVod) holdLive(); });

/**
 * Segments behind the edge a picture at the edge starts at, and where hls.js aims to hold it
 * (`liveSyncDurationCount`).
 */
const SYNC_SEGS = 3;
/** Segments past that where a picture which *fell* behind is pulled back to the edge (`liveMaxLatencyDurationCount`). */
const DRIFT_SEGS = 6;
/** Seconds from the sync point that count as being at the edge again, once the picture has played its way there. */
const SETTLE_SEC = 4;
/** How fast a gap nobody asked for is closed. hls.js reads this only in low-latency mode, which this is not. */
const DRIFT_RATE = 1.2;
let viewerBehind = false; // the viewer put this picture behind the edge, so the ceiling above must not move it
/**
 * Arm the drift guard, or stand it down.
 *
 * hls.js pulls a live picture back to its sync point whenever the playhead is more than
 * `liveMaxLatencyDurationCount` target durations behind the edge - `synchronizeToLiveEdge`, on every playlist
 * refresh, and even while the picture is paused (1.7.4). Six segments of four seconds is 24 s behind the edge,
 * and this picture already plays 12 s behind it, so an ordinary rewind - or a twelve-second pause - was
 * dragged back to live and the window `pauseBufferMinutes` pays for could never be reached.
 *
 * The ceiling is for a picture that fell behind on a slow link, so it stands down while the viewer holds the
 * picture away from the edge and comes back once the picture is at the edge again.
 */
function guardDrift() {
  const h = S.hls;
  if (!h) return;
  h.config.liveMaxLatencyDurationCount = viewerBehind ? Infinity : DRIFT_SEGS;
  h.config.maxLiveSyncPlaybackRate = viewerBehind ? 1 : DRIFT_RATE;
}
/** Safari and iOS play HLS in the element itself; hls.js is only the fallback where the browser cannot. */
/**
 * hls.js wherever it can be, the element only where it cannot (iOS has no MediaSource). `canPlayType` alone is
 * the wrong test: Chrome 161 answers "maybe" for `application/vnd.apple.mpegurl` and then plays the stream
 * through its own demuxer with no track list at all - no audio renditions to switch, no subtitles to list. A
 * browser that only *claims* to support HLS was taking the picture away from hls.js, which is where the lists
 * come from.
 */
const nativeHls = () => !window.Hls?.isSupported?.() && !!(video.canPlayType && video.canPlayType('application/vnd.apple.mpegurl'));
let subsPoll = null; // the poll of a master that carried no subtitle renditions yet: see tune()
async function tune(ci) {
  const ch = S.channels[ci];
  if (!ch) return;
  if (S.playing === ch.id) { goFullscreen(); if (video.paused) wantPlay(); return; } // already on this channel: OK means "watch it big" (and un-pause)
  if (autoFullscreen()) goFullscreen(); // keep this before any await: needs the user's key press / click
  if (S.playingVod) { odReport(); S.playingVod = null; } // a file playing here is replaced by the channel
  leave();
  S.playing = ch.id;
  document.querySelectorAll('.chan').forEach((e, i) => e.classList.toggle('playing', i === ci));
  $('#nosignal').classList.add('hidden');
  const url = `/live/${ch.id}/index.m3u8?v=${viewer}`;
  liveUrl = url; // a pause holds this one, and a resume is a plain request to it that ends the hold
  if (!nativeHls() && window.Hls?.isSupported()) {
    // A picture at the edge starts `SYNC_SEGS` behind it, and one that *fell* behind on a slow link is pulled
    // back past `DRIFT_SEGS` rather than allowed to keep the drift for the rest of the program (a freeze every
    // few minutes on a link that is one segment short). `guardDrift()` owns both numbers once the viewer moves
    // the picture themselves: a rewind is not drift.
    const hls = new Hls({
      liveSyncDurationCount: SYNC_SEGS, liveMaxLatencyDurationCount: DRIFT_SEGS, maxLiveSyncPlaybackRate: DRIFT_RATE,
      manifestLoadingMaxRetry: 4, lowLatencyMode: false,
    });
    S.hls = hls;
    hls.loadSource(url); hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      wantPlay();
      // The master is generated per request and a channel that has just started publishes its subtitle
      // renditions a second or two after the first fetch - the extraction runs at the run's start. hls.js
      // reads the multivariant playlist once, so the page re-reads it until the group appears: every three
      // seconds, ten tries, then it stops. A single timed re-read cannot know when the extraction finished.
      if (!hls.subtitleTracks?.length && !subsPoll) {
        let tries = 0;
        const look = () => {
          subsPoll = null;
          if (S.hls !== hls || hls.subtitleTracks?.length || tries >= 10) return;
          tries++;
          hls.loadSource(url);
          subsPoll = setTimeout(look, 3000);
        };
        subsPoll = setTimeout(look, 3000);
      }
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { if (S.hls === hls) paintTransport(); }); // the A list exists from here
    hls.on(Hls.Events.LEVEL_UPDATED, () => { if (S.hls === hls) hopPastBreak(); }); // a skipped break: see resumeAt
    hls.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal || S.hls !== hls) return; // not this channel any more
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR) {
        // a segment that answered 404 has aged out of the server's rolling window, because the pause outlasted
        // it or the picture had drifted: the channel is still on air, so go back to the edge rather than asking
        // for the same missing fragment
        if (d.details === Hls.ErrorDetails.FRAG_LOAD_ERROR && d.response?.code === 404) goLive();
        setTimeout(() => { if (S.hls === hls) hls.startLoad(); }, 2000);
      }
      else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
    });
  } else { video.src = url; wantPlay(); }
  closeInfoCard(); // it described the channel we just left
  watchAiring(); // is a break on air on the channel we just tuned?
  showOsd();
}
function leave() {
  if (S.playing != null) fetch(`/live/${S.playing}/stop?v=${viewer}`, { method: 'POST', keepalive: true }).catch(() => {});
  stopAiring();
  stopWanting(); // the frame this channel was waiting for is not wanted any more
  started = false; viewerPaused = false; // the next source has painted nothing yet, and nobody has paused it
  resumeAt = 0; // a hop armed by a skip belongs to the channel being left
  viewerBehind = false; // a fresh instance tunes in at the edge, with the drift guard armed
  liveUrl = ''; // the channel being left is not the one a pause holds open
  S.hls?.destroy(); S.hls = null;
  clearTimeout(subsPoll); subsPoll = null; // a re-read of the master belongs to the channel being left
  if (odTrackEl) { odTrackEl.remove(); odTrackEl = null; }
  tracksOpen = false;
  subsOpen = false;
  trackMenuEl?.classList.remove('show');
  audioPick = null; hideAudioToast(); // the toast described the picture we are leaving
  resumePrompt = null; paintResumePrompt();
  hideNextUp(); nextUpFor = null; // an offer belongs to the stop that ended, not to what plays next (N1)
}
/**
 * Stop watching: leave the stream and go back to the "no signal" guide. This is the S key, the player's
 * Stop button, and what the desktop window does when it is closed (desktop/session.js). `Back` and G keep
 * the picture playing in the small player, which is how you browse the guide while watching.
 */
function stopPlaying() {
  const vod = S.playingVod;
  if (S.playing == null && !vod) return;
  const wasPlaying = S.playing;
  if (vod) { odReport(); S.playingVod = null; } // the place is written before the source is dropped
  leave(); // still knows the channel id, so it asks the server to drop this viewer
  S.playing = null;
  // a detached <video> keeps painting its last frame, and keeps the audio going: drop the source too
  stopWanting();
  video.pause();
  video.removeAttribute('src');
  video.load();
  document.querySelectorAll('.chan').forEach((e) => e.classList.remove('playing'));
  exitFullscreen();
  hideOsd();
  $('#nosignal').classList.remove('hidden');
  const ci = S.channels.findIndex((c) => c.id === wasPlaying);
  if (ci >= 0) selectNow(ci, false);
  if (vod && S.mode === 'ondemand') odLoad(); // the resume bar on the tile the viewer just left
}
addEventListener('pagehide', leave);
// the shell is closing this window down to the tray: stop playing here first (preload.js -> main.js)
window.videodyneDesktop?.onLeave?.(() => stopPlaying());

// ---- the way out of a screen with nothing around it (TV mode) -------------------------------------
// The desktop shell can lock its window to the whole screen, which is the shape a television wants and a
// trap for a remote: no title bar to close, and a Pi under a TV may show no tray icon to bring it back
// from. So the page carries the way out, in the two places a viewer looks for one - the guide's footer
// beside Setup, and the corner of the picture - and only while the shell says it is in TV mode, which is
// the rule the Settings block and the Diagnostics tab already follow: a browser tab draws neither, and
// neither does a desktop window that simply filled the screen.
//
// The press that quits is the second one. The shell holds the clock and the rule (`desktop/window.js`,
// `exitPress`), and says which press this was in the state it pushes back, so this file draws an answer
// and never invents one: "Quit" becomes "Press again", and a press that lands after the window has closed
// goes back to "Quit" rather than stopping every channel in the house from a stray key on a sofa.
const shellWindow = window.videodyneDesktop?.window;
const tvExit = $('#tvExit'); // the footer's, beside Setup
const tvExitChip = h('button', { class: 'tvexit hidden', title: 'Quit Videodyne', onclick: () => shellWindow?.quit?.() }, '⏻');
$('#player').append(tvExitChip);
let winState = { kiosk: false, fullscreen: false, confirm: false, minimal: false };
/**
 * Draw the two exits, or take them away. A window locked to the television is the only case that needs
 * them - it has no title bar to close and no menu on screen - and there are two shapes of it: the guide up
 * (the footer is the page's bottom bar, so the button is there, beside Setup) and the picture filling the
 * screen on top of it (then the footer is behind the picture, and the chip in its corner is the one that
 * can be pressed). Never both, and never in a window that still has a title bar of its own: a desktop
 * someone filled the screen with F11 has Escape, the menu and its close button, so it draws neither.
 */
function paintTvExit() {
  if (!shellWindow) return;
  const tv = winState.kiosk, picture = !!document.fullscreenElement;
  tvExit.classList.toggle('hidden', !tv || picture);
  tvExitChip.classList.toggle('hidden', !tv || !picture);
  tvExit.textContent = winState.confirm ? '⏻ Press again' : '⏻ Quit';
  tvExitChip.textContent = winState.confirm ? '⏻ Press again' : '⏻';
}
if (shellWindow) {
  const sync = (s) => {
    if (!s) return;
    const armed = !winState.confirm && s.confirm; // this press armed it, so say what the next one does
    winState = { ...winState, ...s };
    // Minimal mode is the shell's window and this page's layout: the shell hides its own guide and bars
    // (`public/style.css`, `body.minimal`), and the class is set from the state the shell pushes, so a
    // browser tab - which has no shellWindow - can never be drawn small.
    document.body.classList.toggle('minimal', winState.minimal === true);
    paintTvExit();
    if (armed) say('Press OK again to quit', 2500);
  };
  shellWindow.state?.().then(sync).catch(() => {});
  shellWindow.onChange?.(sync);
  tvExit.addEventListener('click', () => shellWindow.quit?.());
  document.addEventListener('fullscreenchange', paintTvExit);
}

// ---- Skip Ads and Next song: the pill over the picture while a break or a rotation track is on air.
// The server owns the verdict (src/skip.js): a break has to be airing, the master switch on, the channel's
// own Ads switch on and at least two seconds left - so no client clock can put this over a programme. A
// channel is one stream that every viewer shares, so a press cuts the break for everyone watching it.
const nextBtn = h('button', { class: 'skipbtn hidden', id: 'nextBtn', onclick: () => nextSong() }, 'Next song');
const skipBtn = h('button', { class: 'skipbtn hidden', id: 'skipBtn', onclick: () => skipAds() }, 'Skip Ads');
$('#player').append(h('div', { class: 'skipbar' }, nextBtn, skipBtn));
// The same two buttons again, beside the transport and outside the player box (`#skipDock` in the page): the
// pill above is clipped to the 400 px `.player`, and the transport is drawn only in fullscreen or for a film,
// so a page that refuses element fullscreen - a phone's home-screen web app - had a break it could cut and one
// small pill to cut it with. It is one state and one press in two places, never two verdicts.
$('#skipDock').append(nextBtn, skipBtn);
let airing = null, airTimer = null;
/**
 * Where a skip tells this picture to carry on from, in playlist time - the edge the encoder had reached when
 * the press was taken, which is the instant it was cut at (`skipBreak`, src/broadcaster.js) and where the next
 * run's PTS starts (`-output_ts_offset`). 0 means nothing is armed.
 *
 * It is armed because the press cuts the channel and not this player: the picture sits `liveSyncDurationCount`
 * segments behind the live edge (12 s of 4 s segments), the playlist only grows (`-hls_list_size 0`), and
 * hls.js never pulls a drifting player forward - so without a hop the viewer still watches everything the
 * encoder had already made, which is the tail of the break they just asked to end.
 */
let resumeAt = 0;
/** Draw the pill, or take it away. Hidden for a file playing here (on demand) as well as for a programme. */
function paintSkip() {
  const live = S.playing != null && !S.playingVod;
  skipBtn.classList.toggle('hidden', !(airing?.canSkip && live));
  nextBtn.classList.toggle('hidden', !(airing?.canNext && live));
  paintSkipDock();
}
/**
 * The copy outside the player box, shown where the fullscreen pill cannot be: no element fullscreen, and the
 * same answer the pill is drawn from. It is not gated on the screen - the dock sits at the bottom of the page,
 * over the keys bar, so a guide beside a playing picture does not cover it - which also means the first answer
 * after a tune can draw it, before the page has left the guide.
 */
function paintSkipDock() {
  const live = S.playing != null && !S.playingVod;
  const up = (airing?.canSkip && live) || (airing?.canNext && live);
  $('#skipDock').classList.toggle('hidden', !(up && !document.fullscreenElement));
}
/**
 * Hop over what is left of the break, once, when the live sync position has moved past `resumeAt` - not when
 * the first new fragment appears: a hop at the cut itself would leave the player with no buffer to play in
 * front of an encoder that has gone back to 1x, and it would stall there. `goLive()` is the control the
 * transport already offers, so the press reads the same way it always has: it hops from a deep pause-buffer
 * position too, because a press means "put me on the program", and a paused picture resumes with it. Like
 * `goLive()`, it rides hls.js: a browser playing the playlist natively arms nothing and keeps what it had.
 */
function hopPastBreak() {
  if (!resumeAt || !S.hls) return;
  if (!(S.hls.liveSyncPosition >= resumeAt)) return; // the adverts are still the end of the playlist
  resumeAt = 0;
  goLive();
}
async function pollAiring() {
  const id = S.playing;
  if (id == null || S.playingVod) { airing = null; paintSkip(); return; }
  try { airing = await api(`/api/channels/${id}/airing`); } catch { airing = null; }
  if (S.playing === id) paintSkip(); // the channel did not change while the answer was on its way
}
/** Start watching this channel's air time: one question now, then every three seconds while it plays. */
function watchAiring() {
  stopAiring();
  pollAiring();
  airTimer = setInterval(() => { pollAiring(); }, 3000);
}
function stopAiring() {
  clearInterval(airTimer); airTimer = null;
  airing = null; paintSkip();
}
async function skipAds() {
  const id = S.playing;
  if (id == null) return;
  const edge = S.hls?.levels?.[S.hls.currentLevel]?.details?.edge || 0; // the cut instant, read before the request
  airing = null; paintSkip(); // the pill goes before the request, so a slow answer cannot leave it over the programme
  try {
    const r = await api(`/api/channels/${id}/skip`, { method: 'POST' });
    say(r.seconds ? `Skipped ${r.seconds}s of ads` : 'The break is over');
    resumeAt = edge; hopPastBreak(); // and again from LEVEL_UPDATED, once the resumed programme reaches the manifest
    loadGuide(true).catch(() => {}); // the rest of this channel's evening moved back with the cut
  } catch (e) { say(e.message); }
}
async function nextSong() {
  const id = S.playing;
  if (id == null) return;
  const edge = S.hls?.levels?.[S.hls.currentLevel]?.details?.edge || 0; // the cut instant, read before the request
  airing = null; paintSkip(); // the pill goes before the request, so a slow answer cannot leave it over the programme
  try {
    const r = await api(`/api/channels/${id}/next`, { method: 'POST' });
    say(r.seconds ? `Next song: cut ${r.seconds}s` : 'Next song');
    resumeAt = edge; hopPastBreak(); // and again from LEVEL_UPDATED, once the next track reaches the manifest
    loadGuide(true).catch(() => {}); // the rest of this channel's evening moved back with the cut
  } catch (e) { say(e.message); }
}

// ---- subtitles: burned into the picture at encode time, or drawn by the player when the mode is `soft`, so
// the key is a shortcut for the setting ("Language and subtitles" in Setup). It is one setting for the whole
// server, and it applies from the next programme, because the running one was already encoded.
let subsPrev = stored('subs', 'foreign');
const SUBS_WORD = { always: 'always', soft: 'soft, drawn by the player', foreign: 'only when the audio is not your language' };
async function toggleSubtitles() {
  let s;
  try { s = await api('/api/settings'); } catch { return; }
  const next = s.subtitleMode === 'off' ? subsPrev : 'off';
  if (s.subtitleMode !== 'off') { subsPrev = s.subtitleMode; remember('subs', subsPrev); }
  try { await put({ subtitleMode: next }); } catch (e) { say(`Subtitles: ${e.message}`); return; }
  say(next === 'off' ? 'Subtitles off (the whole server), from the next program'
    : `Subtitles ${SUBS_WORD[next] || SUBS_WORD.foreign} (the whole server), from the next program`);
}

// ---- the audio switch on a live channel (A): the master lists every track the channel carries (see
// "The pause / rewind window" in docs/BROADCAST.md), so the menu is the picture's own list and hls.js does the
// switching. The press also tells the server which language the viewer wants (A2): a series keeps it for its
// next episode, and a film answers `once` and stores nothing.
let audioPick = null; // the switch the toast's Undo puts back: { channel, before, movie, saved }
let audioToastEl = null, audioToastTimer;
let subsOpen = false; // the subtitle list, a panel of its own beside the audio list
let subsAt = 0; // the row the menu's highlight is on: 0 is Off, then the tracks in order
let trkMenuKey = ''; // what the live panel last drew, so a timeupdate repaint rebuilds nothing

/** The renditions the live picture offers, or null where the browser exposes none. */
function liveAudio() {
  const hls = S.hls;
  if (hls?.audioTracks?.length) {
    return { rows: audioRows(hls.audioTracks), at: hls.audioTrack, set: (i) => { hls.audioTrack = i; } };
  }
  const own = video.audioTracks;
  if (own?.length) {
    const list = [...own];
    return {
      rows: audioRows(list.map((t) => ({ name: t.label, lang: t.language }))),
      at: list.findIndex((t) => t.enabled),
      set: (i) => { list.forEach((t, k) => { t.enabled = k === i; }); },
    };
  }
  return null;
}

/** `A`: the tracks the picture carries, in the master's own order. A film's audio is the CC menu's. */
function toggleAudioMenu() {
  if (S.playingVod) { say("A film's audio is in the CC menu"); return; }
  if (S.playing == null) return;
  const a = liveAudio();
  if (!a) { say('Audio: this browser lists no tracks'); return; }
  if (a.rows.length < 2) { say(`Audio: ${audioLabel(a.rows[0])}, the only track`); return; }
  tracksOpen = !tracksOpen;
  paintTransport();
}

/** The live channel's audio list, in the same panel a film's Subtitles/Audio menu uses. */
function audioMenu(a) {
  return h('div', { class: 'trkmenu' }, h('div', { class: 'trkcol' },
    h('h4', {}, 'Audio'),
    ...a.rows.map((r) => h('button', { class: `trk ${r.index === a.at ? 'on' : ''}`, onclick: () => pickAudio(r.index) }, audioLabel(r)))));
}

/** A row taken: switch the picture, then tell the server; the toast carries the undo. */
async function pickAudio(index) {
  const a = liveAudio();
  const row = a?.rows[index];
  if (!row) return;
  const before = a.rows[a.at] || null;
  a.set(index);
  tracksOpen = false;
  paintTransport();
  // A track with no language is a title alone: there is nothing the server could store or compare.
  const body = trackBody(row);
  if (!body) { say(`Audio: ${audioLabel(row)}`); return; }
  const movie = !!currentOf(playingChannel(), Date.now() / 1000 - behindSec())?.movie;
  try {
    const r = await api(`/api/channels/${S.playing}/track`, { method: 'POST', body });
    audioPick = { channel: S.playing, before, movie, saved: r.saved };
    audioToast(`Audio: ${audioLabel(row)} · ${r.saved === 'show' ? 'saved for this series' : 'this program only'}`);
  } catch (e) {
    say(`Audio: ${audioLabel(row)} · ${e.message}`); // the picture switched; only the save was refused
  }
}

/** The press's answer beside the picture, with the Undo a wrong one needs (`U` or a click). */
function audioToast(text) {
  if (!audioToastEl) {
    audioToastEl = h('div', { class: 'audiotoast', role: 'status' },
      h('span', { class: 'audiotoast-msg' }),
      h('button', { class: 'audiotoast-undo', onclick: () => undoAudio() }, 'Undo'));
    $('#player').append(audioToastEl);
  }
  audioToastEl.firstChild.textContent = text;
  audioToastEl.classList.add('show');
  clearTimeout(audioToastTimer);
  audioToastTimer = setTimeout(hideAudioToast, 8000);
}
function hideAudioToast() { clearTimeout(audioToastTimer); audioToastEl?.classList.remove('show'); }

/** `U`, or the toast's own button: the picture goes back, and the server's answer with it. */
function undoAudio() {
  const p = audioPick;
  if (!p) return;
  audioPick = null;
  hideAudioToast();
  const a = liveAudio();
  if (a && p.channel === S.playing) a.set(p.before ? p.before.index : Math.max(0, a.at || 0));
  const back = undoAction(p);
  if (back) api(`/api/channels/${p.channel}/track`, { method: back.method, body: back.body }).catch(() => {});
  say(`Audio: ${p.before ? audioLabel(p.before) : 'undone'}`);
  paintTransport();
}

// ---- subtitles are a list, not a cycle (V): Off first, then each track the source carries, the one in force
// marked - the same list the CC control opens for a channel. A film's tracks come from
// `GET /vod/:id/tracks` and the page draws the one it chose (`odPickSub`); a channel's are the master's
// SUBTITLES renditions, switched on the playlist this picture is already playing. A channel with no rendition
// says so rather than opening an empty panel. Nothing is stored: the plan answers Q3 with "audio only", and
// the choice still carries into the next episode through `carryTracks`.
function liveSubs() {
  const h = S.hls;
  if (!h?.subtitleTracks?.length) return null;
  return {
    rows: subtitleRows(h.subtitleTracks),
    at: h.subtitleTrack >= 0 ? h.subtitleTrack : null,
    set: (i) => { h.subtitleTrack = i == null ? -1 : i; h.subtitleDisplay = i != null; },
  };
}

/** The tracks this source offers, or null when it has none: a film's, then a channel's. */
function subtitleSource() {
  if (S.playingVod) {
    const rows = subtitleRows(S.playingVod.tracks?.subs || []);
    return rows.length ? { rows, at: S.playingVod.sel?.sub ?? null, film: true } : null;
  }
  return liveSubs();
}

/** `V`, or the CC control on a channel: the subtitle list, or the one line that says there is none. */
function openSubtitleList() {
  if (S.playingVod) {
    // a film's tracks are the Subtitles/Audio menu's subtitle column, which is the same list with the file's
    // audio beside it - the control a film already has, kept.
    if (!subtitleSource()) { say('Subtitles: none in this file'); return; }
    tracksOpen = !tracksOpen; subsOpen = false; paintTransport(); return;
  }
  if (S.playing == null) { say('Subtitles: nothing playing'); return; }
  if (!liveSubs()) { say('Subtitles: not available on this channel'); return; }
  const src = liveSubs();
  subsAt = Math.max(0, subtitleMenu(src.rows, src.at).findIndex((row) => row.on));
  subsOpen = !subsOpen; tracksOpen = false; paintTransport();
}

/** A row taken: `null` is Off. */
function pickSubtitle(index) {
  const src = subtitleSource();
  if (!src) return;
  if (src.film) odPickSub(index); else src.set(index);
  subsOpen = false;
  paintTransport();
  say(index == null ? 'Subtitles: off' : subtitleLabel(src.rows[index]));
}

/** The list itself, in the same panel the audio list uses: every row a button, the one in force marked. */
function subtitlePanel(src) {
  // the panel is sized from the picture it sits in, and a short pane gets the tighter row it can hold
  const pane = $('#player')?.clientHeight || 0;
  return h('div', { class: `trkmenu ${pane < 260 ? 'short' : ''}`, style: `max-height:${pane ? Math.round(panelLimit(pane)) : 160}px` }, h('div', { class: 'trkcol' },
    h('h4', {}, 'Subtitles'),
    ...subtitleMenu(src.rows, src.at).map((row, i) => h('button', { class: `trk ${row.on ? 'on' : ''} ${i === subsAt ? 'sel' : ''}`, onclick: () => pickSubtitle(row.index) }, row.label))));
}

// ---- the player's info box: channel or film, what's on, the buttons, and pause/rewind state. It owns the
// top of a fullscreen picture; the transport (further down this file) owns the bottom, and the two clocks
// live there (PLYR C1).
let osdTimer, osdTick, osdDigits = '', osdSay = '', osdInfo = false; // osdInfo: the I key's details are in it
let osdKey = ''; // what the banner last drew: a rebuild with the same key is a poster re-decoded and nothing gained
const playingChannel = () => S.allChannels.find((c) => c.id === S.playing);
/**
 * Draw the banner only when the key it was built from changed. The tick is one second, so without this the poster
 * `<img>` is a new element every second - re-fetched, re-decoded, repainted - and a missing one collapsed the box
 * around it. The key is the text that is actually drawn, so nothing on the bar can go stale. Returns whether it
 * painted, which is what decides a caller may move the hide timer.
 */
function paintOsd(osd, key, build) {
  if (key === osdKey) return false;
  osdKey = key;
  osd.replaceChildren(...build());
  return true;
}
/** How far behind the live edge we are (seconds), e.g. after pausing or rewinding. */
function behindSec() {
  if (!S.hls || !S.hls.liveSyncPosition) {
    if (S.hls || S.playing == null || !video.seekable?.length) return 0;
    return Math.max(0, video.seekable.end(video.seekable.length - 1) - video.currentTime);
  }
  return Math.max(0, S.hls.liveSyncPosition - video.currentTime);
}
function renderOsd() {
  const osd = $('#osd');
  if (osdDigits) return paintOsd(osd, `digits|${osdDigits}`, () => [h('span', { class: 'n' }, osdDigits + '_')]);
  const ch = playingChannel(), vod = S.playingVod;
  if (!ch && !vod) { if (osdSay) paintOsd(osd, `say|${osdSay}`, () => [h('div', { class: 'l now' }, osdSay)]); return false; }
  const note = osdSay ? [h('div', { class: 'l now' }, osdSay)] : [];
  const fs = !!document.fullscreenElement; // the picture fills the screen, so the arrows (and this hint) are the player's
  const behindRaw = ch ? behindSec() : 0, behind = behindRaw > 20 ? behindRaw : 0; // a few seconds of live latency is normal
  const t = Date.now() / 1000 - behind;                                    // the broadcast time we are actually watching
  const cur = ch ? currentOf(ch, t) : null, nxt = ch ? nextOf(ch, t) : null;
  // the element cannot say why it is paused, so the badge asks the two facts the page keeps (playstate.js)
  const state = playLabel({ live: !!ch, viewerPaused, started, paused: video.paused, readyState: video.readyState, behind });
  // music and radio: follow the track being watched (a programme is half an hour of tracks)
  const trk = cur?.trk?.find((x) => x[0] <= t && x[1] > t);
  const nxtTrk = trk && cur.trk.find((x) => x[0] >= trk[1] - 1 && x !== trk);
  const [from, to] = trk ? [trk[0], trk[1]] : cur ? [cur.start, cur.end] : [0, 1];
  const pct = cur ? Math.min(100, Math.max(0, ((t - from) / Math.max(1, to - from)) * 100)) : 0;
  const left = cur ? Math.max(1, Math.ceil((to - t) / 60)) : 0;
  // what is playing, as the library knows it: the programme's item on a channel, the file's own for a film
  const item = ch ? (nowEntry(ch, t)?.item || 0) : (vod?.id ?? 0);
  const poster = fs && item ? item : '';
  const det = ch && osdInfo && fs ? nowDetail(ch, t) : null; // the I key: the guide header's words, in this banner
  const detItem = det ? (nowEntry(ch, t)?.item || '') : '';
  // the buttons the box carries in fullscreen: into the library for this programme, and out to the guide (PLYR C4)
  const acts = fs ? h('div', { class: 'acts' },
    item ? h('button', { class: 'osdbtn', onclick: () => odShowItem(item) }, 'On Demand') : null,
    h('button', { class: 'osdbtn', onclick: () => exitFullscreen() }, '☰ Back to Guide')) : null;
  // Everything the bar shows, in the order it shows it: the same key means the same picture, down to the poster.
  // A window's clock rides on this banner; a fullscreen picture's rides on the transport, which repaints itself.
  const key = [osdSay, ch?.id ?? `vod${vod.id}`, ch?.number ?? '', ch?.name ?? vod.title ?? '', state, cur?.id ?? '',
    trk?.[0] ?? '', trk?.[2] ?? '', nxt?.id ?? '', nxtTrk?.[0] ?? '', behind ? 1 : 0, fs ? 1 : 0, poster, item,
    ...(fs ? [] : [Math.round(pct), left, fmtTime(to)]),
    `${detItem}:${detItem && S.detail.has(detItem) ? 1 : 0}`].join('|');
  return paintOsd(osd, key, () => [
    ...note,
    h('div', { class: 'osdtop' },
      poster ? h('div', { class: 'osdart' }, art(poster)) : null,
      h('div', { class: 'osdtext' },
        h('div', { class: 'osdline' },
          h('div', { class: 'osdwho' }, h('span', { class: 'n' }, ch?.number ?? ''), h('span', { class: 'nm' }, ch ? ch.name : vod.title), state ? h('span', { class: 'st' }, state) : null),
          acts),
        ch ? (det ? null : cur ? h('div', { class: 'l now' }, trk ? trk[2] : `${cur.title}${cur.subtitle ? ' – ' + cur.subtitle : ''}`) : h('div', { class: 'l now' }, 'Adverts and announcements')) : null,
        // a window keeps the progress bar this box has always drawn: a live channel has no transport there
        !fs && cur ? h('div', { class: 'prog' }, h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })), h('span', {}, trk ? `${fmtClock(Math.max(0, to - t))} left · until ${fmtTime(to)}` : `${left} min left · until ${fmtTime(cur.end)}`)) : null,
        nxtTrk ? h('div', { class: 'l' }, `Next: ${nxtTrk[2]}  (${fmtTime(nxtTrk[0])})`) : nxt ? h('div', { class: 'l' }, `Next: ${nxt.title}  (${fmtTime(nxt.start)})`) : null,
        det,
        fs && !det ? h('div', { class: 'l' }, ch ? '←/→ rewind · ↑/↓ channel · -/+ volume' : '←/→ rewind · Space pause') : null,
        behind ? h('div', { class: 'l' }, 'Press L (or End) to jump back to live') : null)),
  ]);
}
function showOsd(ms = 4500) {
  const osd = $('#osd');
  const wasUp = osd.classList.contains('show');
  // A `play` event after a recovered error, or a held key, must not flash a banner that is already up and already
  // saying this: a redraw with the same key paints nothing, and the hide is only pushed back when the bar was not
  // up or has just changed.
  const repainted = renderOsd();
  // a seek or a re-tune moves what the card describes; it stays the same programme otherwise
  if ($('#infocard').classList.contains('show')) renderInfoCard(true);
  osd.classList.add('show');
  paintTransport(); // a new picture or a pause moves what its two clocks read
  clearInterval(osdTick);
  osdTick = setInterval(renderOsd, 1000);
  if (document.fullscreenElement) wake(); // a key's box is the chrome waking, so the pointer's clock starts again
  if (repainted || !wasUp) armOsd(ms);
}
/**
 * Put the box's hide back on its clock, which is what keeps it in step with the pointer: a move while it is up
 * pushes the hide back instead of letting it fall away under the mouse (PLYR C2). A paused picture keeps it up,
 * the way it always has - it is the only thing left saying the picture is paused.
 */
function armOsd(ms = 4500) {
  if (!video.paused || osdDigits) { clearTimeout(osdTimer); osdTimer = setTimeout(hideOsd, ms); }
}
function hideOsd() { clearInterval(osdTick); osdSay = ''; osdInfo = false; osdKey = ''; $('#osd').classList.remove('show'); closeInfoCard(); paintTransport(); }

/**
 * The I key's read-more, drawn into the info box itself: the poster and the words the guide header gives -
 * title, times, plot, cast - so fullscreen has one box, at the top, instead of a second one over the
 * picture. A gap in the schedule says so in place of a title.
 */
function nowDetail(ch, t) {
  const p = nowEntry(ch, t);
  if (p?.item && !S.detail.has(p.item)) needDetail(p); // the guide answers plot and cast per programme
  return h('div', { class: 'det' }, p?.item ? art(p.item) : null,
    p ? entryBody(p, ch, S.detail.get(p.item), { channel: false }) : h('div', { style: 'min-width:0' }, h('div', { class: 'plot' }, 'Adverts and announcements')));
}
/** One detail request per programme - the banner redraws every second while it is up. */
let osdDetail = '';
function needDetail(p) {
  if (osdDetail === p.item) return;
  osdDetail = p.item;
  api(`/api/items/${p.item}`).then((x) => { S.detail.set(p.item, x); if (osdInfo) renderOsd(); }).catch(() => {});
}

// ---- the guide's info card (K2): what the row under the selection is airing, over the guide. The I key is
// not this - in fullscreen it folds the same words into the banner (nowDetail), and in a window the header
// beside the player already carries them, so a card of its own there would be a second copy.
let cardKey = '';
const KIND_WORD = { tv: 'Series', movie: 'Films', music: 'Music', radio: 'Radio', live: 'Live', talk: 'Talk' };

/** Close the card without touching the banner. A channel change retires it, because it describes one programme. */
function closeInfoCard() {
  $('#infocard')?.classList.remove('show', 'guide');
  cardKey = '';
  S.card = false; // the one card left is the guide's row (K2)
}

/**
 * What a channel is airing at the broadcast time we are actually watching. On a music or radio channel that
 * is the track being heard, not the half-hour slot the guide entry stands for.
 */
function nowEntry(ch, t) {
  const cur = ch ? currentOf(ch, t) : null;
  const trk = cur?.trk?.find((x) => x[0] <= t && x[1] > t);
  return trk?.[3] && trk[3] !== cur.item ? { ...cur, item: trk[3], title: trk[2], plot: '', subtitle: '', trk: null } : cur;
}

/**
 * The guide's card (K2). `force` redraws even when the programme has not changed - a detail request
 * landing. Everything else is keyed on the programme, so the artwork does not flash each time the selection
 * is re-rendered. It describes the selection, because that is the row it hangs off.
 */
function renderInfoCard(force) {
  const el = $('#infocard');
  const ch = S.card ? S.channels[S.selCh] : null;
  if (!el || !ch) return;
  const p = S.selProg;
  const key = `${ch.id}:${p?.id ?? 0}:${p?.item ?? 0}`;
  if (!force && key === cardKey) return;
  cardKey = key;
  const d = p?.item ? S.detail.get(p.item) : null;
  // the channel line is derived, never authored: what the channel is, and what it is about
  const genres = (d?.genres?.length ? d.genres : p?.genres || []).slice(0, 2).join(' · ');
  const line = h('div', { class: 'chline' },
    h('span', { class: 'n' }, ch.number ?? ''), h('span', { class: 'nm' }, ch.name),
    h('span', { class: 'kind' }, [KIND_WORD[ch.kind] || 'Channel', genres].filter(Boolean).join(' · ')));
  const body = p ? entryBody(p, ch, d, { channel: false }) : h('div', { style: 'min-width:0' }, h('div', { class: 'plot' }, 'Adverts and announcements'));
  el.replaceChildren(line, h('div', { class: 'body' }, p?.item ? art(p.item) : null, body));
  if (p?.item && !S.detail.has(p.item)) {
    // the guide answers plot and cast per programme, and the card wants them for the one airing now
    api(`/api/items/${p.item}`).then((x) => {
      S.detail.set(p.item, x);
      if (cardKey === key) renderInfoCard(true); // still the same programme: the plot and cast have landed
    }).catch(() => {});
  }
}

/** The I key: the banner, with the details in it when the picture fills the screen; a second press puts it away. */
function toggleInfo() {
  // a window's I stays the banner it has always been: the header beside the player carries the same words,
  // and the card a window has is the guide's, opened by a row and closed by Esc (K2, openCard)
  if (!document.fullscreenElement) { showOsd(); return; }
  if (osdInfo) { hideOsd(); return; }
  osdInfo = true;
  showOsd(9000); // a plot needs longer than the banner's 4.5s
}

/**
 * A guide row opens the card (K2), on `Enter` and on nothing else. A click and the arrows only move the
 * selection, because the header beside the player already describes it (showInfo) - so the card is the
 * deliberate "read more", never a second copy of the same words over the guide. The row already set
 * `S.selCh`/`S.selProg`, so the card describes the selection, and follows it while it is up (paintSel
 * re-renders it).
 */
function openCard() {
  if (!S.channels[S.selCh] || !S.selProg) return; // a row with no programme on it has no card to show
  S.card = true;
  renderInfoCard(true);
  $('#infocard').classList.add('show', 'guide');
}
/** A one-line message in the banner for a key's effect (subtitles on/off), gone when the banner goes. */
let sayTimer;
function say(text, ms = 4500) {
  osdSay = text;
  showOsd(ms);
  clearTimeout(sayTimer);
  // with nothing playing the banner would stay up (showOsd keeps it while the video is paused), so the
  // message carries its own timer
  if (S.playing == null) sayTimer = setTimeout(hideOsd, ms);
}
video.addEventListener('pause', () => { if (S.playing != null && video.readyState > 0) showOsd(); });
video.addEventListener('play', () => { if (S.playing != null) showOsd(3000); });

// ---- pause / rewind live TV (the server keeps a rolling buffer; see "Pause buffer" in Settings), and the
// transport a film gets: the two are one pair of keys over two very different sources (ODPL A4)
function togglePause() {
  if (S.playing == null && !S.playingVod) return;
  if (video.paused) wantPlay();
  else {
    viewerPaused = true; stopWanting(); video.pause(); // a viewer's own pause is never undone by the rule
    // hls.js pulls a paused live picture back to the edge as readily as a playing one, and without waiting for
    // the resume, so the pause is where the guard stands down; playing back to the edge puts it back.
    if (S.playing != null && !S.playingVod) { viewerBehind = true; guardDrift(); }
  }
  paintTransport();
}

/**
 * Where the film is, in the file's own seconds.
 *
 * A remuxed or transcoded file is one forward-only fragmented pipe (`src/vod.js:324-341`), so every seek
 * re-spawns it at a new `?pos=` and the element's own clock starts again at zero. The position is therefore
 * the base the pipe was asked for plus what has played since - the one number neither the element nor the
 * file knows on its own (ODPL D8).
 */
function vodPos() {
  const base = Number(S.playingVod?.base) || 0;
  const t = Number(video.currentTime);
  return base + (Number.isFinite(t) ? t : 0);
}

/** The film's length: the probe's, from the verdict, because a fragmented pipe reports `Infinity` (ODPL D8). */
function vodDur() {
  const d = Number(S.playingVod?.dur);
  if (Number.isFinite(d) && d > 0) return d;
  const own = Number(video.duration);
  return Number.isFinite(own) && own > 0 ? own : 0;
}

/**
 * Ten seconds either way for whatever is playing.
 *
 * A channel seeks inside its rolling buffer, which the server has already written, so it is free. A `direct`
 * file is the browser's: `currentTime` is set and it asks for a `Range`. A remuxed or transcoded file is one
 * forward-only pipe, so a seek tears it down and asks again at the new position - a second or two of black,
 * said out loud ("Starting at 12:34…") rather than shown as a frozen frame.
 */
function seekBy(sec) {
  if (S.playingVod) return odSeek(sec);
  if (S.playing == null || !video.seekable.length) return;
  const lo = video.seekable.start(0), hi = video.seekable.end(video.seekable.length - 1);
  // the end of the seekable range is a position a player can hold: a forward press goes to the edge of
  // what has been fetched, and a back press stops at its start. Stopping a second short left a press of 10 s
  // landing 11 s behind where it asked, and the forward step never reaching the newest segment.
  const at = Math.min(hi, Math.max(lo, video.currentTime + sec));
  viewerBehind = at < (S.hls?.liveSyncPosition || 0); // a step back is the viewer's own place to be, and it stays
  guardDrift();
  video.currentTime = at;
  showOsd();
}

/** One seek on the film that is playing, whichever rung of the ladder it needed (`odPlay` knows the rung). */
function odSeek(sec) {
  const p = S.playingVod;
  if (!p) return;
  const dur = vodDur();
  const at = Math.max(0, Math.min(dur > 0 ? dur - 1 : Infinity, vodPos() + sec));
  if (p.mode === 'direct') {
    video.currentTime = at; // the browser answers with a Range; no encoder is involved
    showOsd(1500);
  } else {
    p.base = at;
    p.url = odStreamUrl(p, at);
    video.src = p.url;
    applySubTrack();
    applySpeed();
    wantPlay();
    say(`Starting at ${od.clock(at)}…`, 2500);
  }
  paintTransport();
  odReport(); // a seek is a place worth storing, even if the tab closes a second later
}

/**
 * The player's transport (PLYR C1): pause, ten seconds either way, stop, a track and `12:34 / 29:00`.
 *
 * One bar for both sources. A file counts in its own seconds (`vodPos`/`vodDur`); a channel counts the
 * programme it is airing - a music channel's track - and `-10s`/`+10s` move the server's rolling buffer
 * inside that window. The buttons ask the keys' own functions (`seekBy`, `togglePause`, `stopPlaying`),
 * so nothing here knows whether the picture is a file, a pipe or a live channel. Built here rather than
 * in `index.html` because that file is brand-only (`L2 8eafa5a`).
 */
const transportEls = { el: null, play: null, time: null, left: null, fill: null };
function transportBar() {
  if (transportEls.el) return transportEls.el;
  const btn = (label, title, onclick) => h('button', { class: 'tbtn', title, onclick }, label);
  transportEls.play = btn('⏸', 'Pause (Space)', () => togglePause());
  transportEls.time = h('span', { class: 'ttime' });
  transportEls.left = h('span', { class: 'ttime' });
  transportEls.fill = h('i');
  transportEls.tracks = btn('CC', 'Subtitles', () => (S.playingVod ? toggleTracksMenu() : openSubtitleList()));
  transportEls.speed = btn('1x', 'Playback speed', () => odSetSpeed(1));
  transportEls.el = h('div', { class: 'transport', id: 'transport' },
    btn('⏪', 'Back 10 seconds (,)', () => seekBy(-10)),
    transportEls.play,
    btn('⏩', 'Forward 10 seconds (.)', () => seekBy(10)),
    btn('⏹', 'Stop watching (S)', () => stopPlaying()),
    transportEls.speed,
    transportEls.tracks,
    h('div', { class: 'ttrack' }, transportEls.fill),
    transportEls.time,
    transportEls.left);
  $('#player').append(transportEls.el);
  return transportEls.el;
}

/** The window a channel is playing through right now: a music slot follows the track being heard. */
function airWindow(ch, t) {
  const cur = ch ? currentOf(ch, t) : null;
  const trk = cur?.trk?.find((x) => x[0] <= t && x[1] > t);
  return trk ? [trk[0], trk[1]] : cur ? [cur.start, cur.end] : null;
}

/**
 * Where the track's fill sits, and what the two clocks read: the film's own seconds, or the programme the
 * channel is airing at the broadcast time actually on screen (a rewind moves the window with it).
 */
function transportPlace() {
  if (S.playingVod) { const at = vodPos(), dur = vodDur(); return { at, dur }; }
  const ch = playingChannel();
  if (!ch) return null;
  const raw = behindSec(), behind = raw > 20 ? raw : 0; // a few seconds of live latency is normal
  const t = Date.now() / 1000 - behind, win = airWindow(ch, t);
  return win ? { at: Math.max(0, t - win[0]), dur: Math.max(0, win[1] - win[0]) } : { at: 0, dur: 0 };
}

/**
 * Draw the transport, or take it away. In fullscreen it is up for whatever plays - a channel or a film,
 * because pause and stop are the same two keys either way; in a window it stays up for a film alone,
 * which is where it shipped (ODPL A4). Nothing here waits on the info box: each one owns its half of
 * the frame (PLYR C1).
 */
function paintTransport() {
  const el = transportBar(), film = !!S.playingVod, live = S.playing != null;
  el.classList.toggle('show', (film || live) && (!!document.fullscreenElement || film));
  const menu = trackMenu();
  const filmMenu = tracksOpen && film && !!S.playingVod?.tracks;
  const audio = tracksOpen && live && !film ? liveAudio() : null;
  const subs = subsOpen && live && !film ? liveSubs() : null;
  const liveMenu = !!audio && audio.rows.length > 1;
  if (!film && !live) { tracksOpen = false; subsOpen = false; }
  if (filmMenu) {
    trkMenuKey = '';
    menu.replaceChildren(od.tracksMenu(h, S.playingVod.tracks, S.playingVod.sel, odTracksFx()));
  } else if (subs) {
    const key = `subs|${subs.at}|${subs.rows.map(subtitleRowLabel).join('|')}`;
    if (key !== trkMenuKey) { trkMenuKey = key; menu.replaceChildren(subtitlePanel(subs)); }
  } else if (liveMenu) {
    const key = `${audio.at}|${audio.rows.map(audioLabel).join('|')}`; // a new run can carry another set of tracks
    if (key !== trkMenuKey) { trkMenuKey = key; menu.replaceChildren(audioMenu(audio)); }
  } else trkMenuKey = '';
  menu.classList.toggle('show', filmMenu || !!subs || liveMenu);
  // while a panel is over the picture its own rows must not be covered by the banner progress line
  $('#player').classList.toggle('menuopen', filmMenu || !!subs || liveMenu);
  if (!film && !live) return;
  transportEls.play.textContent = video.paused ? '▶' : '⏸';
  transportEls.play.title = video.paused ? 'Play (Space)' : 'Pause (Space)';
  if (film && S.playingVod) transportEls.speed.textContent = od.speedLabel(S.playingVod.speed || 1);
  const p = transportPlace() || { at: 0, dur: 0 };
  transportEls.fill.style.width = `${p.dur > 0 ? Math.min(100, Math.max(0, (p.at / p.dur) * 100)) : 0}%`;
  transportEls.time.textContent = `${od.clock(p.at)} / ${p.dur > 0 ? od.clock(p.dur) : '—'}`;
  transportEls.left.textContent = p.dur > 0 ? `${od.clock(Math.max(0, p.dur - p.at))} left` : '';
}
video.addEventListener('timeupdate', () => {
  // the guard comes back once the picture has played its way to within a segment of the edge - and only while
  // playing, because one trailing `timeupdate` after a pause would arm it over a picture about to sit behind
  // the edge for a minute
  if (viewerBehind && !video.paused && behindSec() <= SETTLE_SEC) { viewerBehind = false; guardDrift(); }
  paintTransport();
});
video.addEventListener('play', () => { paintTransport(); wake(); });
video.addEventListener('pause', () => { paintTransport(); wake(); }); // a paused picture keeps its chrome (PLYR C2)
function goLive() {
  if (S.hls) {
    viewerBehind = false; guardDrift(); // at the edge again, so the ceiling is armed again
    video.currentTime = S.hls.liveSyncPosition || video.currentTime;
  } else if (S.playing != null && video.seekable?.length) {
    viewerBehind = false; // native HLS (Safari): the edge is the buffered window's end
    video.currentTime = Math.max(0, video.seekable.end(video.seekable.length - 1) - 1);
  } else return;
  wantPlay();
  showOsd();
}
const autoFullscreen = () => stored('autofs', '1') !== '0';
const inFullscreen = () => !!(document.fullscreenElement || video.webkitDisplayingFullscreen);
const goFullscreen = () => {
  if (inFullscreen()) return;
  const el = $('#player');
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); // iPhone Safari has no element fullscreen
};
const exitFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
};
const toggleFullscreen = () => (inFullscreen() ? exitFullscreen() : goFullscreen());
/**
 * The pointer in fullscreen (PLYR C2): the chrome answers the mouse and then gets out of the way. Back to Guide
 * and Stop live in the info box, so one idle class takes the cursor, the box and the transport together. A paused
 * picture keeps them - a paused screen with no controls on it reads as a broken screen - and so does a channel
 * number being typed.
 */
const IDLE_MS = 3000;
let idleTimer;
function wake() {
  const el = $('#player');
  clearTimeout(idleTimer);
  el.classList.remove('fs-idle');
  if (!document.fullscreenElement) return;
  idleTimer = setTimeout(() => { if (!video.paused) el.classList.add('fs-idle'); }, IDLE_MS);
  // the pointer is company for the box too: up when it is down, and held while it keeps moving
  if ($('#osd').classList.contains('show')) armOsd(); else showOsd();
}
addEventListener('pointermove', wake, { passive: true });
$('#video').addEventListener('dblclick', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  paintTransport(); // out of fullscreen the transport stays up for a film alone (PLYR C1)
  if (typeof paintSkipDock === 'function') paintSkipDock(); // the full screen hands the pill back and takes the dock
  if (document.fullscreenElement) wake(); // in, the chrome is up and its clock is running
  else { clearTimeout(idleTimer); $('#player').classList.remove('fs-idle'); }
  // back on the guide: highlight what is currently playing
  if (!document.fullscreenElement && S.playing != null) {
    const ci = S.channels.findIndex((c) => c.id === S.playing);
    if (ci >= 0) selectNow(ci, true);
  }
});

// ------------------------------------------------------------------ keyboard
function stepProg(dir) {
  const ch = S.channels[S.selCh]; const list = progsFor(ch);
  if (isStationPage(S.filter)) {
    const cells = list.flatMap((p) => bandCells(p, bandFrom, bandFrom + BAND_BEFORE + BAND_AFTER, MUSIC_PX)).sort((a, b) => a.start - b.start);
    if (!cells.length) return;
    const i = cells.findIndex((c) => c.t === S.selT);
    const j = Math.max(0, Math.min(cells.length - 1, (i < 0 ? 0 : i) + dir));
    S.selT = cells[j].t;
    S.selProg = list.find((p) => p.id === cells[j].p) || S.selProg;
    paintSel();
    return;
  }
  const i = list.findIndex((p) => p.id === S.selProg?.id);
  const n = list[i + dir];
  if (n) { guidePinned = false; S.selProg = n; S.selT = null; paintSel(); } // the viewer steered: a redraw keeps their scroll
}
function stepChannel(dir) {
  const ci = Math.max(0, Math.min(S.channels.length - 1, S.selCh + dir));
  if (ci === S.selCh) return;
  const now = Date.now() / 1000, cur = S.selProg;
  const anchor = cur && cur.start <= now && cur.end > now ? now : (cur?.start ?? now) + 1;
  S.selCh = ci;
  const list = progsFor(S.channels[ci]);
  S.selProg = list.find((p) => p.start <= anchor && p.end > anchor) || list.find((p) => p.start > anchor) || list.at(-1) || null;
  S.selT = isStationPage(S.filter) ? stationNowT(S.channels[ci]) : null;
  paintSel();
}
function channelUpDown(dir) {
  let idx = S.channels.findIndex((c) => c.id === S.playing);
  if (idx < 0) idx = S.selCh - dir; // playing channel is filtered out of the list: start from the selection
  const ci = (idx + dir + S.channels.length) % S.channels.length;
  S.selCh = ci; selectNow(ci, true); tune(ci);
}

let digitTimer;
/** `-`/`+` move the player's own volume, and the banner says where it landed (Q2: per viewer). */
function setVolume(dir) {
  video.volume = Math.min(1, Math.max(0, Math.round((video.volume + dir * VOLUME_STEP) * 100) / 100));
  if (dir > 0) video.muted = false; // volume-up off a muted player is not silence with a louder number
  osdSay = `Volume ${Math.round(video.volume * 100)}%`;
  showOsd(1500);
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; // browser shortcuts (Ctrl+F find, Ctrl+L address bar, Ctrl+K, Alt+Left...) are not ours
  const modalOpen = !$('#modal').classList.contains('hidden');
  const setupOpen = modalOpen && !!$('#modal .dlg .body'); // the login gate is a dialog too, but has no walk
  if (!modalOpen && !S.channels.length && S.mode !== 'ondemand') return; // the library browses with no channels at all
  // #551: a focused checkbox, radio, number or select is not a text field. `classifyControl` names the
  // control, `typing` marks a real text field (its caret keeps Left/Right outside the walk), and `control`
  // tells the Setup walk which keys the focused control keeps, so Up/Down always reaches the next row.
  const control = classifyControl({ tag: e.target.tagName, type: e.target.type });
  const typing = control.kind === 'text';
  if (setupOpen && typing) paintFocusHint(); // a text field says it needs the machine's keyboard
  // Which keys mean what, and nothing fires inside an input or behind the setup dialog: `keymap.js`.
  const act = resolveKey(e.key, {
    fullscreen: !!document.fullscreenElement, // the guide is behind the picture, so the arrows are the player's
    typing,
    control,
    modal: modalOpen,
    focus: setupOpen, // the Setup dialog's rows walk from the arrows (#220)
    card: S.card,
    prompt: !!resumePrompt, // the resume prompt answers Enter/Escape (S5)
    nextup: nextUpOpen, // the next-episode countdown answers Enter/x/Escape (S5)
    ondemand: S.mode === 'ondemand', // the grid, its detail pages and the series page (OND O6)
    film: !!S.playingVod, // a file is playing: the arrows are its transport, not the library's (ODPL A4)
    menu: subsOpen, // the subtitle list is up: its four keys are its own and the guide behind it cannot move
  });
  if (!act) return;
  // A browser that refused sound left the picture muted and said so. The next key gives it back - except the
  // mute key, which is the viewer's own answer and toggles for itself.
  if (soundBlocked && act.action !== 'mute') soundBack();
  switch (act.action) {
    case 'focus-row': moveDialogFocus(act.step, false); break;
    case 'focus-item': moveDialogFocus(act.step, true); break;
    case 'activate': activateDialogFocus(); break;
    case 'close-dialog': closeModal(); break;
    case 'volume': setVolume(act.step); break;
    case 'move': odMove(act.step); break;                       // the library's cursor (OND O6)
    case 'move-row': odMove(act.step, true); break;
    case 'open': odEnter(); break;
    case 'back': if (S.mode === 'ondemand') odBack(); break;
    case 'screen': if (S.mode === 'ondemand') odScreenStep(act.step); break; // Home / Movies / TV Shows (ODHM)
    case 'channel': channelUpDown(act.step); break;
    case 'browse-channel': stepChannel(act.step); break;
    case 'browse-programme': stepProg(act.step); break;
    case 'seek': seekBy(act.step); break;
    case 'tune': {
      const ch = S.channels[S.selCh], p = S.selProg;
      if (tunable(ch, p)) { closeInfoCard(); tune(S.selCh); } // the card described the channel we are leaving, or the one we are watching
      else if (S.card) say(p ? 'That program has not started yet' : 'Nothing on that channel yet');
      break;
    }
    case 'open-card': openCard(); break;
    case 'close-card': closeInfoCard(); break;
    case 'pause': togglePause(); break;
    case 'live': goLive(); break;
    case 'filter': cycleFilter(act.step); break;
    case 'fullscreen': toggleFullscreen(); break;
    case 'guide': if (S.mode === 'ondemand') setMode('guide'); else exitFullscreen(); break;
    case 'stop': stopPlaying(); break;
    case 'subtitles': toggleSubtitles(); break;
    case 'subtitles-list': openSubtitleList(); break;
    case 'menu-step': {
      // clamp, never wrap: Off is the top of the list and the last track its bottom
      const count = subtitleMenu(liveSubs()?.rows ?? [], null).length;
      subsAt = Math.max(0, Math.min(count - 1, subsAt + act.step));
      trkMenuKey = ''; // the highlight moved, so the panel is redrawn
      paintTransport();
      break;
    }
    case 'menu-take': {
      const row = subtitleMenu(liveSubs()?.rows ?? [], null)[subsAt];
      if (row) pickSubtitle(row.index);
      break;
    }
    case 'menu-close': subsOpen = false; trkMenuKey = ''; paintTransport(); break;
    case 'audio': toggleAudioMenu(); break;
    case 'undo-audio': undoAudio(); break;
    case 'speed': odSetSpeed(act.step); break;
    case 'next-episode': if (nextUpOpen) startNextEpisode(); break;
    case 'cancel-next': cancelNextUp(); break;
    case 'resume': if (resumePrompt) chooseResume(true); break;
    case 'restart': if (resumePrompt) chooseResume(false); break;
    case 'mute': video.muted = !video.muted; soundBlocked = false; break; // the viewer's own answer ends the block
    case 'info': if (S.playing != null) toggleInfo(); break;
    case 'digit':
      S.digits = (S.digits + act.step).slice(-3);
      osdDigits = S.digits;
      showOsd(2500);
      clearTimeout(digitTimer);
      digitTimer = setTimeout(() => {
        const ci = S.channels.findIndex((c) => c.number === Number(S.digits));
        S.digits = ''; osdDigits = '';
        if (ci >= 0) { selectNow(ci, true); tune(ci); } else hideOsd();
      }, 1400);
      break;
  }
  e.preventDefault();
});

// A rail's page is measured from the window, so a resize re-measures instead of waiting for the next key
// press to notice the posters no longer fit (ODPL A1).
addEventListener('resize', () => { if (S.mode === 'ondemand' && S.ond.view === 'rails') renderGuide(); });

// The keyboard strip under the guide names the keys this page answers, and `public/index.html` is brand-owned
// (the transport is built here for the same reason), so the two keys this page adds are drawn beside it.
const keyStrip = $('footer.keys');
if (keyStrip) {
  const quit = $('#tvExit');
  for (const [key, word] of [['A', 'audio'], ['V', 'subtitles']]) keyStrip.insertBefore(h('span', {}, h('b', {}, key), ` ${word}`), quit);
}

// A sideways scroll of the guide is the viewer's: once the wheel, a drag or an arrow has moved it, a
// redraw keeps their scroll instead of pulling the now line back. The arrow keys are marked where they
// move the cursor (`stepProg`); these two are the pointer's.
{
  const g = $('#guide');
  g.addEventListener('wheel', (e) => { if (e.deltaX || e.shiftKey) guidePinned = false; }, { passive: true });
  g.addEventListener('pointerdown', (e) => { guideDrag = { x: e.clientX, at: Date.now() }; }, { passive: true });
  g.addEventListener('pointermove', (e) => { if (guideDrag && Math.abs(e.clientX - guideDrag.x) > 3) guidePinned = false; }, { passive: true });
  addEventListener('pointerup', () => { guideDrag = null; }, { passive: true });
}

// clock + periodic refresh
setInterval(() => {
  $('#clock').textContent = hm(Date.now() / 1000);
  $('#gdate').textContent = new Date().toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '') + '  ' + hm(Date.now() / 1000);
  const nl = $('#nowline');
  if (nl && S.epg) nl.style.left = `calc(var(--chw) + ${(Date.now() / 1000 - epgFrom) / 60 * PX}px)`;
  const bn = $('#bandnowline');
  if (bn && S.epg) bn.style.left = `calc(var(--chw) + ${(Date.now() / 1000 - bandFrom) / 60 * MUSIC_PX}px)`;
}, 1000);
setInterval(() => loadGuide(true).catch(() => {}), 5 * 60 * 1000);

// ------------------------------------------------------------------ setup dialog
$('#settingsBtn').addEventListener('click', openSetup);
let setupTab = 'libraries';
let chanDrawn = 100; // how many rows Setup > Channels draws: 100 at a time, Show more adds another
let pollTimer;

// One announcer sample at a time, and none left playing behind a closed dialog or a switched tab: a
// second click used to start a second <audio> over the first, so the louder voice still talking was
// read as "the volume slider does nothing".
let announcerSample = null;
function stopAnnouncerSample() {
  if (!announcerSample) return;
  try { announcerSample.pause(); } catch { /* already gone */ }
  URL.revokeObjectURL(announcerSample.src);
  announcerSample = null;
}

function closeModal() { clearInterval(pollTimer); stopAnnouncerSample(); $('#modal').classList.add('hidden'); loadGuide(true).catch(() => {}); }

async function openSetup() {
  $('#modal').classList.remove('hidden');
  focusCol = 0;
  renderSetup();
  $('#modal .dlg [data-focus-id="tab:' + setupTab + '"]')?.focus();
}
function renderSetup() {
  stopAnnouncerSample(); // a tab switch or a re-render ends the sample it was auditioning
  const m = $('#modal');
  const active = document.activeElement;
  const restore = active && active.closest && active.closest('#modal') ? (active.dataset.focusId || null) : null;
  // Seven screens, each one subject, in the order a person uses them: a channel, the sources behind it,
  // how it looks and sounds, how it is built, its adverts, who can reach it, and what the machine is doing.
  const tabs = [['channels', 'Channels'], ['libraries', 'Libraries'], ['presentation', 'Presentation'], ['playback', 'Playback'], ['ads', 'Ads'], ['access', 'Access'], ['diagnostics', 'Diagnostics']];
  const body = h('div', { class: 'body' });
  m.replaceChildren(h('div', { class: 'dlg' },
    h('header', {}, h('img', { src: '/img/logo.png', alt: 'Videodyne', style: 'height:30px;margin-right:10px' }), h('b', { style: 'margin-right:12px' }, 'Setup'),
      // the seven tabs live in their own strip: it wraps inside the header instead of pushing Close past the panel's edge
      h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: `tab ${k === setupTab ? 'on' : ''}`, 'data-focus-id': `tab:${k}`, onclick: () => { setupTab = k; renderSetup(); } }, l))),
      h('button', { class: 'x', 'data-focus-id': 'close', onclick: closeModal }, 'Close ✕')),
    h('div', { class: 'focushint note hidden' }, "This field needs the machine's own keyboard - a remote cannot type in it."),
    body));
  clearInterval(pollTimer);
  ({ channels: tabChannels, libraries: tabLibraries, presentation: tabPresentation, playback: tabPlayback, ads: tabAds, access: tabAccess, diagnostics: tabDiagnostics })[setupTab](body);
  // A re-render replaces the tab that had focus, so the one that was focused (or the current tab) gets it back.
  const target = restore ? m.querySelector(`[data-focus-id="${restore}"]`) : null;
  if (target) target.focus();
  else if (active && active.closest && active.closest('#modal')) m.querySelector(`[data-focus-id="tab:${setupTab}"]`)?.focus();
  paintFocusHint();
}

// The Setup dialog under a remote (#220): rows walk up/down, the controls inside one row walk left/right,
// Return presses what is focused, and Escape closes the dialog. `h()` declares the row containers, a table
// row is one, and a details summary is one of its own; the rest falls back to its parent. Text fields keep
// the machine's keyboard and say so in the dialog instead of swallowing the press.
let focusCol = 0;
function focusableInDialog() {
  const dlg = $('#modal .dlg');
  if (!dlg) return [];
  return [...dlg.querySelectorAll('button, input, select, textarea, summary, a[href]')].filter((el) => {
    if (el.disabled) return false;
    if (el.tagName === 'INPUT' && el.type === 'hidden') return false;
    if (el.closest('.hidden, [hidden]')) return false;
    const closed = el.closest('details:not([open])');
    if (closed && el.tagName !== 'SUMMARY') return false;
    return el.getClientRects().length > 0;
  });
}
function focusRows() {
  const rows = new Map();
  for (const el of focusableInDialog()) {
    const row = el.tagName === 'SUMMARY' ? el
      : el.closest('[data-focus-row], tr, .row2, .tabs, .themes, .sectindex') || el.parentElement;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(el);
  }
  return [...rows.values()];
}
function moveDialogFocus(step, horizontal) {
  const rows = focusRows();
  if (!rows.length) return;
  const active = document.activeElement;
  const ri = rows.findIndex((row) => row.includes(active));
  if (horizontal) {
    const row = rows[ri < 0 ? 0 : ri];
    const ci = row.indexOf(active);
    const next = ci < 0 ? 0 : (ci + step + row.length) % row.length;
    focusCol = next;
    row[next].focus();
    return;
  }
  const target = ri < 0 ? (step < 0 ? rows.length - 1 : 0) : Math.max(0, Math.min(rows.length - 1, ri + step));
  const row = rows[target];
  const ci = Math.min(focusCol, row.length - 1);
  focusCol = ci;
  row[ci].focus();
}
function activateDialogFocus() {
  const active = document.activeElement;
  if (active && active.closest && active.closest('#modal .dlg') && typeof active.click === 'function') active.click();
}
function isTextField(el) {
  if (!el || !el.tagName) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'range', 'file', 'button', 'submit', 'reset', 'hidden'].includes((el.type || 'text').toLowerCase());
}
function paintFocusHint() {
  const hint = document.querySelector('#modal .focushint');
  if (hint) hint.classList.toggle('hidden', !isTextField(document.activeElement));
}
$('#modal').addEventListener('focusin', paintFocusHint);

const LIB_TYPES = {
  tv: 'TV Shows', movies: 'Movies', music: 'Music videos', radio: 'Radio (music files)', talk_interviews: 'Radio: interviews', talk_podcasts: 'Radio: podcasts', talk_audiobooks: 'Radio: audiobooks', iptv: 'Live TV / IPTV',
  ads_tv: 'Ads – TV channels only', ads_movies: 'Ads / trailers – Movie channels only', ads: 'Ads – any channel', ads_idents: 'Station idents / bumpers', clips: 'Clips / interviews (shuffled video)', starter: 'Signature pack (archive.org)', youtube: 'YouTube channel (opt-in)',
};
const isAdsLib = (l) => l.type.startsWith('ads');
const isMediaLib = (l) => !isAdsLib(l) && l.type !== 'iptv';
// The two offer tables (Signature packs, music-video channels) own these types, each row carrying its
// own Add, on/off and Remove, and both of them are drawn on the Channels tab. The library table has to
// keep out of them: a pack or a curator that reached both lists was one channel with two rows and two
// switches to enable it.
const isOfferLib = (l) => l.type === 'starter' || l.type === 'youtube_music';

/** scan status + progress bar; `onIdle` runs when no scan is running */
function scanStatus(box, onIdle) {
  const tick = async () => {
    const s = await api('/api/scan').catch(() => null);
    if (!s) return;
    // A scan is the only thing that can give a row a poster it did not have, so the arts that answered 404 are
    // forgotten when one finishes (`noArt`, above), and the banner asks once more.
    if (s.finished && s.finished !== artScanAt) { artScanAt = s.finished; noArt.clear(); }
    // A failed scan names the library and says why. "Could not scan: Hallyu" alone leaves a music channel as a
    // channel that is simply absent, when the difference between an unmounted share, a missing yt-dlp and a
    // curator page that answered with nothing is the difference between three fixes.
    const failed = (s.failed || []).filter((f) => f && f.library);
    box.replaceChildren(s.running
      ? h('div', {}, h('b', {}, `Scanning: ${s.phase}`), s.library ? ` — ${s.library}` : '', h('div', { class: 'bar' }, h('i')),
        h('span', { class: 'note' }, `${s.dirs} folders · ${s.files} files · ${s.changed} new/changed${s.probe ? ` · probing ${s.probe}` : ''}`))
      : s.error ? h('div', { class: 'err' },
        `Last scan failed: ${s.error.split('\n')[0]}`,
        failed.length ? h('ul', { class: 'note', style: 'margin:.25em 0 0 1.1em;padding:0' },
          failed.map((f) => h('li', {}, h('b', {}, f.library), f.reason ? ` — ${f.reason}` : ''))) : null)
        : s.finished ? h('div', { class: 'ok' }, `Last scan: ${s.files} files in ${((s.finished - s.started) / 1000).toFixed(1)}s`) : '');
    if (!s.running) { clearInterval(pollTimer); onIdle(); }
  };
  clearInterval(pollTimer);
  pollTimer = setInterval(tick, 1000); tick();
}

/** Channel group and mode for a library: libraries that share a group name become one channel; mode says whether the library also gets its normal genre / studio / decade channels. */
function groupControls(l, reload) {
  if (!['tv', 'movies', 'music', 'clips'].includes(l.type)) return null;
  const set = (b) => api(`/api/libraries/${l.id}`, { method: 'PATCH', body: b }).then(reload).catch((e) => alert(e.message));
  const modes = l.type === 'clips' ? [['single', 'one channel']] : [['inferred', 'genre / studio channels'], ['single', 'one channel'], ['both', 'both']];
  return h('div', { class: 'note', title: 'Libraries that share a group name are merged into one channel. "One channel" skips the genre, studio and decade channels for this library; "both" keeps them as well.' },
    'Channel group: ', h('input', { type: 'text', value: l.channel_group || '', placeholder: l.type === 'clips' ? l.name : 'none', style: 'width:130px', onchange: (e) => set({ group: e.target.value }) }), ' ',
    h('select', { onchange: (e) => set({ groupMode: e.target.value }) }, modes.map(([v, t]) => h('option', { value: v, selected: v === (l.type === 'clips' ? 'single' : l.group_mode || 'inferred') }, t))));
}

function libTable(libs, reload, poll) {
  if (!libs.length) return h('p', { class: 'note' }, 'No folder, link or server library yet.');
  return h('table', {},
    h('tr', {}, ['Name', 'Path', 'Type', 'Items', 'On', ''].map((t) => h('th', {}, t))),
    libs.map((l) => h('tr', {}, h('td', {}, l.name, groupControls(l, reload), l.perTitle !== undefined ? h('div', { class: 'note' }, h('label', { title: 'Each show or book gets its own channel, always playing in order and looping. Off: one station for the whole library.' }, h('input', { type: 'checkbox', checked: !!l.perTitle, onchange: async (e) => { await api(`/api/libraries/${l.id}`, { method: 'PATCH', body: { perTitle: e.target.checked } }).catch((er) => alert(er.message)); reload(); } }), ' one channel per show / book')) : null), h('td', { style: 'word-break:break-all' }, l.path.startsWith('ms://') ? 'Media server library' : l.path.startsWith('starter://') ? 'archive.org starter pack' : l.path), h('td', {}, LIB_TYPES[l.type] || l.type),
      h('td', {}, String(isAdsLib(l) ? l.ads : l.type === 'iptv' ? '' : l.items)),
      h('td', {}, h('input', { type: 'checkbox', checked: l.enabled !== 0, title: 'Off stops this source airing while keeping everything: its channels, their names and their numbers come back when you switch it on. Nothing is scanned, downloaded or deleted either way.', onchange: async (e) => { await api(`/api/libraries/${l.id}`, { method: 'PATCH', body: { enabled: e.target.checked } }).catch((er) => alert(er.message)); reload(); poll(); } })),
      h('td', {}, h('button', { class: 'sm', onclick: async () => { await api('/api/scan', { method: 'POST', body: { libraryId: l.id } }); poll(); } }, 'Scan'), ' ',
        h('button', { class: 'sm danger', onclick: async () => { if (confirm(`Remove "${l.name}" from Videodyne? (files are not touched)`)) { await api(`/api/libraries/${l.id}`, { method: 'DELETE' }); reload(); } } }, 'Remove')))));
}

/** One row per Plex source: whether it answers and over which link, whether the token is still good, when its
 * sections were last read and what they hold, and the one button that asks Plex to rescan and queues Videodyne's
 * own scan behind it (`src/plexauth.js`). It reads `/api/status`, so the probe is the one Diagnostics takes
 * anyway, and a server that is off is a sentence in the row rather than an error page. */
function plexHealthRows(box, poll) {
  api('/api/status').then((st) => {
    const rows = st.plex || [];
    if (!rows.length) { box.replaceChildren(); return; }
    const when = (t) => {
      if (!t) return 'never';
      const mins = Math.round((Date.now() - t) / 60000);
      return mins < 1 ? 'just now' : mins < 120 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
    };
    const rescan = async (p, b) => {
      b.disabled = true;
      try {
        const r = await api(`/api/sources/${p.id}/refresh`, { method: 'POST', body: {} });
        b.textContent = r.scanning ? `Asked. ${r.scanning} scanning` : 'Asked';
        poll();
      } catch (e) { b.disabled = false; b.textContent = e.message; }
    };
    box.replaceChildren(h('h3', {}, 'Your Plex sources'), h('table', {},
      h('tr', {}, ['Source', 'Server', 'Token', 'Last scan', 'Items', 'Sections', ''].map((t) => h('th', {}, t))),
      rows.map((p) => h('tr', {},
        h('td', {}, p.name || `Plex ${p.id}`),
        h('td', {}, p.reachable
          ? h('span', { class: 'ok' }, `answering over ${p.link || 'direct'}`)
          : h('span', { class: 'err' }, `not answering: ${p.error || 'no answer'}`)),
        h('td', {}, p.token ? h('span', { class: 'ok' }, 'ok') : h('span', { class: 'err' }, 'rejected, sign in again')),
        h('td', {}, when(p.lastScan)),
        h('td', {}, String(p.items)),
        h('td', {}, String(p.sections)),
        h('td', {}, h('button', { class: 'sm', title: 'Ask Plex to rescan the sections added here, and read them again', onclick: (e) => rescan(p, e.target) }, 'Rescan'))))));
  }).catch(() => box.replaceChildren());
}

/** Read libraries from a media server instead of from folders: Jellyfin / Emby (TV, films, music videos), Plex (TV, films) or Navidrome (music, for the radio stations). */
function addMediaServerForm(onAdded) {
  const kind = h('select', {}, [['jellyfin', 'Jellyfin / Emby (TV, films, music videos)'], ['plex', 'Plex (TV, films)'], ['navidrome', 'Navidrome (music for radio)']].map(([v, l]) => h('option', { value: v }, l)));
  const url = h('input', { type: 'text', placeholder: 'Server address, e.g. 192.168.1.111:8096', style: 'flex:1;min-width:200px' });
  const key = h('input', { type: 'password', placeholder: 'API key, or a Plex token (X-Plex-Token)', style: 'flex:1;min-width:200px', autocomplete: 'off' });
  const user = h('input', { type: 'text', placeholder: 'Navidrome username', style: 'width:170px', autocomplete: 'off' });
  const pass = h('input', { type: 'password', placeholder: 'Password', style: 'width:150px', autocomplete: 'off' });
  const out = h('div', {});
  const showConnected = (d) => {
    const label = (v) => (v.type === 'tv' ? 'TV shows' : v.type === 'radio' ? 'Music, as radio stations' : v.type === 'music' ? 'Music videos' : 'Movies');
    out.replaceChildren(h('div', { class: 'note' }, `Connected to ${d.name} (${d.product} ${d.version}). Add the libraries you want:`),
      d.views.length ? d.views.map((v) => h('div', { class: 'row2' }, h('span', { style: 'width:300px' }, `${v.name} (${label(v)})`),
        h('button', { onclick: async (e) => {
          try { await api('/api/libraries', { method: 'POST', body: { sourceId: d.id, viewId: v.id, type: v.type, name: `${d.name}: ${v.name}` } }); e.target.disabled = true; e.target.textContent = 'Added'; onAdded(); }
          catch (err) { e.target.textContent = err.message; }
        } }, 'Add'))) : h('div', { class: 'note' }, 'That server has no libraries Videodyne can use.'));
  };
  const signIn = h('button', { onclick: async () => {
    out.replaceChildren(h('div', { class: 'note' }, 'Asking plex.tv for a sign-in code...'));
    try {
      const pin = await api('/api/sources/plex/pin', { method: 'POST', body: {} });
      try { window.open(pin.authUrl, '_blank', 'noopener'); } catch { /* a blocked pop-up leaves the link below */ }
      out.replaceChildren(h('div', { class: 'note' }, 'Sign in to Plex and enter the code ', h('b', {}, pin.code), ' at ',
        h('a', { href: pin.authUrl, target: '_blank', rel: 'noopener' }, 'app.plex.tv/auth'), '. Waiting for the sign-in...'));
      const started = Date.now();
      const timer = setInterval(async () => {
        try {
          if (Date.now() - started > 30 * 60 * 1000) {
            clearInterval(timer);
            out.replaceChildren(h('div', { class: 'err' }, 'The Plex sign-in timed out after 30 minutes. Ask for a new code, or paste a token instead.'));
            return;
          }
          const st = await api(`/api/sources/plex/pin/${encodeURIComponent(pin.id)}`);
          if (!st.authorized) return;
          clearInterval(timer);
          const d = await api('/api/sources/plex/claim', { method: 'POST', body: { id: pin.id } });
          showConnected(d);
        } catch (e) { clearInterval(timer); out.replaceChildren(h('div', { class: 'err' }, e.message)); }
      }, 2000);
    } catch (e) {
      // plex.tv unreachable: the token box beside Connect remains the way to add the server
      out.replaceChildren(h('div', { class: 'err' }, `${e.message} - paste a Plex token (X-Plex-Token from any media URL) in the box beside Connect instead.`));
    }
  } }, 'Sign in to Plex');
  const show = () => {
    const nav = kind.value === 'navidrome';
    key.style.display = nav ? 'none' : ''; user.style.display = pass.style.display = nav ? '' : 'none';
    signIn.style.display = kind.value === 'plex' ? '' : 'none';
    url.placeholder = nav ? 'Server address, e.g. 192.168.1.110:4534' : kind.value === 'plex' ? 'Server address, e.g. 192.168.1.111:32400' : 'Server address, e.g. 192.168.1.111:8096';
  };
  kind.onchange = show; show();
  const connect = h('button', { onclick: async () => {
    out.replaceChildren(h('div', { class: 'note' }, 'Connecting...'));
    try {
      const nav = kind.value === 'navidrome';
      const d = await api('/api/sources', { method: 'POST', body: nav ? { kind: 'navidrome', url: url.value, username: user.value, password: pass.value } : { kind: kind.value, url: url.value, token: key.value } });
      key.value = ''; pass.value = ''; // the password is only used to log in once; Videodyne keeps a token, not the password
      showConnected(d);
    } catch (e) { out.replaceChildren(h('div', { class: 'err' }, e.message)); }
  } }, 'Connect');
  return h('div', {}, h('div', { class: 'row2' }, kind, url, key, user, pass, connect, signIn), out);
}

/** The starter catalog (`src/starters/index.js`): one row per pack, added or not. A first boot seeds the core packs (`src/starter.js`); an optional pack or a removed pack can be added back here. */
function starterPacks(box, reload, poll) {
  const medium = { tv: 'TV series', movies: 'films', clips: 'clips', talk_interviews: 'old-time radio', live: 'live stream' };
  // Renaming writes `name_override` on the channel, never the pack's group: the group is what the
  // channel's key is built from, so renaming it would hand the channel a new number and a bare logo
  // (`src/channels.js:614-615`). An empty box is the pack's own name again.
  const rename = (p, value) => api(`/api/channels/${p.channelId}`, { method: 'PATCH', body: { name: value.trim() || null } })
    .then(reload).catch((e) => alert(e.message));
  const drop = (p) => {
    if (!confirm(`Remove "${p.channelName || p.name}" from Videodyne? Its channel, its number and its logo go with it; adding the pack again builds a fresh one.`)) return;
    api(`/api/starters/${p.id}`, { method: 'DELETE' }).then(() => { reload(); poll(); }).catch((e) => alert(e.message));
  };
  api('/api/starters').then(({ packs }) => box.replaceChildren(
    h('p', { class: 'note' }, 'Public-domain and openly licensed programs, one channel per pack, streamed from archive.org: no library of yours, no disk space. A first boot adds the core packs; optional archive packs and live streams are offered here and added only when you ask. A pack you remove stays removed until you add it again. The live packs - NASA TV, FilmRise, The Bill and the music channels the labels run themselves - are streams rather than catalogs of files: they are offered here, never added for you, and they play through yt-dlp like any YouTube live link.'),
    h('table', {}, h('tr', {}, ['Channel', 'Programs', 'Your name', ''].map((t) => h('th', {}, t))),
      packs.map((p) => {
        const toggle = h('label', { class: 'note', title: 'Off keeps the pack and its channel and stops it airing: switch it back on here.' },
          h('input', { type: 'checkbox', checked: p.enabled, onchange: async (e) => { await api(`/api/libraries/${p.libraryId}`, { method: 'PATCH', body: { enabled: e.target.checked } }).catch((err) => alert(err.message)); reload(); poll(); } }), ' on');
        const addIt = h('button', { class: 'sm', onclick: async (e) => {
          e.target.disabled = true; e.target.textContent = 'Adding...';
          try { await api('/api/starters', { method: 'POST', body: { id: p.id } }); reload(); poll(); }
          catch (err) { e.target.textContent = err.message; e.target.disabled = false; }
        } }, 'Add');
        const nameIt = h('input', { type: 'text', value: p.channelName || '', placeholder: p.name, style: 'width:120px', title: 'Rename this channel in the guide. Clear the box to bring the pack\'s own name back: its number, its logo and everything it has aired stay either way.', onchange: (e) => rename(p, e.target.value) });
        const dropIt = h('button', { class: 'sm danger', onclick: () => drop(p) }, 'Remove');
        return h('tr', {},
          h('td', {}, p.channelName || p.name, h('div', { class: 'note' }, (p.channelName && p.channelName !== p.name ? `pack: ${p.name} · ` : '') + (p.optIn && !p.live ? 'optional · ' : '') + (p.live ? `${medium[p.type] || p.type} · no schedule, you join it` : `${medium[p.type] || p.type} · about ${Math.max(1, Math.round(p.minutes / 60))} h`))),
          h('td', {}, p.live ? 'live' : String(p.items)),
          h('td', {}, p.added && p.channelId ? nameIt : h('span', { class: 'note' }, p.added ? 'channel not built yet' : '')),
          h('td', {}, p.added ? h('span', {}, toggle, ' ', dropIt) : addIt));
      }))))
    .catch(() => box.replaceChildren());
}

/**
 * The music channels on offer (`src/music.js`): one curator per genre, added on request, plus a channel
 * or playlist the owner pastes and files under a genre the roster already names. Not a pack and not a
 * download - an address is read at scan time and its videos play from YouTube as they air, so the genre
 * channel in the guide fills up by itself, with an artist from each title.
 *
 * A pasted library is listed here and nowhere else: `isOfferLib` keeps `youtube_music` out of the
 * generic library table, so without this list the owner could add one and never see it again.
 */
function musicChannels(box, reload, poll) {
  const off = (id, enabled) => h('label', { class: 'note', title: 'Off keeps the channel and its videos and stops it airing.' },
    h('input', { type: 'checkbox', checked: enabled, onchange: async (e) => {
      await api(`/api/libraries/${id}`, { method: 'PATCH', body: { enabled: e.target.checked } }).catch((err) => alert(err.message));
      reload(); poll();
    } }), ' on');
  const drop = (id, label) => {
    if (!confirm(`Remove "${label}" from Videodyne? Adding it back reads its channel again.`)) return;
    api(`/api/libraries/${id}`, { method: 'DELETE' }).then(() => { reload(); poll(); }).catch((e) => alert(e.message));
  };
  return api('/api/music').then(({ channels, mine, genres }) => {
    const url = h('input', { type: 'text', placeholder: 'https://www.youtube.com/playlist?list=…', style: 'flex:1;min-width:280px' });
    const genre = h('select', {}, (genres || []).map((g) => h('option', { value: g.tag }, g.brand)));
    const named = h('input', { type: 'text', placeholder: 'Name (optional)', style: 'width:160px' });
    const msg = h('span', { class: 'note' });
    const add = async (btn) => {
      btn.disabled = true;
      try {
        await api('/api/music/channels', { method: 'POST', body: { url: url.value.trim(), genre: genre.value, name: named.value.trim() || undefined } });
        url.value = ''; named.value = '';
        msg.className = 'note'; msg.textContent = 'Added — reading the listing…';
        reload(); poll();
      } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
      btn.disabled = false;
    };
    box.replaceChildren(
      h('p', { class: 'note' }, 'One curator per genre, and a playlist where the rotation only exists as one: a label, a studio or a named curator that publishes its own music videos. Adding one reads its channel with yt-dlp and plays the videos straight from YouTube as they air, so nothing is downloaded and no disk is used - the genre channel fills up on its own and is listed under the Music Videos chip in the guide, with an artist from each title. A row marked as a channel of its own is added as one, under its own name, and the three that carry that mark arrive already added - Remove takes one away for good. Your own music videos are the other road: add the folder as Music videos on the Libraries tab, and its videos land on the same genre channels. Off until you add one, and the rights in what it airs stay the curator\'s: a video being on YouTube is not a license to keep a copy of it. A playlist is a rotation in the shape it usually travels in: paste one below, pick its genre, and its videos air with the same lower-third and pop-up facts - the titles need to read as Artist - Title for either to show anything.'),
      channels.length ? h('table', {}, h('tr', {}, ['Channel', 'Genre', 'Curator', ''].map((t) => h('th', {}, t))),
        channels.map((c) => h('tr', {},
          h('td', {}, c.name, h('div', { class: 'note' }, (c.channel ? 'A channel of its own. ' : '') + c.note)),
          h('td', {}, c.genres.join(', ')),
          h('td', {}, c.curator, h('div', { class: 'note' }, `checked ${c.verified}`)),
          h('td', {}, c.added
            ? h('span', {}, off(c.added, c.enabled), ' ', h('button', { class: 'sm danger', onclick: () => drop(c.added, c.name) }, 'Remove'))
            : h('button', { class: 'sm', onclick: async (e) => {
              e.target.disabled = true; e.target.textContent = 'Adding...';
              try { await api('/api/music/channels', { method: 'POST', body: { id: c.id } }); reload(); poll(); }
              catch (err) { e.target.textContent = err.message; e.target.disabled = false; }
            } }, 'Add')))))
        : h('p', { class: 'note' }, 'Every channel on offer is already in your guide.'),
      h('h3', {}, 'A channel or playlist of your own'),
      h('div', { class: 'row2' }, url, genre, named, h('button', { class: 'sm', onclick: (e) => add(e.currentTarget) }, 'Add')),
      msg,
      mine && mine.length
        ? h('table', {}, h('tr', {}, ['Channel', 'Genre', ''].map((t) => h('th', {}, t))),
          mine.map((m) => h('tr', {},
            h('td', {}, m.name, h('div', { class: 'note' }, m.path)),
            h('td', {}, m.genres.join(', ') || 'no genre'),
            h('td', {}, off(m.added, m.enabled), ' ', h('button', { class: 'sm danger', onclick: () => drop(m.added, m.name) }, 'Remove')))))
        : h('p', { class: 'note' }, 'Nothing pasted yet. A playlist of music videos is read exactly like a curator\'s channel.'));
  }).catch(() => box.replaceChildren());
}

/**
 * One screen for sources: a folder, a YouTube channel, a media server, the source behind a live link and a place,
 * with the scan that reads them. What a source produces is a channel, and every channel is added on Channels, so
 * this tab carries no Add that makes one and no offer table.
 */
async function tabLibraries(body) {
  const status = h('div', {});
  const list = h('div', {});
  const plexBox = h('div', {});
  const liveBox = h('div', {});
  const scanBox = h('div', {});
  body.append(status, h('h3', {}, 'Your libraries'), list, plexBox, scanBox, h('h3', {}, 'Add a library'), addLibraryForm(() => { reload(); poll(); }, ['tv', 'movies', 'music', 'clips', 'radio', 'talk_interviews', 'talk_podcasts', 'talk_audiobooks']),
    h('h3', {}, 'Or add a YouTube channel'),
    h('p', { class: 'note' }, 'A channel URL, not a folder: its uploads become one channel and play from YouTube, resolved with yt-dlp as they air, so nothing is downloaded. Tick full-length to keep only videos 40 minutes or longer, which turns a highlights feed into a replay channel stored as films. Off until you add one, and the public-domain and Creative Commons uploaders in the Signature guide are the ones its docs recommend.'),
    addYoutubeForm(() => { reload(); poll(); }),
    h('h3', {}, 'Or read libraries from a media server'),
    h('p', { class: 'note' }, 'Jellyfin / Emby for TV, films and music videos, Navidrome for music. Videodyne reads titles, genres and pictures through the server API and plays the originals from it, so channels are built just like from folders. The key (or, for Navidrome, a login token; the password is not kept) stays on the Videodyne server. See the README for when folders are the better choice.'),
    addMediaServerForm(() => { reload(); poll(); }),
    h('p', { class: 'note' }, 'Music videos: video files with an Artist - Title name (or a <musicvideo> NFO). Radio: audio files; tags are read from the files. Both build themed channels automatically. Live TV and news streams are added on the Channels tab, as a playlist link or one of the suggested lists there; the source then lands below, under Your live sources, with its streams and its own switches.'),
    liveBox);
  const poll = () => scanStatus(status, reload);
  // How the folders are read, under the table they are read into: the button that starts a scan is on that
  // table, so the interval and the switch that decide whether one ever runs unprompted belong beside it.
  Promise.all([api('/api/settings'), api('/api/scan')])
    .then(([s, sc]) => {
      const mins = Math.round((Date.now() - sc.finished) / 60000);
      const lastScan = sc.finished ? `Last scan ${mins < 1 ? 'just now' : mins < 120 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`}` : 'Not scanned yet';
      const next = sc.nextAuto ? ` · next automatic scan ${sc.nextAuto <= Date.now() ? 'any moment' : 'in ' + Math.max(1, Math.round((sc.nextAuto - Date.now()) / 60000)) + ' min'}` : '';
      scanBox.replaceChildren(
        h('h3', {}, 'Scanning'),
        boolField(s, 'autoScan', 'Rescan libraries automatically', 'Picks up new, changed and removed media. Scans are incremental, so they are quick.'),
        numField(s, 'scanIntervalMinutes', 'Rescan every (minutes)', 'Network shares give no change notifications, so Videodyne checks on this interval.', { min: 5 }),
        boolField(s, 'scanOnStartup', 'Scan when Videodyne starts', ''),
        h('p', { class: 'note' }, lastScan + next + (sc.running ? ' · scanning…' : '')));
    })
    .catch(() => {});
  async function reload() {
    // A pack has its own table on the Channels tab and a music-video curator its own beside it, each
    // with its own Add / on-off / Remove, so they are filtered out here: one channel, one row
    // (`isOfferLib`).
    const libs = (await api('/api/libraries')).filter((l) => isMediaLib(l) && !isOfferLib(l));
    list.replaceChildren(libTable(libs, reload, poll),
      h('div', { class: 'row2' }, h('button', { onclick: async () => { await api('/api/scan', { method: 'POST', body: {} }); poll(); } }, 'Scan all libraries')));
    plexHealthRows(plexBox, poll);
    // A live source's streams are tested over the seconds after it is added, so the table redraws itself once more
    // while any of them is still out. `pollTimer` is the scan's own tick, and its first pass clears it, so this asks
    // for one more render instead of holding an interval - the shape the Presentation tab uses for a voice download.
    if (await liveSources(liveBox, reload, poll)) setTimeout(() => { if (setupTab === 'libraries') renderSetup(); }, 6000);
  }
  reload(); poll();
}

function addLibraryForm(onAdded, types) {
  const state = { path: '', type: types[0] };
  const pathBox = h('input', { type: 'text', placeholder: '/mnt/Main20TB/Media/...', style: 'flex:1;min-width:260px', oninput: (e) => (state.path = e.target.value) });
  const typeSel = h('select', { onchange: (e) => (state.type = e.target.value) }, types.map((t) => h('option', { value: t }, LIB_TYPES[t])));
  const browser = h('div', { class: 'browser hidden' });
  const msg = h('div', {});
  async function browse(p) {
    const r = await api('/api/browse?path=' + encodeURIComponent(p || '')).catch((e) => ({ error: e.message }));
    if (r.error) { browser.replaceChildren(h('div', { class: 'err' }, r.error)); return; }
    browser.classList.remove('hidden');
    pathBox.value = state.path = r.path;
    browser.replaceChildren(
      r.path ? h('div', { onclick: () => browse(r.parent) }, '⬑ ..') : null,
      r.dirs.map((d) => h('div', { onclick: () => browse(d.path) }, '📁 ' + d.name)),
      !r.dirs.length ? h('div', { class: 'note' }, 'No sub-folders') : null);
  }
  return h('div', {},
    h('div', { class: 'row2' }, pathBox, h('button', { onclick: () => browse(pathBox.value) }, 'Browse…')),
    browser,
    h('div', { class: 'row2' }, h('span', {}, 'This folder contains:'), typeSel,
      h('button', { onclick: async () => {
        try { await api('/api/libraries', { method: 'POST', body: { path: state.path, type: state.type } }); pathBox.value = ''; msg.replaceChildren(h('span', { class: 'ok' }, 'Added — scanning…')); onAdded(); }
        catch (e) { msg.replaceChildren(h('span', { class: 'err' }, e.message)); }
      } }, 'Add')),
    msg);
}

/**
 * A channel URL is the whole library (`type: 'youtube'`, docs/STARTER.md): there is no folder to browse
 * and the route refuses a path, so the only thing this form can get wrong is the URL - which the server
 * answers with a message that says what it wants.
 */
function addYoutubeForm(onAdded) {
  const url = h('input', { type: 'text', placeholder: 'https://www.youtube.com/@name', style: 'flex:1;min-width:300px' });
  const name = h('input', { type: 'text', placeholder: 'Channel name (optional)', style: 'width:200px' });
  const full = h('input', { type: 'checkbox' });
  const msg = h('span', { class: 'note' });
  const add = async () => {
    try {
      await api('/api/libraries', { method: 'POST', body: { path: url.value.trim(), name: name.value.trim() || undefined, type: full.checked ? 'youtube_games' : 'youtube' } });
      url.value = ''; name.value = '';
      msg.className = 'note'; msg.textContent = full.checked ? 'Added — reading full-length videos…' : 'Added — reading the channel…';
      onAdded();
    } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
  };
  return h('div', {},
    h('div', { class: 'row2' }, url, name, h('label', { class: 'note', title: 'A 40-minute minimum leaves highlights and shorts out, so a channel of full games becomes a replay channel.' }, full, ' Full-length videos only (40 min or more)'), h('button', { onclick: add }, 'Add')),
    msg);
}

/**
 * Local channels for a place: a country, a broadcast area (a state or province) or a city, as iptv-org
 * publishes them (`src/places.js` answers the catalogue, `POST /api/live/antenna` installs one). Three
 * lists, each with an "all of" entry, so a whole country is one press rather than a hundred: the areas of
 * a country with none are hidden, and so are the cities of an area with none.
 */
function antennaPicker(places, onInstalled, msg) {
  const nameOf = (code) => places.find((p) => p.code === code)?.name || code;
  const at = (level, parent) => places.filter((p) => p.level === level && p.parent === parent);
  const countries = places.filter((p) => p.level === 'country');
  const country = h('select', { onchange: () => fill() }, countries.map((p) => h('option', { value: p.code }, `${p.flag ? `${p.flag} ` : ''}${p.name}`)));
  const area = h('select', { onchange: () => fill() });
  const city = h('select', { onchange: () => tell() });
  const areaRow = h('label', {}, 'Area ', area);
  const cityRow = h('label', {}, 'City ', city);
  const where = h('span', { class: 'note' });
  let areas = [];
  let cities = [];
  const chosen = () => cities.find((p) => p.code === city.value) || areas.find((p) => p.code === area.value) || countries.find((p) => p.code === country.value) || null;
  function tell() {
    const p = chosen();
    where.textContent = p ? `${p.name} — ${p.level === 'country' ? 'the whole country' : p.level === 'subdivision' ? 'a state or province' : 'a city'}` : '';
  }
  function fill() {
    areas = at('subdivision', country.value);
    const keepArea = areas.some((p) => p.code === area.value) ? area.value : '';
    area.replaceChildren(h('option', { value: '' }, `All of ${nameOf(country.value)}`), ...areas.map((p) => h('option', { value: p.code }, p.name)));
    area.value = keepArea;
    areaRow.style.display = areas.length ? '' : 'none';
    // a city that belongs to no listed area is offered under its country, which is how the catalogue nests one
    cities = at('city', areas.length && area.value ? area.value : country.value);
    const keepCity = cities.some((p) => p.code === city.value) ? city.value : '';
    city.replaceChildren(h('option', { value: '' }, `All of ${nameOf(areas.length && area.value ? area.value : country.value)}`), ...cities.map((p) => h('option', { value: p.code }, p.name)));
    city.value = keepCity;
    cityRow.style.display = cities.length ? '' : 'none';
    tell();
  }
  const go = h('button', { onclick: async () => {
    const p = chosen();
    if (!p) return;
    go.disabled = true;
    msg.className = 'note';
    msg.textContent = `Installing ${p.name}…`;
    try {
      const r = await api('/api/live/antenna', { method: 'POST', body: { code: p.code } });
      msg.textContent = `${r.name}: ${r.streams} stream${r.streams === 1 ? '' : 's'}, all switched on while they are tested.`;
      onInstalled();
    } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
    finally { go.disabled = false; }
  } }, 'Install');
  fill();
  return h('div', {}, h('div', { class: 'row2' }, h('label', {}, 'Country ', country), areaRow, cityRow, go), h('div', {}, where), msg);
}

/**
 * A live link, one door: a playlist, one HLS stream, a YouTube live or a Twitch channel. The link is read
 * first (`/api/live/preview`) so nothing is added blind, and the same screen offers the two things a list
 * can become - the stations the owner ticks, each its own channel, or the whole list as one source. The
 * suggested lists are `LIVE_PRESETS` in `src/server.js`: public community lists, health-checked like any
 * other source.
 */
function liveLinkBlock(box, reload, poll) {
  return Promise.all([api('/api/live/presets'), api('/api/libraries')]).then(([presets, libs]) => {
    const name = h('input', { type: 'text', placeholder: 'Name (optional)', style: 'width:200px' });
    const url = h('input', { type: 'text', placeholder: 'Playlist (.m3u/.m3u8), single stream, YouTube live or Twitch channel link', style: 'flex:1;min-width:300px' });
    const out = h('div', {});
    const msg = h('span', { class: 'note' });
    const have = new Set(libs.map((l) => l.path));
    const addWhole = async (u, n) => {
      try {
        await api('/api/libraries', { method: 'POST', body: { path: u, type: 'iptv', name: n || undefined } });
        msg.className = 'note'; msg.textContent = 'Added as a source. Fetching and testing streams…';
        reload(); poll();
      } catch (e) { msg.textContent = e.message; msg.className = 'err'; }
    };
    const check = async () => {
      const link = url.value.trim();
      if (!link) return;
      out.replaceChildren(h('div', { class: 'note' }, 'Reading the link…'));
      const r = await api('/api/live/preview', { method: 'POST', body: { url: link } }).catch((e) => ({ error: e.message }));
      if (r.error) { out.replaceChildren(h('div', { class: 'err' }, r.error)); return; }
      const ticked = new Set(r.kind === 'stream' ? [r.entries[0].url] : []);
      const tick = (e) => h('label', { class: 'note', style: 'display:block;margin:2px 0' },
        h('input', { type: 'checkbox', checked: ticked.has(e.url), onchange: (ev) => (ev.target.checked ? ticked.add(e.url) : ticked.delete(e.url)) }),
        ` ${e.name || e.url}${e.group ? ` · ${e.group}` : ''}`);
      out.replaceChildren(
        h('p', { class: 'note' }, r.kind === 'stream'
          ? 'That address is one stream: add it as a channel of its own, or as a source with its own switches.'
          : `${r.total > r.entries.length ? `The first ${r.entries.length} of ${r.total}` : `${r.total}`} channels in that list. Tick the one(s) you want, or take the whole list as a source below - a source keeps every stream, tested, with switches to turn them off.`),
        r.entries.map(tick),
        h('div', { class: 'row2' },
          h('button', { onclick: async () => {
            msg.className = 'note'; msg.textContent = 'Adding…';
            try {
              const added = await api('/api/channels/custom/live', { method: 'POST', body: { url: link, pick: [...ticked], name: name.value.trim() || undefined } });
              msg.textContent = `${added.channels.length} channel(s) added. The Channels table below renames, renumbers and gives them a logo.`;
              reload();
            } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
          } }, 'Add ticked as channels'),
          r.kind === 'list' ? h('button', { onclick: () => addWhole(link, name.value.trim()) }, 'Add the whole list as a source') : null));
    };
    box.replaceChildren(
      h('p', { class: 'note' }, 'A playlist of live streams, one HLS link, a YouTube live URL (a news channel\'s live stream) or a Twitch channel: check the link, then take the stations you want as channels of their own, or the whole list as one source numbered from 600, with every stream tested so the dead ones stay hidden. A Twitch channel is a live event, so it stays listed and shows Off air between broadcasts instead of dropping out of the guide. Nothing is downloaded: a stream is re-encoded to match everything else as it airs.'),
      h('div', { class: 'row2' }, name, url, h('button', { onclick: check }, 'Check the link')), out, msg,
      h('h3', {}, 'Suggested live sources'),
      h('table', {}, presets.map((p) => h('tr', {}, h('td', {}, h('b', {}, p.name), h('div', { class: 'note' }, p.note)),
        h('td', { style: 'width:90px' }, have.has(p.url) ? h('span', { class: 'ok' }, 'added') : h('button', { class: 'sm', onclick: () => addWhole(p.url, p.name) }, 'Add'))))),
      h('p', { class: 'note' }, 'These are public community lists of free streams, not run by Videodyne; availability changes and some streams are dead or region-locked. The source then appears under Your live sources on the Libraries tab, with the number of streams it holds and its own switches.'));
  }).catch(() => box.replaceChildren());
}

/**
 * The live sources: a place (a country, a broadcast area, a city), every source already installed with the streams
 * it holds and its own switches, and the re-test that clears the dead ones. A live channel has no schedule to plan,
 * so its source is the whole subject - the channels themselves are listed and switched on in the Channels tab and
 * filtered by the guide's Live chip. Returns whether a source is still being tested, so the tab can redraw itself.
 */
async function liveSources(box, reload, poll) {
  const [sum, catalog] = await Promise.all([api('/api/live/summary'),
    api('/api/live/places').catch((e) => ({ error: e.message }))]); // no index, no picker: the rest of the block still draws
  const antennaMsg = h('span', { class: 'note' });
  const msg = h('span', { class: 'note' });
  box.replaceChildren(
    h('h3', {}, 'Or add live channels by broadcast area'),
    h('p', { class: 'note' }, 'Live channels (news, music TV, radio stations, any HLS stream) have no schedule: you join what is on right now. Videodyne re-encodes them to match everything else and tests each stream so dead ones are hidden. A Twitch channel is a live event: it stays listed and shows Off air between broadcasts, so you do not lose it after the first check.'),
    catalog.error
      ? h('p', { class: 'err' }, `Could not read the iptv-org playlist index: ${catalog.error} `, h('button', { class: 'sm', onclick: () => renderSetup() }, 'Try again'))
      : antennaPicker(catalog.places, poll, antennaMsg),
    h('p', { class: 'note' }, 'Pick where you are and Videodyne installs every free channel iptv-org lists there: a whole country, a state or province, or just your city. They arrive as one source under the Antenna chip, with every channel switched on - the dead ones drop out as they are tested - and removing the source takes them all away again.'),
    h('h3', {}, 'Your live sources'),
    sum.length ? h('table', {}, h('tr', {}, ['Name', 'Streams', 'Working', 'Dead', 'On air', ''].map((t) => h('th', {}, t))),
      sum.map((l) => h('tr', {}, h('td', { style: 'word-break:break-all' }, l.name), h('td', {}, String(l.total)),
        h('td', {}, String(l.alive ?? 0) + (l.unchecked ? ` (+${l.unchecked} testing…)` : '')), h('td', {}, String(l.dead ?? 0)), h('td', {}, String(l.on_air ?? 0)),
        h('td', {}, h('button', { class: 'sm', onclick: async () => { await api(`/api/live/${l.id}/enable`, { method: 'POST', body: { enabled: true } }); reload(); } }, 'Enable all working'), ' ',
          h('button', { class: 'sm', onclick: async () => { await api(`/api/live/${l.id}/enable`, { method: 'POST', body: { enabled: false } }); reload(); } }, 'Disable all'), ' ',
          h('button', { class: 'sm', onclick: async () => { await api('/api/scan', { method: 'POST', body: { libraryId: l.id } }); poll(); } }, 'Refresh'), ' ',
          h('button', { class: 'sm danger', onclick: async () => { if (confirm('Remove this source and its channels?')) { await api(`/api/libraries/${l.id}`, { method: 'DELETE' }); reload(); } } }, 'Remove'))))) : h('p', { class: 'note' }, 'None yet.'),
    h('div', { class: 'row2' }, h('button', { onclick: async () => { await api('/api/live/recheck', { method: 'POST', body: {} }); msg.textContent = 'Re-testing dead streams in the background…'; setTimeout(() => { if (setupTab === 'libraries') renderSetup(); }, 4000); } }, 'Re-test dead streams'),
      h('span', { class: 'note' }, 'Big playlists start with the first 80 working channels on. Switch more on in the Channels tab (use the search box). An antenna source is not capped: every channel it holds is on.')),
    msg);
  return sum.some((l) => l.unchecked);
}

function logoCell(c) {
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', style: 'display:none' });
  const cell = h('span', {});
  // An upload can be changed or removed; a brand's own mark ships with the app, so it is drawn and
  // left alone - a delete would only put it straight back. `logoSource` is the server saying which.
  const draw = (shown, source) => {
    cell.replaceChildren(
      shown ? h('img', {
        src: `/api/channels/${c.id}/logo?t=${Date.now()}`,
        style: 'height:22px;vertical-align:middle;margin-right:6px',
        title: source === 'builtin' ? "This network's own mark, drawn in the corner of programs - add a file to replace it" : 'Shown on screen in the corner of programs',
      }) : null,
      h('button', { onclick: () => file.click() }, source === 'upload' ? 'Change' : source === 'builtin' ? 'Replace' : 'Add'),
      source === 'upload' ? h('button', { onclick: async () => { await api(`/api/channels/${c.id}/logo`, { method: 'DELETE' }); renderSetup(); } }, '✕') : null);
  };
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    const r = await fetch(`/api/channels/${c.id}/logo`, { method: 'PUT', headers: { 'Content-Type': f.type }, body: f });
    if (r.status === 401) return location.reload();
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || 'Upload failed');
    draw(true, 'upload');
  });
  draw(c.logo, c.logoSource);
  return [cell, file];
}

// ---- a custom channel, made here ------------------------------------------------------------------
// A channel of the owner's own, made of what a library already holds: tick a title and it airs; tick the
// one title of a folder and the folder is the pick. The server turns those into a channel it can re-plan
// (`src/channels.js`), so this panel never invents a channel: the planner builds it, the guide shows it,
// and its number, name and logo are edited in the table below. Nothing is added to a library and nothing
// is rescanned, and a picked title stays on the channel it already aired on - one more place it shows,
// not a move (the owner's 2026-12-12 ruling).
const CUSTOM_KINDS = [['tv', 'TV shows'], ['movies', 'Films'], ['clips', 'Clips'], ['music', 'Music videos']];
/** The library types that feed each medium: a music channel reads a music library, and a channel the owner
 *  pasted through a curator is one too (`youtube_music`). */
const MEDIUM_LIBS = { tv: ['tv'], movies: ['movies'], clips: ['clips'], music: ['music', 'youtube_music'] };

/**
 * One unit's pick. A show is always its folder, because every episode is in it; a film alone in its folder
 * is the folder too, which is what "add each folder that holds a Bond film" means; and a title that shares
 * its folder with another is that one file, so ticking it cannot drag its neighbour in.
 */
function pickFor(libraryId, u, folderUnits) {
  const folder = u.kind === 'show' || folderUnits === 1;
  return folder ? { libraryId, path: u.folder, kind: 'folder' } : { libraryId, path: u.itemPath, kind: 'item' };
}
const pickKey = (p) => `${p.libraryId}\u0000${p.path}`;

/**
 * The picker: one library at a time, its titles grouped under the folder each lives in, a tick per title.
 * `chosen` is the Map the form sends, keyed so one unit cannot be counted twice; a ticked unit answers to
 * either shape it can be stored in, so a pick the server already holds is drawn ticked whoever wrote it.
 */
function unitPicker(libraries, chosen, onChange) {
  const list = h('div', { style: 'max-height:320px;overflow:auto' });
  const search = h('input', { type: 'text', placeholder: 'Search titles…', style: 'width:200px' });
  const libSel = h('select', {}, libraries.map((l) => h('option', { value: l.id }, l.name)));
  let data = null;
  const keysOf = (libId, u) => [pickKey(pickFor(libId, u, 1)), pickKey(pickFor(libId, u, 2))];
  const isOn = (libId, u) => keysOf(libId, u).some((k) => chosen.has(k));
  const setOn = (libId, u, on, folderUnits) => {
    for (const k of keysOf(libId, u)) chosen.delete(k);
    if (!on) return;
    const p = pickFor(libId, u, folderUnits);
    chosen.set(pickKey(p), p);
  };
  const tickRow = (libId, u, folderUnits) => h('label', { class: 'note', style: 'display:block;margin:2px 0 2px 18px' },
    h('input', { type: 'checkbox', checked: isOn(libId, u), onchange: (e) => { setOn(libId, u, e.target.checked, folderUnits); onChange(); } }),
    ` ${u.title}${u.year ? ` (${u.year})` : ''}${u.kind === 'show' ? ` · ${u.items} episode${u.items === 1 ? '' : 's'}` : ''}`);
  const draw = () => {
    if (!data) return;
    const rows = [];
    for (const f of data.folders) {
      const units = data.units.filter((u) => u.folder === f.path);
      if (!units.length) continue;
      rows.push(h('div', { style: 'margin:10px 0 2px;display:flex;gap:8px;align-items:center' },
        h('b', {}, f.name),
        h('span', { class: 'note' }, `${f.units} title${f.units === 1 ? '' : 's'}`),
        f.units > 1 ? h('button', { class: 'sm', title: 'Tick every title in this folder', onclick: () => {
          for (const u of units) setOn(data.library.id, u, true, f.units);
          draw(); onChange();
        } }, 'Tick these') : null));
      for (const u of units) rows.push(tickRow(data.library.id, u, f.units));
    }
    list.replaceChildren(
      rows.length ? rows : h('p', { class: 'note' }, search.value.trim() ? 'Nothing in this library matches that search.' : 'This library holds nothing a channel can air yet.'),
      data.total > data.units.length ? h('p', { class: 'note' }, `First ${data.units.length} of ${data.total}: search to narrow it.`) : null);
  };
  const load = () => {
    if (!libSel.value) { list.replaceChildren(h('p', { class: 'note' }, 'No library of this kind yet: add one on the Libraries tab, or browse to a folder below.')); return; }
    list.replaceChildren(h('p', { class: 'note' }, 'Reading the library…'));
    api(`/api/libraries/${libSel.value}/units?q=${encodeURIComponent(search.value.trim())}`)
      .then((r) => { data = r; draw(); })
      .catch((e) => list.replaceChildren(h('div', { class: 'err' }, e.message)));
  };
  libSel.onchange = load;
  search.oninput = () => { clearTimeout(search._t); search._t = setTimeout(load, 250); };
  load();
  return h('div', {}, h('div', { class: 'row2' }, libSel, search), list);
}


function customChannelForm(reload) {
  const name = h('input', { type: 'text', placeholder: 'Channel name', style: 'width:200px' });
  const kind = h('select', {}, CUSTOM_KINDS.map(([v, l]) => h('option', { value: v }, l)));
  const folder = h('input', { type: 'text', placeholder: 'A folder that is not a library yet (optional)', style: 'flex:1;min-width:280px' });
  const browser = h('div', { class: 'browser hidden' });
  const pickerBox = h('div', {});
  const picked = h('div', { class: 'note' }, 'Nothing picked yet.');
  const logo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  const logoUrl = h('input', { type: 'text', placeholder: 'or a logo image URL', style: 'width:240px' });
  const ads = h('input', { type: 'checkbox' });
  const msg = h('span', { class: 'note' });
  const chosen = new Map();
  let libraries = [];
  const summarise = () => {
    const list = [...chosen.values()];
    picked.className = 'note';
    picked.textContent = list.length
      ? `Airing ${list.length} source${list.length === 1 ? '' : 's'}: ${list.map((p) => {
        const lib = libraries.find((l) => l.id === p.libraryId);
        return `${lib ? lib.name : p.libraryId} › ${p.kind === 'folder' ? 'folder' : 'title'} ${String(p.path).split(/[\\/]/).pop()}`;
      }).join(' · ')}`
      : 'Nothing picked yet: tick a folder or a title above, or browse to a folder below.';
  };
  const drawPicker = () => {
    const usable = libraries.filter((l) => (MEDIUM_LIBS[kind.value] || []).includes(l.type));
    pickerBox.replaceChildren(unitPicker(usable, chosen, summarise));
    summarise();
  };
  api('/api/libraries').then((libs) => { libraries = libs; drawPicker(); }).catch(() => pickerBox.replaceChildren());
  // a medium is one rotation: a title of another kind would be planned as this one, so the ticks go with it
  kind.onchange = () => { chosen.clear(); drawPicker(); };
  async function browse(p) {
    const r = await api('/api/browse?path=' + encodeURIComponent(p || '')).catch((e) => ({ error: e.message }));
    if (r.error) { browser.replaceChildren(h('div', { class: 'err' }, r.error)); return; }
    browser.classList.remove('hidden');
    folder.value = r.path;
    browser.replaceChildren(r.path ? h('div', { onclick: () => browse(r.parent) }, '⬑ ..') : null,
      r.dirs.map((d) => h('div', { onclick: () => browse(d.path) }, '📁 ' + d.name)),
      !r.dirs.length ? h('div', { class: 'note' }, 'No sub-folders') : null);
  }
  const add = async () => {
    msg.className = 'note'; msg.textContent = 'Creating…';
    try {
      const ch = await api('/api/channels/custom', { method: 'POST', body: { name: name.value.trim(), kind: kind.value, picks: [...chosen.values()], folders: folder.value.trim() ? [folder.value.trim()] : [], ads: ads.checked } });
      if (!ch) throw new Error('the channel was not created');
      if (logo.files[0]) {
        const r = await fetch(`/api/channels/${ch.id}/logo`, { method: 'PUT', headers: { 'Content-Type': logo.files[0].type }, body: logo.files[0] });
        if (!r.ok && r.status !== 401) { msg.className = 'err'; msg.textContent = 'Channel created, but the logo was refused.'; }
      } else if (logoUrl.value.trim()) {
        await api(`/api/channels/${ch.id}/logo-url`, { method: 'POST', body: { url: logoUrl.value.trim() } })
          .catch((e) => { msg.className = 'err'; msg.textContent = 'Channel created, logo: ' + e.message; });
      }
      if (!msg.textContent || msg.className !== 'err') msg.textContent = `"${ch.name}" is channel ${ch.number}.`;
      reload();
    } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
  };
  return h('div', {},
    h('div', { class: 'row2' }, name, kind, h('label', { class: 'note', title: 'Off by default: a channel you made is your broadcast, and a break is your choice.' }, ads, ' Advert breaks on this channel'), h('button', { onclick: add }, 'Create the channel')),
    h('p', { class: 'note' }, 'Tick the folders and titles this channel is made of, out of a library you already have. A show is its whole folder; a film that has its folder to itself is that folder too; a title that shares its folder is picked on its own. Nothing is added to the library and nothing is rescanned, and the titles keep airing where they already did.'),
    pickerBox,
    h('div', { style: 'margin:8px 0' }, picked),
    h('div', { class: 'row2' }, folder, h('button', { onclick: () => browse(folder.value) }, 'Browse…')),
    browser,
    h('div', { class: 'row2' }, logo, logoUrl),
    msg);
}

/**
 * What a channel is made of, and the picker that changes it: the same units the create form offers, seeded
 * with the picks the server holds. A channel built the older way out of whole libraries shows one folder
 * row per library, so saving it converts it into the equivalent picks and nothing it aired leaves the
 * channel; a pick that holds nothing now is named in red, so a renamed folder is a sentence rather than a
 * channel that quietly shrank.
 */
function sourcesPanel(panel, c, reload) {
  Promise.all([api(`/api/channels/${c.id}/sources`), api('/api/libraries')]).then(([src, libs]) => {
    const chosen = new Map();
    for (const p of src.picks || []) chosen.set(pickKey(p), { libraryId: p.libraryId, path: p.path, kind: p.kind });
    const legacy = (src.libraries || []).length > 0;
    for (const l of src.libraries || []) {
      const p = { libraryId: l.id, path: l.path, kind: 'folder' };
      chosen.set(pickKey(p), p);
    }
    const missing = (src.picks || []).filter((p) => p.missing);
    const usable = libs.filter((l) => ['tv', 'movies', 'clips', 'music', 'youtube_music'].includes(l.type));
    const summary = h('div', { class: 'note' });
    const draw = () => {
      const list = [...chosen.values()];
      summary.textContent = list.length
        ? `This channel airs ${list.length} source${list.length === 1 ? '' : 's'}: ${list.map((p) => {
          const lib = libs.find((l) => l.id === p.libraryId);
          return `${lib ? lib.name : p.libraryId} › ${p.kind === 'folder' ? 'folder' : 'title'} ${String(p.path).split(/[\\/]/).pop()}`;
        }).join(' · ')}`
        : 'Nothing picked: the channel keeps its name, number and logo and airs nothing until something is ticked.';
    };
    panel.replaceChildren(
      h('h3', {}, `Sources of "${c.name}"`),
      h('p', { class: 'note' }, 'Tick what airs on this channel: a folder, or one title out of a folder that holds more. A title you pick keeps airing on the channel it already airs on - this is one more place it shows.'),
      legacy ? h('p', { class: 'note' }, 'This channel is made of whole libraries today: each is shown as its folder row, and saving turns them into the equivalent picks without changing what airs.') : null,
      missing.length ? h('p', { class: 'err' }, `These picks hold nothing now, so they air nothing: ${missing.map((p) => String(p.path).split(/[\\/]/).pop()).join(', ')}. Untick one, or pick the folder again if it was renamed.`) : null,
      unitPicker(usable, chosen, draw),
      h('div', { style: 'margin:8px 0' }, summary),
      h('div', { class: 'row2' },
        h('button', { onclick: async () => {
          try {
            await api(`/api/channels/${c.id}/sources`, { method: 'PATCH', body: { picks: [...chosen.values()] } });
            panel.replaceChildren(h('p', { class: 'ok' }, 'Saved. The guide re-plans now.'));
            reload();
          } catch (e) { alert(e.message); }
        } }, 'Save sources'),
        h('button', { onclick: () => panel.replaceChildren() }, 'Close')));
    draw();
    panel.scrollIntoView({ block: 'nearest' });
  }).catch((e) => panel.replaceChildren(h('div', { class: 'err' }, e.message)));
}

async function tabChannels(body) {
  const logos = await api('/api/channels/logos').catch(() => null);
  if (logos) logoJob = logos;
  const logoPanel = h('div', { id: 'logoPanel' });
  drawLogoPanel(logoPanel, logoJob);
  if (logos?.running && !logoTimer) logoTimer = setInterval(() => refreshLogoJob().catch(() => {}), 1500);
  const sourcePanel = h('div', {});
  const status = h('div', {});
  // Every Add that produces a channel is on this tab, one screen per subject: the Signature packs, the
  // music-video curators, a live link, a channel of one's own, and the table of the ones built. Each offer
  // block draws its own table and reports into this tab's one status line; `reload` refills them and the
  // channel table, which an Add changes.
  const packBox = h('div', {});
  const musicBox = h('div', {});
  const liveBox = h('div', {});
  const customBox = h('div', {});
  const chansBox = h('div', {});
  // Five sections, because the tab was one column: three offer tables, 31 curator rows and then every
  // channel row in the guide, so the last of them cost a scroll past all of it. A section is a `<details>`
  // closed until it is asked for, carrying the count of what it holds; the index opens the one it names,
  // and the channel table is not drawn at all until its own section is opened.
  const SECTIONS = [['packs', 'Signature packs'], ['music', 'Music channels'], ['live', 'Live'], ['custom', 'Custom channel'], ['channels', 'All channels']];
  const counts = new Map();
  const sections = new Map();
  // The open set is this browser's own view, remembered under `videodyne-setup-sections`. Nothing stored
  // yet (`null`) is not the same as closed them all (`''`): the first is what opens a small library's list.
  let saved = stored('setup-sections', null);
  const open = new Set((saved || '').split(',').filter(Boolean));
  const setCount = (k, n) => { const b = counts.get(k); if (b) b.textContent = n == null ? '' : ` · ${n}`; };
  const sect = (k, kids) => {
    const n = h('span', { class: 'note' });
    counts.set(k, n);
    const d = h('details', { class: 'sect', id: `sect-${k}`, open: open.has(k) },
      h('summary', {}, SECTIONS.find(([key]) => key === k)[1], n), kids);
    d.addEventListener('toggle', () => {
      if (d.open) open.add(k); else open.delete(k);
      saved = [...open].join(',');
      remember('setup-sections', saved);
      if (k === 'channels') drawChannels(lastChans); // the table is drawn on the open, never before it
    });
    sections.set(k, d);
    return d;
  };
  const sectIndex = h('div', { class: 'sectindex' }, SECTIONS.map(([k, label]) => h('button', { class: 'sm', onclick: () => {
    const d = sections.get(k);
    d.open = true;
    d.scrollIntoView({ block: 'start' });
  } }, label)));
  // A summary counts the rows its section holds, read off what the block drew: `tally` takes the body rows,
  // and every offer table's header row is `th`-only, so a heading is never counted as one of them.
  const tally = (box) => [...box.querySelectorAll('tr')].filter((tr) => tr.querySelector('td')).length;
  // A channel is on air when it has items, and a live channel when its stream answers - the rule its own
  // Items cell reads (`Live` is `on air` for a counted one and `dead` for a zero), not merely a nonzero
  // count: the count said `4435 channels` over a table of 4436 rows, and the sentence above it said a dead
  // stream had one. The filter used to count a whole list while the table drew past it, so the two said
  // different things on one screen.
  const onAir = (c) => c.kind === 'live' || !!c.item_count;
  // The table is the tab's one long thing: closed, its section holds a count instead of 1,550 rows.
  let lastChans = [];
  const poll = () => scanStatus(status, reload);
  async function reload() {
    await Promise.all([
      starterPacks(packBox, reload, poll),
      musicChannels(musicBox, reload, poll),
      liveLinkBlock(liveBox, reload, poll),
      api('/api/channels?all=1').then(drawChannels),
    ]);
    setCount('packs', tally(packBox));
    setCount('music', tally(musicBox));
    setCount('live', tally(liveBox));
  }
  function drawChannels(chans) {
    lastChans = chans;
    setCount('channels', chans.length);
    setCount('custom', chans.filter((c) => (c.key || '').startsWith('group:')).length);
    // Q3's default: a small library opens on its own list, because an index over nine channels is a press
    // that buys nothing - and a view already stored here always wins over it.
    if (saved === null && chans.length < 100) sections.get('channels').open = true;
    chansBox.replaceChildren();
    if (sections.get('channels').open) drawTable(chans);
  }
  function drawTable(chans) {
    const KINDS = [['all', 'All'], ['movie', 'Movies'], ['tv', 'TV'], ['music', 'Music'], ['radio', 'Radio'], ['live', 'Live']];
    const kindOf = (c) => ({ movie: 'movie', music: 'music', clips: 'tv', radio: 'radio', live: 'live' }[c.kind] || 'tv');
    const rowFor = (c) => {
      const patch = (b) => api(`/api/channels/${c.id}`, { method: 'PATCH', body: b }).catch((e) => alert(e.message));
      return h('tr', { class: 'chrow', 'data-n': `${c.name} ${c.number} ${c.key}`.toLowerCase(), 'data-id': c.id, 'data-items': c.item_count, style: c.item_count ? '' : 'opacity:.45' },
        h('td', {}, h('input', { type: 'number', value: c.number ?? '', min: 1, onchange: (e) => patch({ number: Number(e.target.value) }) })),
        h('td', {}, h('input', { type: 'text', value: c.name, style: 'width:100%', onchange: (e) => patch({ name: e.target.value === c.auto_name ? '' : e.target.value }) })),
        h('td', {}, ({ movie: 'Movies', music: 'Music', clips: 'TV', radio: 'Radio', live: 'Live' }[c.kind] || 'TV')), h('td', { title: c.kind === 'live' ? '' : c.item_count ? (c.waiting ? `${c.waiting} of ${c.shows} shows have no airing in the window yet` : 'Every show in this channel has an airing in the window') : (c.why || 'Nothing is in this channel: its library was removed or no longer has matching content. It stays here so your name and number come back if it returns.') }, c.kind === 'live' ? (c.item_count ? 'on air' : (c.why || 'dead')) : c.item_count ? `${c.item_count}${c.waiting ? ` · ${c.waiting} waiting` : ''}` : (c.why || 'empty')),
        h('td', { class: 'note' }, c.key.replace(/^(tv|movie):/, '')),
        h('td', {}, h('input', { type: 'checkbox', checked: !!c.enabled, onchange: (e) => patch({ enabled: e.target.checked }) })),
        // another channel's breaks are not what this switch changes, so the server re-plans only this one
        h('td', {}, c.kind === 'live'
          ? h('span', { class: 'note', title: 'A live channel has no schedule, so there is nothing to break' }, '—')
          : h('input', { type: 'checkbox', checked: !!c.ads, title: 'Advert breaks on this channel', onchange: (e) => patch({ ads: e.target.checked }) })),
        // a live channel has no music video of its own to put a fact over, so the cell says so instead of lying
        h('td', {}, c.kind === 'live'
          ? h('span', { class: 'note', title: 'A live channel has no music video of its own to put a fact over' }, '\u2014')
          : h('input', { type: 'checkbox', checked: c.popups !== 0, title: 'Pop-up facts on this channel', onchange: (e) => patch({ popups: e.target.checked }) })),
        h('td', {}, logoCell(c)),
        h('td', {},
          // a group channel is the one whose folders can be re-pointed: that is what a custom channel is
          (c.key || '').startsWith('group:') ? h('button', { class: 'sm', title: 'Choose the folders this channel is made of', onclick: () => sourcesPanel(sourcePanel, c, renderSetup) }, 'Sources') : '',
          !c.item_count && c.kind !== 'live' ? h('button', { class: 'sm danger', title: 'Remove this empty channel', onclick: async () => { await api(`/api/channels/${c.id}`, { method: 'DELETE' }).catch((e) => alert(e.message)); renderSetup(); } }, '✕') : ''));
    };
    const q = h('input', { type: 'text', placeholder: 'Search channels…', style: 'min-width:220px' });
    let kind = 'all';
    const kinds = KINDS.map(([id, label]) => h('button', {
      class: `chip${id === kind ? ' on' : ''}`, 'data-kind': id,
      onclick: () => {
        kind = id;
        for (const b of kinds) b.classList.toggle('on', b.dataset.kind === id);
        chanDrawn = 100;
        paint();
      },
    }, label));
    const emptyOnly = h('input', { type: 'checkbox', onchange: () => { chanDrawn = 100; paint(); } });
    const disabledOnly = h('input', { type: 'checkbox', onchange: () => { chanDrawn = 100; paint(); } });
    const tbody = h('tbody', {});
    const more = h('button', { onclick: () => { chanDrawn += 100; paint(); } }, 'Show more');
    const matched = () => {
      const t = q.value.trim().toLowerCase();
      return chans.filter((c) => {
        if (t && !`${c.name} ${c.number} ${c.key}`.toLowerCase().includes(t)) return false;
        if (kind !== 'all' && kindOf(c) !== kind) return false;
        if (emptyOnly.checked && c.item_count) return false;
        if (disabledOnly.checked && c.enabled) return false;
        return true;
      });
    };
    const paint = () => {
      const list = matched();
      const drawn = list.slice(0, chanDrawn);
      tbody.replaceChildren(...drawn.map(rowFor));
      more.style.display = list.length > drawn.length ? '' : 'none';
    };
    q.addEventListener('input', () => { chanDrawn = 100; paint(); });
    const bulk = (on) => async () => {
      const shown = [...tbody.querySelectorAll('.chrow')];
      if (shown.length > 60 && !confirm(`Switch ${on ? 'on' : 'off'} ${shown.length} channels?`)) return;
      for (const r of shown) await api(`/api/channels/${r.dataset.id}`, { method: 'PATCH', body: { enabled: on } }).catch(() => {});
      renderSetup();
    };
    chansBox.replaceChildren(
      h('div', { class: 'chfilters' }, q, h('span', { class: 'note' }, 'Kind:'), ...kinds,
        h('label', {}, emptyOnly, ' Empty only'), h('label', {}, disabledOnly, ' Disabled only'),
        h('button', { class: 'sm', onclick: bulk(true) }, 'Enable shown'), h('button', { class: 'sm', onclick: bulk(false) }, 'Disable shown')),
      h('div', { class: 'row2' }, h('button', { onclick: async () => { await api('/api/channels/rebuild', { method: 'POST', body: {} }); renderSetup(); } }, 'Re-infer channels'),
        chans.some((c) => !c.item_count && c.kind !== 'live') ? h('button', { class: 'danger', title: 'Delete every channel that has nothing in it', onclick: async () => { if (confirm(`Remove ${chans.filter((c) => !c.item_count && c.kind !== 'live').length} empty channels?`)) { await api('/api/channels', { method: 'DELETE' }); renderSetup(); } } }, 'Remove empty channels') : null,
        h('span', { class: 'note' }, `${chans.filter(onAir).length} channels. Rebuilt automatically after every scan; your renames and numbers are kept. How many get created is controlled in the Settings tab.`)),
      chans.length ? h('table', {}, h('tr', {}, ['No.', 'Name', 'Type', 'Items', 'Source', 'On', 'Ads', 'Pop-ups', 'Logo'].map((t) => h('th', {}, t))), tbody) : h('p', { class: 'note' }, 'No channels yet — add a library first.'),
      more);
    paint();
  }
  // The form is one channel's worth of picking, so it is not drawn until someone is making one: the tab's
  // job is the list of what exists, and a form open under it is the last block of a long column again.
  const newBtn = h('button', { onclick: () => {
    if (customBox.childElementCount) { customBox.replaceChildren(); newBtn.textContent = 'New channel'; return; }
    newBtn.textContent = 'Close the form';
    customBox.replaceChildren(customChannelForm(() => { renderSetup(); loadGuide(true).catch(() => {}); }));
    customBox.scrollIntoView({ block: 'nearest' });
  } }, 'New channel');
  body.append(
    logoPanel,
    status,
    sectIndex,
    sect('packs', packBox),
    sect('music', musicBox),
    sect('live', liveBox),
    sect('custom', [
      h('p', { class: 'note' }, 'One channel of your own, out of what a library already holds: name it, pick the medium, tick the folders and titles it is made of, and it appears in the guide under the Movies, TV, Clips or Music Videos chip and under Custom - with its own number, name and logo, all editable in the table below. Nothing is added to the library, and a title you pick keeps airing where it already did.'),
      h('div', { class: 'row2' }, newBtn),
      customBox,
    ]),
    sect('channels', [sourcePanel, chansBox]));
  reload();
}

const put = (body) => api('/api/settings', { method: 'PUT', body });
const numField = (s, key, label, note, { min = 0, step = 1 } = {}) => h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, label),
  h('input', { type: 'number', min, step, value: s[key], onchange: (e) => put({ [key]: Number(e.target.value) }) }), h('span', { class: 'note' }, note));
const boolField = (s, key, label, note) => h('div', { class: 'row2' }, h('label', {}, h('input', { type: 'checkbox', checked: !!s[key], onchange: (e) => put({ [key]: e.target.checked }) }), ' ' + label),
  h('span', { class: 'note' }, note));

/** What a pack's `basis` means, in one line: the catalog states the claim, and this table repeats it. */
const AD_BASIS = {
  'pd-us': 'public domain (before 1964)',
  'uploader-claim': "the uploader's claim, rights unverified",
  'cc-by': 'Creative Commons',
  'us-gov': 'US government work',
};

async function tabAds(body) {
  const [s, ads, libs, packRes] = await Promise.all([api('/api/settings'), api('/api/ads'), api('/api/libraries'), api('/api/adpacks')]);
  const adLibs = libs.filter(isAdsLib);
  const packs = packRes.packs;
  const ta = h('textarea', { placeholder: 'One link per line — YouTube, archive.org / Wayback Machine, or a direct video URL' });
  const kindSel = h('select', {}, h('option', { value: 'tv' }, 'TV channels'), h('option', { value: 'movie' }, 'Movie channels (trailers)'), h('option', { value: 'all' }, 'Any channel'));
  const msg = h('span', { class: 'note' });
  const status = h('div', {});
  const packMsg = h('span', { class: 'note' });
  const kindName = { all: 'Any', tv: 'TV', movie: 'Movies', ident: 'Idents' };
  // Where a pool row came from, in the terms it was set up in. `pack` is the server's own join
  // (`src/server.js`), so this is not a client-side guess at what a row is.
  const sourceOf = (a) => a.pack || (a.library_id ? 'Folder' : /^https?:\/\//i.test(a.file || '') ? 'Streamed link' : 'Downloaded link');
  // One pack, one button: adding and removing are whole-pack operations, so there is no half state to
  // offer - a partly removed pack simply offers to add the rest back.
  const packAction = (p) => (p.added >= p.spots
    ? h('button', { class: 'sm', onclick: async (e) => {
      e.target.disabled = true;
      try { const r = await api(`/api/adpacks/${p.id}`, { method: 'DELETE' }); packMsg.textContent = `${r.removed} spots removed — the breaks they were in keep their slot`; reload(); }
      catch (err) { e.target.textContent = err.message; e.target.disabled = false; }
    } }, 'Remove')
    : h('button', { class: 'sm', onclick: async (e) => {
      e.target.disabled = true; e.target.textContent = 'Adding…';
      try { const r = await api('/api/adpacks', { method: 'POST', body: { id: p.id } }); packMsg.textContent = `${r.added} spots added`; reload(); }
      catch (err) { e.target.textContent = err.message; e.target.disabled = false; }
    } }, p.added ? 'Add the rest' : 'Add'));
  body.append(
    status,
    boolField(s, 'adsEnabled', 'Enable ad breaks', 'Mid-program breaks, and programs start on the time grid. Needs some ads: a pack, a folder or a link below.'),
    h('h3', {}, 'Ad break timing'),
    numField(s, 'breakLengthMinutes', 'Length of each ad break (minutes)', 'Target length; ads play whole, so a break can run a little over.', { min: 0.5, step: 0.5 }),
    numField(s, 'breakEveryMinutes', 'Ad break roughly every (minutes)', 'Programs under 15 minutes never get a mid-break.', { min: 5 }),
    boolField(s, 'fillGaps', 'Fill the gap between programs with ads', 'So the next program starts exactly on the time grid.'),
    numField(s, 'alignMinutes', 'Program start grid (minutes)', '5 = :00, :05, :10… ; 30 is very authentic. Also the longest gap-filler.', { min: 1 }),
    h('h3', {}, 'Ad packs'), packMsg,
    h('p', { class: 'note' }, 'Commercials from archive.org, grouped by decade and streamed straight from the archive as they air: nothing is downloaded, nothing is stored on your disk, and adding a pack costs no network at all because every spot in it is already pinned. A spot is matched to the age of the program before it, so a 1989 show gets 1980s adverts (Match adverts to the era, in Settings). A pack is added whole and removed whole, and removing one leaves a break it had been placed in to another ad rather than to nothing.'),
    h('table', {}, h('tr', {}, ['Pack', 'Spots', 'Length', ''].map((t) => h('th', {}, t))),
      packs.map((p) => h('tr', {},
        h('td', {}, p.name, h('div', { class: 'note' }, `${AD_BASIS[p.basis] || p.basis}${p.added > 0 && p.added < p.spots ? ` · ${p.added} of ${p.spots} in the pool` : ''}`)),
        h('td', {}, String(p.spots)),
        h('td', {}, `about ${Math.max(1, Math.round(p.seconds / 60))} min`),
        h('td', {}, packAction(p))))),
    h('h3', {}, 'Ad folders'),
    addLibraryForm(() => { reload(); scanStatus(status, reload); }, ['ads_tv', 'ads_movies', 'ads', 'ads_idents']),
    h('p', { class: 'note' }, 'Tag a folder as TV and its ads only appear on TV channels; tag one as Movies (adverts + trailers) for movie channels. A folder of short clips (up to 20 seconds) tagged Station idents is played before programs instead of the generated ident card (turn idents on in Settings).'),
    h('div', {}, libTable(adLibs, reload, () => scanStatus(status, reload))),
    h('h3', {}, 'Ads from links'), ta,
    h('div', { class: 'row2' }, h('span', {}, 'Show on:'), kindSel,
      h('button', { onclick: async () => { const r = await api('/api/ads', { method: 'POST', body: { urls: ta.value, kind: kindSel.value } }); msg.textContent = `${r.added} queued — downloading in the background`; ta.value = ''; setTimeout(reload, 2000); } }, 'Add'), msg),
    h('p', { class: 'note' }, 'YouTube and other links are downloaded once (via yt-dlp) and then played from local storage; an archive.org link is streamed from the archive instead, the way a pack is, so it never takes any of your disk.'),
    h('h3', {}, `Ad pool (${ads.filter((a) => a.status === 'ready').length} ready)`),
    ads.length ? h('table', {}, h('tr', {}, ['Title', 'Length', 'Channels', 'Source', 'Status', ''].map((t) => h('th', {}, t))),
      ads.map((a) => h('tr', {}, h('td', { style: 'word-break:break-all' }, a.title || a.source), h('td', {}, a.duration ? `${Math.round(a.duration)}s` : ''), h('td', {}, kindName[a.kind] || a.kind),
        h('td', { class: 'note' }, sourceOf(a)),
        h('td', { class: a.status === 'error' ? 'err' : '', title: a.error || '' }, a.status),
        h('td', {}, h('button', { class: 'sm danger', onclick: async () => { await api(`/api/ads/${a.id}`, { method: 'DELETE' }); reload(); } }, '✕'))))) : h('p', { class: 'note' }, 'No ads yet.'));
  function reload() { if (setupTab === 'ads') renderSetup(); }
  if (ads.some((a) => a.status === 'pending' || a.status === 'downloading')) pollTimer = setInterval(reload, 4000);
}

function moreVoices(st) {
  const more = st.voices.filter((v) => !v.installed && (v.installable || v.installing || v.error));
  if (!more.length) return '';
  if (more.some((v) => v.installing)) setTimeout(() => { if (setupTab === 'presentation') renderSetup(); }, 3000);
  return h('div', { class: 'row2', style: 'align-items:flex-start' }, h('label', { style: 'width:280px' }, 'More voices'),
    h('div', {}, more.map((v) => h('div', { style: 'margin-bottom:6px' },
      h('button', { disabled: v.installing, onclick: async () => { await api(`/api/promo/voices/${v.id}/install`, { method: 'POST' }); renderSetup(); } },
        v.installing ? 'Installing…' : `Install: ${v.label} (${v.mb} MB)`),
      v.error ? h('span', { class: 'err', style: 'margin-left:8px' }, v.error) : null)),
      h('p', { class: 'note' }, 'A one-off download from the Piper voice library, kept in your config folder. The "high quality" voices sound the most natural. Choosing a different voice re-plans the announcements.')));
}

/**
 * One screen for how a channel looks and sounds: the bug, idents and the overnight closedown, the music
 * extras (lyrics, pop-up facts, the radio look), the language it prefers and the subtitles it burns in, the
 * theme and the one behavior this browser remembers, and the announcer. Each was a heading of the old
 * Settings scroll or a tab of its own, and all of them answer the same question.
 */
async function tabPresentation(body) {
  const [s, st, served] = await Promise.all([api('/api/settings'), api('/api/promo/status'), api('/api/tools').catch(() => null)]);
  body.append(
    h('h3', { style: 'margin-top:0' }, 'On screen'),
    boolField(s, 'channelBug', 'Channel bug on programs', 'A small mark in the top-right corner: the network\'s own, or the file you add in the Channels tab, and without either the channel name.'),
    boolField(s, 'identsEnabled', 'Station idents', 'A short ident before each program: by default a generated 5 second card (big channel number and name), or your own clips if you add a Station idents folder in the Ads tab. Re-plans the schedule.'),
    boolField(s, 'signOffEnabled', 'Closedown overnight', 'TV and movie channels show a test card and tone between these times, then start up again. The guide shows "Off air".'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Closedown from / to'),
      h('input', { type: 'time', style: 'width:120px', value: s.signOffFrom, onchange: (e) => put({ signOffFrom: e.target.value }) }),
      h('input', { type: 'time', style: 'width:120px', value: s.signOffTo, onchange: (e) => put({ signOffTo: e.target.value }) })),
    h('h3', {}, 'Music'),
    boolField(s, 'lyrics', 'Show lyrics on music radio', 'Uses a .lrc (time-synced), .srt or .txt file with the same name as the track, or lyrics stored in the file tags. Plain text is paged across the song as an estimate.'),
    boolField(s, 'popupsEnabled', 'Pop-up facts on music videos', 'Short trivia burned into a music video, clear of the track lower third: from MusicBrainz, Wikidata, Wikipedia and the NFO beside the file. A track with nothing to say airs exactly as it does now, and nothing is fetched while it plays.'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Radio station look'),
      h('select', { onchange: async (e) => { await put({ radioStyle: e.target.value }); renderSetup(); } },
        [['classic', 'Classic: waveform over a dark background'], ['blur', 'Blurred cover as the backdrop, with the waveform'], ['bars', 'Frequency bars (visualizer)']].map(([v, l]) => h('option', { value: v, selected: v === (s.radioStyle || 'classic') }, l))),
      h('span', { class: 'note' }, 'How music radio stations are drawn. Applies from the next track.')),
    h('h3', {}, 'Language and subtitles'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Preferred language'),
      h('select', { onchange: async (e) => { await put({ language: e.target.value }); renderSetup(); } },
        [['eng', 'English'], ['fre', 'French'], ['ger', 'German'], ['spa', 'Spanish'], ['ita', 'Italian'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['chi', 'Chinese'], ['rus', 'Russian'], ['por', 'Portuguese'], ['dut', 'Dutch'], ['wel', 'Welsh']].map(([v, l]) => h('option', { value: v, selected: v === s.language }, l))),
      h('span', { class: 'note' }, 'If a file has several audio tracks, the one in this language is used.')),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Subtitles'),
      h('select', { onchange: async (e) => { await put({ subtitleMode: e.target.value }); renderSetup(); } },
        [['foreign', 'Only when there is no audio in my language'], ['always', 'Always, when the file has them'], ['soft', 'In the player, when the file has them (not burned in)'], ['off', 'Never']].map(([v, l]) => h('option', { value: v, selected: v === s.subtitleMode }, l))),
      h('span', { class: 'note' }, 'The two burn-in choices put the text in the picture itself. "In the player" burns nothing: the CC control on a channel, or a film\'s own subtitles menu, draws the track. The text comes from a file beside the video such as Movie.en.srt, or a text track inside it. Tracks inside a file are prepared in the background the first time, so the first showing may not have them. Forced subtitles for foreign dialogue are burned with them.')));
  appearanceBlock(body);
  announcerBlock(body, s, st, served);
}

/**
 * The announcer and what it reads. A section of Presentation rather than a tab of its own (plan SETUP Q1):
 * the voice is how a channel sounds, and the switch, the voice, its volume and what it says are one answer.
 * `s` and `st` are the settings and the engine's own status, both already read by the tab above;
 * `served` is `GET /api/tools`, the answer that says whether the engine can be fetched from here.
 */
function announcerBlock(body, s, st, served) {
  // A voice this engine cannot load is never offered: picking it would leave the announcements silent,
  // which is exactly what "the default voice does not play" turned out to be.
  const installed = st.voices.filter((v) => v.installed);
  const usable = installed.filter((v) => v.usable);
  const broken = installed.filter((v) => !v.usable);
  // The engine's own press. `adopt()` re-points `cfg.piperBin` the moment the download lands, so the next
  // read of `/api/promo/status` finds it - no reload and no restart (`src/tools.js` `registerTools`). A
  // machine with no pinned build says what to install instead, and carries no button (plan D8).
  const engine = st.available ? null : (served && served.piper) || null;
  const engineMsg = h('span', { class: 'note' });
  let engineRow = '';
  if (engine) {
    if (engine.error) { engineMsg.className = 'err'; engineMsg.textContent = engine.error; }
    if (engine.installing) setTimeout(() => { if (setupTab === 'presentation') renderSetup(); }, 3000);
    engineRow = h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Speech engine'),
      engine.installable || engine.installing || engine.error
        ? h('button', { disabled: engine.installing, onclick: async (e) => {
          e.target.disabled = true;
          e.target.textContent = 'Installing…';
          engineMsg.className = 'note';
          engineMsg.textContent = 'Fetching the build this server pins, and checking its digest…';
          try { await api('/api/tools/piper/install', { method: 'POST' }); renderSetup(); }
          catch (err) { engineMsg.className = 'err'; engineMsg.textContent = err.message; e.target.disabled = false; e.target.textContent = `Install Piper (${engine.mb} MB)`; }
        } }, engine.installing ? 'Installing…' : `Install Piper (${engine.mb} MB)`)
        : h('span', { class: 'note' }, 'No pinned build for this machine: install Piper with your package manager, or point PIPER_BIN at it, and restart.'),
      engineMsg);
  }
  const voiceSel = h('select', { onchange: (e) => put({ promoVoice: e.target.value }) }, usable.map((v) => h('option', { value: v.id, selected: v.id === s.promoVoice }, v.label)));
  const sampleMsg = h('span', { class: 'note' });
  const volOut = h('span', { class: 'note' }, `${s.promoVolume}%`);
  const volIn = h('input', { type: 'range', min: 10, max: 100, step: 5, value: s.promoVolume, style: 'width:200px',
    // the sample plays at this level, and moving the slider while it plays moves it too, so the setting
    // can be judged by ear instead of taken on trust
    oninput: (e) => { volOut.textContent = `${e.target.value}%`; if (announcerSample) announcerSample.volume = Number(e.target.value) / 100; },
    onchange: (e) => put({ promoVolume: Number(e.target.value) }) });
  // Fetched as a blob, not handed to `new Audio(url)`: an <audio> error carries no body, and the body
  // is the sentence saying why (no engine, an unloadable voice, the engine itself failing).
  const playSample = async () => {
    stopAnnouncerSample();
    sampleMsg.textContent = 'Loading…';
    try {
      const r = await fetch('/api/promo/sample?voice=' + encodeURIComponent(voiceSel.value));
      if (!r.ok) { sampleMsg.textContent = (await r.json().catch(() => ({}))).error || 'The sample could not be played'; return; }
      const a = new Audio(URL.createObjectURL(await r.blob()));
      a.volume = Number(volIn.value) / 100;
      a.onplaying = () => (sampleMsg.textContent = '');
      a.onerror = () => (sampleMsg.textContent = 'The browser could not play the sample');
      announcerSample = a;
      await a.play();
    } catch { sampleMsg.textContent = 'The sample could not be played'; }
  };
  body.append(
    h('h3', {}, 'Announcements'),
    st.available ? '' : h('p', { class: 'err' }, 'The speech engine (Piper) is not installed yet, so announcements are switched off.'),
    engineRow,
    broken.length ? h('p', { class: 'err' }, `${broken.map((v) => v.label).join(', ')} cannot be used by this speech engine: ${broken[0].problem}. Those voices are left out of the list above, because choosing one would leave the announcements silent.`) : '',
    st.available && !installed.length ? h('p', { class: 'err' }, 'Piper is installed, but no announcer voice is: install one below.') : '',
    st.available && installed.length && !usable.length ? h('p', { class: 'err' }, 'None of the installed voices can be loaded by this speech engine, so nothing would be said. A newer Videodyne, or a voice this one can load, is what fixes it.') : '',
    boolField(s, 'promosEnabled', 'Announce what is coming up next', 'Between programs: a clip from the next program, with a voice reading out what is on next and after that.'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Announcer voice'), voiceSel,
      h('button', { onclick: playSample }, '▶ Play sample'), sampleMsg),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Announcer volume'), volIn, volOut,
      h('span', { class: 'note' }, 'How loud the voice sits over the program clip, and the sample plays at this level too. 100% is the level the voice is generated at. The next announcement follows it, whether its speech is already cached or not.')),
    moreVoices(st),
    numField(s, 'promoCount', 'Programs to mention', 'Up next, after that, later… (1 to 4). Short gaps automatically mention fewer.', { min: 1 }),
    boolField(s, 'promoReadPlots', 'Read out descriptions', 'Uses the plot from each NFO; falls back to the title, genre and year when there is none.'),
    numField(s, 'promoMaxSeconds', 'Longest announcement (seconds)', 'The slot sits just before the next program, after any ads, so programs still start on the time grid.', { min: 15 }),
    h('p', { class: 'note' }, 'Voices are generated locally (Piper, offline, no cost) a moment before they air and cached. Changing these re-plans everything that has not aired yet.'));
}

function securityBlock(enabled, key) {
  const pw = h('input', { type: 'password', placeholder: enabled ? 'New password' : 'Choose a password', autocomplete: 'new-password' });
  const msg = h('span', { class: 'note' });
  const origin = location.origin;
  const mono = (t) => h('code', { style: 'display:block;word-break:break-all;margin:2px 0 8px' }, t);
  const setPw = async () => {
    try { await api('/api/auth/password', { method: 'POST', body: { password: pw.value } }); renderSetup(); } catch (e) { msg.textContent = e.message; }
  };
  const rows = [h('div', { class: 'row2' }, pw, h('button', { onclick: setPw }, enabled ? 'Change password' : 'Turn on password'), msg)];
  if (!enabled) rows.push(h('p', { class: 'note' }, 'Off: anyone on your network can open Videodyne. Turn it on if you expose Videodyne outside your home. Browsers log in once; apps use an access key.'));
  else rows.push(
    h('p', { class: 'note' }, 'A password is set. Other apps (the Android TV app, IPTV players, Plex/Jellyfin) use this access key instead of the password:'),
    mono(key),
    h('p', { class: 'note' }, 'IPTV playlist (key included):'), mono(origin + '/iptv/playlist.m3u?key=' + key),
    h('p', { class: 'note' }, 'XMLTV guide:'), mono(origin + '/iptv/epg.xml?key=' + key),
    h('div', { class: 'row2' },
      h('button', { onclick: async () => { await api('/api/auth/key', { method: 'POST' }); renderSetup(); } }, 'Make a new access key'),
      h('button', { onclick: async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload(); } }, 'Log out'),
      h('button', { onclick: async () => { if (confirm('Remove the password? Anyone on your network will be able to open Videodyne.')) { await api('/api/auth', { method: 'DELETE' }); renderSetup(); } } }, 'Remove password')));
  return h('div', {}, rows);
}

/**
 * One screen for who can reach this server: the password and the access key an app uses instead of it, then
 * the addresses it answers on, whether other devices may connect, TLS, and what the internet sees. The
 * password was a heading of Settings while the network it protects had a tab of its own; they are one
 * screen because they answer one question - can I watch this away from home (plan SETUP Q2).
 */
async function tabAccess(body) {
  const au = await api('/api/auth/status');
  const apiKey = au.enabled ? (await api('/api/auth/key')).key : '';
  body.append(h('h3', { style: 'margin-top:0' }, 'Password and access key'), securityBlock(au.enabled, apiKey));
  await networkBlock(body);
}

/**
 * One screen for how a channel is built and how far back it can be rewound: the buffer and the on-demand
 * plays, the scheduling preferences, the stream size and the encoder (with this machine's own verdict), and
 * the sizes a channel is cut at. It is the screen that decides what ffmpeg is asked to do.
 */
async function tabPlayback(body) {
  const [s, hwi] = await Promise.all([api('/api/settings'), api('/api/hw')]);
  body.append(
    h('h3', { style: 'margin-top:0' }, 'Playback'),
    numField(s, 'pauseBufferMinutes', 'Pause / rewind buffer (minutes)', 'How far back you can pause or rewind live TV (0 = off, max 30). Kept in RAM on the server (about 20 MB per minute per watched channel).', { min: 0 }),
    numField(s, 'vodSessions', 'On-demand plays at once', 'How many on-demand plays this server may encode together, 1 to 8. Each one is an ffmpeg process here, like a watched channel; a film a browser can play directly never counts.', { min: 1 }),
    numField(s, 'uploadMbps', 'Upload speed (Mbps)', 'Remote on-demand playback uses 80% of this as its bitrate budget and picks the highest HLS ladder rung under it, 2 to 1000. LAN playback keeps the original file.', { min: 2 }),
    h('h3', {}, 'Smart scheduling'),
    boolField(s, 'autoDaypart', 'Schedule to suit the time of day', 'Uses your genres and age ratings: cartoons and family shows after school and on Saturday mornings, mature and horror late at night, factual by day. Soft preferences, so channels never run dry. Re-plans the schedule.'),
    boolField(s, 'eraAds', 'Match adverts to the era', 'A 1990s program gets 1990s adverts more often. Videodyne reads the year from the ad title or folder name ("1994", "1990s", "80s"). Ads with no year are unaffected.'),
    h('h3', {}, 'Video encoding'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Stream size'),
      h('select', { onchange: async (e) => { await put({ streamHeight: Number(e.target.value) }); renderSetup(); } },
        [[1080, '1080p (sharpest, about twice the CPU of 720p)'], [720, '720p (best picture)'], [576, '576p (about 30% less CPU per channel)'], [480, '480p (lightest)']].map(([v, l]) =>
          h('option', { value: v, selected: v === Number(s.streamHeight) }, l))),
      h('span', { class: 'note' }, 'Lower this if channels are slow to start or the server is busy with other apps (each step down is roughly a third less CPU per channel). 1080p needs a fast machine: plan on 6000 kbit/s per channel. Applies to channels as they start.')),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Hardware encoding'),
      h('select', { onchange: async (e) => { await put({ hwEncoder: e.target.value }); renderSetup(); } },
        [['auto', 'Automatic'], ['none', 'Off (CPU only)'], ['vaapi', 'Intel / AMD GPU (VAAPI)'], ['qsv', 'Intel GPU (Quick Sync)'], ['nvenc', 'NVIDIA (NVENC)'], ['amf', 'AMD GPU (AMF)']].map(([v, l]) => h('option', { value: v, selected: v === s.hwEncoder }, l)))),
    h('p', { class: 'note' }, 'Now: ' + hwi.note + ' Automatic tries what this machine has: VAAPI then NVENC in a container, NVENC, Quick Sync then AMF on Windows. Videodyne proves an encoder with a test encode first and falls back to the CPU if it does not work, so nothing here can break a channel. Applies from the next program.'),
    h('h3', {}, 'Channel building'),
    numField(s, 'minChannelMinutes', 'Minimum channel size (minutes)', 'A studio/genre needs this much content to get its own channel. Lower = more channels. 0 = every studio.'),
    numField(s, 'minTrackSeconds', 'Shortest radio track (seconds)', 'Radio skips anything shorter: a sting, a skit, an intro. 45 by default.'),
    numField(s, 'maxTrackSeconds', 'Longest radio track (seconds)', 'And anything longer: an hour-long mix, a whole DJ set. 900 (15 minutes) by default.'),
    boolField(s, 'tvGenreChannelsForAll', 'Genre channels for every TV show', 'By default only shows with no (big enough) studio go on genre channels. Turn on to put every show on its genre channels too.'),
    boolField(s, 'movieStudioChannels', 'Movie studio channels', 'e.g. a Warner Bros. film channel.'),
    numField(s, 'movieStudioMinFilms', 'Films needed for a studio channel', '', { min: 1 }),
    boolField(s, 'movieDecadeChannels', 'Movie decade channels', 'e.g. 1990s Cinema.'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'A title with two genres'),
      h('select', { onchange: async (e) => { await put({ channelOverlap: e.target.value }); renderSetup(); } },
        [['multi', 'Airs on every channel it fits'], ['single', 'Airs on one channel only']].map(([v, l]) => h('option', { value: v, selected: v === s.channelOverlap }, l))),
      h('span', { class: 'note' }, 'A film tagged Horror and Comedy is on both channels by default. On one channel only, it goes where its tag is rarest, so a small genre keeps it instead of a big one swallowing it.')),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'The same title in two libraries'),
      h('select', { onchange: async (e) => { await put({ duplicateItems: e.target.value }); renderSetup(); } },
        [['keep', 'Keep both copies'], ['oneCopy', 'Assign one copy'], ['preferLocal', 'Assign the folder copy']].map(([v, l]) => h('option', { value: v, selected: v === s.duplicateItems }, l))),
      h('span', { class: 'note' }, 'One copy is assigned and the other keeps its row, so a rescan and a setting changed back both find it again. The folder copy wins over a media server copy when both exist.')),
    h('p', { class: 'note' }, 'Changes rebuild the channels and re-plan everything that has not aired yet. Stream quality is set with environment variables (VIDEODYNE_WIDTH, VIDEODYNE_HEIGHT, VIDEODYNE_CRF).'));
}

// ---- the desktop app's own update channel ---------------------------------------------------------
// A browser tab has no shell to update, so nothing is drawn unless the window's preload bridge is there
// (desktop/preload.js). The sentence and the label of the one button come from the shell, which asks
// desktop/update.js - the wording is written once, where a test can read it, not twice.
const desktopUpdates = (window.videodyneDesktop && window.videodyneDesktop.updates) || null;
// The optional binaries: the shell can install one (desktop/deps.js), a browser tab cannot - so the whole
// Binaries section below is built from whichever bridge is present.
const desktopDeps = (window.videodyneDesktop && window.videodyneDesktop.deps) || null;
let drawDesktopUpdates = null; // the block on screen, fed by one subscription for the life of the page
if (desktopUpdates) desktopUpdates.onChange((snap) => { if (drawDesktopUpdates) drawDesktopUpdates(snap); });

function desktopUpdatesBlock() {
  const note = h('span', { class: 'note' }, '');
  const button = h('button', {});
  let snap = null;
  const draw = (next) => {
    if (next) snap = next;
    if (!snap) return;
    note.textContent = snap.panel.line;
    button.textContent = snap.panel.label || '';
    button.style.display = snap.panel.label ? '' : 'none';
    button.disabled = !!snap.panel.busy;
  };
  button.onclick = async () => {
    if (!snap || snap.panel.busy) return;
    button.disabled = true;
    const call = snap.panel.action === 'install' ? desktopUpdates.install
      : snap.panel.action === 'open' ? desktopUpdates.open : desktopUpdates.check;
    try { draw(await call()); } catch (e) { note.textContent = e.message; button.disabled = false; }
  };
  desktopUpdates.state().then(draw).catch((e) => { note.textContent = e.message; });
  drawDesktopUpdates = draw;
  return h('div', {}, h('h3', {}, 'Desktop app'),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Updates'), note),
    h('div', { class: 'row2' }, button));
}

// ---- Diagnostics: what this server is, and what it is missing - the tab a person opens when a channel will not play ----------------------------------------------
/** Where a found binary came from, in the words a person reads on the row. */
const WHERE_WORD = { env: 'set by the shell', profile: 'downloaded here', installer: 'installed by setup', path: 'on PATH' };

/**
 * The Binaries rows. A browser tab reads `/api/status` for the four lines and `GET /api/tools` for the
 * press that fetches a missing one; the desktop window asks the shell instead (`desktop/preload.js` ->
 * `desktop/deps.js`), because there the two things a person wants are where the binary came from and a
 * button that fetches the pinned build. `local` is the one predicate: a window pointed at another machine
 * installs through the server, on the machine that plays, and never beside itself.
 */
function binariesRows(bins, shell, served) {
  const status = h('p', { class: 'note' });
  const attachPress = (row, tool, id) => {
    const press = h('button', { class: 'sm', disabled: !!tool.installing, onclick: async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Installing…';
      status.className = 'note';
      status.textContent = `${tool.label}: fetching the build this server pins, and checking its digest…`;
      try { await api(`/api/tools/${id}/install`, { method: 'POST' }); if (setupTab === 'diagnostics') renderSetup(); }
      catch (err) { status.className = 'err'; status.textContent = err.message; e.target.disabled = false; e.target.textContent = `Install (${tool.mb} MB)`; }
    } }, tool.installing ? 'Installing…' : `Install (${tool.mb} MB)`);
    row.append(press, tool.error ? h('span', { class: 'err' }, tool.error) : null);
    // The server owns the clock: while it says `installing`, this row asks again, and the render that
    // replaces the row (installed, or the error it ended on) takes the question with it.
    if (tool.installing) setTimeout(() => { if (setupTab === 'diagnostics' && row.isConnected) renderSetup(); }, 3000);
  };
  const plain = (label, ok, what, id) => {
    const tool = id ? (served && served[id]) || null : null;
    const row = h('div', { class: 'row2' },
      h('label', { style: 'width:280px' }, label),
      h('span', { class: ok ? '' : label === 'ffmpeg' || label === 'ffprobe' ? 'err' : 'note' }, ok ? 'found' : what));
    // `installable` is the server's own answer to "would a press here succeed", so no page draws a button
    // the route would refuse; `installing` and `error` outlive a render, so the row has to keep asking.
    if (!tool || ok || !(tool.installable || tool.installing || tool.error)) return row;
    attachPress(row, tool, id);
    return row;
  };
  // The caption font's row sits with drawtext under Text and picture, so the same press is attached
  // where that row is drawn rather than beside the four binary rows.
  const fontRow = (font) => {
    const f = font || {};
    const ok = !!f.exists;
    const row = h('div', { class: 'row2' },
      h('label', { style: 'width:280px' }, 'Font'),
      h('span', { class: ok ? '' : 'err' }, ok ? f.file : `${f.file || 'not set'} - idents and captions lose their text`));
    const tool = served && served.font;
    if (!tool || ok || !(tool.installable || tool.installing || tool.error)) return row;
    attachPress(row, tool, 'font');
    return row;
  };
  if (!shell || !shell.local) {
    return {
      status, fontRow,
      rows: [
        plain('ffmpeg', bins.ffmpeg, 'missing - nothing can play', 'ffmpeg'),
        // one press fetches the pair (`src/tools.js` `locate()`), so only the row above carries the button
        plain('ffprobe', bins.ffprobe, 'missing - media cannot be measured'),
        plain('yt-dlp', bins.ytdlp, 'missing - adverts and music videos cannot download', 'ytdlp'),
        plain('Piper', bins.piper, 'missing - announcements are skipped', 'piper'),
      ],
    };
  }
  const rows = shell.rows.map((r) => {
    const button = h('button', { class: 'sm' }, 'Install');
    button.onclick = async () => {
      button.disabled = true;
      button.textContent = 'Installing…';
      status.className = 'note';
      status.textContent = `${r.label}: fetching the build this app pins (checked before it is used)…`;
      try {
        const answer = await desktopDeps.install([r.name]);
        if (answer.error) { status.className = 'err'; status.textContent = `Could not install ${answer.error}`; button.disabled = false; button.textContent = 'Try again'; return; }
        button.textContent = 'Installed';
        status.textContent = `${r.label} is installed. The server restarts to pick it up, then this page catches up.`;
        // the child re-reads its binaries at boot (src/server.js), so the row is only right after the restart
        setTimeout(() => { if (!document.body.contains(status)) return; renderSetup(); }, 6000);
      } catch (e) {
        status.className = 'err'; status.textContent = e.message; button.disabled = false; button.textContent = 'Try again';
      }
    };
    return h('div', { class: 'row2' },
      h('label', { style: 'width:280px' }, r.label),
      h('span', { class: r.present ? '' : 'err' }, r.present ? `found (${WHERE_WORD[r.where] || r.where})` : `missing - ${r.about}`),
      r.present ? null : button);
  });
  return { rows, status, fontRow };
}

// ---- Adverts on air: the spot this window's own picture is on, and the two presses that screen it ----
/**
 * What the picture in this window is on, asked of the channel's own encoder
 * (`GET /api/channels/:id/watching`, `src/adreview.js`): the spot's title, the channel it airs on, how
 * long it has been running and the level it airs at, with **Quieter** and **Remove from the pool** beside
 * it. The server owns every answer, and `at` is this player's own `currentTime`, so a pause keeps naming
 * the spot it stopped on rather than whatever is airing now.
 *
 * A press never touches the copy already being encoded: a level applies from the spot's next airing, and a
 * removal frees the slot for another spot. That is the one sentence under the buttons, because a listener
 * who expected the picture to go quiet this second would read silence as a press that failed.
 *
 * The block keeps the last spot it saw - a break ending while the panel is open is not an error - and it
 * stops asking the moment the dialog it was drawn in is gone, the way the binary rows do.
 */
function adReviewBlock() {
  const text = h('span', { class: 'note' }, 'nothing is playing in this window');
  const quieter = h('button', { class: 'sm', disabled: true }, 'Quieter (-3 dB)');
  const remove = h('button', { class: 'sm', disabled: true }, 'Remove from the pool');
  const box = h('div', {},
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Adverts on air'), text),
    h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, ''), quieter, remove),
    h('p', { class: 'note' }, 'A press applies from this spot\'s next airing: nothing is downloaded and nothing is re-made. Remove takes it off every channel and deletes the file.'));
  let seen = null;   // the last spot this window was on: kept through the break's end, replaced by the next one
  let timer = null;

  const setLine = (value, cls = 'note') => { text.className = cls; text.textContent = value; };
  const draw = () => {
    quieter.disabled = remove.disabled = !seen || seen.removed || S.playingVod != null;
    if (S.playingVod != null) return setLine('On demand has no adverts to screen.');
    if (S.playing == null) return setLine('Nothing is playing in this window.');
    if (!seen) return setLine('No advert has aired on this window yet.');
    const level = seen.removed ? 'removed from the pool' : seen.gain ? `${seen.gain} dB` : 'at its own level';
    const where = seen.onAir ? `${seen.channel} · ${Math.max(0, Math.round(seen.elapsed))}s in` : `last seen on ${seen.channel}, not on air now`;
    setLine(`${seen.title} · ${where} · ${level}${seen.onAir && video.paused ? ' · paused on this spot' : ''}`, seen.removed ? 'note' : '');
  };

  const act = async (what) => {
    const id = seen?.id;
    if (id == null) return;
    if (what === 'remove' && !confirm(`Take "${seen.title}" out of the pool for good? It stops airing on every channel and its file is deleted.`)) return;
    quieter.disabled = remove.disabled = true;
    try {
      if (what === 'gain') {
        const r = await api(`/api/ads/${id}/gain`, { method: 'POST', body: { channel: S.playing } });
        seen = { ...seen, gain: r.gain };
        say(`"${seen.title}" airs ${Math.abs(r.gain)} dB quieter from its next airing`);
      } else {
        await api(`/api/ads/${id}?channel=${encodeURIComponent(S.playing ?? '')}`, { method: 'DELETE' });
        seen = { ...seen, removed: true };
        say(`"${seen.title}" is out of the pool`);
      }
    } catch (e) { return setLine(e.message, 'err'); }
    draw();
  };
  quieter.onclick = () => act('gain');
  remove.onclick = () => act('remove');

  const poll = async () => {
    if (!box.isConnected || setupTab !== 'diagnostics') { clearInterval(timer); timer = null; return; }
    const id = S.playing;
    if (id == null || S.playingVod != null) return draw();
    try {
      const w = await api(`/api/channels/${id}/watching?at=${Math.max(0, Number(video.currentTime) || 0).toFixed(2)}`);
      if (w.ad) seen = { ...w.ad, channel: w.channel?.name || `channel ${id}`, onAir: true, elapsed: w.at - (w.onSince ?? w.at) };
      else if (seen) seen = { ...seen, onAir: false };
    } catch { /* the channel went away: what this window last saw still stands */ }
    if (id === S.playing) draw(); // the channel did not change while the answer was on its way
  };
  timer = setInterval(poll, 3000);
  // the block is appended after this function returns: a first poll now would see isConnected false and stop
  queueMicrotask(poll);
  return box;
}

async function tabDiagnostics(body) {
  const [st, served, devs, chans] = await Promise.all([api('/api/status'), api('/api/tools').catch(() => null), api('/api/devices').catch(() => ({ devices: [] })), api('/api/channels?all=1').catch(() => [])]);
  const bins = st.binaries || {};
  // one request to the shell, and only where there is a shell to ask
  const shell = desktopDeps ? await desktopDeps.state().catch(() => null) : null;
  const row = (label, value, cls = '') => h('div', { class: 'row2' },
    h('label', { style: 'width:280px' }, label), h('span', { class: cls }, value));
  const binaries = binariesRows(bins, shell, served);
  const minutes = Math.round((st.uptimeSeconds || 0) / 60);
  // What the pause/rewind buffer holds at the height in use: a 1080p channel costs twice a 720p one, so
  // the count is the thing worth reading before blaming the channel (src/hw.js `bufferVerdict`).
  const buf = st.buffer;
  const bufferText = !buf ? 'not measured'
    : `${buf.channels == null ? 'rewind off' : `${buf.channels} channel${buf.channels === 1 ? '' : 's'} for a ${buf.minutes}-minute rewind`} at ${buf.height}p · ${Math.round(buf.bytes / 1048576)} MB of buffer space`;
  body.append(
    h('h3', { style: 'margin-top:0' }, 'Server'),
    row('Version', `${st.version} · up ${minutes < 1 ? 'less than a minute' : `${minutes} min`} · ${st.memoryMB} MB`),
    row('Node', st.node || 'unknown', st.node ? '' : 'note'),
    row('Listening on', `${st.host || 'unknown'}${st.port ? `:${st.port}` : ''}`),
    row('CPU load', `${(st.load || []).join(' · ')} across ${st.cpus} cores`),
    row('Database', st.sqlite === false ? 'node:sqlite cannot open a database' : 'node:sqlite is working', st.sqlite === false ? 'err' : ''),
    row('Database file', st.dbPath || 'unknown', st.dbPath ? '' : 'note'),
    h('h3', {}, 'Text and picture'),
    binaries.fontRow(st.font),
    row('drawtext', st.drawtext === true ? 'in this ffmpeg build' : st.drawtext === false
      ? 'missing from this ffmpeg build - idents and captions lose their text' : 'not checked yet',
    st.drawtext === false ? 'err' : st.drawtext ? '' : 'note'),
    row('Encoder', st.encoder || 'unknown'),
    row('Stream height', `${st.streamHeight}p`),
    row('Live buffer', bufferText, buf && !buf.note ? '' : 'note'),
    h('h3', {}, 'Binaries'),
    ...binaries.rows,
    binaries.status,
    h('h3', {}, 'Right now'),
    row('Scanning', st.scanning || 'idle'),
    // A music channel resolves each video just before it airs (`src/youtube.js`), so a refusal is not a broken
    // channel: that block airs the test card. The count and the last reason are the only place that says so, and
    // a stale count is cleared by restarting the server, which resolves again.
    row('YouTube resolves', st.yt && st.yt.failed
      ? `${st.yt.failed} failed since start-up — ${st.yt.reason || 'no reason given'}`
      : 'none have failed', st.yt && st.yt.failed ? 'err' : ''),
    // A channel with nothing in it read '0' and nothing else, so the four faults behind one - a dead stream, a
    // switched-off source, a source never probed, a source with nothing scanned - all looked alike. The Channels
    // tab carries the sentence on the row; this repeats the last of them, where somebody debugging looks first.
    (() => {
      const empty = (Array.isArray(chans) ? chans : []).filter((c) => !c.item_count);
      if (!empty.length) return row('Empty channels', 'none');
      const last = empty[empty.length - 1];
      return row('Empty channels', `${empty.length}, the last is ${last.name} — ${last.why || 'no reason recorded'}`, 'note');
    })(),
    // A bare count says a channel has viewers and nothing about who they are; the paired devices name
    // themselves (`src/devices.js` `last_channel`, written once a minute), so a face is given where the
    // server has one and the count stands where it does not - an IPTV player holds the shared key and is
    // no row at all.
    row('Channels on air', (st.broadcasters || []).length
      ? st.broadcasters.map((c) => {
        const who = (devs.devices || [])
          .filter((d) => String(d.last_channel) === String(c.channel) && Date.now() - Number(d.last_seen) < 120000)
          .map((d) => d.name || `device ${d.id}`);
        return `${c.name} (${c.viewers} watching${who.length ? `: ${who.join(', ')}` : ''})`;
      }).join(', ')
      : 'none'),
    // How each channel's encoder is keeping up (`src/encoder-speed.js`). A starved encoder is the one fault
    // that shows on screen as the picture stopping, so it reads here as the rate, the worst rate since start
    // and how long it has been behind - not as a line somebody has to go and find in a log.
    row('Encoder speed', (st.broadcasters || []).filter((c) => c.encoder && c.encoder.speed != null).length
      ? st.broadcasters.filter((c) => c.encoder && c.encoder.speed != null).map((c) => {
        const e = c.encoder;
        const rate = `${e.speed.toFixed(2)}x${e.worst != null && e.worst < e.speed - 0.02 ? ` (worst ${e.worst.toFixed(2)}x)` : ''}`;
        return e.behind
          ? `${c.name}: ${rate}, behind for ${e.behindSeconds} s - the machine is too busy for it`
          : `${c.name}: ${rate}`;
      }).join(', ')
      : 'not reported yet', (st.broadcasters || []).some((c) => c.encoder && c.encoder.behind) ? 'err' : ''),
    h('p', { class: 'note' }, shell && shell.local
      ? 'Install fetches the build this app pins, checks its digest, and restarts the server to pick it up. Only the encoder is required for a channel to play: every other row costs the feature it names, never the channel. The encoder is chosen at start-up and proven with a real test encode, so the CPU is used whenever the GPU refuses the job.'
      : served
        ? 'Install fetches the build this server pins and checks its digest before it is used, and an installed copy is picked up without a restart. The encoder row installs ffmpeg and ffprobe together, the Font row installs the caption font, and a channel already on air keeps the binaries it started with. Point FFMPEG_PATH, FFPROBE_PATH or YTDLP_PATH at your own copy instead, and restart, if you would rather. A missing one costs that one feature, never the channel, and the encoder is chosen at start-up and proven with a real test encode, so the CPU is used whenever the GPU refuses the job.'
        : 'Install a missing binary, or point FFMPEG_PATH, FFPROBE_PATH or YTDLP_PATH at it and restart: a missing one costs that one feature, never the channel. The encoder is chosen at start-up and proven with a real test encode, so the CPU is used whenever the GPU refuses the job.'),
  );
  if (buf && buf.note) body.append(h('p', { class: 'note' }, buf.note));
  // The spot the picture is on, and the two presses a listener wants while a break they do not like is
  // airing: the answer comes from this channel's own encoder (src/adreview.js)
  body.append(adReviewBlock());
  // The desktop app's own update channel: it lived on Settings while that tab held everything, and it
  // belongs where a person looks when a channel will not play, which is this tab.
  if (desktopUpdates) body.append(desktopUpdatesBlock());
}

// ---- Access, part 2: what this connection actually is - the half of "can I watch this away from home" that only the network can answer --------------
/**
 * The addresses to type, and the one thing this server cannot see for itself: the public address. That
 * question is asked only when the button is pressed (`POST /api/network/lookup`, `src/network.js`), so
 * drawing this block costs no call out, and an empty `VIDEODYNE_ECHO_URL` leaves the public row out rather
 * than failing. Nothing here changes a setting: it reports, and the routes are in `docs/REMOTE.md`.
 */
async function networkBlock(box) {
  // Its own pane: "Ask the internet" redraws this block, and Access draws the password and key above it,
  // so a redraw into the tab's body would take the key with it.
  const pane = h('div', {});
  box.append(pane);
  // The desktop window can put this server on the network; a browser tab cannot, and says so instead of
  // offering a switch that would change nothing. `r` is the shell's own answer, measured on this machine.
  const desk = (window.videodyneDesktop && window.videodyneDesktop.reach) || null;
  // The HTTPS listener the window can serve itself (#259): a browser tab has no child to tell, so this
  // stays null there and the TLS section keeps the sentence it has today.
  const tlsDesk = (window.videodyneDesktop && window.videodyneDesktop.tls) || null;
  let r = null;
  let t = null;
  try { r = desk ? await desk.state() : null; } catch { r = null; }
  try { t = tlsDesk ? await tlsDesk.state() : null; } catch { t = null; }
  // A verdict nobody took is not the sentence "nothing answered", so it is taken once before drawing.
  if (r && r.embedded && !r.checked) { try { r = await desk.check(); } catch { /* the snapshot stands */ } }
  const draw = (n, error) => {
    // Where the server answers, from the bind it was started with: `/api/network` reports it (src/network.js
    // `describe`) because the addresses a machine holds and the ones it serves are two different lists.
    const loopbackBind = () => !n.bind || /^(127\.|::1$|localhost$)/.test(n.bind);
    const row = (label, value, cls = '') => h('div', { class: 'row2' },
      h('label', { style: 'width:280px' }, label), h('span', { class: cls }, value));
    const copyButton = (text) => {
      const b = h('button', { class: 'sm' }, 'Copy');
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Select it'; }
      };
      return b;
    };
    // An app gets the access key without anyone copying 32 characters (src/auth.js `/api/pair/start`): the
    // panel shows eight characters and the address to type them at, and both die on their own.
    const pairCard = () => {
      const out = h('div', {});
      const msg = h('p', { class: 'note' });
      const btn = h('button', { class: 'sm' }, 'Pair a device');
      // The addresses are the machine's, the bind is the server's: handing out an address the server is not
      // answering on is how a phone ends up saying nothing is listening, so a loopback bind pairs nothing.
      // The server ranks them too (`pair`, src/network.js): a VPN or a hypervisor switch sorts behind the
      // physical NIC, and an older server that sends no ranking falls back to the first row as before (#193).
      const address = loopbackBind() || !n.lan.length ? '' : (n.pair?.url || n.lan[0].url);
      let timer = null;
      const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
      const show = (p) => {
        const clock = h('span', { class: 'note' });
        const tick = () => {
          if (!clock.isConnected) return stop(); // the tab was redrawn: nothing here owns the interval
          const left = Math.max(0, Math.round((p.expiresAt - Date.now()) / 1000));
          clock.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : 'expired';
          if (left <= 0) stop();
        };
        stop();
        tick();
        timer = setInterval(tick, 1000);
        out.replaceChildren(
          h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'PIN'),
            h('code', { style: 'font-size:22px;letter-spacing:2px' }, `${p.pin.slice(0, 4)}-${p.pin.slice(4)}`), clock,
            h('button', { class: 'sm', onclick: async () => { stop(); out.replaceChildren(); await api('/api/pair', { method: 'DELETE' }).catch(() => {}); } }, 'Cancel')),
          h('p', { class: 'note' }, 'Type that in the app with the address above. It works once, for five minutes, and what the app gets is a key of its own - the device appears in the list below, and that row is what Remove takes away.'));
      };
      btn.disabled = !address;
      btn.onclick = async () => {
        btn.disabled = true;
        msg.className = 'note';
        msg.textContent = 'Preparing…';
        try { const p = await api('/api/pair/start', { method: 'POST' }); msg.textContent = ''; show(p); } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
        btn.disabled = false;
      };
      return h('div', {},
        h('h3', {}, 'Pair a device'),
        h('p', { class: 'note' }, address
          ? `The app needs this address and eight characters, so nothing has to be copied by hand. Server address: ${address}`
          : 'The app needs an address on your network, and this server is answering on this computer only: turn on "Let other devices connect" (or set VIDEODYNE_HOST=0.0.0.0, docs/REMOTE.md), then pair.'),
        h('div', { class: 'row2' }, btn, h('span', { class: 'note' }, 'The PIN is spent by the first device that types it.')),
        out, msg);
    };
    // The bind switch and the answer to it: `r.urls` are the addresses this machine holds, `r.reachable` the
    // ones that answered a request sent from here. Only the desktop window can offer it (preload.js `reach`).
    const reachBlock = () => {
      if (!desk || !r || !r.embedded) return null;
      const msg = h('p', { class: 'note' });
      const say = (s) => {
        r = s || r;
        if (!r.on) { msg.className = 'note'; msg.textContent = 'Off: this server answers on this computer only, so a phone cannot reach it.'; return; }
        if (r.checking) { msg.className = 'note'; msg.textContent = 'Checking…'; return; }
        if (!r.checked) { msg.className = 'note'; msg.textContent = ''; return; }
        if (r.reachable.length) { msg.className = 'note'; msg.textContent = `Reachable at ${r.reachable.join(', ')}`; return; }
        msg.className = 'err';
        msg.textContent = r.urls.length
          ? `Bound, but nothing answered on ${r.urls.join(', ')}: Windows Firewall is the usual reason. Allow Videodyne on private networks, then press Check again.`
          : 'This machine has no network address, so there is nothing outside it to reach: connect it to your network first.';
      };
      const box = h('input', { type: 'checkbox', checked: r.on });
      box.onchange = async () => {
        box.disabled = true;
        msg.className = 'note';
        msg.textContent = 'Restarting the server to apply it, about ten seconds…';
        try { say(await desk.set(box.checked)); } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
        box.checked = !!(r && r.on);
        box.disabled = false;
      };
      const again = h('button', { class: 'sm' }, 'Check again');
      again.onclick = async () => {
        again.disabled = true;
        msg.className = 'note';
        msg.textContent = 'Checking…';
        try { say(await desk.check()); } catch { /* the last snapshot stands */ }
        again.disabled = false;
      };
      say(r);
      return h('div', {},
        h('h3', {}, 'Other devices'),
        h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, box, ' Let other devices connect'), again),
        h('p', { class: 'note' }, 'On: this server answers on this computer\'s network address, so a phone, a TV or another machine on your network can reach it. Applying it restarts the server, so every channel stops for about ten seconds. Off is the default, and a browser tab cannot change it there: the answer is VIDEODYNE_HOST=0.0.0.0 in .env (docs/REMOTE.md).'),
        msg);
    };
    // The HTTPS listener this window's own server can serve (#259). The same shape as the bind switch
    // above - drawn only where the shell reports an embedded server - and every change is saved by the shell,
    // which restarts the child only when the pair or port it would be handed changed (desktop/main.js
    // `setTls`, desktop/tls.js `needsRestart`), because the child reads the three names when it starts.
    const tlsBlock = () => {
      if (!tlsDesk || !t || !t.embedded) return null;
      const msg = h('p', { class: 'note' });
      const say = (s) => {
        t = s || t;
        if (!t.requested) { msg.className = 'note'; msg.textContent = 'Off: the app serves the plaintext listener alone, as it always has.'; return; }
        if (!t.on) { msg.className = 'err'; msg.textContent = `Asked for HTTPS, but ${t.reason}. Choose the two files below, or press "Open the tls folder" and drop them in it - a certificate the phone will trust names the address it dials and comes from a provider or your own CA (docs/CONNECT.md, step 4).`; return; }
        msg.className = 'note';
        msg.textContent = `On: the app also answers https on port ${t.port}. The row above is the certificate the server read.`;
      };
      const apply = async (want) => {
        msg.className = 'note';
        msg.textContent = 'Applying it. A changed pair or port restarts the server, about ten seconds…';
        try { t = await tlsDesk.set(want); draw(await api('/api/network'), null); } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
      };
      const field = (label, key, width = '420px') => {
        const input = h('input', { type: 'text', value: t[key], style: `width:${width}` });
        input.onchange = () => apply({ [key]: input.value });
        return h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, label), input);
      };
      // A path is picked, not typed, where the machine can: the default folder sits under the profile
      // (`%APPDATA%` on Windows, which Explorer hides), and a certificate client writes the pair wherever
      // it likes. The dialog is the shell's, and an empty answer is a cancel - the field keeps its path.
      const pickField = (label, key) => {
        const input = h('input', { type: 'text', value: t[key], style: 'width:420px' });
        input.onchange = () => apply({ [key]: input.value });
        const pick = h('button', { class: 'sm' }, 'Choose…');
        pick.onclick = async () => {
          pick.disabled = true;
          try {
            const file = await tlsDesk.browse(key);
            if (file) { input.value = file; await apply({ [key]: file }); }
          } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
          pick.disabled = false;
        };
        return h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, label), input, pick);
      };
      // The folder the two defaults name, made and revealed: the sentence beside the switch says "put the
      // pair there", and this is the press that makes that possible without hunting through a hidden profile.
      const open = h('button', { class: 'sm' }, 'Open the tls folder');
      open.onclick = async () => {
        open.disabled = true;
        try {
          const r = await tlsDesk.folder();
          if (r && r.error) { msg.className = 'err'; msg.textContent = r.error; }
          else { msg.className = 'note'; msg.textContent = `Opened ${r.path}. Put cert.pem and key.pem there, or use Choose… if your certificate client keeps them elsewhere.`; }
        } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
        open.disabled = false;
      };
      const box = h('input', { type: 'checkbox', checked: t.requested });
      box.onchange = () => apply({ on: box.checked });
      say(t);
      return h('div', {},
        h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, box, ' Serve HTTPS too'), msg),
        pickField('Certificate', 'cert'),
        pickField('Key', 'key'),
        field('Port', 'port', '110px'),
        h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Pair folder'), open),
        h('p', { class: 'note' }, 'Both files, or neither: the app hands the pair to its own server, and a pair it cannot read leaves the switch off instead of stopping the server. The default is the "tls" folder inside the profile this app keeps its settings in; Choose… takes the pair from wherever your certificate client put it. A browser tab, a container and a headless server take the same three as VIDEODYNE_TLS_CERT, VIDEODYNE_TLS_KEY and VIDEODYNE_TLS_PORT, and a key that does not match its certificate is the server\'s own error at start-up, in its log.'));
    };
    // Who is paired (plan `102-devr`): a device's row is its credential, so this table is the list of
    // clients that can reach this server, with the press that takes one away and leaves the rest paired.
    // The shared key is the row under it, read-only, because IPTV players, the tuner and a client paired
    // before this version still use it - and its Remove is the rotation that already existed.
    const devicesCard = () => {
      const box = h('div', {});
      const msg = h('p', { class: 'note' });
      const kindOf = (ua) => {
        const s = String(ua || '').toLowerCase();
        if (/okhttp|android/.test(s)) return 'Android';
        if (/roku/.test(s)) return 'Roku';
        if (/iphone|ipad|cfnetwork|darwin/.test(s)) return 'iPhone / iPad';
        if (/electron/.test(s)) return 'Desktop app';
        if (/mozilla|firefox|chrome|safari/.test(s)) return 'Browser';
        return ua ? 'App' : 'Unknown device';
      };
      const ago = (t) => {
        if (!t) return '—';
        const s = Math.round((Date.now() - t) / 1000);
        if (s < 60) return 'just now';
        if (s < 3600) return `${Math.round(s / 60)} min ago`;
        if (s < 86400) return `${Math.round(s / 3600)} h ago`;
        return `${Math.round(s / 86400)} d ago`;
      };
      const channelName = (id) => (S.allChannels || []).find((c) => String(c.id) === String(id))?.name || '';
      const remove = async (d) => {
        if (!confirm(`Un-pair "${d.name || kindOf(d.ua)}"? It cannot watch again until it pairs, and no other device is touched.`)) return;
        try {
          await api(`/api/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
          msg.className = 'note'; msg.textContent = 'Removed. That device is refused on its next request.';
          load();
        } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
      };
      const draw = (list) => {
        const rotate = h('button', { class: 'sm danger' }, 'Make a new key');
        rotate.onclick = async () => {
          if (!confirm('Make a new access key? Every client that uses the key - IPTV playlists, the tuner and every device in the table above - is refused until it is given the new one.')) return;
          try {
            const r = await api('/api/auth/key', { method: 'POST' });
            msg.className = 'note';
            msg.textContent = `A new key was made (${String(r.key).slice(0, 8)}…). Pair the devices you want again.`;
            load();
          } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
        };
        const rows = list.map((d) => {
          const name = h('input', { type: 'text', value: d.name || '', placeholder: kindOf(d.ua), style: 'width:170px', title: 'What this device is called on this screen. Clear it to fall back to what its own user-agent says.', onchange: async (e) => {
            try {
              await api(`/api/devices/${encodeURIComponent(d.id)}`, { method: 'PATCH', body: { name: e.target.value } });
              msg.className = 'note'; msg.textContent = e.target.value.trim() ? 'Renamed.' : 'Name cleared.';
            } catch (err) { msg.className = 'err'; msg.textContent = err.message; }
          } });
          const ch = channelName(d.last_channel);
          return h('tr', {},
            h('td', {}, name),
            h('td', {}, kindOf(d.ua)),
            h('td', {}, ago(Number(d.created))),
            h('td', {}, ago(Number(d.last_seen) || Number(d.created))),
            h('td', { class: 'note' }, d.last_ip || '—'),
            h('td', {}, ch || (d.last_channel ? `channel ${d.last_channel}` : '—')),
            h('td', {}, h('button', { class: 'sm danger', onclick: () => remove(d) }, 'Remove')));
        });
        box.replaceChildren(
          h('h3', {}, 'Paired devices'),
          h('p', { class: 'note' }, 'Every app that redeemed a pairing PIN, newest seen first: what it is called, what kind it is, when it paired, when it last asked for something, the address it asked from and what it is watching. Remove closes that one device - its next request is a 401 and it pairs again - and touches no other row.'),
          list.length
            ? h('table', {}, h('tr', {}, ['Name', 'Kind', 'Paired', 'Last seen', 'Address', 'Watching', ''].map((t) => h('th', {}, t))), rows)
            : h('p', { class: 'note' }, 'No device has paired yet. Pair one above and it appears here.'),
          h('h3', {}, 'Shared access key'),
          h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'What it is still for'),
            h('span', { class: 'note' }, 'IPTV players and the tuner, which have no pairing screen, and any app paired before this version - it opens everything, exactly as it always did.')),
          h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Un-pair everything'), rotate,
            h('span', { class: 'note' }, 'Makes a new key and closes every device in the table above.')),
          msg);
      };
      const load = async () => {
        try { draw((await api('/api/devices')).devices); }
        catch (e) { box.replaceChildren(h('h3', {}, 'Paired devices'), h('p', { class: 'err' }, e.message)); }
      };
      box.append(h('h3', {}, 'Paired devices'), h('p', { class: 'note' }, 'Reading…'));
      load();
      return box;
    };
    const look = h('button', { class: 'sm' }, n.echo.enabled ? 'Ask the internet' : 'No echo URL');
    look.disabled = !n.echo.enabled;
    look.onclick = async () => {
      look.disabled = true;
      look.textContent = 'Asking…';
      try { draw(await api('/api/network/lookup', { method: 'POST' }), null); } catch (e) { draw(n, e.message); }
    };
    const pub = n.public;
    const verdict = !n.echo.enabled
      ? 'No echo URL is configured (VIDEODYNE_ECHO_URL is empty), so the public address is not looked up. Everything above still answers.'
      : !pub ? 'Not looked up yet. The button asks the one configured URL what address the internet sees; nothing is asked until you press it.'
        : pub.kind === 'cgnat' ? `${pub.address} is carrier-grade NAT: the address is shared with other customers, so a forwarded port on it is not one you can rely on - a tunnel is the documented route for this (docs/REMOTE.md, Route B).`
          : pub.kind === 'private' ? `${pub.address} is a private address, so the echo URL is answering from inside your own network rather than from the internet.`
            : `${pub.address} is a public address${pub.changed === true ? `, and it changed since the last look (${pub.previous})` : pub.changed === false ? ', unchanged since the last look' : ''}.`;
    const nodes = [
      pairCard(),
      devicesCard(),
      reachBlock(),
      h('h3', {}, 'On this network'),
      ...(n.lan.length
        ? n.lan.map((lan) => h('div', { class: 'row2' },
          h('label', { style: 'width:280px' }, lan.iface), h('span', {}, lan.url), copyButton(lan.url)))
        : [h('p', { class: 'note' }, 'No address on this network: this machine has none outside itself (docs/REMOTE.md).')]),
      // The same machine's v6 rows, under the v4 ones: on a house with no v4 outside itself these are the
      // only addresses there are to type, and a server from before the field existed simply sends none.
      ...(n.lan6 || []).map((lan6) => h('div', { class: 'row2' },
        h('label', { style: 'width:280px' }, lan6.iface), h('span', {}, lan6.url), copyButton(lan6.url))),
      // The rows above are the machine's addresses; this line is the one that says whether the server answers
      // on them at all, which is the difference between a mistyped address and nothing listening.
      loopbackBind() && h('p', { class: 'note' }, desk && r && r.embedded
        ? 'The server is bound to this computer, so those addresses answer nobody else: turn on "Let other devices connect" above.'
        : `The server is bound to ${n.bind || 'loopback'}, so those addresses answer nobody else: set VIDEODYNE_HOST=0.0.0.0 and restart it (docs/REMOTE.md).`),
      h('h3', {}, 'TLS'),
      row('Certificate', n.tls && n.tls.on
        ? `on - ${n.tls.subject}, ${n.tls.expiresInDays} day${n.tls.expiresInDays === 1 ? '' : 's'} left, port ${n.tls.port}`
        : 'off - https is not being served', n.tls && n.tls.on ? '' : 'note'),
      tlsBlock(),
      h('h3', {}, 'From the internet'),
      row('Public address', pub
        ? `${pub.address}${pub.changed === true ? ' (changed)' : pub.changed === false ? ' (unchanged)' : ''}`
        : n.echo.enabled ? 'not looked up yet' : 'not looked up - no echo URL', pub ? '' : 'note'),
      pub && pub.url ? h('div', { class: 'row2' },
        h('label', { style: 'width:280px' }, 'Type this'), h('span', {}, pub.url), copyButton(pub.url)) : null,
      row('Last look', pub && pub.seenAt ? new Date(pub.seenAt).toLocaleDateString([], { day: 'numeric', month: 'short' }) + '  ' + hm(pub.seenAt / 1000) : '-', pub ? '' : 'note'),
      h('div', { class: 'row2' }, h('label', { style: 'width:280px' }, 'Ask again'), look),
      h('p', { class: 'note' }, verdict),
      pub && pub.note ? h('p', { class: 'note' }, pub.note) : null,
      error ? h('p', { class: 'err' }, error) : null,
      h('p', { class: 'note' }, 'A phone on mobile data is the only proof that any of this works from outside. Nothing here changes a setting.'),
    ];
    pane.replaceChildren(...nodes.filter(Boolean));
  };
  draw(await api('/api/network'), null);
}

const THEMES = [
  ['classic', 'Classic', ['#050b2a', '#1a3a9c', '#ffd400', '#3fd0ff']],
  ['vintage', 'Vintage', ['#1b110a', '#8a5226', '#f3d9a0', '#e9a64f']],
  ['90s', '90s', ['#12082b', '#0aa3b5', '#fff200', '#ff4fd8']],
  ['modern', 'Modern', ['#0e0f13', '#22252f', '#4c8dff', '#e8eaf0']],
  ['aero', 'Aero', ['#0b3a5e', '#63b9ec', '#fff0a0', '#d4eefc']],
  ['teletext', 'Teletext', ['#000000', '#0000c8', '#ffff00', '#00ffff']],
  ['synthwave', 'Synthwave', ['#0b021d', '#3a1a7a', '#ff2a6d', '#05d9e8']],
  ['satellite', 'Satellite (classic)', ['#c8dcf4', '#1d3fae', '#ffd90f', '#1c2672']],
  ['satellite-hd', 'Satellite HD', ['#0a2a6e', '#2f6fc4', '#ffd90f', '#ffffff']],
];
/**
 * The one thing this browser remembers, and the theme it draws: both are stored in `localStorage`, not on
 * the server, so a television and a laptop can look different. The last section of Presentation.
 */
function appearanceBlock(body) {
  const cur = document.documentElement.dataset.theme;
  body.append(
    h('h3', {}, 'Behavior'),
    h('div', { class: 'row2' }, h('label', {}, h('input', { type: 'checkbox', checked: autoFullscreen(), onchange: (e) => remember('autofs', e.target.checked ? '1' : '0') }), ' Go fullscreen when I select a program'),
      h('span', { class: 'note' }, 'Off: the channel plays in the small preview and you press Enter on it again (or F) for fullscreen.')),
    h('h3', {}, 'Theme'), h('p', { class: 'note' }, 'Behavior and theme are remembered in this browser.'),
    h('div', { class: 'themes' }, THEMES.map(([id, name, sw]) => h('button', {
      class: `theme ${id === cur ? 'on' : ''}`,
      onclick: () => { document.documentElement.dataset.theme = id; remember('theme', id); renderSetup(); },
    }, h('div', { class: 'swatch' }, sw.map((c) => h('i', { style: `background:${c}` }))), name))));
}

// ------------------------------------------------------------------ boot
async function gate() {
  const st = await fetch('/api/auth/status').then((r) => r.json()).catch(() => ({ enabled: false }));
  if (!st.enabled || st.authed) return;
  await new Promise((done) => {
    const pw = h('input', { type: 'password', placeholder: 'Password', autofocus: true });
    const err = h('div', { class: 'note', style: 'min-height:1.4em;color:#ff8a8a' });
    const go = async () => {
      try { await api('/api/auth/login', { method: 'POST', body: { password: pw.value } }); $('#modal').classList.add('hidden'); done(); }
      catch (e) { err.textContent = e.message; pw.select(); }
    };
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); e.stopPropagation(); });
    const m = $('#modal');
    m.classList.remove('hidden');
    m.replaceChildren(h('div', { class: 'dlg', style: 'padding:24px;max-width:360px;height:auto;text-align:center' },
      h('img', { src: '/img/logo.png', alt: 'Videodyne', style: 'height:48px;margin-bottom:12px' }), h('p', {}, 'This Videodyne is password protected.'), pw, err, h('button', { onclick: go }, 'Log in')));
    setTimeout(() => pw.focus(), 50);
  });
}
gate().then(async () => { await loadGuide(false); await refreshLogoJob().catch(() => {}); }).catch((e) => { $('#guide').textContent = 'Failed to load guide: ' + e.message; });
