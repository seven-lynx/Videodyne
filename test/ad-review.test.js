import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// `src/ads.js` pulls `config.js`, which settles its paths at import time, so the config directory exists
// before anything is imported and every import below is dynamic - the shape `test/adpacks.test.js` uses.
// Nothing here opens a port, spawns ffmpeg or reads a media file: the pool and its record are database
// rows, and what a gain does to a picture is the owner's run on a real break (S5 of the plan).

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-adreview-'));
process.env.VIDEODYNE_CONFIG = dir;
const { openDb } = await import('../src/db.js');
const { AD_GAIN_STEP, AD_GAIN_FLOOR, clampGain, lowerGain, removeAd, adActions, recordAdAction } = await import('../src/ads.js');

/** A database of its own per case: a screen is one install's pool, and the rows are what the cases read. */
function setup() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-adr-')));
  let n = 0;
  const ad = (title, file, gain = 0) => Number(db.prepare("INSERT INTO ads(title,source,file,duration,status,kind,gain) VALUES(?,?,?,60,'ready','tv',?)")
    .run(title, `https://archive.org/details/${encodeURIComponent(title)}`, file, gain).lastInsertRowid);
  const channel = () => Number(db.prepare("INSERT INTO channels(key,kind,auto_name) VALUES(?,'tv','Screening')")
    .run(`t:screening-${++n}`).lastInsertRowid);
  const slot = (ch, adId) => db.prepare("INSERT INTO blocks(channel_id,kind,ad_id,start,end) VALUES(?,'ad',?,0,30)").run(ch, adId);
  return { db, ad, channel, slot };
}

test('a press takes 3 dB off, and never goes louder than the file or below the floor', () => {
  assert.equal(AD_GAIN_STEP, 3);
  assert.equal(AD_GAIN_FLOOR, -24);
  assert.equal(clampGain(0), 0);
  assert.equal(clampGain(-3), -3);
  assert.equal(clampGain(4), 0, 'a spot is never louder than its own file');
  assert.equal(clampGain(AD_GAIN_FLOOR - 9), AD_GAIN_FLOOR, 'and never quieter than the floor');
  assert.equal(clampGain('nonsense'), 0, 'a level nobody wrote is the file level');
});

test('two presses leave the pool 6 dB quieter, with one row each', () => {
  const { db, ad } = setup();
  const id = ad('A 1971 spot', '/config/ads/1.mp4');
  assert.equal(lowerGain(db, id, { channel: 'ch1' }), -3);
  assert.equal(lowerGain(db, id, { channel: 'ch1' }), -6);
  assert.equal(db.prepare('SELECT gain FROM ads WHERE id=?').get(id).gain, -6, 'the pool is the one place a level lives: the next airing is quieter');
  const rows = adActions(db);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.action), ['quieter', 'quieter'], 'newest first');
  assert.equal(rows[0].detail, '-3 dB -> -6 dB', 'the row says what moved');
  assert.equal(rows[0].channel_id, 'ch1');
  assert.equal(rows[0].title, 'A 1971 spot');
});

test('a press at the floor answers the level and records nothing', () => {
  const { db, ad } = setup();
  const id = ad('Bottom', '/config/ads/2.mp4', AD_GAIN_FLOOR + 3);
  assert.equal(lowerGain(db, id), AD_GAIN_FLOOR);
  assert.equal(adActions(db).length, 1);
  assert.equal(lowerGain(db, id), AD_GAIN_FLOOR);
  assert.equal(adActions(db).length, 1, 'the record is for what changed, so a press that changed nothing leaves no row');
});

test('a spot that is not in the pool answers null and records nothing', () => {
  const { db } = setup();
  assert.equal(lowerGain(db, 4242), null);
  assert.equal(adActions(db).length, 0);
});

test('a removal keeps its own record, frees the slot, and waits for the file', () => {
  const { db, ad, channel, slot } = setup();
  const ch = channel();
  const id = ad('A 1988 spot', '/config/ads/44.mp4');
  slot(ch, id);
  const calls = [];
  removeAd(db, id, { channel: ch, rm: (file, opts, cb) => { calls.push([file, opts]); cb(); } });
  assert.deepEqual(calls, [['/config/ads/44.mp4', { maxRetries: 5, retryDelay: 100 }]], 'a file an encoder still holds is waited for instead of dropped in silence');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ads WHERE id=?').get(id).n, 0);
  assert.equal(db.prepare('SELECT ad_id FROM blocks WHERE channel_id=?').get(ch).ad_id, null, 'the slot stays and another spot fills it');
  const [row] = adActions(db);
  assert.equal(row.action, 'removed');
  assert.equal(row.ad_id, id);
  assert.equal(row.title, 'A 1988 spot', 'the record outlives the row it names');
  assert.equal(row.source, 'https://archive.org/details/A%201988%20spot');
  assert.equal(row.channel_id, String(ch));
});

test('a streamed spot has no file of ours to unlink', () => {
  const { db, ad } = setup();
  const id = ad('Streamed', 'https://archive.org/download/x/spot.mp4');
  let called = 0;
  removeAd(db, id, { rm: () => { called += 1; } });
  assert.equal(called, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ads WHERE id=?').get(id).n, 0, 'and the row still goes');
});

test('the record is read newest first, and a nonsense limit is the default rather than nothing', () => {
  const { db, ad } = setup();
  const id = ad('Loud', '/config/ads/9.mp4');
  for (let i = 0; i < 5; i++) recordAdAction(db, { action: 'note', ad: { id, title: 'Loud' }, detail: String(i) });
  assert.deepEqual(adActions(db, 3).map((r) => r.detail), ['4', '3', '2']);
  assert.equal(adActions(db, 0).length, 5);
  assert.equal(adActions(db, 9999).length, 5, 'the cap is the caller\'s, the clamp is the pool\'s');
});
