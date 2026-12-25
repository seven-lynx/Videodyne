// The station logo on screen comes from tv-logo/tv-logos, a community catalogue of transparent PNGs
// organised by country under `countries/`, plus `misc/media` for the streaming services (Netflix, Apple TV+, Max, Hulu,
// Prime Video, Peacock) that a library names far more often than it names a broadcast affiliate. A
// streaming service that also has a country-suffixed copy takes the suffix-less `misc/media` entry. Logos
// are downloaded on demand into <config>/logos/<channelId>.png, never bundled: the installer would
// carry 1,828 files the owner does not use, and the artwork is CC BY-SA / CC BY-NC-SA while the marks
// belong to their holders.
//
// A job is a background promise over a bounded worker pool, not a route that waits. Setup can be
// closed and the guide keeps playing; the same job is polled with GET /api/channels/logos. The index
// (names only) is cached for a week, so a run is four listings plus one request per logo, and a run
// with no network falls back to the stale cache rather than failing a screen the owner can see.
import fs from 'node:fs';
import path from 'node:path';
import { logoDir, logoFile, saveLogo } from './logos.js';

// `cc` is the suffix a country's files carry (`abc-us.png`); a folder without one is listed as-is
// (`apple-tv-plus.png`), which is what `misc/media` is. `dir` is where the folder sits in the
// repository: the country folders are under `countries/`, `misc/media` is at the root.
const FOLDERS = [
  { slug: 'united-states', dir: 'countries/united-states', cc: 'us' },
  { slug: 'united-kingdom', dir: 'countries/united-kingdom', cc: 'uk' },
  { slug: 'canada', dir: 'countries/canada', cc: 'ca' },
  { slug: 'misc/media', dir: 'misc/media', cc: '' },
];
const INDEX = 'https://api.github.com/repos/tv-logo/tv-logos/contents/';
const RAW = 'https://raw.githubusercontent.com/tv-logo/tv-logos/main/';
const WEEK = 7 * 24 * 60 * 60 * 1000;
const CACHE_VERSION = 3; // a listing fetched under the wrong repository path is refetched, not trusted
const MAX_BYTES = 2 * 1024 * 1024; // the upload limit, so a downloaded logo is one the API would accept
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const UNMATCHED_NAMES = 20; // the panel names a few of them; the count is the whole truth

/** One shape for a channel or file name: `Disney+` -> `disney-plus`, `A&E` -> `a-and-e`, `ITV1` -> `itv1`. */
export function normalizeName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Only a brand that says its country in the name: a base that exists in two countries without one of
// these is ambiguous and is skipped, because the wrong network's mark is worse than no mark. A base
// that also has a suffix-less `misc/media` entry is not ambiguous: that copy wins (see pickHit).
const HINTS = [
  [/\b(?:bbc|itv\d*|channel[ -]?[45]|e4|sky|dave|quest|film4|more4|4seven|5usa|5star|blaze)\b/i, 'uk'],
  [/\b(?:cbc|ctv|city ?tv|tsn|sportsnet|crave|showcase|treehouse|ytv|teletoon|canada)\b/i, 'ca'],
];
function countryHint(name) {
  for (const [re, cc] of HINTS) if (re.test(String(name))) return cc;
  return null;
}

// A few names are written short, or as the service rather than the catalogue's file name. Only
// unambiguous pairs belong here - an alias that guessed wrong would put the wrong network's mark on
// screen. `AppleTV` is one word in a studio tag, and `Prime` is how a library names Prime Video.
const ALIASES = new Map([
  ['nat-geo', 'national-geographic'],
  ['natgeo', 'national-geographic'],
  ['cw', 'the-cw'],
  ['appletv', 'apple-tv-plus'],
  ['apple-tv', 'apple-tv-plus'],
  ['prime', 'amazon-prime-video'],
  ['prime-video', 'amazon-prime-video'],
  ['amazon-prime', 'amazon-prime-video'],
  // The library writes a country in the name, or the catalogue writes the network under a longer
  // base (`CBS` is `cbs-logo-white-us.png`, `TNT (US)` is `tnt-us.png`).
  ['abc-us', 'abc'],
  ['cbs', 'cbs-logo-white'],
  ['history-canada', 'history-channel'],
  ['sky-atlantic-uk', 'sky-atlantic'],
  ['tnt-us', 'tnt'],
]);

// A sub-brand or retired service with no logo of its own takes its parent network's mark, and only
// the pairs measured in docs/notes/logo-misses-2026-12.md belong here: an unlisted name stays
// unmatched because the wrong network's mark is worse than none. Targets are catalogue bases and go
// through ALIASES, so `cbs` finds `cbs-logo-white`. A match found this way carries `via: 'parent'`.
const PARENTS = new Map([
  ['cbs-all-access', 'cbs'],
  ['amazon-freevee', 'amazon'],
  ['itvx', 'itv'],
  ['space', 'ctv'],
]);

/**
 * The catalogue spells a network with a word the library usually drops, or the other way round:
 * `discovery-channel` against a tag that says `Discovery`, `usa` against `USA Network`. These are the
 * spellings worth trying, strongest first, with the medium word both added and taken away.
 */
const MEDIUM_WORD = /(?:^|-)(?:channel|network|tv|television)$/;
function familyKeys(norm) {
  const keys = [];
  const push = (key) => { if (key && !keys.includes(key)) keys.push(key); };
  push(norm);
  for (const suffix of ['-channel', '-network', '-tv']) push(`${norm}${suffix}`);
  const stripped = norm.replace(MEDIUM_WORD, '');
  if (stripped !== norm) {
    push(stripped);
    for (const suffix of ['-channel', '-network', '-tv']) push(`${stripped}${suffix}`);
  }
  return keys;
}

/** The entries one key finds, through the alias table as well as the two maps, or null. */
function hitsFor(key, lookup) {
  const alias = ALIASES.get(key);
  return lookup.exact.get(key) || lookup.compact.get(key.replace(/-/g, ''))
    || (alias && (lookup.exact.get(alias) || lookup.compact.get(alias.replace(/-/g, '')))) || null;
}

/**
 * `groups` is `{ 'united-states': ['abc-us.png', ...], 'misc/media': ['apple-tv-plus.png', ...] }`.
 * A country file's base is its name without the suffix (`-us`, `-uk`, `-ca`); `abc-news-hz-us.png`
 * stays `abc-news-hz`, so a variant never takes the canonical `abc-news` slot. A file in a
 * suffix-less folder keeps its whole name. The compact map is what makes `ITV1` find `itv-1`.
 */
export function buildLookup(groups) {
  const exact = new Map();
  const compact = new Map();
  const add = (map, key, entry) => {
    const byCc = map.get(key) || new Map();
    if (!byCc.has(entry.cc)) byCc.set(entry.cc, entry);
    map.set(key, byCc);
  };
  for (const { slug, dir, cc } of FOLDERS) {
    for (const file of groups?.[slug] || []) {
      if (typeof file !== 'string' || !/^[a-z0-9-]+\.png$/i.test(file)) continue;
      if (cc && !file.endsWith(`-${cc}.png`)) continue;
      const base = cc ? file.slice(0, -(cc.length + 5)) : file.slice(0, -4); // `-cc.png`, or `.png`
      if (!base) continue;
      const entry = { file, slug, dir, cc, base };
      add(exact, base, entry);
      add(compact, base.replace(/-/g, ''), entry);
    }
  }
  return { exact, compact };
}

/**
 * One entry from a base's candidates. A base in one listing wins outright; otherwise a suffix-less
 * `misc/media` entry wins over its country copies, because a streaming service's mark is the same
 * everywhere. With no such entry, a hint in the name picks its country, and a base in two countries
 * with no hint is left for a manual upload rather than guessed.
 */
function pickHit(hits, name) {
  if (hits.size === 1) return [...hits.values()][0];
  const plain = [...hits.values()].find((entry) => entry.slug === 'misc/media');
  if (plain) return plain;
  const hint = countryHint(name);
  return (hint && hits.get(hint)) || null;
}

/**
 * The tv-logos file for a channel name, or null when nothing matches or the country is ambiguous. The
 * name itself is tried first and alone decides an ambiguity: a base in two countries with no hint in
 * the name is left for a manual upload rather than guessed, and the family spellings are only tried
 * when the name finds nothing at all. A suffix-less `misc/media` entry wins over country copies of
 * the same base.
 */
export function matchLogo(name, lookup) {
  const norm = normalizeName(name);
  if (!norm) return null;
  for (const key of familyKeys(norm)) {
    const hits = hitsFor(key, lookup);
    if (!hits) continue;
    return pickHit(hits, name);
  }
  const parent = PARENTS.get(norm);
  if (!parent) return null;
  const hits = hitsFor(parent, lookup);
  if (!hits) return null;
  const chosen = pickHit(hits, name);
  return chosen ? { ...chosen, via: 'parent' } : null;
}

/**
 * The channels a logo belongs on: the owner's own media, not a live stream or an optional catalogue.
 * `clips` is a user library (short videos and interviews); `starter` packs are not, and neither are
 * YouTube or IPTV. A studio or group channel is named after something in that library; a roster
 * channel (`network` set) is one of Videodyne's own fictional brands and has its own art, so a real
 * network's mark on Nightshade would be wrong. Music and radio channels are left out for the same
 * reason: tv-logos has no radio catalogue, and a station's own mark already ships with the app
 * (`src/networkart.js`).
 */
export function eligibleChannels(db) {
  return db.prepare(`
    SELECT c.id, c.key, COALESCE(c.name_override, c.auto_name) AS name
    FROM channels c
    WHERE c.item_count > 0
      AND c.kind IN ('tv', 'movie', 'clips')
      AND c.network IS NULL
      AND EXISTS (
        SELECT 1 FROM channel_items ci
        JOIN items i ON i.id = ci.item_id
        JOIN libraries l ON l.id = i.library_id
        WHERE ci.channel_id = c.id AND l.type NOT IN ('iptv', 'youtube', 'youtube_games', 'starter')
      )
    ORDER BY c.number, c.id`).all();
}

const blank = () => ({
  running: false, phase: 'idle', total: 0, done: 0, added: 0, parent: 0, skipped: 0,
  unmatched: 0, unmatchedNames: [], failed: 0, current: '', started: null, finished: null, error: null,
});
const publicStatus = (j) => ({
  running: j.running, phase: j.phase, total: j.total, done: j.done, added: j.added, parent: j.parent,
  skipped: j.skipped, unmatched: j.unmatched, unmatchedNames: j.unmatchedNames.slice(), failed: j.failed,
  current: j.current, started: j.started, finished: j.finished, error: j.error,
});
const anySignal = (signals) => (typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0]);

/**
 * One downloader per server. Everything the job touches is injectable (`fetch`, `hasLogo`, `save`,
 * `cacheFile`, `now`) so a test can run the whole thing in a temp directory without a network or a
 * real logo, and `whenIdle()` is the seam that makes the background promise awaitable.
 */
export function createLogoDownload(o = {}) {
  const doFetch = o.fetch || ((...a) => fetch(...a));
  const hasLogo = o.hasLogo || logoFile;
  const save = o.save || saveLogo;
  const log = o.log || console;
  const now = o.now || Date.now;
  const cacheFile = o.cacheFile || path.join(logoDir(), 'tv-logos.json');
  const indexAge = o.indexAge ?? WEEK;
  const concurrency = Math.max(1, o.concurrency || 4);
  const timeout = o.timeout || 15000;
  let job = null;

  const signal = () => {
    const t = AbortSignal.timeout(timeout);
    return job?.ctl ? anySignal([job.ctl.signal, t]) : t;
  };

  function readCache() {
    try {
      const j = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (j && j.v === CACHE_VERSION && Number.isFinite(j.fetchedAt) && j.groups
        && FOLDERS.every(({ slug }) => Array.isArray(j.groups[slug]))) return j;
    } catch { /* no cache yet, a half-written one, or one from before the streaming services: fetch it again */ }
    return null;
  }
  function writeCache(index) {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const part = `${cacheFile}.part`;
      fs.writeFileSync(part, JSON.stringify(index));
      try { fs.renameSync(part, cacheFile); }
      catch { fs.rmSync(cacheFile, { force: true }); fs.renameSync(part, cacheFile); }
    } catch (e) {
      log.warn?.(`[logos] could not write the index cache: ${e.message}`);
    }
  }

  async function ensureIndex() {
    const cached = readCache();
    if (cached && now() - cached.fetchedAt < indexAge) return cached;
    try {
      const groups = {};
      await Promise.all(FOLDERS.map(async ({ slug, dir }) => {
        const r = await doFetch(`${INDEX}${dir}?ref=main`, {
          signal: signal(),
          headers: { 'User-Agent': 'Videodyne', Accept: 'application/vnd.github+json' },
        });
        if (!r.ok) throw new Error(`tv-logos answered ${r.status} for ${dir}`);
        const list = await r.json();
        if (!Array.isArray(list)) throw new Error(`tv-logos returned no listing for ${dir}`);
        groups[slug] = list.filter((x) => x && x.type === 'file' && /\.png$/i.test(x.name || '')).map((x) => x.name);
      }));
      const fresh = { v: CACHE_VERSION, fetchedAt: now(), groups };
      writeCache(fresh);
      return fresh;
    } catch (e) {
      if (cached) { log.warn?.(`[logos] using the cached index: ${e.message}`); return cached; }
      throw new Error(`could not reach tv-logos (${e.message})`);
    }
  }

  async function fetchPng(hit) {
    const r = await doFetch(`${RAW}${hit.dir}/${hit.file}`, { signal: signal(), headers: { 'User-Agent': 'Videodyne' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < PNG.length || buf.length > MAX_BYTES || !buf.subarray(0, PNG.length).equals(PNG)) throw new Error('not a usable PNG');
    return buf;
  }

  async function run(todo) {
    const index = await ensureIndex();
    const lookup = buildLookup(index.groups);
    job.phase = 'download';
    const queue = todo.slice();
    const worker = async () => {
      while (queue.length) {
        if (job.cancelled) return;
        const ch = queue.shift();
        job.current = ch.name;
        if (hasLogo(ch.id)) { job.skipped += 1; job.done += 1; continue; }
        const hit = matchLogo(ch.name, lookup);
        if (!hit) {
          job.unmatched += 1; job.done += 1;
          // Named, not just counted: a channel with no match is the one the owner has to look at,
          // and a count alone says how many without saying which.
          if (job.unmatchedNames.length < UNMATCHED_NAMES) job.unmatchedNames.push(ch.name);
          continue;
        }
        try {
          const buf = await fetchPng(hit);
          if (job.cancelled) return;
          if (hasLogo(ch.id)) job.skipped += 1; // the owner uploaded one while this was in flight
          else if (save(ch.id, buf, 'image/png')) {
            job.added += 1;
            if (hit.via === 'parent') job.parent += 1;
          } else job.failed += 1;
        } catch (e) {
          if (job.cancelled) return;
          job.failed += 1;
          log.warn?.(`[logos] ${ch.name}: ${e.message}`);
        }
        job.done += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    job.current = '';
    job.phase = job.cancelled ? 'cancelled' : 'done';
  }

  function start(db) {
    if (job?.running) return { started: false, ...publicStatus(job) };
    const todo = eligibleChannels(db).filter((c) => !hasLogo(c.id));
    job = { ...blank(), ctl: new AbortController(), cancelled: false };
    job.running = true;
    job.total = todo.length;
    job.started = now();
    if (!todo.length) {
      job.running = false; job.phase = 'done'; job.finished = now(); job.promise = Promise.resolve();
      return { started: true, total: 0 };
    }
    job.phase = 'index';
    job.promise = run(todo)
      .catch((e) => {
        job.phase = job.cancelled ? 'cancelled' : 'error';
        if (!job.cancelled) job.error = String(e.message || e);
      })
      .finally(() => { job.running = false; job.current = ''; job.finished = now(); });
    return { started: true, total: todo.length };
  }

  function status(db) {
    const out = publicStatus(job || blank());
    if (db) {
      try { out.candidates = eligibleChannels(db).filter((c) => !hasLogo(c.id)).length; }
      catch { out.candidates = 0; }
    }
    return out;
  }

  function cancel() {
    if (!job?.running) return { cancelled: false };
    job.cancelled = true;
    job.ctl.abort();
    return { cancelled: true };
  }

  return { start, cancel, status, whenIdle: () => job?.promise || Promise.resolve() };
}

/** Mount the three routes; `o.downloader` is the tests' seam, one downloader per server otherwise. */
export function registerLogodl(app, db, o = {}) {
  const downloader = o.downloader || createLogoDownload(o);
  app.get('/api/channels/logos', () => downloader.status(db));
  app.post('/api/channels/logos', () => downloader.start(db));
  app.post('/api/channels/logos/cancel', () => downloader.cancel());
  return downloader;
}

