// The station page: one box per song for every music and radio channel, on its own scale.
//
// Pure arithmetic, so `test/guide-band.test.js` can drive it with node --test and nothing here
// touches the DOM, a timer or the network. `public/app.js` owns the drawing; this module owns
// which channels are stations, which chips draw the page, and where each song box sits at
// MUSIC_PX = 24 px per minute.
//
// The page's window is `now - 15m ... now + 2h`, and 15-minute ticks mark its axis. A programme
// with no track list in the window falls back to its own half-hour box so a row is never blank.

/** px per minute on the station page's own axis; a television page stays at PX = 5. */
export const MUSIC_PX = 24;
/** Seconds between the station page's axis ticks (15 minutes). */
export const BAND_TICK = 15 * 60;
/** The station page starts 15 minutes before now. */
export const BAND_BEFORE = 15 * 60;
/** The station page ends 2 hours after now. */
export const BAND_AFTER = 2 * 3600;

/** A channel's medium, by the same rule the chips use: the server's answer, or its kind. */
export const mediumOf = (c) => (c && (c.medium || c.kind)) || '';

/** A music or radio station: a page of its own, never a row under another chip. */
export const isStation = (c) => mediumOf(c) === 'music' || mediumOf(c) === 'radio';

/** The two chips whose page is the station page. */
export const STATION_FILTERS = ['music', 'radio'];

/** Whether a filter id draws the station page rather than the television grid. */
export function isStationPage(filterId) {
  return STATION_FILTERS.includes(filterId);
}

/** music/radio channels, by the same rule the filter chips use. */
export function bandChannels(channels) {
  return (channels || []).filter(isStation);
}

/** Where a time sits on the station page, in px from the left of its tracks column. */
export function musicX(at, from, px = MUSIC_PX) {
  return (at - from) / 60 * px;
}

/** The one now line: the page and its cells share one scroll container, so this x is the same for every row. */
export function musicNowX(now, from, px = MUSIC_PX) {
  return musicX(now, from, px);
}

/**
 * One programme entry's boxes across the band's window.
 *
 * A track list (`entry.trk`) gives one box per track, with its times clipped to the window;
 * with no track list in the window, the programme's half-hour entry is one box instead.
 * Each box carries `p` (programme id), `t` (the track's start, or the programme's start on a
 * fallback), `title`, its clipped `start`/`end`, and its `left`/`width` in px at `px` per minute.
 */
export function bandCells(entry, from, to, px = MUSIC_PX) {
  if (!entry) return [];
  const box = (start, end, title, p, t) => {
    const a = Math.max(Number(start) || 0, from), b = Math.min(Number(end) || 0, to);
    if (!(b > a)) return null;
    return { p, t, title, start: a, end: b, left: (a - from) / 60 * px, width: (b - a) / 60 * px };
  };
  const trk = Array.isArray(entry.trk) ? entry.trk : [];
  const cells = trk.map((x) => box(x[0], x[1], x[2], entry.id, x[0])).filter(Boolean);
  if (cells.length) return cells;
  const fallback = box(entry.start, entry.end, entry.title, entry.id, entry.start);
  return fallback ? [fallback] : [];
}
