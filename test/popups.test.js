import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/db.js';
import { FACT_TTL, MISS_TTL, factKey, readFacts, writeFacts } from '../src/popups.js';

// The cache a music video's pop-ups are read from (POP/P1). One table, keyed by artist|title|year, and
// it holds a recorded miss as deliberately as a fact: an ambiguous or empty track must not be re-asked
// on every airing. Times are epoch seconds, like blocks and programmes.
const fresh = () => { const db = new DatabaseSync(':memory:'); db.exec(SCHEMA); return db; };

test('the table arrives with the schema, so an install needs no migration to get it', () => {
  const db = fresh();
  const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='popup_facts'").get();
  assert.equal(t?.name, 'popup_facts');
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_popup_expires'").get(), 'the expiry is indexed, because every read filters on it');
});

test('a fetched fact set is written and read back whole', () => {
  const db = fresh();
  const facts = [{ kind: 'credit', text: 'Produced by Stephen Street.' }, { kind: 'date', text: 'Released in 1988.' }];
  writeFacts(db, 'morrissey|suedehead|1988', { status: 'hit', mbId: 'mb-1', facts, now: 1000 });
  const row = readFacts(db, 'morrissey|suedehead|1988', 1000);
  assert.equal(row.status, 'hit');
  assert.equal(row.mbId, 'mb-1');
  assert.deepEqual(row.facts, facts);
  assert.equal(row.expires, 1000 + FACT_TTL);
});

test('a miss is cached, and reads as a miss rather than as nothing', () => {
  const db = fresh();
  writeFacts(db, 'a|b|1999', { status: 'miss', now: 500 });
  const row = readFacts(db, 'a|b|1999', 500);
  assert.equal(row.status, 'miss');
  assert.equal(row.facts, null);
  assert.equal(row.mbId, null);
});

test('an expired row reads as absent, which is what lets a later pass retry', () => {
  const db = fresh();
  writeFacts(db, 'k', { status: 'hit', facts: [{ text: 'x' }], now: 1000 });
  assert.ok(readFacts(db, 'k', 1000 + FACT_TTL - 1), 'still inside the window');
  assert.equal(readFacts(db, 'k', 1000 + FACT_TTL), null, 'expiry is exclusive');
  assert.equal(readFacts(db, 'k', 1000 + FACT_TTL + 1), null);
});

test('a second write replaces the first, so a refetch refreshes the whole row', () => {
  const db = fresh();
  const key = 'a|b|2001';
  writeFacts(db, key, { status: 'miss', now: 100 });
  writeFacts(db, key, { status: 'hit', mbId: 'mb-2', facts: [{ text: 'later' }], now: 200 });
  const row = readFacts(db, key, 200);
  assert.equal(row.status, 'hit');
  assert.deepEqual(row.facts, [{ text: 'later' }]);
  assert.equal(row.mbId, 'mb-2');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM popup_facts').get().n, 1, 'one row per track, never two');
});

test('the key folds case, accents and punctuation but never the year', () => {
  assert.equal(factKey({ artist: 'Beyoncé', title: 'Crazy in Love', year: 2003 }), factKey({ artist: 'beyonce', title: 'CRAZY IN LOVE!', year: '2003' }));
  assert.notEqual(factKey({ artist: 'A', title: 'B', year: 1999 }), factKey({ artist: 'A', title: 'B', year: 2000 }));
  assert.equal(factKey({ artist: 'A', title: 'B' }), 'a|b|', 'a track with no year keeps an empty field rather than dropping it');
  assert.equal(factKey(), '||');
  assert.equal(factKey({ artist: 'The The', title: 'This Is the Day', year: 1983 }), 'the the|this is the day|1983');
});

test('a status that is neither hit nor miss is a caller bug, and says so', () => {
  const db = fresh();
  assert.throws(() => writeFacts(db, 'k', { status: 'maybe' }), /hit or miss/);
  assert.equal(readFacts(db, 'k'), null, 'the refused write left nothing behind');
});

test('the window is thirty days, for a fact and for a miss alike', () => {
  assert.equal(FACT_TTL, 30 * 24 * 3600);
  assert.equal(MISS_TTL, FACT_TTL);
});

test('an unreadable payload reads as no facts rather than throwing at a caller', () => {
  const db = fresh();
  writeFacts(db, 'k', { status: 'hit', facts: [{ text: 'x' }], now: 10 });
  db.prepare("UPDATE popup_facts SET payload='{not json' WHERE key='k'").run();
  const row = readFacts(db, 'k', 10);
  assert.equal(row.status, 'hit');
  assert.equal(row.facts, null);
});
