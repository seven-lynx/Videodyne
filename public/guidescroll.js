// The guide's horizontal view.
//
// The grid is fourteen hours wide at five pixels a minute, so it is always wider than the window and
// always scrolls; what the default view owes a viewer is the same picture every time it is drawn:
// the now line at one x, a half hour of the schedule behind it, and the channel column that never
// moves. These are the numbers, apart from the DOM, so a case can prove them.

/** px per minute on the guide grid - the scale `app.js` positions every cell at. */
export const GUIDE_PX = 5;

/** Seconds of the schedule behind the now line that the default view keeps on screen. */
export const PAST_VISIBLE = 1800;

/** px of air between the channel column and that half hour, so the line is not against the names. */
export const PAST_PAD = 20;

/** The scrollLeft that puts the now line at `PAST_VISIBLE` plus `PAST_PAD` past the channel column. */
export function defaultScrollLeft({ from, at, px = GUIDE_PX, past = PAST_VISIBLE, pad = PAST_PAD }) {
  return Math.max(0, ((at - from) / 60) * px - ((past / 60) * px + pad));
}

/**
 * The x of the now line in the guide's own viewport, measured from its left edge: the channel column,
 * then whatever of the grid the scroll has left behind it. With the default scroll this is
 * `chw + past/60*px + pad` at every time of day - the one number the default view holds.
 */
export function nowLineViewportX({ from, at, chw, px = GUIDE_PX, past = PAST_VISIBLE, pad = PAST_PAD }) {
  const scrolled = defaultScrollLeft({ from, at, px, past, pad });
  return chw + ((at - from) / 60) * px - scrolled;
}
