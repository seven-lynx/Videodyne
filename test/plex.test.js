import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-plex-'));
// Deliberately the *old* knob name: this file is the live proof that a container still carrying
// `WBTV_CONFIG` keeps working across the rename. The new name is proven in `test/archive.test.js`.
process.env.WBTV_CONFIG = dir;
const { openDb } = await import('../src/db.js');
const { safeRemovals } = await import('../src/scanner.js');
const { plexPartUrl, partRef, discoverPlex, scanPlex, plexClientId, plexGet, plexCheck, plexLink } = await import('../src/plex.js');
const { resolveMedia, getSource, forgetSource } = await import('../src/mediaserver.js');
const { registerPlexAuth } = await import('../src/plexauth.js');
const { SCHEMA } = await import('../src/db.js');

// A Plex that answers JSON, so no XML, no port, no server and no media file. The `fetch` is injected the same way
// media.js injects its `probe`: these tests assert on the requests as much as on the rows they produce, because
// they are the only proof available without a real Plex (see the plan's section 2).
const PLEX = 'http://plex.test:32400';

const EPISODES = [
  { ratingKey: '2001', type: 'episode', title: 'Pilot', summary: 'First.', duration: 1800000, grandparentRatingKey: '1001', grandparentTitle: 'Great Show', grandparentYear: 2010, grandparentThumb: '/library/metadata/1001/thumb/1', parentIndex: 1, index: 1, thumb: '/library/metadata/2001/thumb/1', updatedAt: 111, originallyAvailableAt: '2010-01-01T00:00:00Z', audienceRating: 7.5, contentRating: 'TV-14', Genre: [{ tag: 'Drama' }], Director: [{ tag: 'Director' }], Role: [{ tag: 'Actor', role: 'Hero' }], Media: [{ bitrate: 8000, videoResolution: '1080', Part: [{ key: '/library/parts/301/1700000000/pilot.mkv', Stream: [
    { streamType: 1, codec: 'h264', index: 0 },
    { streamType: 2, codec: 'aac', language: 'eng', title: 'English', default: true, forced: false, index: 1 },
    { streamType: 2, codec: 'aac', language: 'jpn', title: 'Japanese', default: false, forced: false, index: 2 },
    { streamType: 3, codec: 'subrip', language: 'eng', title: 'English', default: false, forced: false, index: 3, key: '/library/streams/9' },
  ] }] }] },
  { ratingKey: '2002', type: 'episode', title: 'Second', duration: 1800123, grandparentRatingKey: '1001', grandparentTitle: 'Great Show', parentIndex: 1, index: 2, updatedAt: 112, Media: [{ Part: [{ key: '/library/parts/302/1700000001/second.mkv' }] }] },
  { ratingKey: '2003', type: 'episode', title: 'No part', duration: 1800000, grandparentRatingKey: '1001' }, // nothing to play: skipped
];
const EXTRAS = [
  { ratingKey: '801', title: 'Trailer', duration: 152000, Media: [{ Part: [{ key: '/library/parts/801/1700000500/trailer.mp4' }] }] },
  { ratingKey: '802', title: 'Featurette', duration: 300000, Media: [{ Part: [{ key: '/library/parts/802/1700000501/feature.mp4' }] }] },
];

const TRACKS = [
  { ratingKey: '4001', type: 'track', title: 'Neon Rain', grandparentTitle: 'The Static', parentTitle: 'Night Drive', duration: 210000, updatedAt: 500, Genre: [{ tag: 'Rock' }], Media: [{ Part: [{ key: '/library/parts/900/1700000400/neon.mp3' }] }] },
  { ratingKey: '4002', type: 'track', title: 'Neon Rain (Live)', grandparentTitle: 'The Static', parentTitle: 'Live at the Hall', duration: 240000, updatedAt: 501, Genre: [{ tag: 'Rock' }], Media: [{ Part: [{ key: '/library/parts/901/1700000401/neon-live.mp3' }] }] },
  { ratingKey: '4003', type: 'track', title: 'Paper Moon', grandparentTitle: 'Velvet Hours', parentTitle: 'Slow Light', duration: 260000, updatedAt: 502, Genre: [{ tag: 'Rock' }], Media: [{ Part: [{ key: '/library/parts/902/1700000402/paper.mp3' }] }] },
];

const MOVIES = [
  { ratingKey: '101', type: 'movie', title: 'A Film', year: 1999, duration: 5400000, studio: 'Warner Bros.', thumb: '/library/metadata/101/thumb/1', updatedAt: 222, Genre: [{ tag: 'Horror' }], Media: [{ Part: [{ key: '/library/parts/141/1699999999/film.mkv' }] }] },
];

const jsonRes = (o, code = 200) => ({ ok: code < 400, status: code, json: async () => o });
const binRes = (b) => ({ ok: true, status: 200, arrayBuffer: async () => b });

function fake({ down = false, episodes = EPISODES, movies = MOVIES, tracks = TRACKS, token = 'tok1', sections, collections = [] } = {}) {
  const seen = [];
  const f = async (u, opts = {}) => {
    seen.push({ url: u, headers: opts.headers || {} });
    if (down) throw new TypeError('fetch failed');
    if (opts.headers['X-Plex-Token'] !== token) return jsonRes({}, 401);
    const { pathname } = new URL(u);
    if (pathname === '/') return jsonRes({ MediaContainer: { friendlyName: 'Test Plex', machineIdentifier: 'abc', version: '1.40.0' } });
    if (pathname === '/library/sections') return jsonRes({ MediaContainer: { Directory: sections || [
      { key: '1', type: 'movie', title: 'Films' }, { key: '2', type: 'show', title: 'Shows' }, { key: '3', type: 'artist', title: 'Music' }] } });
    if (pathname === '/library/sections/2/all') return jsonRes({ MediaContainer: { totalSize: episodes.length, Metadata: episodes } });
    if (pathname === '/library/sections/1/all') return jsonRes({ MediaContainer: { totalSize: movies.length, Metadata: movies } });
    if (pathname === '/library/sections/3/all') return jsonRes({ MediaContainer: { totalSize: tracks.length, Metadata: tracks } });
    if (pathname === '/library/sections/1/collections') return jsonRes({ MediaContainer: { Metadata: collections.map((c) => ({ ratingKey: c.ratingKey, title: c.title })) } });
    const coll = /^\/library\/sections\/1\/collections\/([^/]+)\/children$/.exec(pathname);
    if (coll) { const c = collections.find((x) => String(x.ratingKey) === coll[1]); return jsonRes({ MediaContainer: { Metadata: c ? c.members : [] } }); }
    if (pathname === '/playlists') return jsonRes({ MediaContainer: { Metadata: [] } });
    if (pathname === '/library/metadata/101/extras') return jsonRes({ MediaContainer: { Metadata: EXTRAS } });
    if (/^\/library\/metadata\/[^/]+\/thumb/.test(pathname)) return binRes(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return jsonRes({}, 404);
  };
  f.seen = seen;
  return f;
}

const setup = () => {
  const base = fs.mkdtempSync(path.join(dir, 'db-'));
  const db = openDb(base);
  db.prepare('INSERT INTO sources(kind,name,url,token) VALUES(?,?,?,?)').run('plex', 'Test Plex', PLEX, 'tok1');
  const add = (name, key, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `ms://1/${key}`, type).lastInsertRowid);
  return { db, base, tv: add('Shows', '2', 'tv'), films: add('Films', '1', 'movies'), music: add('Music', '3', 'radio') };
};
const scan = (db, lib, key, doFetch, progress = { files: 0, changed: 0 }) =>
  scanPlex(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(lib), db.prepare('SELECT * FROM sources WHERE id=1').get(), key, progress, { safeRemovals, fetch: doFetch });

test('the part key is the stored path, and the token lives only in the URL ffmpeg reads', () => {
  assert.equal(partRef({ key: '/library/parts/141/1699999999/film.mkv' }), '141/1699999999/film.mkv');
  assert.equal(partRef({ id: 7, file: '/mnt/movies/x y.mkv' }), '7/x y.mkv'); // no key: rebuilt from what Plex did give
  assert.equal(partRef({}), null);
  const src = { url: PLEX, token: 't o k' };
  assert.equal(plexPartUrl(src, '141/1699/a b.mkv'), `${PLEX}/library/parts/141/1699/a%20b.mkv?X-Plex-Token=t%20o%20k`); // each segment, so the slashes survive
  const { db } = setup();
  assert.equal(resolveMedia(db, 'ms://1/141/1699999999/film.mkv'), `${PLEX}/library/parts/141/1699999999/film.mkv?X-Plex-Token=tok1`);
  assert.equal(resolveMedia(db, '/mnt/tv/a.mkv'), '/mnt/tv/a.mkv'); // plain files still pass through
});

test('a Plex server offers its film, TV and music sections, and the token never travels in a URL', async () => {
  const f = fake();
  const d = await discoverPlex(PLEX, 'tok1', { doFetch: f });
  assert.equal(d.name, 'Test Plex');
  assert.equal(d.kind, 'plex');
  assert.equal(d.userId, 'abc');
  assert.deepEqual(d.views, [{ id: '1', name: 'Films', type: 'movies' }, { id: '2', name: 'Shows', type: 'tv' }, { id: '3', name: 'Music', type: 'radio' }]);
  assert.ok(f.seen.every((s) => s.headers['X-Plex-Token'] === 'tok1'), 'the token is a header on every call');
  assert.ok(f.seen.every((s) => !s.url.includes('tok1')), 'and never in a URL');
});

test('a wrong token and an unreachable server say which one it was', async () => {
  await assert.rejects(discoverPlex(PLEX, 'wrong', { doFetch: fake() }), /rejected the token/);
  await assert.rejects(discoverPlex(PLEX, 'tok1', { doFetch: fake({ down: true }) }), /could not reach/);
  await assert.rejects(discoverPlex('', 'tok1', { doFetch: fake() }), /server address/);
  await assert.rejects(discoverPlex(PLEX, '', { doFetch: fake() }), /Plex token/);
});

test('a server with only music offers that section as radio', async () => {
  const f = fake({ sections: [{ key: '3', type: 'artist', title: 'Music' }] });
  const d = await discoverPlex(PLEX, 'tok1', { doFetch: f });
  assert.deepEqual(d.views, [{ id: '3', name: 'Music', type: 'radio' }]);
});

test('a server with no library of any kind still says so', async () => {
  const f = fake({ sections: [{ key: '4', type: 'photo', title: 'Photos' }] });
  await assert.rejects(discoverPlex(PLEX, 'tok1', { doFetch: f }), /no film, TV or music/);
});

test('a TV section becomes a show and its episodes, and a second scan changes nothing', async () => {
  const { db, tv } = setup();
  const f = fake();
  const p = { files: 0, changed: 0 };
  await scan(db, tv, '2', f, p);
  const show = db.prepare('SELECT * FROM shows').get();
  assert.equal(show.title, 'Great Show');
  assert.equal(show.year, 2010);
  const eps = db.prepare("SELECT * FROM items WHERE kind='episode' ORDER BY episode").all();
  assert.equal(eps.length, 2, 'the episode with no Part is skipped: there is nothing to play');
  assert.equal(eps[0].path, 'ms://1/301/1700000000/pilot.mkv');
  assert.equal(eps[0].runtime, 1800);
  assert.equal(eps[1].runtime, 1800, 'Plex reports milliseconds, the schedule thinks in seconds');
  assert.equal(eps[0].season, 1);
  assert.equal(eps[0].episode, 1);
  assert.equal(eps[0].aired, '2010-01-01');
  assert.equal(eps[0].probed, 1, 'the API duration is trusted: no ffprobe over the network, ever');
  const facts = JSON.parse(eps[0].streams);
  assert.equal(facts.hasAudio, true);
  assert.equal(facts.hasVideo, true);
  assert.deepEqual(facts.audio.map((a) => [a.lang, a.codec, a.default]), [['eng', 'aac', true], ['jpn', 'aac', false]]);
  assert.deepEqual(facts.subs.map((s) => [s.lang, s.codec]), [['eng', 'subrip']]);
  assert.deepEqual(facts.audio.map((a) => a.index), [1, 2], 'each stream keeps Plex\'s own index, so a remote subtitle names the stream Plex does');
  assert.equal(facts.subs[0].index, 3);
  assert.equal(facts.bitrate, 8000);
  assert.equal(facts.videoResolution, '1080');
  assert.equal(eps[1].streams, null, 'a part with no Stream list stores no facts, and the broadcaster then assumes sound rather than probing the URL');
  assert.deepEqual(JSON.parse(eps[0].actors), [
    { name: 'Director', role: 'Director' },
    { name: 'Actor', role: 'Hero' },
  ], 'a director joins the cast map above the cast');
  assert.ok(fs.existsSync(path.join(dir, 'covers', 'plex_1_2001.jpg')), 'the poster was downloaded');
  assert.ok(eps[0].poster.endsWith('plex_1_2001.jpg'));
  assert.ok(f.seen.some((s) => /X-Plex-Container-Start=0&X-Plex-Container-Size=500$/.test(s.url)), 'the library is read a page at a time');
  const again = { files: 0, changed: 0 };
  await scan(db, tv, '2', f, again);
  assert.equal(again.changed, 0, 'an unchanged server changes nothing');
});

test('a film section becomes movies, with the studio and genre the channels are built from', async () => {
  const { db, films } = setup();
  await scan(db, films, '1', fake());
  const row = db.prepare("SELECT * FROM items WHERE kind='movie'").get();
  assert.equal(row.title, 'A Film');
  assert.equal(row.year, 1999);
  assert.equal(row.runtime, 5400);
  assert.equal(row.mpaa, '');
  assert.deepEqual(JSON.parse(row.studios), ['Warner Bros.']);
  assert.deepEqual(JSON.parse(row.genres), ['Horror']);
  assert.equal(row.path, 'ms://1/141/1699999999/film.mkv');
});

test('a Plex server that answers with nothing is not a deleted library', async () => {
  const { db, tv } = setup();
  await scan(db, tv, '2', fake());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM items').get().n, 2);
  // the server is restarting and answers with an empty section, so every item looks gone
  await scan(db, tv, '2', fake({ episodes: [] }), { files: 0, changed: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM items').get().n, 2, 'kept until a second scan agrees');
  // a second scan that agrees is believed
  await scan(db, tv, '2', fake({ episodes: [] }), { files: 0, changed: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM items').get().n, 0);
});

// The product a Plex server records for the request is what its own log and device list show, so the
// name travels on every call, not only the first (BRAND/B2). The identifier is this install's own
// (PLEX2/P1, #29): minted once, kept in `settings`, and put on every source row before a request uses
// it. Only a caller with no database — a test that builds a `src` by hand — reaches the old constant,
// and that fallback is there so a request can never go out with an empty identifier.
test('every request to Plex is signed as Videodyne', async () => {
  const f = fake();
  await discoverPlex(PLEX, 'tok1', { doFetch: f });
  assert.ok(f.seen.length > 0);
  assert.equal(f.seen[0].headers['X-Plex-Product'], 'Videodyne');
  assert.equal(f.seen[0].headers['X-Plex-Client-Identifier'], 'videodyne');
});

test('one install is one Plex device: minted once, kept, and stable across a restart', () => {
  const { db } = setup();
  const first = plexClientId(db);
  assert.match(first, /^[A-Za-z0-9-]+$/, 'Plex documents the header as alphanumerics and dashes');
  assert.equal(plexClientId(db), first, 'a second call in the same process is the same device');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE key='plex_client_id'").get().n, 1, 'and is stored once');

  // the same config folder reopened is the same install: an upgrade must not become a new device
  const cfg = fs.mkdtempSync(path.join(dir, 'cfg-'));
  const once = openDb(cfg);
  const minted = plexClientId(once);
  once.close();
  const reopened = openDb(cfg);
  assert.equal(plexClientId(reopened), minted);
  reopened.close();

  // a second install is a second device, so revoking one in Plex cannot revoke the other
  const other = openDb(fs.mkdtempSync(path.join(dir, 'cfg-')));
  assert.notEqual(plexClientId(other), minted);
  other.close();
});

test('a source row carries the install identifier, and a scan sends it', async () => {
  const { db, films } = setup();
  const id = plexClientId(db);
  forgetSource(1); // the id is cached for a minute across tests, and every setup() owns source 1 in its own database
  const src = getSource(db, 1);
  assert.equal(src.clientId, id, 'getSource signs a Plex row, so no request helper needs an extra argument');
  const f = fake();
  await scanPlex(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(films), src, '1', { files: 0, changed: 0 }, { safeRemovals, fetch: f });
  assert.ok(f.seen.length > 0);
  assert.equal(f.seen[0].headers['X-Plex-Client-Identifier'], id);
  const d = await discoverPlex(PLEX, 'tok1', { doFetch: fake(), clientId: id });
  assert.equal(d.kind, 'plex');
});

test('a hand-edited identifier keeps only the characters Plex documents', () => {
  const { db } = setup();
  db.prepare("INSERT INTO settings(key,value) VALUES('plex_client_id','a b/../c') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  assert.equal(plexClientId(db), 'abc');
  const f = fake();
  return discoverPlex(PLEX, 'tok1', { doFetch: f, clientId: plexClientId(db) }).then(() => {
    assert.equal(f.seen[0].headers['X-Plex-Client-Identifier'], 'abc');
  });
});

// #31: `pages` walks a library 500 items at a time with a 90 s timeout, so one 503 or one timeout on page 4
// aborted the whole scan - which reports failure and changes nothing. Two of those are worth asking again; a
// wrong token and a missing section are not, because waiting cannot turn either into an answer.
const sleepFree = (waits) => (ms) => { waits.push(ms); return Promise.resolve(); };

test('a 5xx is asked again with a backoff, and the later answer is the one returned', async () => {
  let calls = 0;
  const waits = [];
  const doFetch = async () => (++calls === 1 ? jsonRes({}, 503) : jsonRes({ MediaContainer: { ok: true } }));
  const got = await plexGet({ url: PLEX, token: 'tok1' }, '/', { doFetch, wait: sleepFree(waits) });
  assert.equal(calls, 2, 'the second attempt answered, so there was no third');
  assert.deepEqual(waits, [250]);
  assert.deepEqual(got, { MediaContainer: { ok: true } });
});

test('a network error is attempted three times, then reported with the address', async () => {
  let calls = 0;
  const waits = [];
  const doFetch = async () => { calls += 1; throw new TypeError('fetch failed'); };
  await assert.rejects(plexGet({ url: PLEX, token: 'tok1' }, '/', { doFetch, wait: sleepFree(waits) }),
    /could not reach http:\/\/plex\.test:32400 \(fetch failed\)/);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [250, 750]);
});

test('a wrong token is asked once: a 401 does not become a 200 by waiting', async () => {
  let calls = 0;
  const doFetch = async () => { calls += 1; return jsonRes({}, 401); };
  await assert.rejects(plexGet({ url: PLEX, token: 'nope' }, '/', { doFetch, wait: async () => {} }), /rejected the token/);
  assert.equal(calls, 1);
});

test('a 4xx that is not the token is one answer, not three', async () => {
  let calls = 0;
  const doFetch = async () => { calls += 1; return jsonRes({}, 404); };
  await assert.rejects(plexGet({ url: PLEX, token: 'tok1' }, '/library/sections/9/all', { doFetch, wait: async () => {} }), /answered 404/);
  assert.equal(calls, 1);
});

// Plex lists every address its server offers - a LAN IP, a `*.plex.direct` name and a relay - and the LAN one is
// dead the moment the owner is away from home. The three attempts above belong to one address; the list is
// what a scan walks, so the remote address is reached rather than never tried.
const LAN = 'http://192.168.1.20:32400';
const WAN = 'https://attic.plex.direct:32400';
const RELAY = 'https://relay.plex.direct:32400';
const conns = (...uris) => JSON.stringify(uris.map((uri) => ({ uri, local: uri === LAN, relay: uri === RELAY })));

const deadLan = (seen, live) => async (u, o = {}) => {
  seen.push(String(u));
  if (String(u).startsWith(LAN)) throw new TypeError('fetch failed');
  return live(u, o);
};

test('a dead LAN address is walked past: the remote one answers, and the scan says which link it used', async () => {
  const { db, tv } = setup();
  db.prepare('UPDATE sources SET url=?, conns=? WHERE id=1').run(LAN, conns(LAN, WAN, RELAY));
  const seen = [];
  const progress = { files: 0, changed: 0 };
  await scan(db, tv, '2', deadLan(seen, fake()), progress);
  assert.equal(progress.link, 'remote');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 2, 'the scan stored what the remote address answered');
  assert.ok(seen.every((u) => !u.startsWith(RELAY)), 'the relay was never asked: the remote one answered first');
  assert.ok(seen[0].startsWith(LAN), 'the local address is still tried first: it is the cheapest when it works');
});

test('the address that answered is tried first for ten minutes, and after that the list is walked again', async () => {
  const seen = [];
  const src = { id: 7, url: LAN, token: 'tok1', conns: conns(LAN, WAN, RELAY) };
  const t0 = 1_000_000;
  const doFetch = async (u) => {
    seen.push(String(u));
    if (String(u).startsWith(LAN)) throw new TypeError('fetch failed');
    return jsonRes({ MediaContainer: {} });
  };
  await plexGet(src, '/', { doFetch, wait: async () => {}, now: () => t0 });
  assert.deepEqual(seen, [`${LAN}/`, `${WAN}/`]);
  assert.deepEqual(plexLink(src, () => t0 + 60_000), { url: WAN, link: 'remote' });
  seen.length = 0;
  await plexGet(src, '/', { doFetch, wait: async () => {}, now: () => t0 + 60_000 });
  assert.deepEqual(seen, [`${WAN}/`], 'the remote address is asked first, so the dead one costs nothing');
  seen.length = 0;
  await plexGet(src, '/', { doFetch, wait: async () => {}, now: () => t0 + 60_000 + 10 * 60 * 1000 });
  assert.deepEqual(seen, [`${LAN}/`, `${WAN}/`], 'ten minutes on, the list is walked in its own order again');
});

test('the check answers which address a scan would use, and names the token when that is what is wrong', async () => {
  const ok = await plexCheck({ url: LAN, token: 'tok1', conns: conns(LAN, WAN, RELAY) }, { doFetch: deadLan([], fake()), wait: async () => {} });
  assert.equal(ok.reachable, true);
  assert.equal(ok.link, 'remote');
  assert.equal(typeof ok.ms, 'number');
  const bad = await plexCheck({ url: PLEX, token: 'nope' }, { doFetch: fake(), wait: async () => {} });
  assert.equal(bad.reachable, false);
  assert.equal(bad.link, null);
  assert.match(bad.error, /sign in to Plex again/);
});

test('GET /api/sources/:id/check answers reachable, link and ms, and is a 404 for a source that is not there', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO sources(id,kind,name,url,token,user_id,conns) VALUES(?,?,?,?,?,?,?)')
    .run(41, 'plex', 'Attic', LAN, 'tok1', 'machine-abc', conns(LAN, WAN, RELAY));
  const app = Fastify();
  registerPlexAuth(app, db, { doFetch: deadLan([], fake()) });
  const r = await app.inject({ method: 'GET', url: '/api/sources/41/check' });
  assert.equal(r.statusCode, 200);
  const body = r.json();
  assert.equal(body.reachable, true);
  assert.equal(body.link, 'remote');
  assert.equal(typeof body.ms, 'number');
  assert.equal((await app.inject({ method: 'GET', url: '/api/sources/9/check' })).statusCode, 404);
  await app.close();
});

// A collection is a channel the source defines rather than one the planner infers (PLEX2/P6): the five films
// become a manual channel, a re-plan and three more scans leave its number and membership alone, and a
// collection emptied in Plex keeps its row at item_count 0 instead of disappearing.
const FIVE = Array.from({ length: 5 }, (_, i) => ({
  ratingKey: `30${i}`, type: 'movie', title: `Slasher ${i + 1}`, year: 1980 + i, duration: 5400000, updatedAt: 300 + i,
  Genre: [{ tag: 'Horror' }], Media: [{ Part: [{ key: `/library/parts/50${i}/1700000200/film${i}.mkv` }] }],
}));

test('a Plex film\'s trailers become ready adverts that point at the film itself', async () => {
  const { db, films } = setup();
  await scan(db, films, '1', fake());
  const ads = db.prepare('SELECT * FROM ads ORDER BY id').all();
  assert.equal(ads.length, 2, `one advert per extra, read ${ads.map((a) => a.title)}`);
  const [trailer, feature] = ads;
  assert.equal(trailer.status, 'ready');
  assert.equal(trailer.kind, 'movie');
  assert.equal(trailer.duration, 152);
  assert.equal(trailer.title, 'A Film trailer (1999)', 'the year rides in the title, where guessAdYear reads it');
  assert.equal(trailer.file, 'ms://1/801/1700000500/trailer.mp4', 'the extra\'s own part, addressed like an item');
  assert.equal(feature.file, 'ms://1/802/1700000501/feature.mp4');
  assert.equal(fs.existsSync(path.join(dir, 'ads')), false, 'nothing was downloaded');
  const { adPlayable } = await import('../src/ads.js');
  assert.equal(adPlayable(trailer.file), true, 'a media-server spot is playable without a file of ours');
  const { guessAdYear } = await import('../src/daypart.js');
  assert.equal(guessAdYear(trailer.title), 1999, 'the scheduler dates the spot from its title');
  // a second scan inserts nothing new: the extras are already rows
  await scan(db, films, '1', fake());
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ads').get().n, 2);
  db.close();
});

test('a Plex music section scans into tracks that build a radio station', async () => {
  const { db, music } = setup();
  await scan(db, music, '3', fake());
  const rows = db.prepare("SELECT * FROM items WHERE kind='track' ORDER BY title").all();
  assert.equal(rows.length, 3, 'every track is stored');
  assert.equal(rows[0].probed, 1, 'the API duration is trusted');
  assert.equal(rows[0].artist, 'The Static');
  assert.equal(rows[0].album, 'Night Drive');
  assert.equal(rows[0].runtime, 210);
  assert.equal(rows[0].path, 'ms://1/900/1700000400/neon.mp3');
  const { inferChannels } = await import('../src/channels.js');
  inferChannels(db);
  const radio = db.prepare("SELECT key, auto_name AS name, item_count FROM channels WHERE kind='radio' AND item_count>0").all();
  assert.ok(radio.length >= 1, 'no radio station was built from the tracks');
  // and it plays from its part URL, the token in the query and nowhere else
  const { resolveMedia } = await import('../src/mediaserver.js');
  assert.equal(resolveMedia(db, rows[0].path), 'http://plex.test:32400/library/parts/900/1700000400/neon.mp3?X-Plex-Token=tok1');
  db.close();
});

test('a Plex collection becomes a channel the planner and three rescans leave alone', async () => {
  const doFetch = fake({ movies: [...MOVIES, ...FIVE], collections: [{ ratingKey: '900', title: 'Slasher Night', members: FIVE }] });
  const { db, base, films } = setup();
  const ch = () => db.prepare('SELECT * FROM channels WHERE key=?').get('plex:collection:900');
  await scan(db, films, '1', doFetch);
  const first = ch();
  assert.ok(first, 'the collection is a channel');
  assert.equal(first.manual, 1, 'and says the planner did not build it');
  assert.equal(first.auto_name, 'Slasher Night');
  assert.equal(first.item_count, 5);
  assert.ok(first.number >= 1000 && first.number < 2000, `a Plex channel sits in the 1000s, read ${first.number}`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM channel_items WHERE channel_id=?').get(first.id).n, 5);

  const { inferChannels } = await import('../src/channels.js');
  inferChannels(db);
  assert.deepEqual([ch().number, ch().auto_name, ch().item_count], [first.number, 'Slasher Night', 5], 'a re-plan zeroed or renumbered a collection');
  for (let i = 0; i < 3; i++) await scan(db, films, '1', doFetch);
  assert.deepEqual([ch().number, ch().item_count], [first.number, 5], 'a rescan moved or emptied the collection');

  db.close();
  const again = openDb(base);
  inferChannels(again);
  const row = again.prepare('SELECT number, auto_name, item_count FROM channels WHERE key=?').get('plex:collection:900');
  assert.deepEqual({ ...row }, { number: first.number, auto_name: 'Slasher Night', item_count: 5 }, 'the collection did not survive a restart');
  again.close();
});

test('a collection emptied in Plex keeps its channel at zero rather than vanishing', async () => {
  const full = fake({ movies: [...MOVIES, ...FIVE], collections: [{ ratingKey: '900', title: 'Slasher Night', members: FIVE }] });
  const { db, films } = setup();
  await scan(db, films, '1', full);
  const num = db.prepare("SELECT number FROM channels WHERE key='plex:collection:900'").get().number;
  const empty = fake({ movies: MOVIES, collections: [{ ratingKey: '900', title: 'Slasher Night', members: [] }] });
  await scan(db, films, '1', empty);
  const row = db.prepare("SELECT number, item_count FROM channels WHERE key='plex:collection:900'").get();
  assert.deepEqual({ ...row }, { number: num, item_count: 0 });
  db.close();
});

// A Plex item often lists an optimized version as a second Media entry. With `plexPreferOptimized` on, the scan
// stores that one, because a relay link can keep up with it; off, it stores what Plex itself would play (D10,
// PLEX2/P7).
const TWO_VERSIONS = [{
  ratingKey: '77', type: 'movie', title: 'Two Versions', year: 2001, duration: 5400000, updatedAt: 400,
  Genre: [{ tag: 'Horror' }],
  Media: [
    { bitrate: 20000, videoResolution: '1080', Part: [{ key: '/library/parts/700/1700000300/original.mkv' }] },
    { optimizedForStreaming: 1, bitrate: 4000, videoResolution: '720', Part: [{ key: '/library/parts/701/1700000301/optimized.mkv' }] },
  ],
}];

test('"plexPreferOptimized" stores the optimized version, and off stores the original', async () => {
  const { db, films } = setup();
  const paths = () => db.prepare('SELECT path FROM items ORDER BY path').all().map((r) => r.path);
  await scan(db, films, '1', fake({ movies: TWO_VERSIONS }));
  assert.deepEqual(paths(), ['ms://1/700/1700000300/original.mkv']);
  const { setSettings } = await import('../src/db.js');
  setSettings(db, { plexPreferOptimized: true });
  await scan(db, films, '1', fake({ movies: TWO_VERSIONS }));
  assert.ok(paths().includes('ms://1/701/1700000301/optimized.mkv'), `the optimized version was not stored: ${paths()}`);
  db.close();
});

// The silent-programme failure this closes: a media-server row with no stored facts used to be probed over HTTP, and a
// relay hiccup read as "no audio". The broadcaster now answers from the row, or assumes sound, and never probes a URL
// (PLEX2/P7). A local file still takes the probe it always did.
test('a media-server row never reaches ffprobe, and a local file still does', async () => {
  const { contentInfo } = await import('../src/broadcaster.js');
  const { db, films } = setup();
  db.prepare(`INSERT INTO items(library_id,kind,path,title,runtime,probed,streams)
    VALUES (?,'movie','ms://1/141/1699999999/film.mkv','A Film',5400,1,?)`)
    .run(films, JSON.stringify({ audio: [{ lang: 'eng', codec: 'aac', default: true }], subs: [], hasAudio: true, hasVideo: true }));
  const probes = [];
  const probed = async (f) => { probes.push(f); return { hasAudio: false, audio: [], subs: [] }; };
  const stored = await contentInfo(db, 'ms://1/141/1699999999/film.mkv', 'http://plex.test/library/parts/141/1699999999/film.mkv', probed);
  assert.equal(stored.hasAudio, true, 'the stored facts answer, not a probe');
  assert.equal(stored.duration, 5400);
  const bare = await contentInfo(db, 'ms://1/999/1700000999/bare.mkv', 'http://plex.test/library/parts/999/1700000999/bare.mkv', probed);
  assert.equal(bare.hasAudio, true, 'a row with no facts is assumed to carry sound');
  assert.deepEqual(probes, [], 'no media-server URL was probed');
  await contentInfo(db, '/media/films/a film.mkv', '/media/films/a film.mkv', probed);
  assert.deepEqual(probes, ['/media/films/a film.mkv'], 'a local file is still probed');
  db.close();
});

