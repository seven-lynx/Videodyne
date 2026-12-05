import { getBlockAt } from './scheduler.js';
import { probe } from './media.js';
import { resolveMedia } from './mediaserver.js';
import { isYtPath } from './youtube.js';
import { getSettings } from './db.js';
import { choose, normLang } from './streams.js';

// A viewer picking an audio track picks for the piece that is airing, so the answer has to be the one the
// broadcaster's own `select()` reaches: same block, same probe, same settings. The only extra input is the
// show's stored choice, which `getBlockAt` already carries on the block, so this route and the broadcast
// cannot disagree about what a channel is playing.
//
// A film has no show to remember a language on, so the answer says `saved: "once"` and stores nothing: the
// player holds that choice for the viewing (a per-viewer stream is a session, not a table row).
const PICKABLE = new Set(['episode', 'movie']); // what `plan.content` airs with a subtitle/audio pick (broadcaster.js:235)

const memo = new Map(); // file -> { at, info }: a click is not worth another network-share round trip (broadcaster.js:26)
async function probeFile(file) {
  const hit = memo.get(file);
  if (hit && Date.now() - hit.at < 3600 * 1000) return hit.info;
  const info = await probe(file);
  if (info) { memo.set(file, { at: Date.now(), info }); if (memo.size > 500) memo.delete(memo.keys().next().value); }
  return info;
}

/**
 * What this channel is airing and how it is being spoken.
 * -> { block, info, choice, saved }, or null for a piece with no audio choice (an ad, a music track, a
 * live channel, a hole). `saved` is the policy rather than this file: `show` once a show has stored a
 * language, `once` otherwise. Pass no probe to answer from the schedule alone.
 */
async function resolve(db, channelId, look) {
  const block = getBlockAt(db, Number(channelId), Date.now() / 1000);
  if (!block || !block.file || !PICKABLE.has(block.item_kind)) return null;
  // a `yt:` item is an address rather than a file: probing it means resolving it over the network first
  const info = !look || isYtPath(block.file) ? null : await look(resolveMedia(db, block.file));
  const choice = info ? choose(info, { ...getSettings(db), audioPref: block.show_audio }) : null;
  return { block, info, choice, saved: block.show_audio ? 'show' : 'once' };
}

/** The answer both routes give the player: `{ track, saved }`, or null when there is nothing to pick. */
export async function trackState(db, channelId, o = {}) {
  const r = await resolve(db, channelId, typeof o.probe === 'function' ? o.probe : probeFile);
  if (!r) return null;
  return { track: r.choice?.used || null, saved: r.saved };
}

/**
 * `POST` and `DELETE` on one path: pick the language this channel sounds in, or forget the show's choice.
 * `o.probe` is the tests' seam - without it a `409` would need a real media file, which is not a unit test.
 */
export function registerTracks(app, db, o = {}) {
  const look = typeof o.probe === 'function' ? o.probe : probeFile;
  const known = db.prepare('SELECT id FROM channels WHERE id=?');
  const setPref = db.prepare('UPDATE shows SET audio_pref=? WHERE id=?');
  const nothing = { error: 'nothing with an audio choice is airing on this channel' };

  app.post('/api/channels/:id/track', async (req, reply) => {
    const want = normLang(req.body?.track);
    if (!want) return reply.code(400).send({ error: 'track: an audio language, e.g. {"track":"jpn"}' });
    if (!known.get(req.params.id)) return reply.code(404).send({ error: 'no such channel' });
    const r = await resolve(db, req.params.id, look);
    if (!r) return reply.code(404).send(nothing);
    // A file we could not read cannot prove the track is absent, so the choice is kept: `choose` falls back
    // to the global language on its own, which beats refusing a click over one slow network round trip.
    if (r.info && !r.info.audio.some((a) => normLang(a.lang) === want)) {
      return reply.code(409).send({ error: `This file has no ${want} audio track`, tracks: r.info.audio.map((a) => normLang(a.lang)).filter(Boolean) });
    }
    if (r.block.item_show) { setPref.run(want, r.block.item_show); return { track: want, saved: 'show' }; }
    return { track: want, saved: 'once' };
  });

  app.delete('/api/channels/:id/track', async (req, reply) => {
    if (!known.get(req.params.id)) return reply.code(404).send({ error: 'no such channel' });
    const r = await resolve(db, req.params.id, null); // forgetting a choice is a pure table write, so no probe
    if (!r) return reply.code(404).send(nothing);
    if (!r.block.item_show) return { forgotten: false };
    setPref.run(null, r.block.item_show);
    return { forgotten: true };
  });
}
