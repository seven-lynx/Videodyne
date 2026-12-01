import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { getBlockAt, rescheduleFuture, ensureChannelSchedule } from '../src/scheduler.js';

// `rescheduleFuture(db, now, [ids])` is the only thing that deletes part of the guide, so an id
// landing in another channel's `IN (...)` list would wipe a schedule nobody asked about. Both
// channels here are disabled and empty, so `ensureSchedule` plans nothing afterwards and the rows
// that move are exactly the ones the delete touched.
const NOW = 1_700_000_000;

function setup() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sched-')));
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(1,1,'movie','/media/films/a.mkv','A',100,1)").run();
  const chan = db.prepare("INSERT INTO channels(key,kind,auto_name,enabled,item_count) VALUES(?,'movie',?,0,0)");
  chan.run('one', 'One');
  chan.run('two', 'Two');
  const prog = db.prepare('INSERT INTO programmes(channel_id,item_id,start,end) VALUES(?,1,?,?)');
  prog.run(1, NOW + 600, NOW + 6600);
  prog.run(2, NOW + 600, NOW + 6600);
  // a stray ad break: a block nothing claims, which the second delete is for
  const block = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,start,end) VALUES(?,NULL,'ad',?,?)");
  block.run(1, NOW + 700, NOW + 730);
  block.run(2, NOW + 700, NOW + 730);
  const future = (c) => db.prepare('SELECT COUNT(*) AS n FROM programmes WHERE channel_id=? AND start > ?').get(c, NOW).n;
  const breaks = (c) => db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE channel_id=? AND start > ?').get(c, NOW).n;
  return { db, future, breaks };
}

test('rescheduling one channel leaves the other channel alone', async () => {
  const { db, future, breaks } = setup();
  await rescheduleFuture(db, NOW, [1]);
  assert.equal(future(1), 0);
  assert.equal(breaks(1), 0);
  assert.equal(future(2), 1);
  assert.equal(breaks(2), 1);
});

test('no channel list still clears every channel', async () => {
  const { db, future } = setup();
  await rescheduleFuture(db, NOW);
  assert.equal(future(1), 0);
  assert.equal(future(2), 0);
});

test('every channel id is a bound parameter, never a number inside the statement', async () => {
  const { db } = setup();
  const seen = [];
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => { seen.push(sql); return prepare(sql); };
  await rescheduleFuture(db, NOW, [1, 2]);
  const deletes = seen.filter((sql) => sql.startsWith('DELETE FROM programmes WHERE start > ?'));
  assert.equal(deletes.length, 1);
  assert.match(deletes[0], /channel_id IN \(\?,\?\)$/); // one placeholder per id
  assert.doesNotMatch(deletes[0], /\d/);               // any digit here is a value spliced into SQL
});

test('an id that is not a number deletes nothing instead of building IN (NaN)', async () => {
  const { db, future } = setup();
  await rescheduleFuture(db, NOW, ['not-an-id']);
  assert.equal(future(1), 1);
  assert.equal(future(2), 1);
});

// A bumper is chosen at random from the ident library, which on a multi-network roster means a
// Nightshade bumper could open a Gavel programme. A clip named for the network answers first; a
// network with no bumper of its own keeps the random choice rather than losing its ident.
test('the bumper named for the channel network plays, and a network without one still gets a bumper', () => {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ident-')));
  setSettings(db, { identsEnabled: true });
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  const item = db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(1,'movie',?,?,600,1)");
  const chan = db.prepare("INSERT INTO channels(key,kind,auto_name,enabled,item_count,network) VALUES(?,'movie',?,1,3,?)");
  const link = db.prepare('INSERT INTO channel_items(channel_id,item_id) VALUES(?,?)');
  const [night, gavel] = [['night', 'nightshade'], ['gavel', 'gavel']].map(([key, network]) => {
    const id = Number(chan.run(key, key, network).lastInsertRowid);
    for (let n = 1; n <= 3; n++) link.run(id, Number(item.run(`/media/films/${key}${n}.mkv`, `${key} ${n}`).lastInsertRowid));
    return id;
  });
  const ad = db.prepare("INSERT INTO ads(title,source,file,duration,status,kind) VALUES(?,?,?,5,'ready','ident')");
  const shade = Number(ad.run('bump-nightshade', '/idents/bump-nightshade.mp4', '/idents/bump-nightshade.mp4').lastInsertRowid);
  const chortle = Number(ad.run('bump-chortle', '/idents/bump-chortle.mp4', '/idents/bump-chortle.mp4').lastInsertRowid);
  ensureChannelSchedule(db, night, NOW);
  ensureChannelSchedule(db, gavel, NOW);
  const idents = (c) => db.prepare("SELECT ad_id FROM blocks WHERE channel_id=? AND kind='ident'").all(c).map((r) => r.ad_id);
  const own = idents(night);
  assert.ok(own.length > 0, 'the network channel plays no bumper at all');
  assert.deepEqual([...new Set(own)], [shade], 'a bumper not named for this network played');
  const other = idents(gavel);
  assert.ok(other.length > 0, 'a channel whose network has no bumper lost its ident');
  assert.ok(other.every((id) => id === shade || id === chortle), `picked outside the ready idents: ${other}`);
});

test("a block carries the show's own audio choice and the programme's loudness, and a film carries neither", () => {
  // The broadcaster hands this to the stream picker, and the track route reads it to answer `saved`, so
  // it has to come from the one block lookup rather than a second query that could disagree. The loudness
  // measurement rides along for the same reason: a gain read from a second query could disagree with the
  // block that actually aired.
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-block-')));
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'TV','/media/tv','tv')").run();
  db.prepare("INSERT INTO shows(id,library_id,path,title,audio_pref) VALUES(5,1,'/media/tv/show','Show','jpn')").run();
  db.prepare("INSERT INTO items(id,library_id,show_id,kind,path,title,runtime,lufs,probed) VALUES(9,1,5,'episode','/media/tv/show/e1.mkv','E1',1400,-27.4,1)").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(10,1,'movie','/media/tv/film.mkv','Film',5400,1)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'tv:one','tv','One',1)").run();
  db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,start,end) VALUES(1,NULL,'content',9,?,?),(1,NULL,'content',10,?,?)")
    .run(NOW, NOW + 600, NOW + 600, NOW + 1200);

  const episode = getBlockAt(db, 1, NOW + 60);
  assert.equal(episode.item_show, 5);
  assert.equal(episode.show_audio, 'jpn');
  assert.equal(episode.m_lufs, -27.4); // L1's measurement, so the programme path can apply the gain
  const film = getBlockAt(db, 1, NOW + 660);
  assert.equal(film.item_show, null);
  assert.equal(film.show_audio, null); // no show, so no language can be claimed for it
  assert.equal(film.m_lufs, null); // never measured: the film plays at the level it was encoded at
});

