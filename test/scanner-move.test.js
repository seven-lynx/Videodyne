import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { contentHash, scanLibrary } from '../src/scanner.js';

// A rename must keep the item id, its channel membership and its watch place. The routine scan
// still skips an unchanged file; only a new path or a touched file of the same size reads the cheap
// head/tail fingerprint, and a vanished row waits for reconciliation before deletion.

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const root = path.join(dir, 'media');
  fs.mkdirSync(root);
  const db = openDb(path.join(dir, 'config'));
  const id = Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('Films',?,'movies')").run(root).lastInsertRowid);
  const lib = () => db.prepare('SELECT * FROM libraries WHERE id=?').get(id);
  const scan = async () => {
    const p = { files: 0, dirs: 0, changed: 0, removed: 0, moved: 0 };
    await scanLibrary(db, lib(), p);
    return p;
  };
  const put = (rel, bytes = Buffer.alloc(1024, 1)) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
    return full;
  };
  const done = () => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { dir, root, db, id, scan, put, done };
}

test('the cheap fingerprint reads the head and tail, not the middle of the file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-content-hash-'));
  const file = path.join(dir, 'film.mkv');
  try {
    const bytes = Buffer.alloc(200 * 1024, 7);
    fs.writeFileSync(file, bytes);
    const first = await contentHash(file, bytes.length);
    assert.match(first, /^[0-9a-f]{40}$/);
    bytes[100 * 1024] = 9; // between the head and tail windows
    fs.writeFileSync(file, bytes);
    assert.equal(await contentHash(file, bytes.length), first, 'a middle-byte change is outside the fingerprint');
    bytes[0] = 8;
    fs.writeFileSync(file, bytes);
    assert.notEqual(await contentHash(file, bytes.length), first, 'a head change is a different file identity');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a moved file keeps its item id, channel membership and watch state', async () => {
  const { root, db, scan, put, done } = fresh('videodyne-move-');
  try {
    const oldPath = put(path.join('Old', 'Film.mkv'), Buffer.from('move me'));
    await scan();
    const before = db.prepare('SELECT id, content_hash FROM items').get();
    assert.ok(before.content_hash, 'a new file gets the cheap fingerprint');
    db.prepare("INSERT INTO channels(id,key,kind,auto_name) VALUES(1,'movie:test','movie','Test')").run();
    db.prepare('INSERT INTO channel_items(channel_id,item_id) VALUES(1,?)').run(before.id);
    db.prepare("INSERT INTO watch_state(viewer,item_id,position,duration,mtime,updated,done) VALUES('alice',?,12,120,1,1,0)").run(before.id);

    const newPath = put(path.join('New', 'Film.mkv'), Buffer.from('move me'));
    fs.rmSync(oldPath);
    const p = await scan();
    const rows = db.prepare('SELECT id, path, content_hash, missing_since FROM items').all();
    assert.equal(rows.length, 1, 'the new path did not add a second row');
    assert.equal(rows[0].id, before.id, 'the moved file kept its item id');
    assert.equal(rows[0].path, newPath);
    assert.equal(rows[0].missing_since, null);
    assert.equal(rows[0].content_hash, before.content_hash);
    assert.equal(p.moved, 1);
    assert.equal(p.removed, 0);
    assert.ok(db.prepare('SELECT 1 FROM channel_items WHERE channel_id=1 AND item_id=?').get(before.id), 'channel membership survived');
    assert.equal(db.prepare("SELECT position FROM watch_state WHERE viewer='alice' AND item_id=?").get(before.id).position, 12, 'watch state survived');
    assert.equal(root.endsWith('media'), true);
  } finally { done(); }
});

test('a deleted file leaves its missing row until the next scan confirms it', async () => {
  const { db, scan, put, done } = fresh('videodyne-missing-');
  try {
    put(path.join('Keep.mkv'), Buffer.from('keep'));
    const gonePath = put(path.join('Gone.mkv'), Buffer.from('gone'));
    await scan();
    const goneId = db.prepare('SELECT id FROM items WHERE path=?').get(gonePath).id;
    fs.rmSync(gonePath);

    const first = await scan();
    const row = db.prepare('SELECT id, missing_since FROM items WHERE id=?').get(goneId);
    assert.ok(row, 'the first missing scan keeps the row');
    assert.ok(row.missing_since, 'and marks when its path vanished');
    assert.equal(first.removed, 0, 'nothing is deleted on the marking scan');

    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await scan();
    assert.equal(db.prepare('SELECT 1 FROM items WHERE id=?').get(goneId), undefined, 'the confirming scan removes it');
    assert.equal(second.removed, 1);
    assert.ok(db.prepare('SELECT 1 FROM items WHERE path LIKE ?').get('%Keep.mkv'), 'the unchanged file stays');
  } finally { done(); }
});
