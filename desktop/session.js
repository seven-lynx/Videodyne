// What the window does when the user closes it, as a rule. This file requires no `electron`, so test/
// drives it without a window - the same seam desktop/embedded.js and wizard/rules.js offer.
//
// A window that carries its own server keeps that server running when it is closed: the guide goes on
// airing for every TV and phone pointed at it, which is the whole point of the embedded server. What it
// must not keep is THIS window's viewer - a hidden window used to play on, picture and sound, so the
// only way to end a stream was Quit, which also takes the guide off air. Closing now leaves the stream
// and hides the window; Quit is still the one thing that stops everything.

/** The one channel between main.js and preload.js: main asks, and the page stops playing. */
const LEAVE_CHANNEL = 'videodyne:leave';

/**
 * `'hide-and-leave'` - close the window down to the tray, but end this window's own playback first.
 * `'close'` - a real close: there is no embedded server to keep alive, or the app is quitting.
 */
function closeAction({ embedded = false, quitting = false } = {}) {
  return embedded && !quitting ? 'hide-and-leave' : 'close';
}

module.exports = { LEAVE_CHANNEL, closeAction };
