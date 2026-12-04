// Pop-up facts for music video channels (POP): where the facts come from. MusicBrainz first, because it
// is keyless and it knows a recording's release groups, its first release year and its official video.
// Every later source (Wikidata, Wikipedia, the sidecar .nfo) hangs off the id this module returns.
//
// Two rules shape it. A search answers a miss as readily as a fact - a namesake, an era that does not
// match, two candidates that are equally good are all `null`, because a pop-up that is wrong is worse
// than one that never airs. And nothing here throws: the caller is a prefetch beside the broadcast path,
// with nobody to catch it.
import fs from 'node:fs';
import path from 'node:path';

import { FACT_TTL, MISS_TTL, factKey, fold, noteFailure, readFacts, usableFact, writeFacts } from './popups.js';
import { parseNfo } from './nfo.js';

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
 * (`broadcaster.js:242-245`). Everything that reaches outside the process is injectable, so the tests
 * can give every answer their mock knows without a network, a real wait or a real abort.
 */
export async function mbSearch(meta = {}, { fetchImpl = fetch, base = MB, gapMs = GAP, timeoutMs = TIMEOUT, failures = null } = {}) {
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
      if (!r?.ok) { failures?.push('http ' + r.status); return null; }   // 404, 429, 503: none of them is a fact
      return pick((await r.json())?.recordings, artist, want);
    }, gapMs);
  } catch (e) { failures?.push(e?.name || 'transport'); return null; }   // a dead host, a timeout, a body that is not JSON
}

/**
 * The sidecar `.nfo` beside a stored item (POP/P3): `{ director, imvdbId }`, or null.
 *
 * `stored` is the item's own path, not the address ffmpeg was handed: a `yt:` item resolves to a
 * temporary file with no sidecar beside it, and a media-server item to a URL, and both are refused by
 * the read itself rather than by a list of shapes kept here. No request is made either way - the
 * answer is a file on disk or nothing, which is why the broadcast path may call it (D6).
 *
 * The director comes through `parseNfo`, the one reader of this format (`nfo.js:21`). The IMVDb id cannot:
 * the parser is built with `ignoreAttributes` (`nfo.js:13`), so `<uniqueid type="imvdb">` arrives as text with its type gone, and a
 * MusicBrainz id would then be indistinguishable from it - hence the targeted regex.
 */
export function nfoFacts(stored, { read = fs.readFileSync } = {}) {
  if (!stored || typeof stored !== 'string') return null;
  // an address is not a path (yt:, https:, ms://): a sidecar exists only beside a real file
  if (!path.isAbsolute(stored)) return null;
  try {
    const sidecar = stored.replace(/\.[^./\\]+$/, '') + '.nfo';
    const text = String(read(sidecar, 'utf8'));
    const director = String(parseNfo(text)?.director || '').trim();
    if (!director) return null;                 // an empty tag is the same miss as no file: no fact to air
    const found = /<uniqueid[^>]*\btype\s*=\s*["']imvdb["'][^>]*>([^<]*)<\/uniqueid>/i.exec(text);
    return { director, imvdbId: found && found[1].trim() ? found[1].trim() : null };
  } catch { return null; }                       // no sidecar, a folder we cannot read, a file that is not XML
}
/** How long a source that never answered is remembered: short, because nothing was learned (POP/P6). */
export const RETRY_TTL = 3600;

/**
 * Everything the keyless sources can say about one track, and whether a miss was a miss at all.
 *
 * The sidecar is read before anything is asked, because it needs no permission and no network: a
 * downloaded video carries its own director, and that is a fact whether or not anybody answers.
 * `retryable` is the distinction `writeFacts` cannot make for itself - a 429 or a dead host is not
 * "this track has no trivia", and caching that for thirty days leaves the track silent for a month.
 */
export async function collectFacts(meta = {}, opts = {}) {
  const facts = [];
  const failures = [];
  let mbId = null;
  const mb = await mbSearch(meta, { ...opts, failures });
  if (mb) mbId = mb.mbId || null;
  if (mb?.urlRels?.length) {
    // its own base, never the MusicBrainz one: the two services answer on different hosts
    const wd = await wikidataClaims(mb.urlRels, { ...opts, base: opts.wikidataBase ?? WIKIDATA });
    if (wd?.facts?.length) facts.push(...wd.facts);
    // the article the same entity points at, lead section only (P10)
    if (wd?.wikiTitle) facts.push(...await wikipediaProse(wd.wikiTitle, { ...opts, base: opts.wikipediaBase ?? WIKIPEDIA }));
  }
  const nfo = nfoFacts(meta.stored, { read: opts.read });
  if (nfo?.director) facts.push({ kind: 'credit', text: `Directed by ${nfo.director}.`, source: 'IMVDb' });
  return { status: facts.length ? 'hit' : 'miss', mbId, facts, retryable: !mb && failures.length > 0 };
}

/**
 * Ask the sources for one track and record the answer, unless it is already in the cache. This is the
 * warm loop's call, never the broadcast path's: `popupSubtitle` only ever reads what this wrote.
 */
export async function warmFacts(db, meta, opts = {}) {
  const key = factKey(meta);
  if (readFacts(db, key, opts.now)) return null;   // a warm row is never re-asked, which is the point of the cache
  const { status, mbId, facts, retryable } = await collectFacts(meta, opts);
  // the status route reports this: a source that refused is the one thing a person can act on
  if (retryable) noteFailure(String(meta.artist || '') + ' - ' + String(meta.title || '') + ': the source did not answer');
  else noteFailure(null);
  const ttl = status === 'hit' ? FACT_TTL : retryable ? RETRY_TTL : MISS_TTL;
  return writeFacts(db, key, { status, mbId, facts, now: opts.now, ttl });
}
// ---- Wikidata (POP/P9) ----------------------------------------------------------------------------
const WIKIDATA = 'https://www.wikidata.org';
const QID = /(?:^|\/)(Q\d+)$/;
const qidOf = (u) => QID.exec(String(u || ''))?.[1] || null;
/** `A`, `A and B`, `A, B and C`: a credit line reads like a sentence, not like a list of ids. */
const names = (a) => (a.length <= 1 ? a[0] || '' : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** One JSON GET, with the agent MusicBrainz asks for and a timeout: a source that never answers is null. */
async function getJson(url, { fetchImpl, timeoutMs }) {
  const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r?.ok) return null;
  return r.json();
}

/** The labels of the entities a claim points at, in one request rather than one per id. */
async function labelsFor(ids, { fetchImpl, base, timeoutMs, lang }) {
  const doc = await getJson(`${base}/w/api.php?action=wbgetentities&ids=${ids.map(encodeURIComponent).join('%7C')}&props=labels&languages=${lang}&format=json`, { fetchImpl, timeoutMs });
  const out = {};
  for (const [id, e] of Object.entries(doc?.entities || {})) {
    const v = e?.labels?.[lang]?.value;
    if (v) out[id] = v;
  }
  return out;
}

/**
 * The structured claims a recording's Wikidata entity carries (POP/P9), and the article it sits in.
 *
 * The entity is reached from the `url-rels` MusicBrainz already returned - never from a title search
 * (D9), so a namesake cannot be mistaken for the track: no Q-id means nothing is asked at all. Only
 * structured values are read, and each is rendered through a fixed template, because a pop-up that
 * paraphrases a source is a pop-up nobody can check (D8). Every failure is `null`, never a throw.
 */
export async function wikidataClaims(urlRels, { fetchImpl = fetch, base = WIKIDATA, timeoutMs = 4000, lang = 'en' } = {}) {
  const qid = (Array.isArray(urlRels) ? urlRels : []).map(qidOf).find(Boolean);
  if (!qid) return null;                       // no entity, so nothing is asked (D9)
  try {
    const doc = await getJson(`${base}/wiki/Special:EntityData/${qid}.json`, { fetchImpl, timeoutMs });
    const ent = doc?.entities?.[qid];
    if (!ent) return null;
    const claims = ent.claims || {};
    const values = (p) => (claims[p] || []).map((c) => c?.mainsnak?.datavalue?.value).filter(Boolean);
    const ids = new Set();
    for (const p of ['P57', 'P162', 'P272', 'P86', 'P364']) for (const v of values(p)) if (v.id) ids.add(v.id);
    const labels = ids.size ? await labelsFor([...ids], { fetchImpl, base, timeoutMs, lang }) : {};
    const credited = (p) => [...new Set(values(p).map((v) => (v.id ? labels[v.id] : null)).filter(Boolean))];
    const facts = [];
    const add = (kind, text) => { if (text) facts.push({ kind, text, source: 'Wikidata' }); };
    add('credit', credited('P57').length ? `Directed by ${names(credited('P57'))}.` : '');
    add('credit', credited('P162').length ? `Produced by ${names(credited('P162'))}.` : '');
    add('credit', credited('P272').length ? `Made by ${names(credited('P272'))}.` : '');
    add('credit', credited('P86').length ? `Music by ${names(credited('P86'))}.` : '');
    const year = /^[+-](\d{4})/.exec(String(values('P577')[0]?.time || ''))?.[1];
    add('date', year ? `Released in ${year}.` : '');
    add('language', credited('P364').length ? `Performed in ${names(credited('P364'))}.` : '');
    const sitelinks = ent.sitelinks || {};
    return { facts, wikiTitle: sitelinks[`${lang}wiki`]?.title || sitelinks.enwiki?.title || null };
  } catch { return null; }
}
// ---- Wikipedia (POP/P10) --------------------------------------------------------------------------
const WIKIPEDIA = 'https://en.wikipedia.org';

/** A lead section as sentences, each keeping the full stop that ended it. */
const sentences = (text) => String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

/**
 * A sentence has to be worth airing before it is worth filtering: a year, a number, or a name.
 * A capitalised word after the first one is a name; a capitalised first word is just a sentence.
 */
const hasEvidence = (s) => { const rest = s.split(' ').slice(1).join(' '); return /\d/.test(s) || /\b[A-Z][\p{L}]/u.test(rest); };

/**
 * Prose from the article the resolver pointed at (POP/P10), at most two sentences, never adjacent (D14).
 *
 * Only the lead section is read, and every sentence that survives is tagged `Wikipedia` (D10) - the
 * attribution is the tag and the licence line in Settings, not a credit card per block. `usableFact`
 * (D11) is the first filter and this adds the one it cannot know: a sentence with no year, no number
 * and no name is not a fact yet. Any failure is an empty array, never a throw.
 */
export async function wikipediaProse(title, { fetchImpl = fetch, base = WIKIPEDIA, timeoutMs = 4000, limit = 2 } = {}) {
  const page = String(title || '').trim();
  if (!page) return [];
  try {
    const url = `${base}/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&format=json&redirects=1&titles=${encodeURIComponent(page)}`;
    const doc = await getJson(url, { fetchImpl, timeoutMs });
    const extract = String(Object.values(doc?.query?.pages || {})[0]?.extract || '');
    if (!extract) return [];
    const out = [];
    let prev = -2;
    sentences(extract).forEach((s, i) => {
      if (out.length >= limit || i === prev + 1) return;   // never two in a row (D14)
      if (!usableFact(s) || !hasEvidence(s)) return;
      out.push({ kind: 'fact', text: s, source: 'Wikipedia' });
      prev = i;
    });
    return out;
  } catch { return []; }
}