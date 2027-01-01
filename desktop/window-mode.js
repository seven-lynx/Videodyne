// The two window modes a desktop media player carries, as rules with no `electron` in them: always on top,
// and minimal mode - the small picture-and-transport window VLC and Windows Media Player both offer. This
// file is the answer to "what does the profile say" and "what size does the window want", so test/ drives
// it without a display - the same seam desktop/window.js, desktop/address.js and desktop/session.js offer.
//
// The profile is the shell's own settings.json (`desktop/main.js`, `file`), so the keys are the shell's too and
// stay short: `aot` for always on top, `min` for minimal mode, `minSize` for the size the small window had.
// Nothing here writes the file; main.js saves what a toggle decides, exactly as `fit` and `kiosk` are saved.
//
// Minimal mode keeps the native frame, the way VLC's does: a small window a person can drag and close, not
// a borderless one. What it takes away is the app's own guide and its bars, so the picture and the
// transport are what is left - and the picture is a channel, so the size is its shape: 16:9 is the one
// aspect every guide and every channel is broadcast at, and the window is locked to it while small
// (`win.setAspectRatio`) so a drag cannot letterbox the picture with dead space.

/** The window a minimal mode opens at, in device-independent pixels: a channel inside a title bar. */
const MINIMAL = Object.freeze({ width: 720, height: 405 });

/** The normal window a fresh profile opens at - the same 1280x760 `create()` has always used. */
const NORMAL = Object.freeze({ width: 1280, height: 760 });

/** 16:9, as the integer pair `win.setAspectRatio` takes: width over height, never a float. */
const ASPECT = Object.freeze({ width: 16, height: 9 });

/** The smallest a minimal window is ever asked to be: a 320x180 picture is still a picture. */
const FLOOR = Object.freeze({ width: 320, height: 180 });

/**
 * Whether the window floats above other windows on this start. On only for a real `true`: a profile that
 * carries a string, a 1 or nothing at all is a profile written by something else, and a window that cannot
 * be put behind another one is a surprise nobody asked for.
 *
 * @param {object} [profile] the shell's `settings.json`
 * @returns {boolean}
 */
function alwaysOnTop(profile = {}) {
  return profile.aot === true;
}

/**
 * Whether the window opens in minimal mode. Off unless the profile asks, and off while TV mode is on: a
 * full screen window has no guide to hide, and the two modes fight over the frame.
 *
 * @param {object} [profile] the shell's `settings.json`
 * @returns {boolean}
 */
function minimalOnStart(profile = {}) {
  return profile.min === true && profile.kiosk !== true;
}

/**
 * The size a mode wants, in device-independent pixels.
 *
 * `'normal'` is whatever the profile last saved (`w`/`h`, the keys `create()` already remembers), or
 * `NORMAL` for a profile that has never held a window. `'minimal'` is the small window, narrowed to the
 * small size the profile last had and never below `FLOOR`. A number that is not a positive number is not
 * a size, so it falls back rather than producing a window with no width.
 *
 * @param {'normal'|'minimal'} mode
 * @param {object} [profile] the shell's `settings.json`
 * @returns {{width: number, height: number}}
 */
function sizeFor(mode, profile = {}) {
  const n = (v, fallback) => (Number.isFinite(v) && v > 0 ? Math.round(v) : fallback);
  if (mode !== 'minimal') return { width: n(profile.w, NORMAL.width), height: n(profile.h, NORMAL.height) };
  const saved = sizeFor('normal', profile); // the normal size is the reference, so the small window is a slice of it
  return {
    width: Math.max(FLOOR.width, n(profile.minSize && profile.minSize.width, Math.min(saved.width, MINIMAL.width))),
    height: Math.max(FLOOR.height, n(profile.minSize && profile.minSize.height, Math.min(saved.height, MINIMAL.height))),
  };
}

/**
 * What the profile holds after a window of this size is remembered in this mode - and the rule that keeps
 * minimal mode from erasing where the normal window was.
 *
 * Entering minimal mode does not touch `w`/`h`: those stay the normal window's, so leaving minimal mode
 * restores the size the viewer left. What minimal mode saves is `minSize`, and only while it is on.
 *
 * @param {object} profile the profile as it is now
 * @param {'normal'|'minimal'} mode the mode the window is in
 * @param {{width: number, height: number}} size the window's size now
 * @returns {object} the profile to save
 */
function remember(profile = {}, mode, size = {}) {
  const { width, height } = size;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) return { ...profile };
  if (mode === 'minimal') return { ...profile, minSize: { width: Math.round(width), height: Math.round(height) } };
  return { ...profile, w: Math.round(width), h: Math.round(height) };
}

/**
 * The size to put the window at when leaving minimal mode, and the mode it is in afterwards.
 *
 * The normal window's own saved size is the answer when the profile has one; a profile with none restores
 * `NORMAL` rather than keeping the small window and calling it normal. `min` is cleared, so a window that
 * was restored stays restored on the next start as well.
 *
 * @param {object} [profile] the shell's `settings.json`
 * @returns {{profile: object, size: {width: number, height: number}}}
 */
function restoreOnLeave(profile = {}) {
  return { profile: { ...profile, min: false }, size: sizeFor('normal', profile) };
}

module.exports = { MINIMAL, NORMAL, ASPECT, FLOOR, alwaysOnTop, minimalOnStart, sizeFor, remember, restoreOnLeave };
