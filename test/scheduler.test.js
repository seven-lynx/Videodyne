import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { getBlockAt, rescheduleFuture, ensureChannelSchedule, adStateFor, fillAds, coverageOf } from '../src/scheduler.js';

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

test("a block carries the show's own audio choice, and a film carries none", () => {
  // The broadcaster hands this to the stream picker, and the track route reads it to answer `saved`, so
  // it has to come from the one block lookup rather than a second query that could disagree.
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-block-')));
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'TV','/media/tv','tv')").run();
  db.prepare("INSERT INTO shows(id,library_id,path,title,audio_pref) VALUES(5,1,'/media/tv/show','Show','jpn')").run();
  db.prepare("INSERT INTO items(id,library_id,show_id,kind,path,title,runtime,probed) VALUES(9,1,5,'episode','/media/tv/show/e1.mkv','E1',1400,1)").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(10,1,'movie','/media/tv/film.mkv','Film',5400,1)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'tv:one','tv','One',1)").run();
  db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,start,end) VALUES(1,NULL,'content',9,?,?),(1,NULL,'content',10,?,?)")
    .run(NOW, NOW + 600, NOW + 600, NOW + 1200);

  const episode = getBlockAt(db, 1, NOW + 60);
  assert.equal(episode.item_show, 5);
  assert.equal(episode.show_audio, 'jpn');
  const film = getBlockAt(db, 1, NOW + 660);
  assert.equal(film.item_show, null);
  assert.equal(film.show_audio, null); // no show, so no language can be claimed for it
});

// AD1 (the ad-break plan): an advert sits out a rotation window, and the pick reads that window rather
// than `Math.random`, so a re-plan of the same window plans the same order. `fillAds` is called
// directly because the length a real break draws is jittered on purpose (`rand(0.7, 1.2)`) and the order
// is what this step owes: a channel's break length is a scheduling contract, its advert order is not.
function adFixture(n = 6) {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ads-')));
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'films','movie','Films',1)").run();
  const ins = db.prepare("INSERT INTO ads(id,title,file,duration,status,kind) VALUES(?,?,?,30,'ready','tv')");
  for (let id = 1; id <= n; id++) ins.run(id, `ad ${id}`, `/ads/${id}.mp4`);
  return { db, ads: db.prepare('SELECT id, duration FROM ads ORDER BY id').all() };
}

test('six adverts and three breaks: no advert repeats inside the rotation window', () => {
  const { db, ads } = adFixture();
  const state = adStateFor(db, { id: 1 }, ads.length);
  assert.equal(state.window, 5); // Q1's default, because the library is larger than the window
  const played = [];
  // a 60 s target of 30 s spots is exactly two adverts a break, so three breaks is exactly six
  for (let brk = 0; brk < 3; brk++) played.push(...fillAds(ads, 60, false, state, null).map(({ ad }) => ad.id));
  assert.equal(played.length, 6, `three breaks played ${played.join(',')}`);
  assert.equal(new Set(played).size, 6, `an advert repeated inside the window: ${played.join(',')}`);
  // the window is on disk, so the pass the planner runs next still knows what aired
  const rows = db.prepare('SELECT ad_id, last_shown FROM ads_shown WHERE channel_id=1 ORDER BY ad_id').all();
  assert.deepEqual(rows.map((r) => r.last_shown), [1, 1, 2, 2, 3, 3], JSON.stringify(rows));
});

test('the same six adverts in the same window plan the same order', () => {
  const order = () => {
    const { db, ads } = adFixture();
    return fillAds(ads, 60, false, adStateFor(db, { id: 1 }, ads.length), null).map(({ ad }) => ad.id);
  };
  assert.deepEqual(order(), order(), 'the advert order is not reproducible from the window');
});

test('an ad library smaller than the window still fills a break', () => {
  const { db, ads } = adFixture(2);
  const state = adStateFor(db, { id: 1 }, ads.length);
  assert.equal(state.window, 1, 'a two-advert library cannot observe a five-break window');
  const played = [...fillAds(ads, 60, false, state, null), ...fillAds(ads, 60, false, state, null)].map(({ ad }) => ad.id);
  assert.deepEqual([...new Set(played)].sort(), [1, 2], `a two-advert library played ${played.join(',')}`);
});

test('a planned channel records the adverts it aired, so the next pass keeps the window', () => {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-adpass-')));
  setSettings(db, { adsEnabled: true, fillGaps: false, identsEnabled: false, promosEnabled: false, eraAds: false, breakEveryMinutes: 20, breakLengthMinutes: 1 });
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  db.prepare("INSERT INTO items(id,library_id,kind,path,title,runtime,probed) VALUES(1,1,'movie','/media/films/a.mkv','A',5400,1)").run();
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled,item_count) VALUES(1,'films','movie','Films',1,1)").run();
  db.prepare('INSERT INTO channel_items(channel_id,item_id) VALUES(1,1)').run();
  const ins = db.prepare("INSERT INTO ads(id,title,file,duration,status,kind) VALUES(?,?,?,30,'ready','tv')");
  for (let id = 1; id <= 6; id++) ins.run(id, `ad ${id}`, `/ads/${id}.mp4`);
  ensureChannelSchedule(db, 1, NOW);
  const rows = db.prepare('SELECT ad_id, last_shown FROM ads_shown WHERE channel_id=1').all();
  assert.ok(rows.length >= 2, `no advert was recorded as aired: ${JSON.stringify(rows)}`);
  const last = db.prepare('SELECT MAX(last_shown) AS m FROM ads_shown WHERE channel_id=1').get().m;
  assert.ok(last >= 3, `a 90-minute film plans four breaks but the window stopped at ${last}`);
});

// AD2 (the ad-break plan): a slot is filled by a combination of spots within a second of the length it was
// given, whole ones, and a library too thin for the slot leaves the break short rather than padding it with
// a repeat. `fillAds` is called directly for AD1's reason: the length a real mid-break draws is jittered on
// purpose (`rand(0.7, 1.2)`), so the slot a test names is the one a caller would have to draw.
function adDurations(durations) {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ads-')));
  db.prepare("INSERT INTO channels(id,key,kind,auto_name,enabled) VALUES(1,'films','movie','Films',1)").run();
  const ins = db.prepare("INSERT INTO ads(id,title,file,duration,status,kind) VALUES(?,?,?,?,'ready','tv')");
  durations.forEach((d, i) => ins.run(i + 1, `ad ${i + 1}`, `/ads/${i + 1}.mp4`, d));
  return { db, ads: db.prepare('SELECT id, duration FROM ads ORDER BY id').all() };
}

test('a break lands on its slot within a second, out of spots played whole', () => {
  // 24 + 23 + 22 + 21 against a 66 s slot: picking the longest first reaches 69 s, while 23 + 22 + 21 is
  // the slot exactly - the combination is the point, so no advert has to be cut to make the length work
  const { db, ads } = adDurations([24, 23, 22, 21]);
  const picked = fillAds(ads, 66, false, adStateFor(db, { id: 1 }, ads.length), null);
  const total = picked.reduce((n, p) => n + p.len, 0);
  assert.equal(total, 66, `a 66 s slot was filled with ${total} s`);
  assert.deepEqual(picked.map((p) => p.ad.id), [2, 3, 4], `the spots chosen were ${picked.map((p) => p.ad.id).join(',')}`);
  assert.ok(picked.every((p) => p.len === p.ad.duration), 'a spot the library had whole was cut anyway');
});

test('a grid gap closes on its second, and only the piece that meets it is cut', () => {
  // the slot is what the guide promises, so here the last spot is trimmed - and never below the floor that
  // makes a piece an advert rather than a fragment (`test/ad-coverage.test.js` says the same of a break)
  const { db, ads } = adDurations([45]);
  const picked = fillAds(ads, 44, true, adStateFor(db, { id: 1 }, ads.length), null);
  assert.equal(picked.length, 1, `a 44 s gap of a 45 s spot took ${picked.length} pieces`);
  assert.equal(picked[0].len, 44, `the gap closed at ${picked[0].len} s`);
  assert.ok(picked[0].len >= 3, 'the cut piece is a fragment, not an advert');
  const two = adDurations([30, 30]);
  const short = fillAds(two.ads, 44, true, adStateFor(two.db, { id: 1 }, two.ads.length), null);
  assert.equal(short.reduce((n, p) => n + p.len, 0), 44, 'two whole spots stopped short of the gap');
  assert.equal(short.length, 2, 'a slot two spots cannot reach in one piece took a different shape');
});

test('a library too thin for the slot leaves the break short, and says so once a pass', () => {
  const { db, ads } = adDurations([30, 30, 30]);
  const state = adStateFor(db, { id: 1 }, ads.length);
  const said = [];
  const real = console.error;
  console.error = (line) => said.push(String(line));
  let next;
  try {
    const picked = fillAds(ads, 120, false, state, null);
    assert.equal(picked.reduce((n, p) => n + p.len, 0), 90, 'three 30 s spots cannot make a 120 s break');
    assert.equal(new Set(picked.map((p) => p.ad.id)).size, 3, 'the break padded itself with a repeat');
    next = fillAds(ads, 120, false, state, null); // the same pass, the next break: the window has emptied it
  } finally { console.error = real; }
  assert.deepEqual(next, [], 'a repeat inside the window is what the break aired instead of going without');
  assert.equal(said.length, 1, `the thin library said ${said.length} lines in one pass`);
  assert.match(said[0], /a break runs short/);
});

// ---- which show goes next ----------------------------------------------------------------------
//
// The picker used to draw a show at random with "not the same one twice in a row" and nothing else
// behind it, so a channel of forty shows aired about half of them in one window and the other half
// stayed missing for the fourteen hours `runScan` deliberately does not re-plan. The order these cases
// hold is the whole fix: what has not aired in the window goes first, so a channel whose shows fit
// airs every one of them before repeating any, and a channel too big for its window carries the rest
// into the next one instead of starving them.
//
// The fixture is the arithmetic - one-hour programmes against a window that reaches fourteen hours
// past a two-hour floor - with adverts, announcements, idents and closedown off, so an entry is
// exactly its runtime and nothing has to be counted twice.

function channelOf(o = {}) {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-due-')));
  setSettings(db, {
    adsEnabled: false, promosEnabled: false, identsEnabled: false, signOffEnabled: false,
    autoDaypart: !!o.daypart,
  });
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'TV','/media/tv','tv')").run();
  const shows = o.shows ?? 5;
  const genres = o.genres || '[]';
  let id = 0;
  for (let s = 1; s <= shows; s += 1) {
    if (!o.films) db.prepare('INSERT INTO shows(id,library_id,path,title,genres) VALUES(?,1,?,?,?)').run(s, `/media/tv/${s}`, `Show ${s}`, genres);
    id += 1;
    db.prepare(`INSERT INTO items(id,library_id,show_id,kind,path,title,season,episode,genres,runtime,probed)
      VALUES(?,?,?,?,?,?,1,1,?,?,1)`).run(
      id, 1, o.films ? null : s, o.films ? 'movie' : 'episode', `/media/tv/${s}.mkv`,
      o.films ? `Film ${s}` : `Show ${s} E1`, genres, o.runtime ?? 3600,
    );
  }
  const ins = db.prepare("INSERT INTO channels(key,kind,auto_name,enabled,item_count) VALUES('one',?,?,1,?)");
  const ch = Number(ins.run(o.films ? 'movie' : 'tv', 'One', id).lastInsertRowid);
  db.prepare('INSERT INTO channel_items(channel_id,item_id) SELECT ?, id FROM items').run(ch);
  return { db, ch };
}

/** The window a channel holds, in the order it airs it: which show, which item, when. */
const windowOf = (db, ch) => db.prepare(`SELECT i.show_id AS show, i.id AS item, p.start AS at
  FROM programmes p JOIN items i ON i.id=p.item_id WHERE p.channel_id=? ORDER BY p.start`).all(ch);

test('a channel of five shows airs every one of them before it repeats any', () => {
  const { db, ch } = channelOf({ shows: 5 });
  ensureChannelSchedule(db, ch, NOW);
  const rows = windowOf(db, ch);
  assert.ok(rows.length >= 5, `a fourteen-hour window of one-hour shows held ${rows.length} entries`);
  assert.equal(new Set(rows.slice(0, 5).map((r) => r.show)).size, 5,
    `the first five entries were shows ${rows.slice(0, 5).map((r) => r.show).join(',')}`);
});

test('a channel too big for its window carries the rest into the next one', () => {
  const { db, ch } = channelOf({ shows: 40 });
  ensureChannelSchedule(db, ch, NOW);
  const first = windowOf(db, ch);
  assert.ok(first.length < 40, `the shows have to outnumber the entries for this to be the rule: ${first.length}`);
  assert.equal(new Set(first.map((r) => r.show)).size, first.length, 'a show aired twice while another never aired');
  // the ten-minute tick, an hour on: one more entry at the far end, and it goes to a show the window missed
  ensureChannelSchedule(db, ch, NOW + 3600);
  const added = windowOf(db, ch).filter((r) => !first.some((f) => f.at === r.at));
  assert.equal(added.length, 1, `an hour of window added ${added.length} entries`);
  assert.ok(!first.some((f) => f.show === added[0].show), 'the new entry went to a show that had already aired');
});

test('dayparting reorders the shows that are due, and excludes none of them', () => {
  // `children` is the bucket `daypartWeight` drops to 0.02 overnight - a weight, not a filter, so all
  // five shows still get their turn whatever hour the test runs at
  const { db, ch } = channelOf({ shows: 5, daypart: true, genres: '["children"]' });
  ensureChannelSchedule(db, ch, NOW);
  const aired = [...new Set(windowOf(db, ch).map((r) => r.show))].sort();
  assert.deepEqual(aired, [1, 2, 3, 4, 5], `a bucket weighed at 0.02 for the hour was dropped: ${aired.join(',')}`);
});

test('a film channel airs each film once before it repeats one', () => {
  const { db, ch } = channelOf({ films: true, shows: 12 });
  ensureChannelSchedule(db, ch, NOW);
  const rows = windowOf(db, ch);
  assert.ok(rows.length >= 12, `the window held ${rows.length} entries, which is not enough to test the rule`);
  assert.equal(new Set(rows.slice(0, 12).map((r) => r.item)).size, 12, 'a film repeated while another had not aired');
});

// The reading the Channels table shows: how much of a channel the window still owes. It is the same
// order as everything above, asked as a number - what a person can watch fall as the cycle turns.

test('a channel says how many of its shows the window still owes', () => {
  const { db, ch } = channelOf({ shows: 40 });
  ensureChannelSchedule(db, ch, NOW);
  const behind = coverageOf(db).get(ch);
  assert.equal(behind.shows, 40, 'the channel holds forty shows');
  assert.equal(behind.waiting, 40 - windowOf(db, ch).length, 'the window owes exactly the shows it has not reached');
});

test('a channel with every show on and a channel with nothing to air are both quiet', () => {
  const fitted = channelOf({ shows: 5 });
  ensureChannelSchedule(fitted.db, fitted.ch, NOW);
  assert.deepEqual(coverageOf(fitted.db).get(fitted.ch), { shows: 5, waiting: 0 }, 'five shows, every one of them in the window');
  const bare = channelOf({ shows: 0 });
  assert.equal(coverageOf(bare.db).get(bare.ch), undefined, 'a channel with nothing to air reports nothing rather than 0 of 0');
});


// A franchise channel is a marathon, not a rotation: it plays the roster in the order the roster gives,
// loops at the end, and a later pass resumes after the film that last aired rather than at the top.
function saga() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-saga-')));
  setSettings(db, { adsEnabled: false, promosEnabled: false, identsEnabled: false, signOffEnabled: false, autoDaypart: false });
  db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
  const item = db.prepare("INSERT INTO items(id,library_id,kind,path,title,year,runtime,probed) VALUES(?,1,'movie',?,?,?,600,1)");
  const films = [
    [1, 'Star Wars Episode IV - A New Hope', 1977],
    [2, 'Star Wars Episode I - The Phantom Menace', 1999],
    [3, 'Rogue One - A Star Wars Story', 2016],
  ];
  for (const [id, title, year] of films) item.run(id, `/media/films/${id}.mkv`, title, year);
  const ch = Number(db.prepare("INSERT INTO channels(key,kind,auto_name,enabled,item_count) VALUES('franchise:star-wars:movie','movie','Star Wars Saga',1,3)").run().lastInsertRowid);
  db.prepare('INSERT INTO channel_items(channel_id,item_id) SELECT ?, id FROM items').run(ch);
  const aired = () => db.prepare(`SELECT i.title AS t, p.start AS at FROM programmes p JOIN items i ON i.id=p.item_id
    WHERE p.channel_id=? ORDER BY p.start`).all(ch);
  return { db, ch, aired };
}

test('a franchise channel plays its roster in order and loops at the end', () => {
  const { db, ch, aired } = saga();
  ensureChannelSchedule(db, ch, NOW);
  const rows = aired();
  assert.ok(rows.length >= 4, `the window held only ${rows.length} programmes`);
  assert.deepEqual(rows.slice(0, 4).map((r) => r.t), [
    'Star Wars Episode I - The Phantom Menace',
    'Rogue One - A Star Wars Story',
    'Star Wars Episode IV - A New Hope',
    'Star Wars Episode I - The Phantom Menace',
  ], 'the saga did not play in order, or did not loop');
});

test('a franchise channel resumes after the film that last aired', () => {
  const { db, ch, aired } = saga();
  db.prepare('INSERT INTO programmes(channel_id,item_id,start,end) VALUES(?,3,?,?)').run(ch, NOW - 1200, NOW - 600);
  ensureChannelSchedule(db, ch, NOW);
  const next = aired().find((r) => r.at >= NOW - 600);
  assert.equal(next?.t, 'Star Wars Episode IV - A New Hope', 'a restart played from the top of the roster instead of carrying on');
});

