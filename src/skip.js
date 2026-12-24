import { getSettings } from './db.js';
import { breakAt, getBlockAt, skipBreak } from './scheduler.js';

/**
 * The viewer's Skip Ads button, and the two answers behind it: is a skippable break on air, and end it.
 *
 * It is not the player that skips. A channel is one ffmpeg writing one HLS stream that every viewer shares
 * (`src/broadcaster.js`), and nothing ahead of that live edge exists to jump to - so the server ends the
 * break on the channel, and everyone watching is cut with it, the way a break is cut on air.
 *
 * Both routes answer from the schedule and the two switches rather than from a client's idea of the time, so
 * a phone whose clock is wrong can neither draw the button nor press it. The pair is `settings.adsEnabled`
 * and `channels.ads`, the same two `src/scheduler.js` plans against: `channels.ads` is the owner's
 * per-channel switch and wins over the global one, which is how a channel they made starts silent.
 */
const MIN_LEFT = 2; // seconds: the clients poll, so a break this close to its end cannot be pressed in time
const ROTATIONS = new Set(['music', 'radio']);

/** What this channel is airing, and whether its break may be skipped. `null` for a channel that is not there. */
export function airingNow(db, channelId, t = Date.now() / 1000) {
  const ch = db.prepare('SELECT id, ads, kind FROM channels WHERE id=?').get(channelId);
  if (!ch) return null;
  const adsOn = !!getSettings(db).adsEnabled && !!ch.ads;
  // read at request time, never cached: a switch turned off mid-break must take the button with it
  const br = adsOn ? breakAt(db, channelId, t) : null;
  const endsIn = br ? Math.max(0, br.end - t) : 0;
  const cur = getBlockAt(db, channelId, t);
  return {
    now: t,
    kind: cur?.kind ?? null,
    adsOn,
    break: br ? { start: br.start, end: br.end, endsIn } : null,
    canSkip: !!br && endsIn >= MIN_LEFT,
    canNext: !!cur && cur.kind === 'content' && ROTATIONS.has(ch.kind) && cur.end - t >= MIN_LEFT,
  };
}

/**
 * `o.live` is the server's broadcaster map, injected so a test can drive both routes without an encoder
 * (the shape registerTracks uses). A skip needs one: with nobody watching there is no stream to cut, and
 * the owner who asks anyway is told so rather than a schedule being rewritten for nothing.
 */
export function registerSkip(app, db, o = {}) {
  const live = o.live instanceof Map ? o.live : new Map();
  const known = db.prepare('SELECT id, kind FROM channels WHERE id=?');

  app.get('/api/channels/:id/airing', (req, reply) => {
    const airing = airingNow(db, Number(req.params.id));
    return airing || reply.code(404).send({ error: 'no such channel' });
  });

  app.post('/api/channels/:id/skip', (req, reply) => {
    const id = Number(req.params.id);
    if (!known.get(id)) return reply.code(404).send({ error: 'no such channel' });
    const b = live.get(id);
    if (!b || b.stopped) return reply.code(409).send({ error: 'this channel is not on air' });
    // the same four conditions the button was drawn from, re-read now: seconds pass between the poll and
    // the press, and any of them can have changed in that gap
    const airing = airingNow(db, id);
    if (!airing.adsOn) return reply.code(409).send({ error: 'advert breaks are off for this channel' });
    if (!airing.break) return reply.code(409).send({ error: 'no advert break is on air' });
    if (!airing.canSkip) return reply.code(409).send({ error: 'this break is already ending' });
    const cut = b.skipBreak();
    if (!cut.skipped) return reply.code(409).send({ error: 'no advert break is on air' });
    return { ok: true, seconds: Math.round(cut.seconds) };
  });

  app.post('/api/channels/:id/next', (req, reply) => {
    const id = Number(req.params.id);
    const ch = known.get(id);
    if (!ch) return reply.code(404).send({ error: 'no such channel' });
    const b = live.get(id);
    if (!b || b.stopped) return reply.code(409).send({ error: 'this channel is not on air' });
    if (!ROTATIONS.has(ch.kind)) return reply.code(409).send({ error: 'this channel is not a rotation' });
    const airing = airingNow(db, id);
    if (airing.kind !== 'content') return reply.code(409).send({ error: 'no track is on air' });
    if (!airing.canNext) return reply.code(409).send({ error: 'this track is already ending' });
    const cut = b.nextTrack();
    if (!cut.skipped) return reply.code(409).send({ error: cut.why || 'no track is on air' });
    return { ok: true, seconds: Math.round(cut.seconds) };
  });
}
