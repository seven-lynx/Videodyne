import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../src/db.js';
import { registerGuide } from '../src/guide.js';
import { ensureSchedule } from '../src/scheduler.js';

// A channel can exist before its schedule does: a fresh scan, a rebuild, a first run. The guide only ever
// read, so such a channel answered an empty row until someone tuned it - the broadcaster plans a channel at
// tune-in - or until the ten-minute tick reached it. `/api/epg` now asks for the plan itself (unawarded, and
// deduped by the scheduler's own guard), and the client's next refresh is full. These cases prove the ask
// and, just as important, that a channel with nothing to air or a live channel never makes it ask again.

function setup(o = {}) {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-guide-')));
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  if (o.kind === 'live') {
    db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,item_count) VALUES(1,'live:one','live','One',1,1)").run();
    db.prepare("INSERT INTO live_streams(id,library_id,name,url,channel_id) VALUES(1,1,'One','http://example.test/one.m3u8',1)").run();
    return db;
  }
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(1,1,'movie','/media/films/a.mkv','A',3600,1)").run();
  if (o.empty) {
    // enabled, no media: a channel the guide is right to leave blank
    db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,item_count) VALUES(1,'movie:one','movie','One',1,0)").run();
    return db;
  }
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,item_count) VALUES(1,'movie:one','movie','One',1,1)").run();
  db.prepare('INSERT INTO channel_items(channel_id,item_id) VALUES(1,1)').run();
  return db;
}

/** The window the web client asks for: two hours behind now, twelve ahead (public/app.js, loadGuide). */
const window = () => {
  const from = Math.floor(Date.now() / 1000 / 1800) * 1800 - 2 * 3600;
  return `from=${from}&to=${from + 14 * 3600}`;
};

test('a channel with media and no schedule is planned when the guide asks', async () => {
  const db = setup();
  let asked = 0;
  let planning = null;
  const app = Fastify();
  registerGuide(app, db, { ensure: () => { asked++; planning = ensureSchedule(db); return planning; } });
  const first = (await app.inject({ url: `/api/epg?${window()}` })).json();
  assert.equal(asked, 1, 'the guide asked for the plan');
  assert.equal((first.programmes['1'] || []).length, 0, 'and answered what it had: the plan is not awaited');
  await planning; // the plan itself carries on after the answer, so let it finish before the table closes
  const second = (await app.inject({ url: `/api/epg?${window()}` })).json();
  assert.ok(second.programmes['1'].length > 0, 'the next refresh lists the channel');
  assert.equal(asked, 1, 'a guide that is full asks for nothing');
  await app.close();
  db.close();
});

test('a channel with nothing to air never makes the guide ask', async () => {
  const db = setup({ empty: true });
  let asked = 0;
  const app = Fastify();
  registerGuide(app, db, { ensure: () => { asked++; } });
  await app.inject({ url: `/api/epg?${window()}` });
  assert.equal(asked, 0, 'there is nothing to plan, so a plan would only be a loop');
  await app.close();
  db.close();
});

test('a live channel rolls its own entries, so it is not an unplanned one', async () => {
  const db = setup({ kind: 'live' });
  let asked = 0;
  const app = Fastify();
  registerGuide(app, db, { ensure: () => { asked++; } });
  const answer = (await app.inject({ url: `/api/epg?${window()}` })).json();
  assert.ok(answer.programmes['1'].length > 0, 'the guide still lists it');
  assert.equal(asked, 0, 'and it asks for no schedule it will never have');
  await app.close();
  db.close();
});
