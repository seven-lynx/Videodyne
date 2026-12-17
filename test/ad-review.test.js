import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';

// `src/ads.js` pulls `config.js`, which settles its paths at import time, so the config directory exists
// before anything is imported and every import below is dynamic - the shape `test/adpacks.test.js` uses.
// Nothing here opens a port, spawns ffmpeg or reads a media file: the pool and its record are database
// rows, and what a gain does to a picture is the owner's run on a real break (S5 of the plan).

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-adreview-'));
process.env.VIDEODYNE_CONFIG = dir;
const { openDb } = await import('../src/db.js');
const { AD_GAIN_STEP, AD_GAIN_FLOOR, clampGain, lowerGain, removeAd, adActions, recordAdAction } = await import('../src/ads.js');
const { Broadcaster, pieceAt, trimTimeline } = await import('../src/broadcaster.js');
const { registerAdReview } = await import('../src/adreview.js');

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

// ---- the stream timeline (S2) ------------------------------------------------------------------
// `pieceAt` is what answers "what is this window's picture on" from a media time, so it has to hold for
// the three states a player can be in: an entry that has ended, the one being encoded right now (a pause
// freezes `currentTime` inside it), and an instant nothing covers.

const spot = { id: 7, title: 'A 1971 spot', gain: -6 };

test('the timeline names the piece at an instant, and never invents one', () => {
  const tl = [
    { from: 0, to: 30, planned: 30, kind: 'content', ad: null },
    { from: 30, to: 60, planned: 30, kind: 'ad', ad: spot },
    { from: 60, to: null, planned: 30, kind: 'ad', ad: spot }, // the run being encoded now
  ];
  assert.equal(pieceAt(tl, 12).kind, 'content', 'an entry that ended is the programme it was');
  assert.equal(pieceAt(tl, 45).ad, spot, 'and an advert carries the spot, with the level it airs at');
  assert.equal(pieceAt(tl, 75).ad.id, 7, 'the open entry is read against its plan - the paused case, where currentTime has stopped');
  assert.equal(pieceAt(tl, 75), pieceAt(tl, 75), 'and the same instant twice is the same answer');
  assert.equal(pieceAt(tl, -1), null, 'nothing airs before the first piece');
  assert.equal(pieceAt(tl, 95), null, 'and nothing is invented past the open entry plan');
  assert.equal(pieceAt([], 5), null, 'a channel that has encoded nothing answers nothing');
  assert.equal(pieceAt(tl, 'nonsense'), null, 'a time nobody wrote is no time');
});

test('a filler entry is an advert like any other, and an aged-out one is gone', () => {
  // `pickFiller` returns the ad its spot covers a hole with, so the entry it makes names a spot the same
  // way a scheduled block does (`src/broadcaster.js`)
  const filler = { from: 30, to: 60, planned: 30, kind: 'ad', ad: { id: 11, title: 'Filler', gain: 0 } };
  assert.equal(pieceAt([filler], 31).ad.id, 11);
  const kept = trimTimeline([{ from: 0, to: 30, planned: 30, kind: 'content', ad: null }, filler,
    { from: 60, to: null, planned: 30, kind: 'content', ad: null }], 40);
  assert.deepEqual(kept.map((e) => e.from), [30, 60], 'the window keeps what a player can still rewind to');
  const open = [{ from: 0, to: 30, planned: 30, kind: 'ad', ad: spot }, { from: 30, to: null, planned: 30, kind: 'content', ad: null }];
  assert.deepEqual(trimTimeline(open, 10_000).map((e) => e.from), [30], 'the open entry is never trimmed');
  assert.equal(pieceAt(trimTimeline(open, 10_000), 5), null,
    'so an instant behind the window has no answer: the segments there are gone too');
});

test("a spot's level reaches its own filter string, and a programme's filter is untouched", () => {
  // `runContent` is read through a stand-in rather than an encoder: the argument list is the answer, and
  // nothing is spawned. The eighth argument is the level the spot airs at.
  const fake = { encodeArgs: () => ({ vf: 'scale', tail: '', codec: [] }), withBug: (vf) => vf, runFfmpeg: (a) => a };
  const af = (gain) => {
    const args = Broadcaster.prototype.runContent.call(fake, '/config/ads/1.mp4', 12, 30, true, 1, null, null, gain);
    return args[args.indexOf('-af') + 1];
  };
  const plain = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo';
  assert.equal(af(0), plain, 'a programme, and a spot nobody turned down, are encoded exactly as before');
  assert.equal(af(-6), `volume=-6dB,${plain}`, 'a spot 6 dB down is quieter where it is encoded, so nothing is re-made');
  assert.equal(af(undefined), plain, 'a caller that says nothing gets the file at its own level');
});

// ---- the three routes (S3) ---------------------------------------------------------------------
// A broadcaster holding a hand-built timeline stands in for an encoder: no port, no ffmpeg, and the
// answers are the rows - which is what the plan's Done line for this segment asks for.

test('the routes answer the piece, the cut and the log', async (t) => {
  const { db, ad, channel } = setup();
  const ch = channel();
  const id = ad('A 1978 spot', '/config/ads/7.mp4');
  const b = { stopped: false, streamTime: 60, timeline: [
    { from: 0, to: 30, planned: 30, kind: 'content', ad: null },
    { from: 30, to: null, planned: 30, kind: 'ad', ad: { id, title: 'A 1978 spot', gain: 0 } },
  ] };
  const app = Fastify();
  registerAdReview(app, db, { live: new Map([[ch, b]]) });
  t.after(() => app.close());
  const get = (url) => app.inject({ method: 'GET', url });

  const spot = (await get(`/api/channels/${ch}/watching?at=45`)).json();
  assert.equal(spot.kind, 'ad', 'the piece at that instant is the spot');
  assert.deepEqual(spot.ad, { id, title: 'A 1978 spot', gain: 0, removed: false }, 'with its level, read from the pool');
  assert.equal(spot.channel.name, 'Screening', 'and the channel it is airing on');
  assert.equal(spot.onSince, 30, 'so the panel can say how long it has been running');

  const programme = (await get(`/api/channels/${ch}/watching?at=10`)).json();
  assert.equal(programme.kind, 'content');
  assert.equal(programme.ad, null, 'a programme is not an advert');
  assert.equal((await get(`/api/channels/${ch}/watching?at=200`)).json().ad, null, 'and an instant past the open entry plan belongs to nothing');
  b.stopped = true;
  assert.equal((await get(`/api/channels/${ch}/watching?at=45`)).json().ad, null, 'a stopped channel is on nothing');
  b.stopped = false;
  assert.equal((await get('/api/channels/9999/watching?at=45')).statusCode, 404, 'a channel that is not there is a 404');
  assert.equal((await get(`/api/channels/${ch}/watching`)).json().ad.id, id, 'without a time it answers the live edge');

  const cut = await app.inject({ method: 'POST', url: `/api/ads/${id}/gain`, payload: { channel: ch } });
  assert.deepEqual(cut.json(), { id, gain: -3 }, 'one press is one step down, answered with the new level');
  await app.inject({ method: 'POST', url: `/api/ads/${id}/gain`, payload: { channel: ch } });
  assert.equal((await get(`/api/channels/${ch}/watching?at=45`)).json().ad.gain, -6, 'and the panel reads the level it now sits at');
  assert.equal((await app.inject({ method: 'POST', url: '/api/ads/9999/gain', payload: {} })).statusCode, 404, 'a spot that is not in the pool cannot be pressed');

  const log = (await get('/api/ad-actions?limit=1')).json().actions;
  assert.equal(log.length, 1, 'the cap is the caller\'s');
  assert.equal(log[0].detail, '-3 dB -> -6 dB', 'and the newest press is the one that is answered');

  removeAd(db, id, { channel: ch, rm: () => {} });
  const gone = (await get(`/api/channels/${ch}/watching?at=45`)).json().ad;
  assert.deepEqual(gone, { id, title: 'A 1978 spot', gain: null, removed: true }, 'a spot taken out of the pool is still named, and said to be gone');
});
