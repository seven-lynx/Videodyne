import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { ensureChannelSchedule } from '../src/scheduler.js';

// Which spots a channel may air is one table (`AD_KINDS`, src/scheduler.js), and three planner paths
// used to write no break at all: a clips channel (`extendRotation`), a film channel (the pool kept
// every `tv` pack off it), and a spoken-word station (`extendTalk`). Nine of the fourteen core starter
// packs are one of those three, so a first boot showed ad slots on the TV channels and none anywhere
// else. These cases pin the coverage; nothing here needs ffmpeg or a media file, because the planner
// writes rows and never plays them.
const NOW = 1_700_000_000;

function setup({ ads = [], settings = {} } = {}) {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ads-')));
  setSettings(db, { adsEnabled: true, promosEnabled: false, ...settings });
  const insAd = db.prepare("INSERT INTO ads(title,source,file,duration,status,kind) VALUES(?,?,?,?,'ready',?)");
  for (const a of ads) {
    insAd.run(a.title, `https://archive.org/details/${a.title}`, `https://archive.org/download/${a.title}/spot.mp4`, a.duration ?? 60, a.kind || 'tv');
  }
  const lib = (name, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `/media/${name}`, type).lastInsertRowid);
  const item = (libraryId, kind, title, runtime) => Number(db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,?,?,?,?,1)')
    .run(libraryId, kind, `/media/${title}.mkv`, title, runtime).lastInsertRowid);
  const channel = (kind, name, ids, ads = 1) => {
    const id = Number(db.prepare('INSERT INTO channels(key,kind,auto_name,enabled,item_count,ads) VALUES(?,?,?,1,?,?)').run(`t:${name}`, kind, name, ids.length, ads).lastInsertRowid);
    const link = db.prepare('INSERT INTO channel_items(channel_id,item_id) VALUES(?,?)');
    for (const i of ids) link.run(id, i);
    return id;
  };
  const breaks = (ch) => db.prepare("SELECT b.*, a.title AS ad FROM blocks b JOIN ads a ON a.id=b.ad_id WHERE b.channel_id=? AND b.kind='ad' ORDER BY b.start").all(ch);
  // a break that cuts into a programme is not a break: for the two paths that write one between
  // programmes, no ad block may overlap a guide entry
  const overlaps = (ch) => db.prepare(`SELECT COUNT(*) AS n FROM blocks b JOIN programmes p ON p.channel_id=b.channel_id
    WHERE b.channel_id=? AND b.kind='ad' AND b.start < p.end AND b.end > p.start`).get(ch).n;
  return { db, lib, item, channel, breaks, overlaps };
}

test('a clips channel takes a break after each rotation entry', () => {
  const { db, lib, item, channel, breaks, overlaps } = setup({ ads: [{ title: '1962 Roger Maris Action Baseball', duration: 61 }] });
  const id = lib('Prelinger Reel', 'clips');
  const clip = (n) => item(id, 'clip', `Reel ${n}`, 420);
  const ch = channel('clips', 'Prelinger Reel', [1, 2, 3, 4, 5, 6].map(clip));
  ensureChannelSchedule(db, ch, NOW);
  const rows = breaks(ch);
  assert.ok(rows.length >= 3, `a half-hour rotation should be followed by a break, got ${rows.length}`);
  assert.ok(rows.every((r) => r.programme_id == null), 'a break is not part of a guide entry');
  assert.ok(rows.every((r) => r.end - r.start >= 3), 'a spot is played whole, never a two-second fragment');
  assert.equal(overlaps(ch), 0, 'a break must sit between two programmes, not inside one');
});

test('a film channel airs a television pack s spot, while a trailer stays off the TV channels', () => {
  const { db, lib, item, channel, breaks } = setup({ ads: [{ title: 'Pack Spot' }, { title: 'Coming Attractions', kind: 'movie' }] });
  const films = lib('B-Movie Bunker', 'movies');
  const movie = channel('movie', 'B-Movie Bunker', [item(films, 'movie', 'The Brain Eaters', 6000)]);
  const shows = lib('Dragnet', 'tv');
  const tv = channel('tv', 'Dragnet', [item(shows, 'episode', 'The Human Bomb', 1800)]);
  ensureChannelSchedule(db, movie, NOW);
  ensureChannelSchedule(db, tv, NOW);
  const filmAds = breaks(movie).map((r) => r.ad);
  assert.ok(filmAds.includes('Pack Spot'), `a film channel should take a television spot's break, got ${filmAds.join(', ')}`);
  const tvAds = breaks(tv).map((r) => r.ad);
  assert.ok(tvAds.length > 0, 'the television channel still takes its own breaks');
  assert.ok(!tvAds.includes('Coming Attractions'), 'a trailer is made for film channels and stays on them');
});

test('a music station stays unbroken, even with an any-channel spot in the pool', () => {
  const { db, lib, item, channel, breaks } = setup({ ads: [{ title: 'Any Channel Spot', kind: 'all' }] });
  const id = lib('Music Videos', 'music');
  const ch = channel('music', 'Backbeat', [1, 2, 3, 4].map((n) => item(id, 'musicvideo', `Video ${n}`, 240)));
  ensureChannelSchedule(db, ch, NOW);
  assert.equal(breaks(ch).length, 0, 'a jukebox plays back to back, which is what its docs promise');
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM blocks WHERE channel_id=? AND kind='content'").get(ch).n > 0, 'and it still airs');
});

test('a spoken-word station takes a break between two programmes', () => {
  const { db, lib, item, channel, breaks, overlaps } = setup({ ads: [{ title: 'Palmolive Shaving Cream', duration: 216 }] });
  const id = lib('Old-Time Radio', 'talk_interviews');
  const ch = channel('radio', 'Old-Time Radio', [1, 2, 3, 4].map((n) => item(id, 'talk', `Episode ${n}`, 1800)));
  ensureChannelSchedule(db, ch, NOW);
  const rows = breaks(ch);
  assert.ok(rows.length >= 2, `a half-hour programme should be followed by a break, got ${rows.length}`);
  assert.ok(rows.every((r) => r.programme_id == null), 'the break belongs to no programme');
  assert.equal(overlaps(ch), 0, 'the break sits after the programme that just ended');
});

test('a channel switched off for adverts takes no break, and switching it on gives one back', () => {
  const { db, lib, item, channel, breaks } = setup({ ads: [{ title: 'Pack Spot' }] });
  const films = lib('Films', 'movies');
  const ch = channel('movie', 'Late Night', [item(films, 'movie', 'A Film', 6000)], 0);
  ensureChannelSchedule(db, ch, NOW);
  assert.equal(breaks(ch).length, 0, 'a channel with advert breaks switched off still took one');
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM blocks WHERE channel_id=? AND kind='content'").get(ch).n > 0, 'and it still airs');
  // the switch is the owner's: `PATCH /api/channels/:id {ads}` writes the column, and the next plan follows it
  db.prepare('UPDATE channels SET ads=1 WHERE id=?').run(ch);
  db.prepare('DELETE FROM blocks WHERE channel_id=?').run(ch); // what `rescheduleFuture` does to one channel
  db.prepare('DELETE FROM programmes WHERE channel_id=?').run(ch);
  ensureChannelSchedule(db, ch, NOW);
  assert.ok(breaks(ch).length > 0, 'switching advert breaks back on did not restore the break');
});
