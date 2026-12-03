import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA, migrate } from '../src/db.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { FACT_TTL, MISS_TTL, buildPopupAss, factKey, popupSubtitle, readFacts, registerPopups, usableFact, writeFacts } from '../src/popups.js';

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

// ---- rendering (POP/P4) ---------------------------------------------------------------------------
// The file has to speak in absolute track seconds (streams.js:164-172 shifts PTS around `subtitles=`),
// stay clear of the lower third and the channel bug, and be identical on a re-airing.
const W = 1280, H = 720, DUR = 240;
const FACT = { text: 'The video was shot in a single unbroken take on a Manchester street in 1988.', source: 'Wikipedia' };
const events = (ass) => ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
const at = (line) => { const [h, m, s] = line.split(',')[1].split(':'); return Number(h) * 3600 + Number(m) * 60 + Number(s); };
const endAt = (line) => { const [h, m, s] = line.split(',')[2].split(':'); return Number(h) * 3600 + Number(m) * 60 + Number(s); };

test('nothing to draw is null, so no file is written', () => {
  assert.equal(buildPopupAss([], { W, H, duration: DUR, key: 'a' }), null);
  assert.equal(buildPopupAss([{ text: 'Too short.' }], { W, H, duration: DUR, key: 'a' }), null, 'a fragment is not a fact');
  assert.equal(buildPopupAss([FACT], { W, H, duration: 20, key: 'a' }), null, 'a track with no room between the lower third and its end gets none');
});

test('the events are monotonic, inside 9 s to duration-10 s, and carry the source', () => {
  const ass = buildPopupAss([FACT, { text: 'It was the first single from the album Viva Hate, released in 1988.', source: 'MusicBrainz' }], { W, H, duration: DUR, key: 'morrissey|suedehead|1988' });
  const ev = events(ass);
  assert.ok(ev.length >= 1);
  let prevEnd = 0;
  for (const line of ev) {
    assert.ok(at(line) >= 9 - 1e-6, 'the lower third keeps the bottom band for the first 8 s');
    assert.ok(endAt(line) <= DUR - 10 + 1e-6, 'nothing airs in the last ten seconds');
    assert.ok(at(line) > prevEnd, 'two pop-ups never overlap, and never go backwards');
    prevEnd = endAt(line);
  }
  assert.match(ass, /\u2014 Wikipedia/, 'every source tag survives into the file');
  assert.match(ass, /PlayResX: 1280/); assert.match(ass, /PlayResY: 720/);
});

test('the layout is top-left in an opaque box, clear of the lower third and the bug', () => {
  const ass = buildPopupAss([FACT], { W, H, duration: DUR, key: 'k' });
  const style = ass.split('\n').find((l) => l.startsWith('Style: Popup,'));
  assert.ok(style, 'a style of its own, so it cannot inherit a lyric position');
  const f = style.split(',');
  assert.equal(f[15], '3', 'BorderStyle 3: an opaque box, not an outline over the picture');
  assert.equal(f[18], '7', 'alignment 7 is top-left, which neither the lower third nor the bug uses');
});

test('the same key lays out the same track byte for byte', () => {
  const one = buildPopupAss([FACT, FACT], { W, H, duration: DUR, key: 'same' });
  const two = buildPopupAss([FACT, FACT], { W, H, duration: DUR, key: 'same' });
  assert.equal(one, two);
});

test('D11 is applied before anything is drawn', () => {
  assert.equal(usableFact(FACT.text), true);
  assert.equal(usableFact('He was born in Manchester and moved to London at the age of eighteen.'), false, 'a bare pronoun has no referent');
  assert.equal(usableFact('The track (a re-recording) charted twice in the same decade, which is rare.'), false, 'brackets do not survive a caption');
  assert.equal(usableFact('Short but true.'), false, 'under 40 characters');
  assert.equal(usableFact('The singer died in a car crash the same year the single was released.'), false, 'the deny-list is the one thing a pop-up must never say');
});
// ---- the file the broadcast path burns (POP/P5) ---------------------------------------------------
// A track nobody warmed must air exactly as it did before: no file, no filter, no wait. What the
// broadcast path reads is the cache and nothing else - the fetching is the warm loop's job (P6).
const META = { kind: 'musicvideo', artist: 'Morrissey', title: 'Suedehead', year: 1988, runtime: 240 };
const tempDir = (fn) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-popups-')); try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('a warmed track yields one .ass file, a recorded miss yields none, and a re-airing names the same file', () => tempDir((dir) => {
  const db = fresh();
  const opts = { enabled: true, dir, W: 1280, H: 720, now: 1000 };
  assert.equal(popupSubtitle(db, META, opts), null, 'no row: the track airs unchanged');
  writeFacts(db, factKey(META), { status: 'miss', now: 1000 });
  assert.equal(popupSubtitle(db, META, opts), null, 'a recorded miss is not a pop-up');
  writeFacts(db, factKey(META), { status: 'hit', facts: [FACT], now: 1000 });
  const file = popupSubtitle(db, META, opts);
  assert.ok(file && fs.existsSync(file), 'a warmed track burns the file');
  assert.match(path.basename(file), /^[0-9a-f]{32}\.ass$/, 'a name of its own, so a path cannot break the filter graph');
  assert.equal(popupSubtitle(db, META, opts), file, 'the second airing names the file the first one wrote');
  assert.equal(fs.readdirSync(dir).length, 1, 'and never a second copy of it');
}));

test('the switch is the only gate on this path, and it is off until the owner turns it on', () => tempDir((dir) => {
  const db = fresh();
  writeFacts(db, factKey(META), { status: 'hit', facts: [FACT], now: 1000 });
  assert.equal(popupSubtitle(db, META, { enabled: false, dir, W: 1280, H: 720, now: 1000 }), null);
  assert.equal(popupSubtitle(db, META, { dir, W: 1280, H: 720, now: 1000 }), null, 'absent is off, not on');
  assert.ok(popupSubtitle(db, META, { enabled: true, dir, W: 1280, H: 720, now: 1000 }));
}));
// ---- the cache as a route (POP/P11) -----------------------------------------------------------------
// One read for somebody who wants to know whether the feature is working at all, and one for a track:
// a fact that is wrong is visible here before it airs, which a burn-in cannot offer.
const withApp = async (fn) => {
  const db = fresh();
  const app = Fastify();
  registerPopups(app, db, { W: 1280, H: 720 });
  try { return await fn(app, db); } finally { await app.close(); }
};

test('the status route counts the cache and says the switch is off on a fresh install', () => withApp(async (app) => {
  const r = await app.inject({ method: 'GET', url: '/api/popups/status' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(JSON.parse(r.body), { enabled: false, counts: { hit: 0, miss: 0 }, lastError: null });
}));

test('the counts are per status, and a sample returns the ASS the track would burn', () => withApp(async (app, db) => {
  db.prepare("INSERT INTO settings(key,value) VALUES('popupsEnabled','true')").run();
  writeFacts(db, factKey(META), { status: 'hit', facts: [FACT], now: Date.now() / 1000 });
  writeFacts(db, 'a|b|', { status: 'miss', now: Date.now() / 1000 });
  const r = await app.inject({ method: 'GET', url: '/api/popups/status' });
  const body = JSON.parse(r.body);
  assert.equal(body.enabled, true);
  assert.deepEqual(body.counts, { hit: 1, miss: 1 });
  const s = JSON.parse((await app.inject({ method: 'GET', url: '/api/popups/status?sample=Morrissey|Suedehead|1988' })).body);
  assert.equal(s.sample.status, 'hit');
  assert.match(s.sample.ass, /Dialogue: 0,/);
}));

test('a sample that is not artist, title and year is a visible refusal', () => withApp(async (app) => {
  const r = await app.inject({ method: 'GET', url: '/api/popups/status?sample=Morrissey' });
  assert.equal(r.statusCode, 400);
  assert.match(JSON.parse(r.body).error, /artist\|title\|year/);
}));
// ---- the per-channel switch (POP/P12) ---------------------------------------------------------------
// The `ads` precedent, exactly: a new column in SCHEMA and the matching ALTER in migrate(), so an
// install that predates it gains the column on open without losing a row - and gains it switched on,
// because a channel nobody has touched must not lose a feature it never knew about.
test('a database that predates the column gains it on open, switched on', () => {
  const db = fresh();
  db.prepare("INSERT INTO channels (key, kind, auto_name, number) VALUES ('music:pop','music','Gloss',501)").run();
  db.exec('ALTER TABLE channels DROP COLUMN popups');
  assert.equal(db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'popups'), false, 'this is the old shape');
  migrate(db);
  assert.equal(db.prepare("SELECT popups FROM channels WHERE key='music:pop'").get().popups, 1);
});

test('one channel switching its own pop-ups off leaves its neighbours alone', () => tempDir((dir) => {
  const db = fresh();
  db.prepare("INSERT INTO channels (key, kind, auto_name, number, popups) VALUES ('music:gloss','music','Gloss',501,1)").run();
  db.prepare("INSERT INTO channels (key, kind, auto_name, number, popups) VALUES ('music:anvil','music','Anvil',502,0)").run();
  const id = (key) => db.prepare('SELECT id FROM channels WHERE key=?').get(key).id;
  writeFacts(db, factKey(META), { status: 'hit', facts: [FACT], now: 1000 });
  const opts = { enabled: true, dir, W: 1280, H: 720, now: 1000 };
  assert.ok(popupSubtitle(db, META, { ...opts, channelId: id('music:gloss') }), 'the station that talks still talks');
  assert.equal(popupSubtitle(db, META, { ...opts, channelId: id('music:anvil') }), null, 'and the one that does not, does not');
}));
test('two genres open the same fact with different words (P13)', () => {
  const one = buildPopupAss([FACT], { W, H, duration: DUR, key: 'same', lead: 'From the record: ' });
  const two = buildPopupAss([FACT], { W, H, duration: DUR, key: 'same', lead: 'Liner note: ' });
  assert.match(one, /From the record: The video was shot/);
  assert.match(two, /Liner note: The video was shot/);
  assert.notEqual(one, two);
});