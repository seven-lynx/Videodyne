// How much layout the window hands the page, as a rule. This file requires no `electron`, so test/
// drives it without a display - the same seam desktop/session.js and desktop/embedded.js offer.
//
// The guide, the toolbar and the footer are laid out for 1920x1080: that is the size the whole web UI is
// designed at, and at 3840x2160 the same markup draws every row at half the size, which is a guide too
// small to read from a sofa (owner, 2026-12-06, on a Pi under a television). The answer is not a second
// stylesheet: it is one zoom factor, so a 4K panel gets the 1080p layout and nothing else moves.
//
// It is applied with `webContents.setZoomFactor`, not the `--force-device-scale-factor` launch switch:
// the switch needs its value before the app is ready, and the display cannot be read until it is, so the
// switch would cost a relaunch to learn something the window already knows. Zoom is a layout scale
// rather than a raster one - the type is still drawn at the panel's own resolution - so the picture is
// not blurred by fitting it.

/** The layout the web UI is designed at, in CSS pixels. */
const DESIGN = Object.freeze({ width: 1920, height: 1080 });

/** Never shrink a small screen, and never scale past 3x (a 6K wall would start to look like a phone). */
const MIN = 1;
const MAX = 3;

/**
 * The zoom factor a display of this size deserves.
 *
 * The smaller of the two ratios wins, so an ultra-wide gets the height's scale rather than a layout wider
 * than its design: 3840x2160 -> `2`, 2560x1440 -> `1.333`, 1920x1080 -> `1`, 1366x768 -> `1` (a laptop
 * keeps the layout it shipped with). Three decimals, because 1440p is exactly four thirds.
 *
 * @param {{width?: number, height?: number}} [size] the display's size in device-independent pixels
 * @returns {number} the factor to hand `webContents.setZoomFactor`
 */
function uiScale({ width = 0, height = 0 } = {}) {
  const w = Number(width), h = Number(height);
  if (!(w > 0) || !(h > 0)) return 1; // a display that answered nonsense gets the layout as it is
  const raw = Math.min(w / DESIGN.width, h / DESIGN.height);
  return Math.round(Math.min(MAX, Math.max(MIN, raw)) * 1000) / 1000;
}

/**
 * Whether the window fits the screen on this start. On unless the profile says otherwise: this is the
 * answer a television wants, and a desktop monitor at 1080p is unaffected either way.
 *
 * @param {object} [profile] the shell's `settings.json`
 * @returns {boolean}
 */
function fitOnStart(profile = {}) {
  return profile.fit !== false;
}

/**
 * Whether the window fills the screen on this start - TV mode, the shape a set-top box has: no title bar,
 * no panel, nothing but the guide. Off unless the profile asks for it, because a desktop is the default
 * machine and a window with nothing around it is a surprise on one.
 *
 * @param {object} [profile] the shell's `settings.json`
 * @returns {boolean}
 */
function kioskOnStart(profile = {}) {
  return profile.kiosk === true;
}

/** How long a "press again" stays armed, in milliseconds. Long enough to read, short enough to forget. */
const EXIT_CONFIRM_MS = 2500;

/**
 * What a press on the on-screen exit does, given when the last one armed it.
 *
 * `'arm'` - the first press: the page says what the next one does, and the clock starts.
 * `'quit'` - a second press inside `EXIT_CONFIRM_MS`: leave. A press after the window has closed arms
 * again instead, because a stray key on a sofa must not stop every channel in the house, and a clock
 * that went backwards (a timezone or NTP correction) re-arms rather than trusting the difference.
 *
 * @param {{armedAt?: number}} [state] when the last press armed it, in `Date.now()` terms; 0 is not armed
 * @param {number} [now] `Date.now()` at this press
 * @returns {{action: 'arm'|'quit', armedAt: number}}
 */
function exitPress({ armedAt = 0 } = {}, now = 0) {
  const live = armedAt > 0 && now >= armedAt && now - armedAt <= EXIT_CONFIRM_MS;
  return live ? { action: 'quit', armedAt: 0 } : { action: 'arm', armedAt: now };
}

module.exports = { DESIGN, EXIT_CONFIRM_MS, uiScale, fitOnStart, kioskOnStart, exitPress };
