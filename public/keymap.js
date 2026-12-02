// The web player's key map, as one table a test can read.
//
// `public/app.js` reads the document the moment it is loaded, so it cannot be imported and a `switch`
// inside it is a mapping no test can reach. This module is the mapping: `resolveKey` turns a
// `KeyboardEvent.key` plus the player's context into an action name, and nothing here touches the DOM, a
// timer or a global. The listener in `app.js` only dispatches what comes back.
//
// The arrows read like a remote (D1, owner): Up/Down is the player's volume and Left/Right changes
// channel. They cannot also move the guide's selection, so the old arrows keep their old jobs only where
// they do not collide - with nothing playing they still browse the guide (Q3's alias for one release) -
// and the seek they used to carry in fullscreen moved to `,` and `.` (D2; its Shift+arrow half is K3).

/** Player volume per press; the OSD reads it back in whole percent, so the step divides 1 evenly. */
export const VOLUME_STEP = 0.05;
/** Seconds per seek press. */
export const SEEK_STEP = 10;

/** While a channel is on screen the arrows are the player's, and Enter is still one press. */
export const PLAYING = Object.freeze({
  ArrowUp: ['volume', 1],
  ArrowDown: ['volume', -1],
  ArrowLeft: ['channel', -1],
  ArrowRight: ['channel', 1],
  ',': ['seek', -SEEK_STEP],
  '.': ['seek', SEEK_STEP],
  Enter: ['tune'],
});

/** Nothing playing: the old arrows still browse, and OK opens what the row stands for (K2). */
export const BROWSING = Object.freeze({
  ArrowUp: ['browse-channel', -1],
  ArrowDown: ['browse-channel', 1],
  ArrowLeft: ['browse-programme', -1],
  ArrowRight: ['browse-programme', 1],
  Enter: ['open-card'], // not "tune" any more: a click and OK both mean "tell me about this", and the card's own Enter watches it
});

/**
 * The same in either mode: channel stepping off the arrows, and the one-key controls. `Enter` is not
 * here, because opening a programme's card and watching a channel are not the same thing either way.
 */
export const SHARED = Object.freeze({
  PageUp: ['channel', -1], // the old arrow channel step, still here while the arrows are the volume's
  PageDown: ['channel', 1],
  ' ': ['pause'], k: ['pause'], K: ['pause'],
  l: ['live'], L: ['live'], End: ['live'],
  '[': ['filter', -1], ']': ['filter', 1],
  f: ['fullscreen'], F: ['fullscreen'],
  g: ['guide'], G: ['guide'],
  s: ['stop'], S: ['stop'],
  c: ['subtitles'], C: ['subtitles'],
  m: ['mute'], M: ['mute'],
  i: ['info'], I: ['info'],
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
 * Resolve one keystroke to an action, or `null` when the player has no use for it.
 * @param {string} key `KeyboardEvent.key`
 * @param {{playing?: boolean, typing?: boolean, modal?: boolean, card?: boolean}} [ctx] `typing` is the
 *   event's target being an input, `modal` the setup dialog being open, `card` the programme card.
 * @returns {{action: string, step: number}|null} `step` is 0 for an action with no direction.
 */
export function resolveKey(key, ctx = {}) {
  if (!key) return null;
  if (ctx.typing || ctx.modal) return null; // a dialog or a text field owns its own keys
  const own = ctx.card ? CARD[key] : null; // the card claims two keys; the rest are the guide's as usual
  const hit = own || (ctx.playing ? PLAYING[key] : BROWSING[key]) || SHARED[key];
  if (hit) return { action: hit[0], step: hit[1] };
  if (/^\d$/.test(key)) return { action: 'digit', step: Number(key) }; // 0-9 a channel number, up to three
  return null;
}
