import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { nextTrack } from '../src/scheduler.js';

// Next song cuts a rotation channel to its next track: the airing track is shortened to the press, and
// everything after its old end moves back by the seconds saved. The times are pinned: these cases are
// about the shift arithmetic, not about two readings of "now". No ffmpeg is started.
const NOW = 1_700_000_000;

function setup({ kind = 'music' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-next-'));
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Music','/media/music','music')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(1,1,'track','/media/music/a.mp3','A',180,1)").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(2,1,'track','/media/music/b.mp3','B',180,1)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'one',?,'One',0)").run(kind);
  const prog = db.prepare('INSERT INTO programmes(id,channel_id,item_id,start,end) VALUES(?,1,?,?,?)');
  prog.run(1, 1, NOW - 100, NOW + 400); // the rotation entry on air
  prog.run(2, 2, NOW + 400, NOW + 700); // the entry after it, moved back by the cut
  const block = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,start,end) VALUES(1,?,?,?,?,?)');
  block.run(1, 'content', 1, NOW - 100, NOW + 80); // the track on air
  block.run(1, 'content', 2, NOW + 80, NOW + 260);
  block.run(1, 'content', 1, NOW + 260, NOW + 400);
  block.run(2, 'content', 1, NOW + 400, NOW + 550);
  setSettings(db, { adsEnabled: false });
  return { db, dir, close: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const rows = (db, sql, ...a) => db.prepare(sql).all(...a).map((r) => ({ ...r }));
const one = (db, sql, ...a) => ({ ...db.prepare(sql).get(...a) });

test('nextTrack shortens the airing track and pulls every later block and programme back', () => {
  const { db, close } = setup();
  try {
    assert.deepEqual(nextTrack(db, 1, NOW), { skipped: true, seconds: 80 });

    assert.deepEqual(one(db, 'SELECT start, end FROM blocks WHERE channel_id=1 ORDER BY start LIMIT 1'), { start: NOW - 100, end: NOW });
    assert.deepEqual(rows(db, 'SELECT start, end FROM blocks WHERE channel_id=1 ORDER BY start'), [
      { start: NOW - 100, end: NOW },
      { start: NOW, end: NOW + 180 },
      { start: NOW + 180, end: NOW + 320 },
      { start: NOW + 320, end: NOW + 470 },
    ]);
    assert.deepEqual(rows(db, 'SELECT id, start, end FROM programmes ORDER BY id'), [
      { id: 1, start: NOW - 100, end: NOW + 320 },
      { id: 2, start: NOW + 320, end: NOW + 620 },
    ]);
  } finally { close(); }
});

test('nextTrack refuses a track with under two seconds left and leaves the schedule alone', () => {
  const { db, close } = setup();
  try {
    const before = rows(db, 'SELECT id, start, end FROM blocks ORDER BY id');
    const refused = nextTrack(db, 1, NOW + 79);
    assert.equal(refused.skipped, false);
    assert.equal(refused.why, 'this track is already ending');
    assert.deepEqual(rows(db, 'SELECT id, start, end FROM blocks ORDER BY id'), before);
  } finally { close(); }
});

test('nextTrack refuses a channel that is not a music or radio rotation', () => {
  const { db, close } = setup({ kind: 'tv' });
  try {
    const before = rows(db, 'SELECT id, start, end FROM blocks ORDER BY id');
    assert.deepEqual(nextTrack(db, 1, NOW), { skipped: false, why: 'not a rotation channel' });
    assert.deepEqual(rows(db, 'SELECT id, start, end FROM blocks ORDER BY id'), before);
  } finally { close(); }
});

test('nextTrack refuses an instant with no content on air', () => {
  const { db, close } = setup();
  try {
    assert.deepEqual(nextTrack(db, 1, NOW + 5000), { skipped: false, why: 'no content on air' });
  } finally { close(); }
});
