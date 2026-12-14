// The web player's state word, as one function a test can read.
//
// The badge used to be `video.paused ? 'Paused' : …`, and the element alone cannot tell a viewer's pause
// from a picture that has not started. A channel switched to cold is paused by the browser while the
// server's first playlist is on its way - up to half a minute of nothing - and a channel sitting in an ad
// break, or one whose ffmpeg is being respawned between two segments, looks exactly the same from here.
// So the page keeps the two facts the element cannot carry - whether the viewer asked for the pause, and
// whether a frame has moved since this source was chosen - and this module turns them into the one word
// the badge draws. Nothing here touches the DOM, a timer or a global.

/** Minutes:seconds, the shape the rewind note and the transport's two clocks both read. */
export const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * The badge's word. `Paused` is the viewer's own press and outranks every wait; a source that has not
 * painted yet is `Tuning…` on a channel and `Loading…` on a film, which is the difference between a
 * station coming in and a file opening; a picture that has played and is waiting now - a rebuffer, or the
 * moment a break swaps its input - is `Buffering…`. A picture that is moving says nothing, unless it is
 * far enough behind live for the note to be worth the room.
 */
export function playLabel({ live = true, viewerPaused = false, started = false,
                            paused = false, readyState = 0, behind = 0 } = {}) {
  if (viewerPaused && paused) return '⏸ Paused'; // the one pause the page did not cause
  if (!started) return live ? 'Tuning…' : 'Loading…';
  if (paused || readyState < 3) return 'Buffering…'; // 3 is HAVE_FUTURE_DATA: below it, the picture has run out
  return live && behind ? `⏪ ${fmtClock(behind)} behind live` : '';
}
