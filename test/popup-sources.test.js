import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/db.js';
import { MISS_TTL, readFacts } from '../src/popups.js';
import { RETRY_TTL, collectFacts, mbSearch, nfoFacts, warmFacts, wikidataClaims, wikipediaProse } from '../src/popup-sources.js';

// MusicBrainz as a pop-up source (POP/P2): the offline shape of its recording search, and the answers a
// matcher has to survive - a hit, a second credit, a namesake, a tie, an era that is wrong, a 404, a 429
// and a request that never comes back. The mock is keyed on the recording title the query carries, so no
// case touches the wire and none of them depends on what MusicBrainz holds today.
let ua = '', inc = '', asked = 0;
const rec = (id, credits, { date = '2014-11-10', secondary = [], rels = [] } = {}) => ({
  id,
  'artist-credit': credits.map((name) => ({ name, artist: { name } })),
  releases: date ? [{ date, 'release-group': { 'secondary-types': secondary } }] : [],
  relations: rels.map((resource) => ({ type: 'music video', url: { resource } })),
});

const mock = http.createServer((req, res) => {
  asked++;
  const u = new URL(req.url, 'http://x');
  ua = req.headers['user-agent'] || '';
  inc = u.searchParams.get('inc') || '';
  const title = (/recording:"([^"]*)"/.exec(u.searchParams.get('query') || '') || [])[1] || '';
  const json = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (title === 'Missing') return json({ error: 'Not Found' }, 404);
  if (title === 'Busy') return json({ error: 'Your requests are exceeding the allowable rate limit.' }, 429);
  if (title === 'Slow') return;                      // never answered: the abort is the case
  if (title === 'Namesake') return json({ recordings: [rec('mb-c', ['Morrissey Tribute Band'])] });
  if (title === 'Tie') return json({ recordings: [rec('mb-a', ['Morrissey']), rec('mb-b', ['Morrissey'])] });
  if (title === 'Dated') return json({ recordings: [rec('mb-d', ['Morrissey'], { date: '2019-05-01' })] });
  if (title === 'Halo') return json({ recordings: [rec('mb-halo', ['Beyoncé'], { date: '2008-11-18' })] });
  if (title === 'Wikidated') return json({ recordings: [rec('mb-wd', ['Morrissey'], { date: '1988-04-01', rels: ['https://www.wikidata.org/wiki/Q100'] })] });
  if (title === 'Uptown Funk') {
    return json({ recordings: [
      rec('mb-album', ['Mark Ronson', 'Bruno Mars']),
      rec('mb-video', ['Mark Ronson', 'Bruno Mars'], { secondary: ['Music Video'], rels: ['https://www.youtube.com/watch?v=OPf0YbXqDm0'] }),
    ] });
  }
  json({ recordings: [] });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${mock.address().port}`;
test.after(() => { mock.closeAllConnections?.(); mock.close(); });
// The production budget is four seconds and no case here needs it: `Slow` never answers, so it passes its
// own 40 ms over this, and a case that wedged for some other reason fails in a blink instead of in seconds.
const ask = (meta, opts = {}) => mbSearch(meta, { base, gapMs: 0, timeoutMs: 400, ...opts });

test('an official video beats the album track of the same year, and the id, year and relations come back', async () => {
  const hit = await ask({ artist: 'Mark Ronson', title: 'Uptown Funk', year: 2014 });
  assert.deepEqual(hit, { mbId: 'mb-video', released: 2014, urlRels: ['https://www.youtube.com/watch?v=OPf0YbXqDm0'] });
  assert.match(ua, /Videodyne/, 'MusicBrainz wants an agent that names the app and a way to reach it');
  assert.match(inc, /url-rels/, 'the relations are what carry the video');
});

test('a duet matches on either credit, and a spelling meets its accent through the fold', async () => {
  const second = await ask({ artist: 'Bruno Mars', title: 'Uptown Funk', year: 2014 });
  assert.equal(second.mbId, 'mb-video', 'the second name on the record is a name on the record');
  const folded = await ask({ artist: 'BEYONCE', title: 'Halo', year: 2008 });
  assert.equal(folded.mbId, 'mb-halo');
});

test('a namesake artist is a miss, because a wrong pop-up is worse than none', async () => {
  assert.equal(await ask({ artist: 'Morrissey', title: 'Namesake', year: 1988 }), null);
});

test('two equally good candidates are a miss, not a guess', async () => {
  assert.equal(await ask({ artist: 'Morrissey', title: 'Tie', year: 1988 }), null);
});

test('a release two years off the item is a miss, and one year off is not', async () => {
  assert.equal(await ask({ artist: 'Morrissey', title: 'Dated', year: 2014 }), null);
  const near = await ask({ artist: 'Mark Ronson', title: 'Uptown Funk', year: 2015 });
  assert.equal(near.mbId, 'mb-video', 'a year either way is the same record, released in another market');
});

test('a 404 and a 429 each resolve to a miss rather than a throw', async () => {
  assert.equal(await ask({ artist: 'Morrissey', title: 'Missing', year: 1988 }), null);
  assert.equal(await ask({ artist: 'Morrissey', title: 'Busy', year: 1988 }), null);
});

test('a request that never comes back is a miss, and the abort ends the wait', async () => {
  const started = Date.now();
  assert.equal(await ask({ artist: 'Morrissey', title: 'Slow', year: 1988 }, { timeoutMs: 40 }), null);
  assert.ok(Date.now() - started < 3000, 'the clock is the timeout, not the mock');
});

test('a track with no artist or no title is a miss without a request at all', async () => {
  const before = asked;
  assert.equal(await ask({ artist: '', title: 'Suedehead', year: 1988 }), null);
  assert.equal(await ask({ artist: 'Morrissey', title: '  ', year: 1988 }), null);
  assert.equal(asked, before, 'nothing was asked, so nothing can be rate limited');
});

// ---- the sidecar .nfo (POP/P3) ----------------------------------------------------------------------
// A downloaded music video carries its own facts beside it: a `<director>` and a `<uniqueid type="imvdb">`.
// Reading it offline is the whole point - it is a file in the same folder, so the broadcast path can ask
// it without a network (D6), and a file that is not there is a miss rather than a reason to ask anyone.
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-popup-'));
const withDir = (fn) => { const dir = tmpdir(); try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const sidecar = (extra) => `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<musicvideo>
  <title>Suedehead</title>
  <artist>Morrissey</artist>
  <year>1988</year>
${extra}
  <lockdata>true</lockdata>
</musicvideo>
`;

test('a sidecar shaped like the downloader\'s output yields the director and the IMVDb id', () => withDir((dir) => {
  const file = path.join(dir, 'Morrissey - Suedehead.mkv');
  fs.writeFileSync(file, '');
  fs.writeFileSync(path.join(dir, 'Morrissey - Suedehead.nfo'),
    sidecar('  <director>Tim Broad</director>\n  <uniqueid type="imvdb">11</uniqueid>'));
  assert.deepEqual(nfoFacts(file), { director: 'Tim Broad', imvdbId: '11' });
}));

test('no sidecar is a miss, and an address never touches the disk', () => withDir((dir) => {
  const file = path.join(dir, 'Morrissey - Suedehead.mkv');
  fs.writeFileSync(file, '');
  assert.equal(nfoFacts(file), null, 'a track with no .nfo has no fact, and nothing else is asked');
  let opened = 0;
  const read = () => { opened += 1; throw new Error('no read expected'); };
  assert.equal(nfoFacts('yt:dQw4w9WgXcQ', { read }), null);
  assert.equal(nfoFacts('https://example.test/x.mp4', { read }), null);
  assert.equal(opened, 0, 'a yt: item and a media-server URL have no sidecar, so nothing is opened');
}));

test('an empty <director> is the same miss as no file, even when the id is there', () => withDir((dir) => {
  const file = path.join(dir, 'a.mp4');
  fs.writeFileSync(file, '');
  fs.writeFileSync(path.join(dir, 'a.nfo'), sidecar('  <director></director>\n  <uniqueid type="imvdb">11</uniqueid>'));
  assert.equal(nfoFacts(file), null, 'the director is the fact: a bare id is not a pop-up');
}));

test('a MusicBrainz uniqueid is not mistaken for an IMVDb one, and the director still comes through', () => withDir((dir) => {
  const file = path.join(dir, 'a.mp4');
  fs.writeFileSync(file, '');
  fs.writeFileSync(path.join(dir, 'a.nfo'), sidecar('  <director>Tim Broad</director>\n  <uniqueid type="musicbrainz">8f3a</uniqueid>'));
  assert.deepEqual(nfoFacts(file), { director: 'Tim Broad', imvdbId: null });
}));
// ---- the prefetch (POP/P6) --------------------------------------------------------------------------
// The warm loop is the only caller that asks anybody. What it must never do is call a host that refused
// to answer a fact about the track: a 429 is not "no trivia", and caching it for thirty days would leave
// that track silent for a month.
const freshDb = () => { const db = new DatabaseSync(':memory:'); db.exec(SCHEMA); return db; };

test('a source that refuses is a short miss, not a thirty-day one', async () => {
  const db = freshDb();
  const row = await warmFacts(db, { artist: 'Morrissey', title: 'Busy', year: 1988 }, { base, gapMs: 0, now: 1000 });
  assert.equal(row.status, 'miss');
  assert.equal(row.expires, 1000 + RETRY_TTL, 'a 429 says nothing about the track, so it is retried within the hour');
  assert.deepEqual(readFacts(db, row.key, 1000).facts, null);
});

test('a track with nothing to say anywhere is a miss for thirty days, and a warm row is never re-asked', async () => {
  const db = freshDb();
  const meta = { artist: 'Morrissey', title: 'Namesake', year: 1988 };
  const first = await warmFacts(db, meta, { base, gapMs: 0, now: 1000 });
  assert.equal(first.status, 'miss', 'a namesake is not a fact');
  assert.equal(first.expires, 1000 + MISS_TTL);
  const askedBefore = asked;
  assert.equal(await warmFacts(db, meta, { base, gapMs: 0, now: 2000 }), null, 'the cache is the point');
  assert.equal(asked, askedBefore, 'and a warm row costs no request at all');
});

test('the sidecar is a fact on its own, so a track MusicBrainz has never heard of still gets its director', async () => {
  const db = freshDb();
  const dir = tmpdir();
  try {
    const file = path.join(dir, 'Unknown Song.mp4');
    fs.writeFileSync(file, '');
    fs.writeFileSync(path.join(dir, 'Unknown Song.nfo'), sidecar('  <director>Tim Broad</director>'));
    const row = await warmFacts(db, { artist: 'Morrissey', title: 'Nothing At All', year: 1988, stored: file }, { base, gapMs: 0, now: 1000 });
    assert.equal(row.status, 'hit');
    assert.deepEqual(row.facts, [{ kind: 'credit', text: 'Directed by Tim Broad.', source: 'IMVDb' }]);
    assert.equal(row.expires, 1000 + MISS_TTL, 'a hit lives as long as a miss: these sources move in months');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('collectFacts reports what it could not ask, so the caller can tell a refusal from an empty answer', async () => {
  const refused = await collectFacts({ artist: 'Morrissey', title: 'Busy', year: 1988 }, { base, gapMs: 0 });
  assert.equal(refused.status, 'miss');
  assert.equal(refused.retryable, true);
  const empty = await collectFacts({ artist: 'Morrissey', title: 'Namesake', year: 1988 }, { base, gapMs: 0 });
  assert.equal(empty.retryable, false, 'the source answered; the answer was no');
});
// ---- Wikidata (POP/P9) ------------------------------------------------------------------------------
// The entity is reached from the relations MusicBrainz already returned, so the mock answers the two
// calls the resolver makes: the entity itself, and the labels of the entities its claims point at. Two
// requests, never one per claim, and never a title search (D9).
let wdAsked = 0;
const claim = (value) => [{ mainsnak: { datavalue: { value } } }];
const wd = http.createServer((req, res) => {
  wdAsked += 1;
  const u = new URL(req.url, 'http://x');
  const json = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/wiki/Special:EntityData/Q100.json') {
    return json({ entities: { Q100: { claims: {
      P57: claim({ id: 'Q7' }), P162: claim({ id: 'Q8' }), P86: claim({ id: 'Q9' }),
      P364: claim({ id: 'Q10' }), P577: claim({ time: '+1988-10-00T00:00:00Z', precision: 10 }),
    }, sitelinks: { enwiki: { title: 'Suedehead (song)' } } } } });
  }
  if (u.pathname === '/wiki/Special:EntityData/Q200.json') return json({ entities: { Q200: { claims: {} } } });
  if (u.pathname === '/wiki/Special:EntityData/Q404.json') return json({ error: 'no such entity' }, 404);
  if (u.pathname === '/w/api.php') {
    return json({ entities: {
      Q7: { labels: { en: { value: 'Tim Broad' } } }, Q8: { labels: { en: { value: 'Stephen Street' } } },
      Q9: { labels: { en: { value: 'Stephen Street' } } }, Q10: { labels: { en: { value: 'English' } } },
    } });
  }
  json({}, 404);
});
await new Promise((r) => wd.listen(0, '127.0.0.1', r));
const wdBase = `http://127.0.0.1:${wd.address().port}`;
test.after(() => { wd.closeAllConnections?.(); wd.close(); });

test('the claims a recording points at become facts, with their labels fetched once', async () => {
  const r = await wikidataClaims(['https://www.youtube.com/watch?v=x', 'https://www.wikidata.org/wiki/Q100'], { base: wdBase });
  assert.deepEqual(r.facts.map((f) => f.text), [
    'Directed by Tim Broad.', 'Produced by Stephen Street.', 'Music by Stephen Street.', 'Released in 1988.', 'Performed in English.',
  ]);
  assert.equal(r.wikiTitle, 'Suedehead (song)');
  assert.ok(r.facts.every((f) => f.source === 'Wikidata'), 'every fact says where it came from');
});

test('no Q-id means nothing is asked at all, which is what keeps a namesake out', async () => {
  const before = wdAsked;
  assert.equal(await wikidataClaims(['https://www.youtube.com/watch?v=x'], { base: wdBase }), null);
  assert.equal(wdAsked, before, 'a YouTube relation is not an entity');
});

test('an entity with nothing on it, and one that is not there, are both an answer of nothing', async () => {
  assert.deepEqual(await wikidataClaims(['https://www.wikidata.org/wiki/Q200'], { base: wdBase }), { facts: [], wikiTitle: null });
  assert.equal(await wikidataClaims(['https://www.wikidata.org/wiki/Q404'], { base: wdBase }), null);
});

test('collectFacts puts the Wikidata claims and the sidecar credit in one set', async () => {
  const c = await collectFacts({ artist: 'Morrissey', title: 'Wikidated', year: 1988 }, { base, wikidataBase: wdBase, gapMs: 0 });
  assert.equal(c.status, 'hit');
  assert.equal(c.mbId, 'mb-wd');
  assert.ok(c.facts.some((f) => f.source === 'Wikidata' && f.text === 'Directed by Tim Broad.'));
});
// ---- Wikipedia (POP/P10) ----------------------------------------------------------------------------
// Only the lead section, and only sentences that carry a year, a number or a name. Two at most, never
// adjacent (D14), and every one of them tagged with the source that said it (D10).
let wikiAsked = 0;
const LEAD = 'Suedehead is a song by the English singer Morrissey, released in 1988. It was the first single from his debut album Viva Hate. The video was directed by Tim Broad and filmed in black and white. The single reached number five in the UK chart during November 1988.';
const wiki = http.createServer((req, res) => {
  wikiAsked += 1;
  const u = new URL(req.url, 'http://x');
  const json = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/w/api.php' && u.searchParams.get('titles') === 'Suedehead (song)') return json({ query: { pages: { 1: { extract: LEAD } } } });
  if (u.pathname === '/w/api.php') return json({ query: { pages: { 1: {} } } });
  json({}, 404);
});
await new Promise((r) => wiki.listen(0, '127.0.0.1', r));
const wikiBase = `http://127.0.0.1:${wiki.address().port}`;
test.after(() => { wiki.closeAllConnections?.(); wiki.close(); });

test('the lead section gives two sentences, never adjacent, each tagged Wikipedia', async () => {
  const facts = await wikipediaProse('Suedehead (song)', { base: wikiBase });
  assert.equal(facts.length, 2);
  assert.match(facts[0].text, /^Suedehead is a song/);
  assert.match(facts[1].text, /^The video was directed/);
  assert.ok(facts.every((f) => f.source === 'Wikipedia'), 'the tag is the attribution');
  assert.ok(!facts.some((f) => /\bIt was\b/.test(f.text)), 'a sentence that opens on a pronoun has no referent on screen');
});

test('no title is no request, and an article with no extract is no fact', async () => {
  const before = wikiAsked;
  assert.deepEqual(await wikipediaProse('   ', { base: wikiBase }), []);
  assert.equal(wikiAsked, before);
  assert.deepEqual(await wikipediaProse('Some Other Song', { base: wikiBase }), []);
});

test('collectFacts carries the article through from the Wikidata entity', async () => {
  const c = await collectFacts({ artist: 'Morrissey', title: 'Wikidated', year: 1988 }, { base, wikidataBase: wdBase, wikipediaBase: wikiBase, gapMs: 0 });
  assert.ok(c.facts.some((f) => f.source === 'Wikipedia'), 'the entity named the article, so the article is read');
  assert.ok(c.facts.some((f) => f.source === 'Wikidata'));
});