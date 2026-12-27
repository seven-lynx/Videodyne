// The player's audio and subtitle choices, as decisions a test can reach.
//
// `public/app.js` reads the document as it loads, so it cannot be imported and a decision inside it is one no
// test can reach (the `public/keymap.js` precedent). Everything here is a fact about a list and a press:
//
//   audio        the tracks a channel offers. The master playlist lists one `EXT-X-MEDIA` per audio stream
//                (`docs/BROADCAST.md` section 6), and hls.js hands them over as `audioTracks`, switched with
//                `audioTrack`; a browser that plays HLS itself exposes the element's own `video.audioTracks`.
//                The choice is also posted to `POST /api/channels/:id/track` (A2): a series keeps the language
//                for its next episode, a film answers `once` and stores nothing.
//   subtitles    a list rather than a cycle, because the owner asked for a control that opens one: Off
//                first, then every track the source carries, the one in force marked. The rows are built
//                here so the shape is a test rather than a screenshot.
//
// The undo is the part worth reading twice. The route answers with the state it found, not the state it left:
// `saved: "show"` means the show already had a language, so the press overwrote a row and the undo puts that
// language back; `saved: "once"` on a series means the press wrote the row, so forgetting it is exact. A film
// stores nothing either way, so its undo only moves the picture back.

/**
 * The audio renditions as one list: `{ index, name, lang }`, numbered in the order the master lists them,
 * which is the order hls.js and `hls.audioTrack` use. `name` is the stream's title from the probe - the
 * broadcaster writes `Default` and `Track N` itself when a file carries no titles - and a track with neither
 * still gets a number, because a menu row nobody can name is still a row a viewer needs.
 */
export function audioRows(tracks = []) {
  return tracks.map((t, index) => ({
    index,
    name: String(t?.name ?? '').trim() || `Track ${index + 1}`,
    lang: String(t?.lang ?? '').trim(),
  }));
}

/** What a menu row and the toast say: the title, and the language code when the probe found one. */
export function audioLabel(row) {
  if (!row) return '';
  return [row.name, row.lang].filter(Boolean).join(' · ');
}

/**
 * The body a press posts. A track with no language is a title alone: the server picks by language, and a
 * `null` here is a switch that is heard and nothing more - the picture changes, no row is written.
 */
export function trackBody(row) {
  return row?.lang ? { track: row.lang } : null;
}

/**
 * What undoing a press owes the server: `null` for nothing, or the call to make. `movie` says the piece on
 * air is a film, `saved` is the route's answer to the press, and `before` is the row the picture was on.
 */
export function undoAction({ movie = false, saved = 'once', before = null } = {}) {
  if (movie) return null; // a film's choice belonged to this viewing, and nothing recorded it
  if (saved === 'show') {
    const body = trackBody(before);
    return body ? { method: 'POST', body } : null; // put back the language the show was already set to
  }
  return { method: 'DELETE' }; // this press wrote the show's first choice: forgetting it is the undo
}

/**
 * The list a subtitle button opens: `Off` first, then every track the source carries, with the one in force
 * marked. `current` is the index the player is drawing, or `null` for off; a `current` the source no longer
 * has - a track that vanished between two episodes - marks nothing, because nothing is being drawn.
 */
export function subtitleMenu(rows = [], current = null) {
  const on = Number.isInteger(current) && current >= 0 && current < rows.length ? current : null;
  return [
    { index: null, label: 'Off', on: on === null },
    ...rows.map((row, i) => ({ index: i, label: subtitleRowLabel(row), on: i === on })),
  ];
}

/** One row of a track menu, and its title line: the measures the panel's own height is built from. */
export const PANEL_ROW = 34;
/** The row a short picture gets: three tracks and Off have to fit a 1366x768 pane. */
export const PANEL_ROW_SHORT = 28;
/** Below this pane height the rows tighten, because a laptop pane is smaller than a television's. */
export const PANEL_SHORT = 260;
export const PANEL_HEAD = 24;
/** The picture's bottom edge the panel clears: the transport's own height and a little air. */
export const PANEL_INSET = 64;

/** The row height this pane gets. */
export const panelRow = (paneHeight) => ((Number(paneHeight) || 0) < PANEL_SHORT ? PANEL_ROW_SHORT : PANEL_ROW);

/**
 * How tall the panel may be in a picture [paneHeight] tall: the pane less the transport's edge. A list that
 * needs more than this scrolls inside the panel rather than running off the picture.
 */
export const panelLimit = (paneHeight) => Math.max(PANEL_HEAD + panelRow(paneHeight), (Number(paneHeight) || 0) - PANEL_INSET);

/** Whether [rows] tracks plus the Off row fit without scrolling, at the row height this pane gets. */
export const panelFits = (paneHeight, rows) => PANEL_HEAD + panelRow(paneHeight) * (Number(rows) + 1) <= panelLimit(paneHeight);

/** A row's own words, without the `Subtitles:` prefix the banner adds. */
export function subtitleRowLabel(row) {
  const words = row ? [row.title || row.name, row.lang].filter(Boolean).join(' · ') : '';
  return words || 'Subtitles';
}

/** What the banner says after a press: off, or the track's own words. */
export function subtitleLabel(row) {
  const words = row ? [row.title || row.name, row.lang].filter(Boolean).join(' · ') : '';
  return words ? `Subtitles: ${words}` : 'Subtitles: on';
}

/** The renditions a source lists, as the cycle counts them: `{ title, lang }` from either shape. */
export function subtitleRows(tracks = []) {
  return tracks.map((t) => ({ title: String(t?.title ?? t?.name ?? '').trim(), lang: String(t?.lang ?? '').trim() }));
}
