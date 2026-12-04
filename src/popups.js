// Pop-up facts for music video channels (POP): the fact set fetched for one track, or the record that
// the track has nothing usable, cached so the broadcast path can read it without touching the network.
//
// The key is artist|title|year, folded, because that is what the scanner stores and what survives a
// rescan. A miss is cached exactly like a hit: an ambiguous or empty track must not be re-asked on
// every airing, and 30 days is the window that lets a later pass retry without asking constantly.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { getSettings } from './db.js';

/** How long a fact set is trusted, in seconds: these sources move in months, not in minutes. */
export const FACT_TTL = 30 * 24 * 3600;
/** The same window, under the name the plan and the docs use for a track that had nothing to say. */
export const MISS_TTL = FACT_TTL;

/**
 * The fold this feature keys on, and matches an artist by: accents dropped, lowercased, punctuation to a
 * space. Exported because `popup-sources.js` has to agree with `factKey` exactly - a fold that differs
 * between the key and the matcher is a cache that misses forever.
 */
export function fold(s) {
  return String(s ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
// a year is part of the identity and also the thing that separates a song from its remake, so it is
// kept even when the item has none
const year = (y) => {
  const n = Number(y);
  return Number.isFinite(n) && n >= 1000 && n <= 9999 ? String(Math.trunc(n)) : '';
};

/** The one identity a track has: `artist|title|year`, folded. */
export function factKey({ artist, title, year: y } = {}) {
  return `${fold(artist)}|${fold(title)}|${year(y)}`;
}

const parse = (text) => {
  if (!text) return null;
  try { const v = JSON.parse(text); return Array.isArray(v) ? v : null; } catch { return null; }
};

/**
 * The cached fact set for this key, or null when there is none or it has expired. Never throws: a
 * caller on the broadcast path has to be able to treat "no row" and "unreadable row" the same way.
 */
export function readFacts(db, key, now = Date.now() / 1000) {
  try {
    const r = db.prepare('SELECT key, mb_id, payload, status, fetched, expires FROM popup_facts WHERE key=?').get(key);
    if (!r || !(Number(r.expires) > now)) return null;
    return { key: r.key, mbId: r.mb_id || null, status: r.status, facts: parse(r.payload), fetched: r.fetched, expires: r.expires };
  } catch { return null; }
}

/**
 * Store a fact set, or a miss when `facts` is empty. `status` is the caller's verdict and is not
 * inferred from `facts`, so "the sources answered and had nothing" stays distinguishable from "the
 * fetch failed" in a row a human can read.
 */
export function writeFacts(db, key, { status, mbId = null, facts = null, now = Date.now() / 1000, ttl = FACT_TTL } = {}) {
  if (status !== 'hit' && status !== 'miss') throw new TypeError(`popup fact status is hit or miss, not ${status}`);
  const span = Number(ttl), expires = now + (Number.isFinite(span) && span > 0 ? span : FACT_TTL);
  const payload = Array.isArray(facts) && facts.length ? JSON.stringify(facts) : null;
  db.prepare(`INSERT INTO popup_facts(key, mb_id, payload, status, fetched, expires) VALUES(?,?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET mb_id=excluded.mb_id, payload=excluded.payload, status=excluded.status,
      fetched=excluded.fetched, expires=excluded.expires`)
    .run(key, mbId, payload, status, now, expires);
  return { key, mbId, status, facts: payload ? facts : null, fetched: now, expires };
}

// ---- rendering (POP/P4) ---------------------------------------------------------------------------
// A pop-up is drawn where nothing else is: a music video's own lower third owns the bottom band for its
// first 8 s (broadcaster.js:449-456) and the channel bug owns the top-right corner (broadcaster.js:566-570),
// so the fact sits top-left, in an opaque box.

/** At most this many in one track: more than this is a documentary, not a pop-up. */
export const MAX_POPUPS = 8;
const FIRST_AT = 9;                     // the lower third has the bottom band for 0-8 s
const LAST_GAP = 10;                    // nothing in the last ten seconds: the track is already ending
const MIN_LEN = 6, MAX_LEN = 9;
const MIN_GAP = 20, MAX_GAP = 40;       // start to start, so two can never overlap
const MIN_TEXT = 40, MAX_TEXT = 140;
// an opening pronoun has no referent on screen, and brackets or quotes arrive from prose written for a
// page rather than for a caption - both are D11's business, and both are cheap to refuse
const PRONOUN = /^(i|i'm|i've|i'd|you|you're|he|he's|she|she's|it|it's|they|they're|we|we're|my|your|his|her|its|their|our|this|that|these|those|there|who|what)\b/i;
const DENY = /\b(kill(ed|s|ing)?|death|died|dying|suicide|overdose|murder|rape|arrest(ed)?|convict(ed)?|nazi|cancer|addict(ion)?|abuse)\b/i;

/**
 * Is this text fit to air (D11)? A caption's width, not a paragraph's, and no sentence that only makes
 * sense with the page it came from. Dropped here rather than at fetch time, so the cache stays general.
 */
export function usableFact(text) {
  const t = String(text ?? '').trim();
  if (t.length < MIN_TEXT || t.length > MAX_TEXT) return false;
  if (/[()[\]{}\"']/.test(t)) return false;
  if (PRONOUN.test(t)) return false;
  return !DENY.test(t);
}

/** A seeded generator: the same key lays the same track out byte for byte, so a re-airing is identical. */
function seeded(key) {
  let h = 2166136261 >>> 0;
  for (const ch of String(key ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return () => {
    h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}

const hms = (s) => {
  const t = Math.max(0, s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
};
// the escape lyrics.js:103 uses: libass reads an override block out of {}, and a backslash is its own
const esc = (s) => String(s).replace(/\\/g, '\uFF3C').replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');

/**
 * The ASS for one track's pop-ups, or null when there is nothing to draw.
 *
 * Event times are absolute seconds in the track. That is what `subtitleFilter` expects: it shifts PTS
 * around `subtitles=` (streams.js:164-172), so the file has to speak in track time - the one convention
 * this shares with nothing in lyrics.js, whose events are relative to the stretch being encoded.
 */
export function buildPopupAss(facts, { W, H, duration, key = '', font = 'DejaVu Sans', lead = '' } = {}) {
  const total = Number(duration);
  const list = (Array.isArray(facts) ? facts : []).filter((f) => f && usableFact(f.text)).slice(0, MAX_POPUPS);
  if (!list.length || !Number.isFinite(total) || total < FIRST_AT + MIN_LEN + LAST_GAP) return null;
  const rnd = seeded(key);
  const size = Math.round(H * 0.036), x = Math.round(W * 0.04), y = Math.round(H * 0.055);
  const style = `Style: Popup,${font},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,1,0,0,0,100,100,0,0,3,0,0,7,${x},${x},${y},1`;
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n`
    + '[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n'
    + `${style}\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n`;
  const ev = [];
  let start = FIRST_AT, last = '';
  for (const f of list) {
    if (start + MIN_LEN > total - LAST_GAP) break;
    const end = Math.min(start + MIN_LEN + Math.floor(rnd() * (MAX_LEN - MIN_LEN + 1)), total - LAST_GAP);
    const text = `${lead}${String(f.text).trim()}${f.source ? ` \u2014 ${f.source}` : ''}`;
    // two identical lines in a row would read as one pop-up that never left
    if (text !== last) ev.push(`Dialogue: 0,${hms(start)},${hms(end)},Popup,,0,0,0,,{\\fad(200,150)}${esc(text)}`);
    last = text;
    start += MIN_GAP + Math.floor(rnd() * (MAX_GAP - MIN_GAP + 1));
  }
  return ev.length ? head + ev.join('\n') + '\n' : null;
}
// ---- the file the broadcast path burns (POP/P5) ---------------------------------------------------
// The broadcast path does zero network I/O (D6): this reads a cached row and writes an .ass, and a track
// nobody warmed airs exactly as it did before - no filter, no wait, no log line. It is the `streams.js:101`
// degrade, applied to facts rather than to subtitles.

/** A channel may switch its own pop-ups off (POP/P12); a database older than that column reads as on. */
function channelOff(db, channelId) {
  if (channelId == null) return false;
  try { return db.prepare('SELECT popups FROM channels WHERE id=?').get(channelId)?.popups === 0; } catch { return false; }
}

/**
 * The ASS file to burn for this track, or null when it airs unchanged.
 *
 * `enabled` is the setting rather than a read of it, because the caller already has it: `popupsEnabled`
 * defaults to false, so a fresh install is silent until the owner asks for pop-ups. `dir` is the config
 * folder's `popups`, given rather than derived so this module keeps no opinion about where config lives.
 * The file is named from the cache row, so a re-airing of a re-rendered track cannot leave two.
 */
export function popupSubtitle(db, meta, { enabled = false, dir, W, H, font = 'DejaVu Sans', lead = '', channelId = null, now = Date.now() / 1000 } = {}) {
  try {
    if (enabled !== true || !dir) return null;
    if (channelOff(db, channelId)) return null;
    const row = readFacts(db, factKey(meta), now);
    if (row?.status !== 'hit' || !row.facts?.length) return null;
    // the item's runtime is what the schedule gave the block; a track that never probed still gets a file
    // with room for one pop-up rather than nothing at all
    const duration = Number(meta?.runtime) > 0 ? Number(meta.runtime) : 240;
    const ass = buildPopupAss(row.facts, { W, H, duration, key: row.key, font, lead });
    if (!ass) return null;
    fs.mkdirSync(dir, { recursive: true });
    const name = crypto.createHash('md5').update(`${row.key}|${row.fetched}|${duration}|${W}x${H}|${lead}`).digest('hex');
    const file = path.join(dir, `${name}.ass`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, ass);
    return file;
  } catch { return null; }   // a read-only config folder, a rotated database: the track airs unchanged
}
// ---- the cache, as a route (POP/P11) --------------------------------------------------------------
// One read for a person who wants to know whether the feature is working, and one for a track: a fact
// that is wrong is visible here before it airs, which a burn-in cannot offer.

/** The last source that did not answer, for `/api/popups/status`; the warm loop records it. */
let lastError = null;
export function noteFailure(message) { lastError = message ? String(message).slice(0, 200) : null; }

/**
 * `GET /api/popups/status` answers what the cache holds; `?sample=artist|title|year` adds the ASS text
 * for that key. Counts come from one grouped query, so a cache of thousands costs one pass.
 */
export function registerPopups(app, db, { W = 1280, H = 720 } = {}) {
  app.get('/api/popups/status', (req, reply) => {
    const counts = { hit: 0, miss: 0 };
    try {
      for (const r of db.prepare('SELECT status, COUNT(*) AS n FROM popup_facts GROUP BY status').all()) {
        if (r.status in counts) counts[r.status] = Number(r.n);
      }
    } catch { /* a database older than the table answers zeroes */ }
    const answer = { enabled: !!getSettings(db).popupsEnabled, counts, lastError };
    const raw = String(req.query?.sample || '').trim();
    if (!raw) return answer;
    const [artist, title, year] = raw.split('|');
    if (!artist || !title) return reply.code(400).send({ error: 'sample takes artist|title|year, for example sample=Morrissey|Suedehead|1988' });
    const meta = { artist, title, year: year || null };
    const row = readFacts(db, factKey(meta));
    const ass = row?.facts?.length ? buildPopupAss(row.facts, { W, H, duration: 240, key: row.key }) : null;
    return { ...answer, sample: { key: factKey(meta), status: row?.status || null, ass } };
  });
}