import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb, setSettings } from '../src/db.js';
import { nextTrack } from '../src/scheduler.js';
import { airingNow, registerSkip } from '../src/skip.js';
import { Broadcaster } from '../src/broadcaster.js';

// Next song cuts a rotation channel to its next track: the airing track is shortened to the press, and
// everything after its old end moves back by the seconds saved. The times are pinned: these cases are
// about the shift arithmetic, not about two readings of "now". No ffmpeg is started.
const NOW = 1_700_000_000;

function setup({ kind = 'music', t = NOW } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-next-'));
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Music','/media/music','music')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(1,1,'track','/media/music/a.mp3','A',180,1)").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(2,1,'track','/media/music/b.mp3','B',180,1)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'one',?,'One',0)").run(kind);
  const prog = db.prepare('INSERT INTO programmes(id,channel_id,item_id,start,end) VALUES(?,1,?,?,?)');
  prog.run(1, 1, t - 100, t + 400); // the rotation entry on air
  prog.run(2, 2, t + 400, t + 700); // the entry after it, moved back by the cut
  const block = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,start,end) VALUES(1,?,?,?,?,?)');
  block.run(1, 'content', 1, t - 100, t + 80); // the track on air
  block.run(1, 'content', 2, t + 80, t + 260);
  block.run(1, 'content', 1, t + 260, t + 400);
  block.run(2, 'content', 1, t + 400, t + 550);
  setSettings(db, { adsEnabled: false });
  return { db, dir, t, close: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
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

test('canNext answers yes only for a rotation channel with content and two seconds left', () => {
  const a = setup();
  try {
    assert.equal(airingNow(a.db, 1, a.t).canNext, true);
    assert.equal(airingNow(a.db, 1, a.t + 79).canNext, false, 'under two seconds left cannot be pressed in time');
    assert.equal(airingNow(a.db, 1, a.t + 5000).canNext, false, 'nothing on air has nothing to cut');
    assert.equal(airingNow(a.db, 9, a.t), null, 'a channel that is not there has no answer at all');
  } finally { a.close(); }

  const b = setup({ kind: 'tv' });
  try {
    assert.equal(airingNow(b.db, 1, b.t).canNext, false, 'a program channel has no next track');
  } finally { b.close(); }

  const c = setup();
  try {
    c.db.prepare("UPDATE blocks SET kind='ad' WHERE channel_id=1 AND start<=? AND end>?").run(c.t, c.t);
    assert.equal(airingNow(c.db, 1, c.t).canNext, false, 'an advert is not a track to skip');
  } finally { c.close(); }
});

test('the next route cuts a rotation channel and refuses a channel that is not one', async () => {
  const { db, close } = setup({ t: Date.now() / 1000 });
  const fake = { stopped: false, cuts: 0, nextTrack() { this.cuts++; return nextTrack(db, 1, Date.now() / 1000); } };
  const app = Fastify();
  registerSkip(app, db, { live: new Map([[1, fake]]) });
  try {
    const airing = await app.inject({ method: 'GET', url: '/api/channels/1/airing' });
    assert.equal(airing.statusCode, 200);
    assert.equal(airing.json().canNext, true);

    const cut = await app.inject({ method: 'POST', url: '/api/channels/1/next' });
    assert.equal(cut.statusCode, 200, cut.body);
    assert.equal(cut.json().ok, true);
    assert.ok(cut.json().seconds >= 70, `seconds ${cut.json().seconds}`);
    assert.equal(fake.cuts, 1, 'the broadcaster on air is the thing that was told');

    assert.equal((await app.inject({ method: 'POST', url: '/api/channels/99/next' })).statusCode, 404);
  } finally { close(); }
});

test('the next route refuses a non-rotation, a channel nobody watches and a track ending now', async () => {
  const tv = setup({ kind: 'tv', t: Date.now() / 1000 });
  const app = Fastify();
  registerSkip(app, tv.db, { live: new Map([[1, { stopped: false }]]) });
  try {
    const refused = await app.inject({ method: 'POST', url: '/api/channels/1/next' });
    assert.equal(refused.statusCode, 409);
    assert.match(refused.json().error, /not a rotation/);
    assert.equal((await app.inject({ method: 'GET', url: '/api/channels/1/airing' })).json().canNext, false);
  } finally { tv.close(); }

  const music = setup({ t: Date.now() / 1000 });
  const app2 = Fastify();
  registerSkip(app2, music.db, { live: new Map([[1, { stopped: false }]]) });
  try {
    const now = Date.now() / 1000;
    music.db.prepare("UPDATE blocks SET end=? WHERE channel_id=1 AND kind='content' AND start<=? AND end>?").run(now + 1, now, now);
    const ending = await app2.inject({ method: 'POST', url: '/api/channels/1/next' });
    assert.equal(ending.statusCode, 409);
    assert.match(ending.json().error, /already ending/);

    const nobody = new Fastify();
    registerSkip(nobody, music.db, { live: new Map() });
    const unwatched = await nobody.inject({ method: 'POST', url: '/api/channels/1/next' });
    assert.equal(unwatched.statusCode, 409);
    assert.match(unwatched.json().error, /not on air/);

    music.db.prepare("DELETE FROM blocks WHERE channel_id=1 AND kind='content'").run();
    const empty = await app2.inject({ method: 'POST', url: '/api/channels/1/next' });
    assert.equal(empty.statusCode, 409);
    assert.match(empty.json().error, /no track/);
  } finally { music.close(); }
});

test('the player draws Next song beside Skip Ads from canNext', () => {
  const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(web, /const nextBtn = h\('button', \{ class: 'skipbtn hidden', id: 'nextBtn', onclick: \(\) => nextSong\(\) \}, 'Next song'\)/);
  assert.match(web, /nextBtn\.classList\.toggle\('hidden', !\(airing\?\.canNext && live\)\)/);
  assert.match(web, /api\(`\/api\/channels\/\$\{id\}\/next`, \{ method: 'POST' \}\)/);
  assert.match(css, /\.skipbar \{[^\n]*display: flex/);
});

test('a next-track press kills the piece on air once and tells the loop where to carry on', () => {
  const t = Date.now() / 1000;
  const { db, close } = setup({ t });
  const b = new Broadcaster(db, 1);
  const kills = [];
  b.proc = { kill: (sig) => kills.push(sig) };
  try {
    assert.equal(b.nextTrack(t).skipped, true);
    assert.deepEqual(kills, ['SIGKILL'], 'the track on air is cut, not waited out');
    assert.ok(b.skipTo > 0, 'the loop is told the instant to carry on from');
    assert.equal(b.nextTrack(t + 5000).skipped, false, 'nothing on air is refused');
    assert.deepEqual(kills, ['SIGKILL'], 'and nothing else is killed');
  } finally {
    b.stopped = true;
    close();
  }
});
