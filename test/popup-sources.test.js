import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mbSearch } from '../src/popup-sources.js';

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
const ask = (meta, opts = {}) => mbSearch(meta, { base, gapMs: 0, ...opts });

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
