// The web player's key map, as one table a test can read.
//
// `public/app.js` reads the document the moment it is loaded, so it cannot be imported and a `switch`
// inside it is a mapping no test can reach. This module is the mapping: `resolveKey` turns a
// `KeyboardEvent.key` plus the player's context into an action name, and nothing here touches the DOM, a
// timer or a global. The listener in `app.js` only dispatches what comes back.
//
// The arrows read like a set-top box's remote, and which way they read follows what is on screen: in
// fullscreen they are the player's - Up/Down step the channel, Left/Right scrub the pause buffer - and with
// the guide up in a window they move around it. They never move the selection while the guide is behind the
// picture, so the banner always describes the video actually on screen. The volume is `-` and `+` in either
// mode (owner, 2026-12-02: this supersedes D1, which gave the arrows the volume and the channel step).

/** Player volume per press; the OSD reads it back in whole percent, so the step divides 1 evenly. */
export const VOLUME_STEP = 0.05;
/** Seconds per seek press. */
export const SEEK_STEP = 10;

/**
 * Fullscreen: the picture is the whole screen, so the arrows are the player's - Up/Down step the channel
 * and Left/Right scrub the buffer - and Enter is still one press.
 */
export const PLAYER = Object.freeze({
  ArrowUp: ['channel', 1], // channel up, as on a remote
  ArrowDown: ['channel', -1],
  ArrowLeft: ['seek', -SEEK_STEP],
  ArrowRight: ['seek', SEEK_STEP],
  Enter: ['tune'],
});

/** A window with the guide up: the arrows move around the guide, and OK opens what the row stands for (K2). */
export const GUIDE = Object.freeze({
  ArrowUp: ['browse-channel', -1],
  ArrowDown: ['browse-channel', 1],
  ArrowLeft: ['browse-programme', -1],
  ArrowRight: ['browse-programme', 1],
  Enter: ['open-card'], // not "tune": a click and OK both mean "tell me about this", and the card's own Enter watches it
});

/**
 * The same in either mode: the volume, the seek, the channel step and the one-key controls. `Enter` is not
 * here, because opening a programme's card and watching a channel are not the same thing either way.
 */
export const SHARED = Object.freeze({
  '-': ['volume', -1], _: ['volume', -1],
  '+': ['volume', 1], '=': ['volume', 1], // shifted twins: + and = are one key, as are - and _
  ',': ['seek', -SEEK_STEP],
  '.': ['seek', SEEK_STEP], // nothing to seek with nothing playing: seekBy() is the guard
  PageUp: ['channel', -1], // the channel step a laptop has where a remote has CH+/CH-
  PageDown: ['channel', 1],
  ' ': ['pause'], k: ['pause'], K: ['pause'],
  l: ['live'], L: ['live'], End: ['live'],
  '[': ['filter', -1], ']': ['filter', 1],
  f: ['fullscreen'], F: ['fullscreen'],
  g: ['guide'], G: ['guide'],
  s: ['stop'], S: ['stop'],
  c: ['subtitles'], C: ['subtitles'],
  v: ['subtitles-list'], V: ['subtitles-list'], // a subtitle button's list: Off, then each track, one marked
  a: ['audio'], A: ['audio'], // the channel's own audio tracks (the choice is stored on a series, A2)
  u: ['undo-audio'], U: ['undo-audio'], // the last audio switch, while its message is still up
  m: ['mute'], M: ['mute'],
  i: ['info'], I: ['info'],
});

/**
 * A track menu over the picture: the subtitle list, and the audio list when it opens. Its four keys are its
 * own while it is up, so the guide behind it cannot move - the arrows walk its rows, Enter takes the row the
 * highlight is on, and Escape puts the menu away and leaves the picture playing. Rows CLAMP at the ends, the
 * way a list of three reads: Off is the top, the last track the bottom, and a press past either does nothing.
 */
export const MENU = Object.freeze({
  ArrowUp: ['menu-step', -1],
  ArrowDown: ['menu-step', 1],
  Enter: ['menu-take', 0],
  Escape: ['menu-close', 0],
});

/**
 * While a programme card is up (K2) two keys are its own: `Enter` watches the programme it describes -
 * the control the guide row used to carry - and `Escape` puts it away. Everything else falls through to
 * the tables above, so the arrows still browse and the card follows the selection it opened on.
 */
export const CARD = Object.freeze({
  Enter: ['tune'],
  Escape: ['close-card'],
});

/**
 * The Setup dialog under a remote (#220): the arrows walk the dialog's rows (Up/Down) and the controls
 * inside one row (Left/Right), Return or Enter presses what is focused, and Escape closes the dialog.
 * `resolveKey` answers from this table when its `focus` context is set, so the walk is one value a test
 * can read rather than a branch inside `app.js`; a text field keeps its own keys.
 */
export const FOCUS = Object.freeze({
  ArrowUp: ['focus-row', -1],
  ArrowDown: ['focus-row', 1],
  ArrowLeft: ['focus-item', -1],
  ArrowRight: ['focus-item', 1],
  Enter: ['activate', 0],
  Return: ['activate', 0],
  Escape: ['close-dialog', 0],
});

/**
 * The library's grid and its pages (OND O6), and the screens they hang from (ODHM X3). The arrows move a
 * selection rather than a channel, so they are their own actions - a row step and a one-item step, because
 * a screen is rails and a grid's width belongs to the viewport, and the host is what knows either - `Enter`
 * opens what is selected, `Escape` goes back one page, and `[` / `]` change the screen (Home, Movies, TV
 * Shows). A digit is not in this table and not in `SHARED`, so a number stops being a channel number the
 * moment the library is up: there is no channel there to number.
 */
export const ONDEMAND = Object.freeze({
  ArrowUp: ['move-row', -1],
  ArrowDown: ['move-row', 1],
  ArrowLeft: ['move', -1],
  ArrowRight: ['move', 1],
  Enter: ['open', 0],
  Escape: ['back', 0],
  '[': ['screen', -1],
  ']': ['screen', 1],
});

/**
 * The mode-free keys the grid still honours: the transport, the volume, the picture. `[`/`]` are not
 * here (a filter is a predicate over a channel), nor `,`/`.`'s channel step, nor the info card, and `G`
 * is, because leaving the library for the guide is the one thing a viewer will press.
 */
const GRID_SHARED = new Set(['volume', 'seek', 'pause', 'stop', 'subtitles', 'subtitles-list', 'audio', 'undo-audio', 'fullscreen', 'mute', 'guide']);

/**
 * A file playing (ODPL D9). The arrows scrub the film instead of moving a selection behind it, and OK is
 * play/pause - a picture that is not a channel must not answer as one. `Enter` is the library's while the
 * library is up, because there it opens the tile the cursor is on; `resolveKey` is where that exception
 * lives, so this table stays a plain reading of what the transport owns.
 */
export const FILM = Object.freeze({
  ArrowLeft: ['seek', -SEEK_STEP],
  ArrowRight: ['seek', SEEK_STEP],
  Enter: ['pause', 0],
  '>': ['speed', 1], // Shift+period: faster through the 0.5x..2x steps (S5)
  '<': ['speed', -1], // Shift+comma: slower
  n: ['next-episode', 0], N: ['next-episode', 0], // start the offered episode now
  x: ['cancel-next', 0], X: ['cancel-next', 0], // put the next-episode card away
});

/** The resume prompt (S5): Enter resumes at the saved place, Escape starts from the beginning. */
export const RESUME = Object.freeze({
  Enter: ['resume', 0],
  Escape: ['restart', 0],
});

/** The next-episode countdown (S5): Enter plays the next one now, Escape or X cancels the countdown. */
export const NEXTUP = Object.freeze({
  Enter: ['next-episode', 0],
  Escape: ['cancel-next', 0],
  x: ['cancel-next', 0],
});

/**
 * What a focused control is, and which arrows it keeps (#551). The Setup dialog reads this to decide
 * whether the ring walks past a field or the field keeps the key. It takes the tag and type rather than
 * the element so a test can answer it without a document.
 *
 * The rule: Up/Down always walks the rows, so a D-pad can reach the last row of every panel; a control
 * keeps only the arrow that changes the thing the ring is sitting on, and never Up/Down while it is
 * closed.
 *
 * - `text` (a text, password, email... INPUT, or a TEXTAREA) keeps Left/Right (the caret's), and Up/Down
 *   walks the rows: a remote that lands on a field reaches the next one, and the browser still types every
 *   other key into it because the walk answers `null` for those.
 * - `number` keeps its digits (there is no arrow to own) and lets the ring walk: a remote that lands on
 *   a number steps away from it with Down. Typing digits into it is the machine keyboard's job.
 * - `range` keeps Left/Right, which move the slider; Up/Down walks the rows away from it.
 * - `select` keeps Up/Down (they open it and change the value) - except that a remote must be able to
 *   leave it, so a *closed* select lets Up/Down walk and keeps only Left/Right while open. The element
 *   cannot say whether its list is open from a key event, so the walk keeps Up/Down for a closed select
 *   and the browser gives an open list its own keys before this handler sees them.
 * - `button` (checkbox, radio, file, button INPUTs) keeps no arrow: Enter presses it and the ring walks.
 * - `none` is every other element, which keeps nothing and lets the walk answer.
 * @param {{tag?: string, tagName?: string, type?: string}} [el]
 * @returns {{kind: 'text'|'number'|'range'|'select'|'button'|'none', owns: string[]|null}}
 */
export function classifyControl(el = {}) {
  const tag = String(el.tag || el.tagName || '').toUpperCase();
  const type = String(el.type || 'text').toLowerCase();
  if (tag === 'TEXTAREA') return { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] };
  if (tag === 'SELECT') return { kind: 'select', owns: [] };
  if (tag !== 'INPUT') return { kind: 'none', owns: [] };
  if (type === 'number') return { kind: 'number', owns: [] };
  if (type === 'range') return { kind: 'range', owns: ['ArrowLeft', 'ArrowRight'] };
  if (['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden'].includes(type)) return { kind: 'button', owns: [] };
  return { kind: 'text', owns: ['ArrowLeft', 'ArrowRight'] };
}

/**
 * Resolve one keystroke to an action, or `null` when the player has no use for it.
 * @param {string} key `KeyboardEvent.key`
 * @param {{fullscreen?: boolean, typing?: boolean, modal?: boolean, focus?: boolean, card?: boolean,
 *   ondemand?: boolean, film?: boolean, control?: object}} [ctx]
 *   `fullscreen` is the player filling the screen (the arrows are its own there), `typing` the event's
 *   target being a text field, `modal` the setup dialog being open, `card` the guide's programme card,
 *   `focus` the setup dialog's focus walk, `ondemand` the library's grid or one of its pages, and `film`
 *   a file playing - the video's own source rather than a channel's. `control` is what
 *   `classifyControl` says the focused element is; while it owns a key the walk leaves that key alone.
 * @returns {{action: string, step: number}|null} `step` is 0 for an action with no direction.
 */
export function resolveKey(key, ctx = {}) {
  if (!key) return null;
  // Inside Setup the walk owns the arrows; a focused control keeps only the key that changes it, by
  // `classifyControl`, and every other key (a digit, a letter typed into a text field) falls through to
  // null so the browser types it. So `typing` does not stop the walk: a remote that lands on a field
  // still reaches the next row with Down (#551).
  if (ctx.focus) {
    if (ctx.control) {
      const owns = ctx.control.owns;
      if (owns === null || (owns && owns.includes(key))) return null; // the control keeps this key (null = all of them)
    }
    const own = FOCUS[key];
    return own ? { action: own[0], step: own[1] } : null;
  }
  if (ctx.typing) return null; // a text field owns its own keys (outside the walk)
  if (ctx.modal) return null; // a dialog without the focus walk owns its own keys
  // A track menu over the picture answers four keys and swallows the rest, so nothing moves behind it.
  if (ctx.menu) {
    const own = MENU[key];
    return own ? { action: own[0], step: own[1] } : null;
  }
  // A resume prompt or a next-episode countdown claims the confirmation pair first (S5): Enter answers it,
  // Escape is the other answer, and the film's own keys resume once the card is gone.
  if (ctx.prompt) {
    const own = RESUME[key];
    if (own) return { action: own[0], step: own[1] };
  }
  if (ctx.nextup) {
    const own = NEXTUP[key];
    if (own) return { action: own[0], step: own[1] };
  }
  // A film claims the transport keys before anything else answers (ODPL D9): with one playing, the arrows
  // scrub it rather than moving a selection behind the picture, and OK is play/pause instead of a channel
  // on a source that is not one. `Enter` is the library's while the library is up - there it opens the tile
  // the cursor is on, because browsing with a film in the small player is a normal thing to be doing.
  if (ctx.film) {
    const mine = key === 'Enter' && ctx.ondemand ? null : FILM[key];
    if (mine) return { action: mine[0], step: mine[1] };
  }
  if (ctx.ondemand) {
    const grid = ONDEMAND[key];
    if (grid) return { action: grid[0], step: grid[1] };
    const shared = SHARED[key];
    return shared && GRID_SHARED.has(shared[0]) ? { action: shared[0], step: shared[1] } : null;
  }
  const own = ctx.card ? CARD[key] : null; // the card claims two keys; the rest are the guide's as usual
  const hit = own || (ctx.fullscreen ? PLAYER[key] : GUIDE[key]) || SHARED[key];
  if (hit) return { action: hit[0], step: hit[1] };
  if (/^\d$/.test(key)) return { action: 'digit', step: Number(key) }; // 0-9 a channel number, up to three
  return null;
}
