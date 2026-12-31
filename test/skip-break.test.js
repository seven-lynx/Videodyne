import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDb, setSettings } from '../src/db.js';
import { breakAt, skipBreak } from '../src/scheduler.js';
import { airingNow, registerSkip } from '../src/skip.js';
import { Broadcaster } from '../src/broadcaster.js';

// Skip Ads ends the advert break that is on air and pulls everything after it back by the time saved, so a
// channel keeps playing instead of waiting for the wall clock to catch up. Two channels of the same shape:
// the first one is skipped and measured, the second is the control that must not move.
//
// The times are pinned, not read from the clock: every case here is about the arithmetic, never about two
// readings of "now". No ffmpeg is started - the kill is proved against a fake child, and the routes against a
// broadcaster that answers from the database.
const NOW = 1_700_000_000;

function setup({ t = NOW, ads = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-skip-'));
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime) VALUES(1,1,'movie','/media/films/a.mkv','A',2000)").run();
  // the spot the break is made of: the blocks below point at it, and a block with no advert behind it cannot exist
  db.prepare("INSERT INTO ads(id,title,status,file,duration) VALUES(1,'Spot','ready','/media/ads/a.mp4',30)").run();
  const chan = db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,ads) VALUES(?,?,'movie',?,1,?)");
  chan.run(1, 'one', 'One', ads);
  chan.run(2, 'two', 'Two', ads);
  const prog = db.prepare('INSERT INTO programmes(id,channel_id,item_id,start,end) VALUES(?,?,1,?,?)');
  prog.run(1, 1, t - 100, t + 400);   // the programme the break sits inside
  prog.run(2, 1, t + 400, t + 700);   // the one after it, which moves back with the cut
  prog.run(3, 2, t - 100, t + 400);   // the control channel
  const block = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,start,end) VALUES(?,?,?,?,NULL,?,?)');
  const ad = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,start,end) VALUES(?,NULL,'ad',NULL,1,?,?)");
  block.run(1, 1, 'content', 1, t - 100, t - 10);
  ad.run(1, t - 10, t + 20);          // the break on air: three spots, the first one already part-aired
  ad.run(1, t + 20, t + 50);
  ad.run(1, t + 50, t + 80);
  block.run(1, 1, 'content', 1, t + 80, t + 400);
  block.run(1, 2, 'content', 1, t + 400, t + 500);
  ad.run(1, t + 500, t + 520);        // a later break: the cut must shift this one, never delete it
  ad.run(1, t + 520, t + 540);
  block.run(1, 2, 'content', 1, t + 540, t + 700);
  block.run(2, 3, 'content', 1, t - 100, t + 400);
  ad.run(2, t - 10, t + 20);          // the control's own break, untouched by anything here
  setSettings(db, { adsEnabled: true });
  return { db, dir, close: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const rows = (db, sql, ...a) => db.prepare(sql).all(...a);
// a row out of `node:sqlite` has a null prototype, so it is spread before it is compared to an object literal
const blockOf = (db, channel, kind, n = 0) => ({ ...rows(db, "SELECT start, end FROM blocks WHERE channel_id=? AND kind=? ORDER BY start", channel, kind)[n] });
const one = (db, sql, ...a) => ({ ...db.prepare(sql).get(...a) });

test('the break is the run of adverts airing now, and it stops at the first gap', () => {
  const { db, close } = setup();
  try {
    assert.deepEqual(breakAt(db, 1, NOW), { start: NOW - 10, end: NOW + 80 }, 'three spots that touch are one break');
    assert.deepEqual(breakAt(db, 1, NOW + 2000), null, 'nothing on air is not a break');
    // the walk is by contact, not by count: a gap of ten seconds ends the break it was in
    db.prepare("DELETE FROM blocks WHERE channel_id=1 AND kind='ad'").run();
    const ad = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,ad_id,start,end) VALUES(1,NULL,'ad',1,?,?)");
    ad.run(NOW, NOW + 30);
    ad.run(NOW + 40, NOW + 70);
    assert.deepEqual(breakAt(db, 1, NOW + 5), { start: NOW, end: NOW + 30 });
  } finally { close(); }
});

test('a skip cuts the rest of the break and pulls the channel back by the time it saved', () => {
  const { db, close } = setup();
  try {
    const before = rows(db, 'SELECT start, end FROM blocks WHERE channel_id=2 ORDER BY start').map((r) => ({ ...r }));
    assert.deepEqual(skipBreak(db, 1, NOW), { skipped: true, seconds: 80 });

    // the spots that had not aired are gone from the schedule; the break further down the hour is not
    assert.deepEqual(blockOf(db, 1, 'ad', 0), { start: NOW + 420, end: NOW + 440 }, 'the later break moved back and survived');
    assert.equal(rows(db, "SELECT id FROM blocks WHERE channel_id=1 AND kind='ad'").length, 2, 'only this break was deleted');

    // everything the channel airs next starts the instant the break would have ended
    assert.deepEqual(blockOf(db, 1, 'content', 1), { start: NOW, end: NOW + 320 });
    assert.deepEqual(blockOf(db, 1, 'content', 2), { start: NOW + 320, end: NOW + 420 });

    // the programme on air keeps its start and loses the skipped seconds from its end, once
    assert.deepEqual(one(db, 'SELECT start, end FROM programmes WHERE id=1'), { start: NOW - 100, end: NOW + 320 });
    assert.deepEqual(one(db, 'SELECT start, end FROM programmes WHERE id=2'), { start: NOW + 320, end: NOW + 620 }, 'and the next programme moved back, not twice');

    // the other channel is exactly where it was: one viewer's skip is not another channel's problem
    assert.deepEqual(rows(db, 'SELECT start, end FROM blocks WHERE channel_id=2 ORDER BY start').map((r) => ({ ...r })), before);
  } finally { close(); }
});

test('a skip on a programme changes nothing at all', () => {
  const { db, close } = setup();
  try {
    const before = rows(db, 'SELECT channel_id, kind, start, end FROM blocks ORDER BY channel_id, start');
    assert.deepEqual(skipBreak(db, 1, NOW + 200), { skipped: false });
    assert.deepEqual(rows(db, 'SELECT channel_id, kind, start, end FROM blocks ORDER BY channel_id, start'), before);
    assert.deepEqual(skipBreak(db, 1, NOW + 2000), { skipped: false }, 'and nothing on air is not a break either');
  } finally { close(); }
});

test('a break with under a second left is left alone: it is already ending', () => {
  const { db, close } = setup();
  try {
    db.prepare("DELETE FROM blocks WHERE channel_id=1 AND kind='ad'").run();
    db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,ad_id,start,end) VALUES(1,NULL,'ad',1,?,?)").run(NOW - 5, NOW + 0.5);
    assert.deepEqual(skipBreak(db, 1, NOW), { skipped: false });
    assert.equal(rows(db, "SELECT id FROM blocks WHERE channel_id=1 AND kind='ad'").length, 1, 'the spot is still scheduled');
  } finally { close(); }
});

// The button is drawn from `canSkip` alone, so every way of saying "no" has to be answered here rather than
// in a client that could not know: a programme, either switch, and a break already on its way out.
test('canSkip answers no for a programme, for either switch, and for a break that is ending', () => {
  const a = setup();
  try {
    const live = airingNow(a.db, 1, NOW + 5);
    assert.equal(live.kind, 'ad');
    assert.equal(live.adsOn, true);
    assert.equal(live.canSkip, true);
    assert.deepEqual(live.break, { start: NOW - 10, end: NOW + 80, endsIn: 75 });
    assert.equal(airingNow(a.db, 1, NOW + 200).canSkip, false, 'a programme has nothing to skip');
    assert.equal(airingNow(a.db, 9, NOW), null, 'a channel that is not there has no answer at all');
    assert.equal(airingNow(a.db, 1, NOW + 79).canSkip, false, 'a second of break left cannot be pressed in time');
    assert.equal(airingNow(a.db, 1, NOW + 79).break.endsIn, 1, 'though the break is still reported');
  } finally { a.close(); }

  const b = setup(); // the master switch off: an advert may still be in the schedule, it is not skippable
  try {
    setSettings(b.db, { adsEnabled: false });
    const airing = airingNow(b.db, 1, NOW + 5);
    assert.equal(airing.adsOn, false);
    assert.equal(airing.break, null);
    assert.equal(airing.canSkip, false);
  } finally { b.close(); }

  const c = setup({ ads: 0 }); // the channel's own switch off, which wins over the global one
  try {
    assert.equal(airingNow(c.db, 1, NOW + 5).canSkip, false);
    assert.equal(airingNow(c.db, 1, NOW + 5).adsOn, false);
  } finally { c.close(); }
});

// The routes answer the two questions the pill asks, and the press is refused for every reason the button
// would have been hidden for - read again at the press, because seconds pass between the poll and the click.
test('the airing route describes the break and the skip route ends it', async () => {
  const { db, close } = setup({ t: Date.now() / 1000 });
  const fake = { stopped: false, cuts: 0, skipBreak() { this.cuts++; return skipBreak(db, 1, Date.now() / 1000); } };
  const app = Fastify();
  registerSkip(app, db, { live: new Map([[1, fake]]) });
  try {
    const airing = await app.inject({ method: 'GET', url: '/api/channels/1/airing' });
    assert.equal(airing.statusCode, 200);
    const a = airing.json();
    assert.equal(a.kind, 'ad');
    assert.equal(a.adsOn, true);
    assert.equal(a.canSkip, true);
    assert.ok(a.break.endsIn > 70 && a.break.endsIn <= 80, `endsIn ${a.break.endsIn}`);

    const skipped = await app.inject({ method: 'POST', url: '/api/channels/1/skip' });
    assert.equal(skipped.statusCode, 200, skipped.body);
    assert.equal(skipped.json().ok, true);
    assert.ok(skipped.json().seconds >= 70, `seconds ${skipped.json().seconds}`);
    assert.equal(fake.cuts, 1, 'the broadcaster on air is the thing that was told');

    const after = (await app.inject({ method: 'GET', url: '/api/channels/1/airing' })).json();
    assert.equal(after.kind, 'content', 'the break is gone and the programme is on');
    assert.equal(after.canSkip, false);
    assert.equal((await app.inject({ method: 'POST', url: '/api/channels/1/skip' })).statusCode, 409, 'a second press has nothing to cut');
  } finally { close(); }
});

test('the skip route refuses a channel nobody is watching, and a channel with adverts off', async () => {
  const { db, close } = setup({ t: Date.now() / 1000 });
  const app = Fastify();
  // channel 1 has a viewer and channel 2 does not; the fake never has to cut anything, because both cases
  // below are refused before the cut is reached
  registerSkip(app, db, { live: new Map([[1, { stopped: false }]]) });
  try {
    const noStream = await app.inject({ method: 'POST', url: '/api/channels/2/skip' });
    assert.equal(noStream.statusCode, 409);
    assert.match(noStream.json().error, /not on air/);

    assert.equal((await app.inject({ method: 'GET', url: '/api/channels/99/airing' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'POST', url: '/api/channels/99/skip' })).statusCode, 404);

    setSettings(db, { adsEnabled: false });
    const off = await app.inject({ method: 'POST', url: '/api/channels/1/skip' });
    assert.equal(off.statusCode, 409);
    assert.match(off.json().error, /off for this channel/);
    assert.equal((await app.inject({ method: 'GET', url: '/api/channels/1/airing' })).json().canSkip, false);
  } finally { close(); }
});

test('a skip kills the piece on air once and tells the loop where to carry on', () => {
  const { db, close } = setup({ t: Date.now() / 1000 });
  const b = new Broadcaster(db, 1);
  const kills = [];
  b.proc = { kill: (sig) => kills.push(sig) }; // the real child is an ffmpeg process, which is not a unit test
  try {
    assert.equal(b.skipBreak().skipped, true);
    assert.deepEqual(kills, ['SIGKILL'], 'the advert on air is cut, not waited out');
    assert.ok(b.skipTo > 0, 'the loop is told the instant to carry on from');
    assert.equal(b.skipBreak().skipped, false, 'the break is gone, so a second press is refused');
    assert.deepEqual(kills, ['SIGKILL'], 'and nothing else is killed');
  } finally {
    b.stopped = true;
    close();
  }
});

// The picture jumps back, then forward, then plays: the client's live-sync point sits 12 s behind the
// playlist edge, so whatever survives at the edge is where the viewer lands after a press. The killed run
// has already written segments past the instant the press cut the break at; those are adverts the viewer
// asked to skip, and they must not be the thing the sync point lands on, nor the thing that sits under the
// programme's discontinuity.
test('a skip drops the ad segments the kill cut short, and the programme leads the window', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-skip-win-'));
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;
  const write = (k, count) => {
    const list = Array.from({ length: count }, (_, i) => name(k, i));
    for (const f of list) fs.writeFileSync(path.join(live, f), 'x');
    fs.writeFileSync(path.join(live, `r${k}_v.m3u8`), ['#EXTM3U', ...list.flatMap((n) => ['#EXTINF:4.000,', n])].join('\n') + '\n');
  };
  const run = (k) => ({ no: k, renditions: [{ key: 'v', playlist: path.join(live, `r${k}_v.m3u8`) }], count: 0, produced: 0, ended: true });
  try {
    // The break's spots start at t, and the kill lands 6.5 s in: one 4 s spot is whole, the second was cut
    // 2.5 s short. ffmpeg still writes it, and a third, before the signal reaches it.
    const t = 1000;
    b.proc = { kill() {} }; // the real child is ffmpeg; the timing of the kill is the only thing under test
    b.skipTo = t + 6.5;
    b.runStartedFrom = t; // what the loop records when it spawns the run
    b.cutRun = { no: 1, at: t, killAt: t + 6.5 };
    write(1, 3);
    b.runs = [run(1)];
    b.sync();
    assert.deepEqual(b.segs.map((s) => s.file), [name(1, 0)], 'only the spot that finished airing before the press is kept');

    // The programme starts where the break was cut, and its first segment is the window's discontinuity
    write(2, 6);
    b.runs.push({ ...run(2), from: t + 6.5 });
    b.sync();
    const lines = b.playlist('v').trim().split('\n');
    const d = lines.indexOf('#EXT-X-DISCONTINUITY');
    assert.equal(d, 5 + 2, `the discontinuity leads the programme and sits right after the one aired spot: ${lines.join(' | ')}`);
    assert.equal(lines[d - 1], name(1, 0), 'the only segment before it is the spot that had finished airing');
    assert.equal(lines[d + 1], '#EXTINF:4.000,');
    assert.equal(lines[d + 2], name(2, 0), 'and the programme is the first thing after it');
    assert.equal(b.segs.filter((s) => s.file.startsWith('r1_')).length, 1, 'no part-aired spot survives the cut');
    assert.equal(b.segs.some((s) => s.file === name(1, 1) || s.file === name(1, 2)), false, 'nor is one reachable behind the programme');
    // and the sync point a client uses, 12 s behind the edge, lands on programme once the window is full
    const twelve = b.segs.slice(-3)[0].file;
    assert.equal(twelve.startsWith('r2_'), true, `the segment 12 s behind the edge is programme, not the skipped break: ${twelve}`);
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
