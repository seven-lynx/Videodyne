import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../src/db.js';
import { artReply } from '../src/art.js';

// A pack's rows carry an archive.org image instead of a poster file (`src/starter.js`), so the art route
// has to answer a URL. It copies the picture into `covers/remote` once and serves that copy from then
// on: a wall of tiles costs one request each, not one per redraw. A far side that refuses is a 404, never
// a 500 - the tile a client cannot fill is its own fallback, and the server made no promise it kept.

function artFixture(prefix = 'videodyne-remote-art-') {
  const dir = fs.mkdtempSync(path.join(tempDir(), prefix));
  const db = openDb(dir);
  const lib = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Films','starter://pack','starter')").run().lastInsertRowid);
  const image = (url) => Number(db.prepare("INSERT INTO items(library_id,kind,path,title,poster) VALUES (?,'movie',?,?,?)")
    .run(lib, url, 'Film', url).lastInsertRowid);
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, db, image, done };
}

function app(db, opts) {
  const a = Fastify();
  a.get('/api/art/:id', (req, reply) => artReply(req, reply, db, opts));
  return a;
}

const jpeg = Buffer.from('remote-poster-bytes');

function stub(bytes = jpeg, type = 'image/jpeg') {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, headers: { get: () => type }, arrayBuffer: async () => bytes };
  };
  return { fetchImpl, calls };
}

test('a URL poster is copied once and answered from the copy, with the type the far side sent', async () => {
  const { dir, db, image, done } = artFixture();
  const f = stub();
  const a = app(db, { configDir: dir, fetchImpl: f.fetchImpl });
  try {
    const id = image('https://archive.org/services/img/DragnetTheHumanBomb');
    const first = await a.inject({ method: 'GET', url: `/api/art/${id}` });
    assert.equal(first.statusCode, 200);
    assert.equal(first.headers['content-type'], 'image/jpeg');
    assert.equal(first.headers['cache-control'], 'public, max-age=86400');
    assert.equal(first.rawPayload.toString(), jpeg.toString(), 'the bytes are the far side\'s own');
    assert.deepEqual(f.calls, ['https://archive.org/services/img/DragnetTheHumanBomb'], 'one request');

    const second = await a.inject({ method: 'GET', url: `/api/art/${id}` });
    assert.equal(second.statusCode, 200);
    assert.equal(second.rawPayload.toString(), jpeg.toString());
    assert.equal(f.calls.length, 1, 'the second view costs no network');
    assert.ok(fs.existsSync(path.join(dir, 'covers', 'remote', `${id}.jpg`)), 'the copy lives in the config dir');
  } finally { await a.close(); done(); }
});

test('a PNG answer keeps its own type and its own file name', async () => {
  const { dir, db, image, done } = artFixture();
  const f = stub(Buffer.from('png-bytes'), 'image/png');
  const a = app(db, { configDir: dir, fetchImpl: f.fetchImpl });
  try {
    const id = image('https://archive.org/services/img/Prelinger');
    const res = await a.inject({ method: 'GET', url: `/api/art/${id}` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.ok(fs.existsSync(path.join(dir, 'covers', 'remote', `${id}.png`)));
  } finally { await a.close(); done(); }
});

test('an unreachable image is a 404, not a 500 and not a hang', async () => {
  const { dir, db, image, done } = artFixture();
  const a = app(db, {
    configDir: dir,
    fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) }),
  });
  try {
    const id = image('https://archive.org/services/img/no-such-item');
    const res = await a.inject({ method: 'GET', url: `/api/art/${id}` });
    assert.equal(res.statusCode, 404);
  } finally { await a.close(); done(); }
});

test('a remote poster also answers a tile width, and the downsize is of the copy', async () => {
  const { dir, db, image, done } = artFixture();
  const f = stub();
  let rendered = 0;
  const render = async ({ src, width, out }) => {
    rendered += 1;
    assert.equal(path.basename(src), `${id}.jpg`, 'the thumbnail is cut from the cached copy');
    assert.ok(fs.existsSync(src));
    fs.writeFileSync(out, Buffer.from(`thumb-${width}`));
    return true;
  };
  const a = app(db, { configDir: dir, fetchImpl: f.fetchImpl, render });
  try {
    const id = image('https://archive.org/services/img/DragnetTheBigActor');
    const res = await a.inject({ method: 'GET', url: `/api/art/${id}?w=240` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/jpeg');
    assert.equal(rendered, 1);
    assert.equal(f.calls.length, 1, 'the copy is reused for the width');
  } finally { await a.close(); done(); }
});
