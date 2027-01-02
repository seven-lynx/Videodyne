// Skip ads cuts the break out of the schedule. Everything after it moves back by the time saved - and the
// programme the break sits inside plays its own media on past the cut, so where it comes back has to land
// at the same media second it would have reached had the break run to its end.
//
// It did not. `skipBreak` shifted every block's `start` back by the skipped seconds, which moves the
// programme's `in_point + (t - start)` forward by the same amount: the title resumed 80 s into its own
// media after an 80 s break, and its last 80 s never aired. Read at the press, on the schedule the fixture
// below builds: media offset 100 s where the break ends at 80 s, and 100 s again the instant the press
// moves the programme up to 0. Two different places, one number.
//
// The skip is a cut inside the programme, so the programme keeps its media where it was and loses the
// skipped seconds from its end - the rule the same function already applies to the schedule's own rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb, setSettings } from '../src/db.js';
import { skipBreak, getBlockAt, nextTrack } from '../src/scheduler.js';

const NOW = 1_700_000_000;

// One programme 0..400 with a 90 s break of three spots inside it at -10..80, then a second programme with a
// later break of its own - the shape `test/skip-break.test.js` builds, so the two files agree about the slice.
function setup({ content = 60, second = 100 } = {}) {
  const dir = tempDir('vd-offset-');
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime) VALUES(1,1,'movie','/media/films/a.mkv','A',2000)").run();
  db.prepare("INSERT INTO ads(id,title,status,file,duration) VALUES(1,'Spot','ready','/media/ads/a.mp4',30)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,ads) VALUES(1,'one','movie','One',1,1)").run();
  db.prepare('INSERT INTO programmes(id,channel_id,item_id,start,end) VALUES(1,1,1,?,?)').run(NOW - 100, NOW + 400);
  db.prepare('INSERT INTO programmes(id,channel_id,item_id,start,end) VALUES(2,1,1,?,?)').run(NOW + 400, NOW + 700);
  const block = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,?,?,?,?,?,?,?)');
  const ad = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,start,end) VALUES(?,?,'ad',NULL,1,?,?)");
  block.run(1, 1, 'content', 1, null, 0, NOW - 100, NOW - 10);
  ad.run(1, 1, NOW - 10, NOW + 20);
  ad.run(1, 1, NOW + 20, NOW + 50);
  ad.run(1, 1, NOW + 50, NOW + 80);
  block.run(1, 1, 'content', 1, null, content, NOW + 80, NOW + 400);
  block.run(1, 2, 'content', 1, null, second, NOW + 400, NOW + 500);
  ad.run(1, null, NOW + 500, NOW + 520);
  ad.run(1, null, NOW + 520, NOW + 540);
  block.run(1, 2, 'content', 1, null, second, NOW + 540, NOW + 700);
  setSettings(db, { adsEnabled: true });
  return { db, dir, close: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

// The media second `t` lands on inside the block airing then.
const mediaAt = (db, t) => {
  const b = getBlockAt(db, 1, t);
  return { kind: b.kind, offset: Number(b.in_point) + (t - b.start) };
};

test('the title comes back where it would have been had the break run out', () => {
  // The control: the break runs out on its own at t=80, and ten seconds later the title is ten seconds into
  // the media it resumes at - 70 s, because its own in_point is 60.
  const { db, close } = setup();
  try {
    const control = mediaAt(db, NOW + 90);
    assert.deepEqual(control, { kind: 'content', offset: 70 },
      'the control fixture is not a title ten seconds into the media its break hands back');
    assert.deepEqual(skipBreak(db, 1, NOW), { skipped: true, seconds: 80 });
    // The press returns the picture to t=0 on a schedule that has moved back by the skipped time, so after
    // ten seconds the title has to be at the same media second the control reaches ten seconds in.
    const skipped = mediaAt(db, NOW + 10);
    assert.deepEqual(skipped, control,
      `the title resumed at media ${skipped.offset}s where it reaches ${control.offset}s without a skip: `
      + `${skipped.offset - control.offset}s of it were never watched, and its last ${skipped.offset - control.offset}s never aired`);
  } finally { close(); }
});

test('a skip leaves the programme\'s media where it was, and takes the time off its end', () => {
  const { db, close } = setup();
  try {
    // the programme's media second the picture will come back to: read off its own row, because the block on
    // air at the press is the advert that has aired 10 s of itself
    // The block the press lands in is the programme's content block that starts 80 s from the press. The press
    // moves that same row up to NOW without telling it, so the media second it is at, read at NOW on either
    // side of the cut, is what the picture on air has reached.
    const row = () => db.prepare("SELECT in_point, start, end FROM blocks WHERE channel_id=1 AND programme_id=1 AND kind='content' AND in_point=60").get();
    // Before the cut the block has not started, so the programme is still on the media it was handed: its
    // in_point. After the cut the same row starts at NOW, so the media second is in_point again.
    const mediaAtPress = () => {
      const r = row();
      return Number(r.in_point) + Math.max(0, NOW - r.start);
    };
    const before = mediaAtPress();
    assert.deepEqual(skipBreak(db, 1, NOW), { skipped: true, seconds: 80 });
    const after = mediaAtPress();
    // the programme on air at the press is the one that had aired to 60 s of its media, and it stays there:
    // the press ends the break, not the programme
    assert.equal(before, 60, 'the fixture\'s programme is not at media 60 s when the press lands');
    assert.equal(after, before, 'the press moved the programme\'s media, which is the jump');
    // The programme ends where its media does, not where its schedule row starts: the row begins 100 s before
    // the press to hold the media it had already played, and the cut takes the 80 s out of its end only.
    const prog = db.prepare('SELECT start, end FROM programmes WHERE id=1').get();
    assert.equal(prog.end, NOW + 320, `the programme ends ${prog.end - NOW}s out, so ${prog.end - (NOW + 320)}s were given back`);
  } finally { close(); }
});

test('the programme after the break lands at the media second it always did', () => {
  const { db, close } = setup();
  try {
    // the second programme airs at media 100 s when it starts at its own block start
    assert.equal(mediaAt(db, NOW + 400).offset, 100);
    skipBreak(db, 1, NOW);
    // ...and it still does, at the moment the shifted schedule starts it
    const at = db.prepare('SELECT start FROM blocks WHERE channel_id=1 AND programme_id=2 AND start>=? ORDER BY start LIMIT 1').get(NOW);
    assert.equal(mediaAt(db, at.start).offset, 100, 'the next programme did not keep its media after the shift');
  } finally { close(); }
});

test('a rotation channel cut to its next song keeps the same rule', () => {
  const { db, close } = setup();
  try {
    db.prepare("UPDATE channels SET kind='music' WHERE id=1").run();
    // one track on air now and ending 180 s out, the next one waiting behind it: nothing else on the channel
    db.prepare('DELETE FROM blocks WHERE channel_id=1').run();
    const bl = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,?,?,?,?,?,?,?)');
    bl.run(1, 1, 'content', 1, null, 0, NOW, NOW + 180);
    bl.run(1, 2, 'content', 1, null, 0, NOW + 180, NOW + 360);
    // the viewer cuts at t=60, and the track ends where the picture had reached
    assert.deepEqual(nextTrack(db, 1, NOW + 60), { skipped: true, seconds: 120 });
    const rows = db.prepare("SELECT in_point, start, end FROM blocks WHERE channel_id=1 AND kind='content' ORDER BY start").all();
    assert.deepEqual({ start: rows[0].start, end: rows[0].end }, { start: NOW, end: NOW + 60 },
      'the track does not end where the viewer cut it');
    assert.equal(Number(rows[0].in_point), 0, 'the track\'s own media was moved, which is the jump');
    assert.equal(Number(rows[0].in_point) + (rows[0].end - rows[0].start), 60,
      'the media the picture had reached was not carried to the cut');
    assert.equal(rows[1].start, NOW + 60, 'the next track did not move up by the time saved');
    assert.equal(Number(rows[1].in_point), 0, 'the next track did not start at the head of its own media');
  } finally { close(); }
});
