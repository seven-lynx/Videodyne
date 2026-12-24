// The Music band under the guide's grid: one box per song for every music and radio channel.
//
// Pure arithmetic, so `test/guide-band.test.js` can drive it with node --test and nothing here
// touches the DOM, a timer or the network. `public/app.js` owns the drawing; this module owns
// which channels join the band and where each song box sits at MUSIC_PX = 24 px per minute.
//
// The band's window is `now - 15m ... now + 2h`, and 15-minute ticks mark its axis. A programme
// with no track list in the window falls back to its own half-hour box so a row is never blank.

/** px per minute on the band's own axis; the grid above stays at PX = 5. */
export const MUSIC_PX = 24;
/** Seconds between the band's axis ticks (15 minutes). */
export const BAND_TICK = 15 * 60;
/** The band starts 15 minutes before now. */
export const BAND_BEFORE = 15 * 60;
/** The band ends 2 hours after now. */
export const BAND_AFTER = 2 * 3600;

/** music/radio channels, by the same mediumOf rule the filter chips use (`medium || kind`). */
export function bandChannels(channels) {
  return (channels || []).filter((c) => {
    const medium = c && (c.medium || c.kind);
    return medium === 'music' || medium === 'radio';
  });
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
