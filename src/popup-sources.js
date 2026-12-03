// Pop-up facts for music video channels (POP): where the facts come from. MusicBrainz first, because it
// is keyless and it knows a recording's release groups, its first release year and its official video.
// Every later source (Wikidata, Wikipedia, the sidecar .nfo) hangs off the id this module returns.
//
// Two rules shape it. A search answers a miss as readily as a fact - a namesake, an era that does not
// match, two candidates that are equally good are all `null`, because a pop-up that is wrong is worse
// than one that never airs. And nothing here throws: the caller is a prefetch beside the broadcast path,
// with nobody to catch it.
import { fold } from './popups.js';

const MB = 'https://musicbrainz.org/ws/2';
// MusicBrainz asks for an agent that says what the app is and how to reach whoever runs it, which is why
// this is imvdb.js:16's form rather than the bare 'Videodyne/1.0' the playlist fetchers send.
const UA = 'Videodyne (+https://github.com/seven-lynx/Videodyne)';
/** A recording search every second at most: their limit is per address and it is enforced. */
const GAP = 1000;
const TIMEOUT = 4000;
// the queue is module-level because the limit belongs to the host, not to a caller
let tail = Promise.resolve();
let last = 0;

/** Run `fn` alone, no sooner than `gapMs` after the previous run finished. A rejection never poisons it. */
function solo(fn, gapMs) {
  const run = tail.then(async () => {
    const wait = last + gapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try { return await fn(); } finally { last = Date.now(); }
  });
  tail = run.then(() => {}, () => {});
  return run;
}

const firstYear = (s) => {
  const m = /^(\d{4})/.exec(String(s ?? ''));
  return m ? Number(m[1]) : null;
};

/** Every year this recording claims; one that belongs to no release still has a first release date. */
function years(rec) {
  const out = [];
  for (const rel of rec?.releases || []) {
    const y = firstYear(rel?.date);
    if (y) out.push(y);
  }
  if (!out.length) {
    const y = firstYear(rec?.['first-release-date']);
    if (y) out.push(y);
  }
  return out;
}

/**
 * An official video: by the release group's secondary type the plan names, or by the relation that
 * carries the video. The second test is the one that works - MusicBrainz's release-group vocabulary has
 * no `Music Video` secondary type, and it is `url-rels` that tells a video from an album track.
 */
const isVideo = (rec) => (rec?.releases || []).some((rel) =>
  (rel?.['release-group']?.['secondary-types'] || []).some((t) => fold(t) === 'music video'))
  || (rec?.relations || []).some((r) => fold(r?.type) === 'music video');

/**
 * The one recording that matches, as `{ mbId, released, urlRels }`, or null when the honest answer is
 * that nothing matches. `artist` arrives already folded; `want` is the item's year, or null.
 */
function pick(recordings, artist, want) {
  const scored = [];
  for (const rec of Array.isArray(recordings) ? recordings : []) {
    if (!rec?.id) continue;
    // every credit, because a track is often filed under the second name on it
    const credits = (rec['artist-credit'] || []).flatMap((c) => [c?.name, c?.artist?.name]).filter(Boolean).map(fold);
    if (!credits.includes(artist)) continue;
    const ys = years(rec);
    const near = want === null ? ys : ys.filter((n) => Math.abs(n - want) <= 1);
    if (want !== null && !near.length) continue;
    const released = near.length ? Math.min(...near) : null;
    scored.push({
      mbId: String(rec.id),
      released,
      urlRels: (rec.relations || []).map((r) => r?.url?.resource).filter(Boolean),
      video: isVideo(rec),
      gap: released !== null && want !== null ? Math.abs(released - want) : 0,
    });
  }
  if (!scored.length) return null;
  const videos = scored.filter((s) => s.video);
  const pool = videos.length ? videos : scored;      // an official video beats the album track
  const best = Math.min(...pool.map((s) => s.gap));
  const winners = pool.filter((s) => s.gap === best);
  if (winners.length !== 1) return null;             // two equally good is a miss, not a guess
  const { mbId, released, urlRels } = winners[0];
  return { mbId, released, urlRels };
}

/**
 * The MusicBrainz recording for one track, or null. `meta` is the broadcaster's `{ artist, title, year }`
 * (`broadcaster.js:235-238`). Everything that reaches outside the process is injectable, so the tests
 * can give every answer their mock knows without a network, a real wait or a real abort.
 */
export async function mbSearch(meta = {}, { fetchImpl = fetch, base = MB, gapMs = GAP, timeoutMs = TIMEOUT } = {}) {
  const artist = fold(meta.artist), title = String(meta.title ?? '').trim();
  const y = Number(meta.year);
  const want = Number.isFinite(y) && y >= 1000 && y <= 9999 ? Math.trunc(y) : null;
  if (!artist || !title) return null;                // nothing to ask about, so nothing is asked
  try {
    return await solo(async () => {
      const clean = (s) => String(s).replace(/"/g, '');
      const query = `artist:"${clean(meta.artist)}" AND recording:"${clean(title)}"`;
      const url = `${base}/recording?query=${encodeURIComponent(query)}`
        + '&fmt=json&inc=artist-credits+releases+release-groups+url-rels';
      const r = await fetchImpl(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r?.ok) return null;                       // 404, 429, 503: each is "nothing to say"
      return pick((await r.json())?.recordings, artist, want);
    }, gapMs);
  } catch { return null; }                           // a dead host, a timeout, a body that is not JSON
}
