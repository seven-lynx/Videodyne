import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../src/db.js';
import { initAuth } from '../src/auth.js';
import { parseRange, registerVod, verdict } from '../src/vod.js';

// A file served straight off the owner's disk needs three things to be true at once, and each of them is a
// case here: the bytes a range names are the bytes that leave (so the fixture writes a real ten-byte file
// into a real temp folder and the route is driven through `app.inject` - no port, no ffmpeg), the file
// resolves inside its own library and nowhere else, and the route sits behind the password.
//
// `parseRange` is pinned harder than the route because it is the one function a careless edit makes
// generous: "serve whatever it asks for" is a quiet data leak, and a range the server cannot honour must
// come back as `null` rather than as a short read the client cannot tell from a truncated file.

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const db = openDb(path.join(dir, 'db'));
  const root = path.join(dir, 'Films');
  fs.mkdirSync(root);
  const lib = (name, where = root) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)')
    .run(name, where, 'movies').lastInsertRowid);
  /** an item whose file really exists, so a 404 can only come from the rule and not from the disk */
  const put = (library, abs, bytes = 'ABCDEFGHIJ') => {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
    return Number(db.prepare(`INSERT INTO items(library_id,kind,path,title,runtime,probed,size)
      VALUES (?,'movie',?,'A Film',0,1,?)`).run(library, abs, bytes.length).lastInsertRowid);
  };
  /** an item that only has a path: a `yt:` address, a file the scan lost, a file another folder holds */
  const row = (library, p) => Number(db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES (?,'movie',?,'A Film',0,1)")
    .run(library, p).lastInsertRowid);
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, root, db, lib, put, row, done };
}

test('a range names the bytes a player asks for: both ends, open-ended, and a suffix', () => {
  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 }, 'a suffix counts back from the end');
  assert.deepEqual(parseRange('bytes=0-999', 100), { start: 0, end: 99 }, 'an end past the file is clamped');
  assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 }, 'a suffix longer than the file is the file');
  assert.deepEqual(parseRange('bytes=0-0', 100), { start: 0, end: 0 }, 'one byte is a range');
  assert.deepEqual(parseRange(' Bytes = 5 - 7 ', 100), { start: 5, end: 7 }, 'the header is whitespace and case');
});

test('a range the server cannot honour is null, never a short read', () => {
  assert.equal(parseRange('bytes=100-', 100), null, 'a start at the size is past the end');
  assert.equal(parseRange('bytes=200-300', 100), null);
  assert.equal(parseRange('bytes=10-5', 100), null, 'a backwards range names nothing');
  assert.equal(parseRange('bytes=-0', 100), null, 'a zero-byte suffix is nothing, not the whole file');
  assert.equal(parseRange('bytes=-', 100), null);
  assert.equal(parseRange('bytes=', 100), null);
  assert.equal(parseRange('bytes=0-1,4-5', 100), null, 'two ranges are two requests, not a multipart body');
  assert.equal(parseRange('items=0-5', 100), null, 'only bytes are ranged here');
  assert.equal(parseRange('nonsense', 100), null);
  assert.equal(parseRange('bytes=0-5', 0), null, 'an empty file has no bytes to name');
  assert.equal(parseRange('bytes=0-5', undefined), null);
});

test('the ladder plays what a browser plays, remuxes a container it does not, and transcodes what it cannot name', () => {
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264', acodec: 'aac' }), 'direct');
  assert.equal(verdict({ container: 'MOV', vcodec: 'H264', acodec: 'MP3' }), 'direct', 'ffprobe names them in any case');
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264' }), 'direct', 'no audio track is still decodable');
  assert.equal(verdict({ container: 'mkv', vcodec: 'h264', acodec: 'aac' }), 'remux', 'the streams are fine, the box is not');
  assert.equal(verdict({ container: 'ts', vcodec: 'h264', acodec: 'mp3' }), 'remux');
  assert.equal(verdict({ container: 'mkv', vcodec: 'hevc', acodec: 'aac' }), 'transcode', 'hevc plays in half the browsers');
  assert.equal(verdict({ container: 'mp4', vcodec: 'h264', acodec: 'truehd' }), 'transcode');
  assert.equal(verdict({}), 'transcode', 'a codec nobody has measured is never assumed to play');
  assert.equal(verdict(), 'transcode');
  assert.equal(verdict({ container: 'mp4', vcodec: null, acodec: null }), 'transcode');
});

test('a play with no range is the whole file, and it says so', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-whole-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    const r = await app.inject({ method: 'GET', url: `/vod/${id}/file` });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body, 'ABCDEFGHIJ', 'ten bytes, the whole file');
    assert.equal(r.headers['content-length'], '10');
    assert.equal(r.headers['accept-ranges'], 'bytes', 'a player is told it may seek before it tries to');
    assert.match(r.headers['content-type'], /^video\/mp4\b/, 'served as a film, not as a download');
  } finally { await app.close(); done(); }
});

test('a ranged GET answers exactly the bytes it names, with the range in the headers', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-range-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mkv'));
    const get = (range) => app.inject({ method: 'GET', url: `/vod/${id}/file`, headers: { range } });

    const both = await get('bytes=2-4');
    assert.equal(both.statusCode, 206);
    assert.equal(both.body, 'CDE');
    assert.equal(both.headers['content-range'], 'bytes 2-4/10');
    assert.equal(both.headers['content-length'], '3', 'the length is the range, not the file');

    const open = await get('bytes=7-');
    assert.equal(open.body, 'HIJ', 'open-ended runs to the last byte');
    assert.equal(open.headers['content-range'], 'bytes 7-9/10');

    const suffix = await get('bytes=-2');
    assert.equal(suffix.body, 'IJ', 'a suffix is the tail, which is how a player reads the atom of an MP4');
    assert.equal(suffix.headers['content-range'], 'bytes 8-9/10');

    const none = await get('bytes=50-60');
    assert.equal(none.statusCode, 416);
    assert.equal(none.headers['content-range'], 'bytes */10', '416 says the size, so the client can ask again');
  } finally { await app.close(); done(); }
});

test('only a file inside its own library is served: a sibling folder, a stream address and a lost file are all 404', async () => {
  const { dir, root, db, lib, put, row, done } = fresh('videodyne-vod-refuse-');
  const app = Fastify();
  registerVod(app, db);
  try {
    const films = lib('Films');
    // a real file in a folder whose name merely starts the same way: `/Films2/film.mp4` is not inside `/Films`
    const sibling = put(films, path.join(`${root}2`, 'film.mp4'));
    // a real file outside the library altogether, so the 404 is the rule and not a missing disk
    const outside = put(films, path.join(dir, 'elsewhere', 'film.mp4'));
    // a library an item cannot escape into: the row's own library is a different folder
    const other = put(lib('Other', path.join(dir, 'Other')), path.join(root, 'film.mp4'));
    const remote = row(films, 'yt:dQw4w9WgXcQ');
    const lost = row(films, path.join(root, 'gone.mp4'));

    const status = async (id) => (await app.inject({ method: 'GET', url: `/vod/${id}/file` })).statusCode;
    assert.equal(await status(sibling), 404, 'a name that starts the same is not the same folder');
    assert.equal(await status(outside), 404, 'outside the shelf');
    assert.equal(await status(other), 404, 'the item is filed under a library that does not hold it');
    assert.equal(await status(remote), 404, 'a yt: address is not a file');
    assert.equal(await status(lost), 404, 'a file deleted since the scan');
    assert.equal(await status(987654), 404, 'an item that does not exist');
    assert.equal(await status('abc'), 404, 'an id that is not an id');
  } finally { await app.close(); done(); }
});

test('/vod/ is behind the password: a film is not public because its name is', async () => {
  const { db, root, lib, put, done } = fresh('videodyne-vod-auth-');
  const app = Fastify();
  // the server initialises auth before any route (src/server.js:54), and the hook only binds the routes
  // registered after it - so the order here is the order there
  const { getToken } = initAuth(app, db);
  registerVod(app, db);
  try {
    const id = put(lib('Films'), path.join(root, 'film.mp4'));
    assert.equal((await app.inject({ method: 'GET', url: `/vod/${id}/file` })).statusCode, 200, 'no password, no lock');

    const set = await app.inject({ method: 'POST', url: '/api/auth/password', payload: { password: 'hunter22' } });
    assert.equal(set.statusCode, 200);
    const key = getToken();
    assert.ok(key, 'a password mints the key a player logs in with');

    const anon = await app.inject({ method: 'GET', url: `/vod/${id}/file` });
    assert.equal(anon.statusCode, 401, 'the bytes are behind the lock the moment one exists');
    assert.match(anon.headers['www-authenticate'] || '', /Bearer/);

    const keyed = await app.inject({ method: 'GET', url: `/vod/${id}/file?key=${encodeURIComponent(key)}` });
    assert.equal(keyed.statusCode, 200, 'an IPTV player that logs in with ?key= can fetch the file');
    assert.equal(keyed.body, 'ABCDEFGHIJ');
  } finally { await app.close(); done(); }
});
