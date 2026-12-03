// Pop-up facts for music video channels (POP): the fact set fetched for one track, or the record that
// the track has nothing usable, cached so the broadcast path can read it without touching the network.
//
// The key is artist|title|year, folded, because that is what the scanner stores and what survives a
// rescan. A miss is cached exactly like a hit: an ambiguous or empty track must not be re-asked on
// every airing, and 30 days is the window that lets a later pass retry without asking constantly.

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
