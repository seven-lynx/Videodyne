import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ms-'));
process.env.WBTV_CONFIG = dir;
const { openDb } = await import('../src/db.js');
const { scanLibrary } = await import('../src/scanner.js');
const { discover, normalizeUrl, resolveMedia, parseRemote, isRemote, forgetSource, sameServer, upsertSource } = await import('../src/mediaserver.js');

// a tiny Jellyfin: one user, a TV view with one series and three episodes, a movie view with one film
let down = false;
let externalAuth = ''; // the last Authorization header an authenticated call arrived with
const TICKS = 10_000_000;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (down) { res.destroy(); return; }
  if (req.headers.authorization) externalAuth = req.headers.authorization;
  if (u.pathname === '/System/Info/Public') return json({ ServerName: 'Test Jelly', ProductName: 'Jellyfin Server', Version: '10.9.0' });
  if (!/Token="goodkey"/.test(req.headers.authorization || '')) return json({}, 401); // Jellyfin 12: only the MediaBrowser Authorization header
  if (u.pathname === '/Users') return json([{ Id: 'u1', Name: 'will', Policy: { IsAdministrator: true } }]);
  if (u.pathname === '/Users/u1/Views') return json({ Items: [{ Id: 'tvview', Name: 'Shows', CollectionType: 'tvshows' }, { Id: 'mview', Name: 'Films', CollectionType: 'movies' }, { Id: 'music', Name: 'Music', CollectionType: 'music' }, { Id: 'mvview', Name: 'Music Videos', CollectionType: 'musicvideos' }] });
  if (u.pathname === '/Users/u1/Items') {
    const types = u.searchParams.get('IncludeItemTypes');
    const parent = u.searchParams.get('ParentId');
    let Items = [];
    if (parent === 'tvview' && types === 'Series') Items = [{ Id: 's1', Name: 'Great Show', Overview: 'A show.', ProductionYear: 2010, OfficialRating: 'TV-14', Genres: ['Drama'], Studios: [{ Name: 'BBC One' }] }];
    if (parent === 'tvview' && types === 'Episode') Items = [1, 2, 3].map((n) => ({ Id: `e${n}`, Name: `Ep ${n}`, SeriesId: 's1', ParentIndexNumber: 1, IndexNumber: n, RunTimeTicks: 1800 * TICKS, PremiereDate: `2010-01-0${n}T00:00:00Z`, DateLastSaved: '2024-01-01T00:00:00Z', People: [{ Name: 'Actor', Role: 'Hero', Type: 'Actor' }, { Name: 'Dir', Type: 'Director' }], ...(n === 1 ? { MediaSources: [{ Bitrate: 5000000, MediaStreams: [
      { Type: 'Video', Codec: 'h264', Index: 0, Height: 1080 },
      { Type: 'Audio', Codec: 'aac', Language: 'eng', Title: 'English', IsDefault: true, IsForced: false, Index: 1 },
      { Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsDefault: false, IsForced: false, Index: 2 },
    ] }] } : {}) }));
    if (parent === 'mview' && types === 'Movie') Items = [{ Id: 'm1', Name: 'A Film', ProductionYear: 1999, RunTimeTicks: 5400 * TICKS, Genres: ['Horror'], Studios: [{ Name: 'Warner Bros.' }], OfficialRating: 'R', DateLastSaved: '2024-01-01T00:00:00Z' }, { Id: 'm2', Name: 'No runtime' }];
    if (parent === 'mvview' && types === 'MusicVideo') Items = [{ Id: 'v1', Name: 'Boxers', Artists: ['Morrissey'], Album: 'Your Arsenal', ProductionYear: 1995, RunTimeTicks: 240 * TICKS, DateLastSaved: '2024-01-01T00:00:00Z' }, { Id: 'v2', Name: 'No length' }];
    return json({ Items, TotalRecordCount: Items.length });
  }
  if (/^\/Items\/[^/]+\/Images\/Primary$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9])); }
  json({}, 404);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* open database files on Windows: the OS temp folder cleans up */ } });

test('addresses are tidied up', () => {
  assert.equal(normalizeUrl('192.168.1.111:8096'), 'http://192.168.1.111:8096');
  assert.equal(normalizeUrl('https://jelly.example.com/web/index.html#!/home'), 'https://jelly.example.com');
  assert.equal(normalizeUrl(''), '');
});

test('discovery lists the TV, movie and music-video libraries and ignores the rest', async () => {
  const d = await discover(url, 'goodkey');
  assert.equal(d.name, 'Test Jelly');
  assert.deepEqual(d.views.map((v) => [v.id, v.type]), [['tvview', 'tv'], ['mview', 'movies'], ['mvview', 'music']]);
  assert.equal(d.userId, 'u1');
});

test('a wrong key or an unreachable server gives a clear message', async () => {
  await assert.rejects(discover(url, 'nope'), /rejected the API key/);
  await assert.rejects(discover('127.0.0.1:1', 'goodkey'), /could not reach/);
});

const setup = () => {
  const db = openDb(fs.mkdtempSync(path.join(dir, 'db-')));
  const base = `http://${url}`;
  db.prepare('INSERT INTO sources(kind,name,url,token,user_id) VALUES(?,?,?,?,?)').run('jellyfin', 'Test Jelly', base, 'goodkey', 'u1');
  const add = (name, view, type) => db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `ms://1/${view}`, type).lastInsertRowid;
  return { db, tv: Number(add('Shows', 'tvview', 'tv')), mv: Number(add('Films', 'mview', 'movies')), base };
};
const run = (db, id) => scanLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), { files: 0, changed: 0, dirs: 0 });

test('a TV view becomes shows and episodes, with the studio on the show', async () => {
  const { db, tv } = setup();
  const lib = db.prepare('SELECT * FROM libraries WHERE id=?').get(tv);
  await scanLibrary(db, lib, { files: 0, changed: 0, dirs: 0 });
  const show = db.prepare('SELECT * FROM shows').get();
  assert.equal(show.title, 'Great Show');
  assert.deepEqual(JSON.parse(show.studios), ['BBC One']);
  const eps = db.prepare("SELECT * FROM items WHERE kind='episode' ORDER BY episode").all();
  assert.equal(eps.length, 3);
  assert.equal(eps[0].path, 'ms://1/e1');
  assert.equal(eps[0].runtime, 1800);
  assert.equal(eps[0].season, 1);
  assert.equal(eps[0].aired, '2010-01-01');
  assert.deepEqual(JSON.parse(eps[0].actors), [{ name: 'Actor', role: 'Hero' }]); // the director is not an actor
  const facts = JSON.parse(eps[0].streams);
  assert.equal(facts.hasAudio, true);
  assert.deepEqual(facts.audio.map((a) => [a.lang, a.codec, a.default]), [['eng', 'aac', true]]);
  assert.deepEqual(facts.subs.map((s) => [s.lang, s.codec]), [['eng', 'subrip']]);
  assert.equal(facts.bitrate, 5000000);
  assert.equal(facts.videoResolution, '1080p');
  assert.equal(eps[1].streams, null, 'an item with no MediaStreams stores no facts');
  assert.ok(fs.existsSync(path.join(dir, 'covers', 'ms_1_s1.jpg')), 'the series picture was downloaded');
  assert.ok(db.prepare('SELECT poster FROM shows').get().poster.endsWith('ms_1_s1.jpg'));
  // a second scan of an unchanged server changes nothing
  const again = { files: 0, changed: 0, dirs: 0 };
  await scanLibrary(db, lib, again);
  assert.equal(again.changed, 0);
});

test('a movie view becomes movies, skipping ones with no runtime', async () => {
  const { db, mv } = setup();
  await run(db, mv);
  const rows = db.prepare("SELECT * FROM items WHERE kind='movie'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'A Film');
  assert.deepEqual(JSON.parse(rows[0].studios), ['Warner Bros.']);
});

test('a server that is down leaves the library exactly as it was', async () => {
  const { db, tv } = setup();
  await run(db, tv);
  down = true;
  try { await assert.rejects(run(db, tv), /could not reach|did not answer/); } finally { down = false; }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM items WHERE kind='episode'").get().n, 3);
});

test('item paths never contain the key; it is added only when a stream URL is needed', () => {
  const { db, base } = setup();
  assert.ok(isRemote('ms://1/e1'));
  assert.deepEqual(parseRemote('ms://1/e1'), { source: 1, ref: 'e1' });
  const u = resolveMedia(db, 'ms://1/e1');
  assert.equal(u, `${base}/Videos/e1/stream?static=true&MediaSourceId=e1&ApiKey=goodkey&api_key=goodkey`);
  assert.equal(resolveMedia(db, '/mnt/tv/a.mkv'), '/mnt/tv/a.mkv'); // plain files pass through
});

// #30: a remote item's stream facts come from the scan, so a failed probe over HTTP can no longer make
// `hasAudio` false and air the program silent. A row scanned before the column existed is assumed to carry sound
// rather than probed (PLEX2/P7): the same failure, reached by the other road.
test('#30: stored stream facts answer an ms:// airing, a row without them is not probed, and a local file still is', async () => {
  const { db } = setup();
  const facts = JSON.stringify({ audio: [{ lang: 'eng', title: 'English', default: true, forced: false, codec: 'aac' }], subs: [], hasAudio: true, hasVideo: true, vcodec: 'h264', acodec: 'aac' });
  db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed,streams) VALUES(?,?,?,?,?,1,?)')
    .run(1, 'episode', 'ms://1/e1', 'Ep 1', 1800, facts);
  const { contentInfo } = await import('../src/broadcaster.js');
  let probed = 0;
  const probeFn = async () => { probed += 1; return { duration: 1, hasAudio: false, audio: [], subs: [] }; };
  const info = await contentInfo(db, 'ms://1/e1', 'http://127.0.0.1:1/Videos/e1/stream', probeFn);
  assert.equal(probed, 0, 'the stored facts are used: ffprobe is not run over HTTP');
  assert.equal(info.hasAudio, true);
  assert.equal(info.audio[0].lang, 'eng');
  assert.equal(info.duration, 1800, 'the duration comes from the stored runtime');
  const fallback = await contentInfo(db, 'ms://1/e2', 'http://127.0.0.1:1/Videos/e2/stream', probeFn);
  assert.equal(probed, 0, 'a remote row with no facts is not probed: a relay hiccup would read as no audio');
  assert.equal(fallback.hasAudio, true, 'so it is assumed to carry sound');
  const local = await contentInfo(db, '/media/tv/local.mkv', '/media/tv/local.mkv', probeFn);
  assert.equal(probed, 1, 'a local file still probes exactly as before');
  assert.equal(local.hasAudio, false);
});

test('log lines never carry a media server key, in either spelling', async () => {
  const { hideKeys } = await import('../src/broadcaster.js');
  const out = hideKeys('ffmpeg -i http://h/Videos/1/stream?static=true&ApiKey=SECRET1&api_key=SECRET2 -f x');
  assert.ok(!/SECRET/.test(out), out);
});

// Plex puts the whole account token in the URL, and ffmpeg repeats its input line in every error tail
// (broadcaster.js:656-659): without this rule the token is in the log the first time a piece fails.
test('a Plex part URL is redacted, and the rest of the line survives', async () => {
  const { hideKeys } = await import('../src/broadcaster.js');
  const out = hideKeys('ffmpeg -i http://h:32400/library/parts/141/1699999999/file.mkv?X-Plex-Token=SECRET3 -f hls');
  assert.ok(!/SECRET/.test(out), out);
  assert.match(out, /library\/parts\/141\/1699999999\/file\.mkv/); // still enough to find the file by hand
  assert.match(out, /X-Plex-Token=\*\*\*/);
  assert.ok(!/TOKENX/.test(hideKeys('ffmpeg -i http://h/a?X-Plex-Token=TOKENX&b=1'))); // and behind an `&`
});

test('a Jellyfin music-video view becomes music videos with artist and album', async () => {
  const { db } = setup();
  const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('MVs','ms://1/mvview','music')").run().lastInsertRowid);
  await run(db, id);
  const rows = db.prepare("SELECT kind, title, artist, album, year, runtime FROM items WHERE library_id=?").all(id);
  assert.equal(rows.length, 1, 'the one without a length is skipped');
  assert.deepEqual({ ...rows[0] }, { kind: 'musicvideo', title: 'Boxers', artist: 'Morrissey', album: 'Your Arsenal', year: 1995, runtime: 240 });
});

test('Emby still gets the old header and api_key, and is told apart from Jellyfin', async () => {
  let seen = null;
  const emby = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/System/Info/Public') return json({ ServerName: 'Test Emby', ProductName: 'Emby Server', Version: '4.8.0' });
    seen = { token: req.headers['x-emby-token'], auth: req.headers.authorization };
    if (req.headers['x-emby-token'] !== 'embykey') return json({}, 401);
    if (u.pathname === '/Users') return json([{ Id: 'u1', Name: 'will', Policy: {} }]);
    if (u.pathname === '/Users/u1/Views') return json({ Items: [{ Id: 'mview', Name: 'Films', CollectionType: 'movies' }] });
    json({}, 404);
  });
  await new Promise((r) => emby.listen(0, '127.0.0.1', r));
  try {
    const d = await discover(`127.0.0.1:${emby.address().port}`, 'embykey');
    assert.equal(d.product, 'Emby Server');
    assert.equal(seen.token, 'embykey');
    assert.equal(seen.auth, undefined, 'no MediaBrowser header for Emby');
    const db = openDb(fs.mkdtempSync(path.join(dir, 'db-')));
    db.prepare('INSERT INTO sources(kind,name,url,token,user_id) VALUES(?,?,?,?,?)').run('emby', 'E', 'http://emby:8096', 'embykey', 'u1');
    forgetSource(1); // sources are remembered by id for a minute, and the earlier tests used id 1 in another database
    assert.equal(resolveMedia(db, 'ms://1/x'), 'http://emby:8096/Videos/x/stream?static=true&MediaSourceId=x&api_key=embykey');
  } finally { emby.close(); }
});

test('a series id an episode also uses gets its own cover, and the art already on disk keeps its name', async () => {
  // one id in both namespaces: the server hands out the same string for a series and for an episode
  const jelly = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/System/Info/Public') return json({ ServerName: 'Collide', ProductName: 'Jellyfin Server', Version: '10.9.0' });
    if (!/Token="goodkey"/.test(req.headers.authorization || '')) return json({}, 401);
    if (u.pathname === '/Users') return json([{ Id: 'u1', Name: 'will', Policy: {} }]);
    if (u.pathname === '/Users/u1/Views') return json({ Items: [{ Id: 'tvview', Name: 'Shows', CollectionType: 'tvshows' }] });
    if (u.pathname === '/Users/u1/Items') {
      const Items = u.searchParams.get('IncludeItemTypes') === 'Series'
        ? [{ Id: 'x1', Name: 'Collided Show' }]
        : [{ Id: 'x1', Name: 'The Episode', SeriesId: 'x1', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 1800 * TICKS, DateLastSaved: '2024-01-01T00:00:00Z' }];
      return json({ Items, TotalRecordCount: Items.length });
    }
    if (/^\/Items\/[^/]+\/Images\/Primary$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9])); }
    json({}, 404);
  });
  await new Promise((r) => jelly.listen(0, '127.0.0.1', r));
  try {
    const db = openDb(fs.mkdtempSync(path.join(dir, 'db-')));
    db.prepare('INSERT INTO sources(kind,name,url,token,user_id) VALUES(?,?,?,?,?)').run('jellyfin', 'Collide', `http://127.0.0.1:${jelly.address().port}`, 'goodkey', 'u1');
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Shows','ms://1/tvview','tv')").run().lastInsertRowid);
    await run(db, id);
    const show = db.prepare('SELECT poster FROM shows').get().poster;
    const item = db.prepare("SELECT poster FROM items WHERE kind='episode'").get().poster;
    assert.ok(show, 'the series got its picture');
    assert.ok(item, 'the episode got its picture: the collision no longer routes both writes to the show');
    assert.notEqual(show, item, 'the two namespaces keep one file each');
    assert.ok(path.basename(show).includes('x1') && path.basename(item).includes('x1'), 'both names still carry the id');
    assert.ok(fs.existsSync(show) && fs.existsSync(item));
    assert.equal(fs.readdirSync(path.join(dir, 'covers')).filter((f) => f.includes('x1')).length, 2);
    // a second scan finds both pictures and downloads nothing again
    const again = { files: 0, changed: 0, dirs: 0 };
    await scanLibrary(db, db.prepare('SELECT * FROM libraries WHERE id=?').get(id), again);
    assert.equal(fs.readdirSync(path.join(dir, 'covers')).filter((f) => f.includes('x1')).length, 2);
  } finally { jelly.close(); }
});

// Jellyfin 12 reads the product out of the MediaBrowser Authorization header, so the name has to be
// in the header itself and not in a URL (BRAND/B2).
test('every call to Jellyfin is signed as Videodyne', async () => {
  await discover(url, 'goodkey');
  assert.match(externalAuth, /Client="Videodyne"/);
  assert.match(externalAuth, /DeviceId="videodyne"/);
  assert.doesNotMatch(externalAuth, /WBTV/i);
});

// One server answers at several addresses - a LAN IP, a `*.plex.direct` name, a relay URI - and `sources` is
// UNIQUE on the URL, so adding it twice by two of them stored two rows, listed the same libraries twice and
// duplicated every item and channel (#28). What survives an address change is the identity discovery already
// reports, and `upsertSource` finds the row by it: a second address updates the row rather than adding one.
test('a server added at one address is recognised at another, by the identity discovery reports', () => {
  const db = openDb(fs.mkdtempSync(path.join(dir, 'db-same-')));
  db.prepare('INSERT INTO sources(kind,name,url,token,user_id) VALUES(?,?,?,?,?)')
    .run('plex', 'Attic', 'http://192.168.1.9:32400', 'tok', 'machine-abc');
  // the box's other address: same machineIdentifier, so the same source
  const twin = sameServer(db, 'plex', 'machine-abc');
  assert.equal(twin.id, 1);
  assert.equal(twin.name, 'Attic');
  assert.equal(twin.url, 'http://192.168.1.9:32400');
  // a second box, and a kind whose discovery reports no identity, are not duplicates of it
  assert.equal(sameServer(db, 'plex', 'machine-xyz'), null);
  assert.equal(sameServer(db, 'navidrome', null), null);
  assert.equal(sameServer(db, 'jellyfin', 'machine-abc'), null, 'the kind is part of the identity');
});

test('one server is one row: a second address joins its connections instead of adding a source', () => {
  const db = openDb(fs.mkdtempSync(path.join(dir, 'db-upsert-')));
  const first = upsertSource(db, { kind: 'plex', name: 'Attic', url: 'http://192.168.1.9:32400', token: 'tok1', userId: 'machine-abc' });
  const again = upsertSource(db, { kind: 'plex', name: 'Attic', url: 'https://attic.plex.direct:32400', token: 'tok2', userId: 'machine-abc' });
  assert.equal(again, first, 'the same machine updates the row it already has');
  const rows = db.prepare('SELECT * FROM sources').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, 'https://attic.plex.direct:32400', 'the address just checked is the one on the row');
  assert.equal(rows[0].token, 'tok2');
  assert.deepEqual(JSON.parse(rows[0].conns).map((c) => [c.uri, c.local]), [
    ['http://192.168.1.9:32400', true], // the LAN address it was added at, ranked first so a scan tries it there
    ['https://attic.plex.direct:32400', false],
  ]);
  // a token re-posted at the same address is how a changed token is stored, and it must not lose the connections
  upsertSource(db, { kind: 'plex', name: 'Attic', url: 'https://attic.plex.direct:32400', token: 'tok3', userId: 'machine-abc' });
  assert.equal(JSON.parse(db.prepare('SELECT conns FROM sources').get().conns).length, 2);
  assert.equal(db.prepare('SELECT token FROM sources').get().token, 'tok3');
});

test('a Jellyfin server at a new address moves its row, and a Plex one keeps the list plex.tv gave', () => {
  const db = openDb(fs.mkdtempSync(path.join(dir, 'db-upsert2-')));
  upsertSource(db, { kind: 'jellyfin', name: 'Loft', url: 'http://10.0.0.5:8096', token: 'key1', userId: 'server-id' });
  upsertSource(db, { kind: 'jellyfin', name: 'Loft', url: 'http://10.0.0.6:8096', token: 'key1', userId: 'server-id' });
  const jf = db.prepare('SELECT * FROM sources').all();
  assert.equal(jf.length, 1);
  assert.equal(jf[0].url, 'http://10.0.0.6:8096');
  assert.equal(jf[0].conns, null, 'only a Plex source has a connection list');
  upsertSource(db, { kind: 'plex', name: 'Attic', url: 'http://192.168.1.9:32400', token: 'tok1', userId: 'abc',
    conns: [{ uri: 'http://192.168.1.9:32400', local: true, relay: false }, { uri: 'https://relay.plex.direct:32400', local: false, relay: true }] });
  upsertSource(db, { kind: 'plex', name: 'Attic', url: 'http://192.168.1.9:32400', token: 'tok1', userId: 'abc',
    conns: [{ uri: 'http://192.168.1.9:32400', local: true, relay: false }, { uri: 'https://relay.plex.direct:32400', local: false, relay: true }] });
  const px = db.prepare("SELECT * FROM sources WHERE kind='plex'").all();
  assert.equal(px.length, 1);
  assert.deepEqual(JSON.parse(px[0].conns).map((c) => c.uri),
    ['http://192.168.1.9:32400', 'https://relay.plex.direct:32400'], 'the account list is stored as it stands, once');
});

// ---------------------------------------------------------------------------------------------------------------
// PLEX2/P10: `/api/status` carries one health row per Plex source, and `POST /api/sources/:id/refresh` asks Plex
// to rescan the sections installed here and queues Videodyne's own scan behind it. A server that is off is a row
// that says so, never a thrown route, and the reply to a rescan returns while the scan it started is still going.
// ---------------------------------------------------------------------------------------------------------------
const jsonRes = (o, code = 200) => ({ ok: code < 400, status: code, headers: { get: () => 'application/json' }, json: async () => o });
const plexDb = () => {
  const db = openDb(fs.mkdtempSync(path.join(dir, 'db-plex10-')));
  db.prepare('INSERT INTO sources(id,kind,name,url,token,user_id) VALUES(?,?,?,?,?,?)').run(7, 'plex', 'Attic', 'http://192.168.1.20:32400', 'tok1', 'machine-abc');
  db.prepare('INSERT INTO libraries(id,name,path,type,last_scan) VALUES(?,?,?,?,?)').run(11, 'Attic: Films', 'ms://7/2', 'movies', 1_700_000_000_000);
  return db;
};

test('a stopped Plex server is a health row that says why, and the counts need no request', async () => {
  const { plexHealth } = await import('../src/plex.js');
  const db = plexDb();
  db.prepare('INSERT INTO items(library_id,kind,path,title) VALUES(?,?,?,?)').run(11, 'movie', 'ms://7/9', 'A Film');
  let asked = 0;
  const doFetch = async () => { asked += 1; throw new TypeError('fetch failed'); };
  const [row] = await plexHealth(db, { doFetch, ttl: 0 });
  assert.equal(row.id, 7);
  assert.equal(row.reachable, false);
  assert.equal(row.link, null);
  assert.equal(row.token, true, 'a network failure is not a rejected token');
  assert.match(row.error, /could not reach/, 'the row carries the reason');
  assert.equal(row.sections, 1);
  assert.equal(row.items, 1);
  assert.equal(row.lastScan, 1_700_000_000_000);
  assert.equal(asked, 3, 'one address, asked three times, and nothing waited on the database for it');
  db.close();
});

test('a Plex source that answers reports its link, its token and its counts', async () => {
  const { plexHealth } = await import('../src/plex.js');
  const db = plexDb();
  const [up] = await plexHealth(db, { doFetch: async () => jsonRes({ MediaContainer: {} }), ttl: 0 });
  assert.equal(up.reachable, true);
  assert.equal(up.link, 'direct', 'one typed-in address has no list to rank it');
  assert.equal(up.error, undefined);
  const [bad] = await plexHealth(db, { doFetch: async () => jsonRes({}, 401), ttl: 0 });
  assert.equal(bad.reachable, false);
  assert.equal(bad.token, false, 'a rejected token is the one failure signing out and in again fixes');
  assert.match(bad.error, /sign in to Plex again/);
  db.close();
});

test('a rescan is asked of Plex and of Videodyne, and the answer does not wait for the scan', async () => {
  const Fastify = (await import('fastify')).default;
  const { registerPlexAuth } = await import('../src/plexauth.js');
  const db = plexDb();
  const seen = [];
  const queued = [];
  const app = Fastify();
  registerPlexAuth(app, db, {
    doFetch: async (u) => { seen.push(String(u)); return jsonRes({ MediaContainer: {} }); },
    rescan: (ids) => { queued.push(ids); return new Promise(() => {}); }, // a scan that never finishes
  });
  const r = await app.inject({ method: 'POST', url: '/api/sources/7/refresh' });
  assert.equal(r.statusCode, 200, 'the reply came back while the scan was still going');
  const body = r.json();
  assert.deepEqual(body, { ok: true, sections: ['2'], scanning: 1 });
  assert.deepEqual(queued, [[11]], 'the library installed for that source is what Videodyne scans');
  assert.equal(seen.length, 1);
  assert.equal(seen[0], 'http://192.168.1.20:32400/library/sections/2/refresh');
  await app.close();
  db.close();
});

test('a rescan of a server that will not answer is a sentence, and a library-less source asks nothing', async () => {
  const Fastify = (await import('fastify')).default;
  const { registerPlexAuth } = await import('../src/plexauth.js');
  const db = plexDb();
  const app = Fastify();
  registerPlexAuth(app, db, { doFetch: async () => { throw new TypeError('fetch failed'); } });
  const down = await app.inject({ method: 'POST', url: '/api/sources/7/refresh' });
  assert.equal(down.statusCode, 502);
  assert.match(down.json().error, /did not take the rescan: could not reach/);
  assert.equal((await app.inject({ method: 'POST', url: '/api/sources/9/refresh' })).statusCode, 404);
  db.prepare('INSERT INTO sources(id,kind,name,url,token) VALUES(?,?,?,?,?)').run(8, 'jellyfin', 'Loft', 'http://10.0.0.5:8096', 'k');
  assert.equal((await app.inject({ method: 'POST', url: '/api/sources/8/refresh' })).statusCode, 400, 'only a Plex source rescan its own sections');
  await app.close();
  db.close();
});
