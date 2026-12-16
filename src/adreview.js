import { adActions, clampGain, lowerGain } from './ads.js';
import { pieceAt } from './broadcaster.js';

/**
 * Screening a spot from Setup > Diagnostics: what this window's picture is on, and the two presses that
 * change it - quieter, or out of the pool for good (`src/ads.js` writes both to `ad_actions`).
 *
 * The question is never "what is scheduled" but "what has this channel already encoded": a player's
 * `currentTime` runs on the encoder's own clock, and the timeline beside the broadcaster is that clock,
 * entry by entry (`pieceAt`, `src/broadcaster.js`). A paused picture freezes `currentTime` inside the
 * entry it stopped on, so the answer is the spot on screen rather than the one that just ended.
 *
 * Two facts are read from the pool rather than from the entry: the advert's **current** level - a press
 * changes the next airing, not the copy already being encoded - and whether the spot is still there at
 * all, because a removal deletes the row while the timeline still remembers it.
 */

/** The channel's name as the guide shows it, so the panel can say which one it is naming a spot on. */
const channelOf = (db, id) => db.prepare('SELECT id, COALESCE(name_override, auto_name) AS name, number FROM channels WHERE id=?').get(id);

/**
 * What `channelId` was on air at media time `at`, or `null` when there is no such channel.
 *
 * `b` is the channel's broadcaster, or nothing when nobody is watching - a stopped channel answers the
 * same as a programme does (`kind: null`, `ad: null`), because there is no picture to be on a spot.
 */
export function watchingAt(db, channelId, at, b = null) {
  const ch = channelOf(db, channelId);
  if (!ch) return null;
  const piece = b && !b.stopped ? pieceAt(b.timeline, at) : null;
  const id = piece?.kind === 'ad' ? piece.ad?.id : null;
  let ad = null;
  if (id != null) {
    const row = db.prepare('SELECT id, title, gain FROM ads WHERE id=?').get(id);
    // gone from the pool: the timeline still holds the instant, so the panel names what it was
    ad = row
      ? { id: row.id, title: row.title, gain: clampGain(row.gain), removed: false }
      : { id, title: piece.ad.title ?? null, gain: null, removed: true };
  }
  return {
    at: Number(at),
    channel: { id: ch.id, name: ch.name, number: ch.number },
    kind: piece?.kind ?? null,
    onSince: piece ? piece.from : null,
    planned: piece?.planned ?? null,
    ad,
  };
}

/**
 * `o.live` is the server's broadcaster map, injected so a test can ask about a hand-built timeline with no
 * encoder behind it (the shape `registerSkip` uses). The three routes are additive: nothing frozen is read
 * or renamed, and none of them touches the schedule - a level is applied by `runContent` when the spot is
 * next encoded, so a press costs no re-plan and no re-download.
 */
export function registerAdReview(app, db, o = {}) {
  const live = o.live instanceof Map ? o.live : new Map();

  // The piece at a media time. `at` is the player's own `currentTime`; without one, the piece being
  // encoded now is the answer - the last entry, which is what a client that has not started asking yet
  // means by "now" - rather than `streamTime`, which sits at the boundary between two entries.
  app.get('/api/channels/:id/watching', (req, reply) => {
    const id = Number(req.params.id);
    const b = live.get(id);
    const asked = Number(req.query.at);
    const at = Number.isFinite(asked) ? asked : b?.timeline?.at(-1)?.from ?? 0;
    const answer = watchingAt(db, id, at, b);
    return answer || reply.code(404).send({ error: 'no such channel' });
  });

  // One press of Quieter: the clamp, one UPDATE and one row, answered with the level the spot now sits at.
  app.post('/api/ads/:id/gain', (req, reply) => {
    const id = Number(req.params.id);
    const gain = lowerGain(db, id, { channel: req.body?.channel ?? null });
    if (gain == null) return reply.code(404).send({ error: 'no such advert' });
    return { id, gain };
  });

  // The record, newest first: every removal and every level cut, outliving the spot it names.
  app.get('/api/ad-actions', (req) => ({ actions: adActions(db, req.query.limit) }));
}
