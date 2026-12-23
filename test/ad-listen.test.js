import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// `tools/ad-listen.mjs` pulls `src/db.js` and `src/scheduler.js`, so the config path is settled
// before the imports below. No case binds a port, runs ffmpeg or needs a media file: the check
// reads the fixture database the owner's listen leaves behind.

const conf = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-adlisten-conf-'));
process.env.VIDEODYNE_CONFIG = conf;
const { openDb } = await import('../src/db.js');
const { lowerGain, removeAd, recordAdAction } = await import('../src/ads.js');
const { verifyListen } = await import('../tools/ad-listen.mjs');

let n = 0;
const fixture = () => fs.mkdtempSync(path.join(os.tmpdir(), `wbtv-adlisten-${++n}-`));
const clean = (dir) => fs.rmSync(dir, { recursive: true, force: true });

/** The fixture before the listen: one ready spot at 0 dB and no recorded action. */
function withSpot(dir) {
  const db = openDb(dir);
  const id = Number(db.prepare("INSERT INTO ads(title,source,file,duration,status,kind,gain) VALUES(?,?,?,?,'ready','all',0)")
    .run('Listen spot', 'fixture://listen-spot', path.join(dir, 'media', 'spot.mp4'), 12).lastInsertRowid);
  return { db, id };
}

/** What the owner's single Quieter press and Remove leave in the fixture's `ad_actions`. */
function listened(dir, { keep = false, detail = null } = {}) {
  const { db, id } = withSpot(dir);
  if (detail === null) lowerGain(db, id, { channel: 1 });
  else recordAdAction(db, { action: 'quieter', ad: { id, title: 'Listen spot', source: 'fixture://listen-spot' }, channel: 1, detail });
  if (keep) recordAdAction(db, { action: 'removed', ad: { id, title: 'Listen spot', source: 'fixture://listen-spot' }, channel: 1 });
  else removeAd(db, id, { channel: 1, rm: () => {} });
  db.close();
}

test('a post-listen fixture proves the cut, the removal and the two rows', () => {
  const dir = fixture();
  try {
    listened(dir);
    const got = verifyListen(dir);
    assert.equal(got.spot, 'Listen spot');
    assert.equal(got.gain, -3);
    assert.equal(got.rows, 2);
    assert.match(got.line, /Listen spot/);
    assert.match(got.line, /quieter -3 dB/);
    assert.match(got.line, /removed/);
    assert.match(got.line, /2 ad_actions rows/);
  } finally { clean(dir); }
});

test('an un-listened fixture fails and names the missing record', () => {
  const dir = fixture();
  try {
    const { db } = withSpot(dir);
    db.close();
    assert.throws(() => verifyListen(dir), /expected two ad_actions rows \(quieter, removed\), found 0/);
  } finally { clean(dir); }
});

test('one row is not the two-row record', () => {
  const dir = fixture();
  try {
    const { db, id } = withSpot(dir);
    lowerGain(db, id, { channel: 1 });
    db.close();
    assert.throws(() => verifyListen(dir), /expected two ad_actions rows \(quieter, removed\), found 1/);
  } finally { clean(dir); }
});

test('a quieter row that ended somewhere other than -3 dB fails', () => {
  const dir = fixture();
  try {
    listened(dir, { detail: '0 dB -> -6 dB' });
    assert.throws(() => verifyListen(dir), /the quieter row must move 0 dB -> -3 dB/);
  } finally { clean(dir); }
});

test('a spot still in the pool fails even with both rows', () => {
  const dir = fixture();
  try {
    listened(dir, { keep: true });
    assert.throws(() => verifyListen(dir), /the spot is still in the pool/);
  } finally { clean(dir); }
});

test('no fixture at all fails without creating a database', () => {
  const dir = path.join(fixture(), 'missing');
  try {
    assert.throws(() => verifyListen(dir), /no listen fixture/);
    assert.equal(fs.existsSync(path.join(dir, 'videodyne.db')), false);
  } finally { clean(path.dirname(dir)); }
});
