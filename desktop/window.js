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

module.exports = { DESIGN, uiScale, fitOnStart };
