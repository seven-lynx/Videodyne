import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { inferChannels, setChannelNumber, renumberBands, syncLiveChannels, popupLead, CHANNEL_COLUMNS } from '../src/channels.js';

// A channel name is a brand word, not a description of the medium: `Nightshade` is a network whose two
// channels are `Nightshade` (shows) and `Nightshade Grindhouse` (films), and a music station is its
// video channel plus a dial position (`Cadence`, `Cadence 103.2`). No name says TV, Cinema, Movies or
// FM - the number band and the guide's network chip carry that - and an item the roster cannot place
// lands in a catch-all of its own brand rather than in a channel named after the product.
//
// The assertions are about the relationship between two names, not about a literal string, so
// renaming a network keeps passing only while the pairing holds - which is the part that is easy to
// break by hand, one table row at a time.

const MEDIUM = /\b(TV|FM|Cinema|Movies)\b/;

function fresh(prefix) {
  const dir = fs.mkdtempSync(path.join(tempDir(), prefix));
  const db = openDb(dir);
  setSettings(db, { minChannelMinutes: 1 });
  const lib = (name, type) => Number(db.prepare('INSERT INTO libraries(name,path,type) VALUES(?,?,?)').run(name, `/${type}-${name}`, type).lastInsertRowid);
  const item = (kind, library, p, title, runtime, genres) => db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed,genres) VALUES(?,?,?,?,?,1,?)')
    .run(library, kind, p, title, runtime, JSON.stringify(genres || []));
  const track = (library, genre, i) => item('track', library, `/radio/${genre}/${i}.mp3`, `${genre} ${i}`, 300, [genre]);
  const video = (library, genre, i) => item('musicvideo', library, `/video/${genre}/${i}.mp4`, `${genre} ${i}`, 240, [genre]);
  const film = (library, title, genre) => item('movie', library, `/film/${title}.mkv`, title, 5400, genre && [genre]);
  const show = (library, name, genre) => {
    const id = Number(db.prepare("INSERT INTO shows(library_id,path,title,studios,genres) VALUES(?,?,?,'[]',?)").run(library, `/${name}`, name, JSON.stringify(genre ? [genre] : [])).lastInsertRowid);
    for (let e = 1; e <= 3; e++) db.prepare("INSERT INTO items(library_id,show_id,kind,path,title,runtime,probed) VALUES (?,?,'episode',?,?,1800,1)").run(library, id, `/${name}/e${e}.mkv`, `${name} ${e}`);
  };
  const channels = () => db.prepare('SELECT key, kind, COALESCE(name_override, auto_name) AS name, number, network, item_count FROM channels WHERE item_count>0 ORDER BY key').all();
  const done = () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { db, lib, item, track, video, film, show, channels, done };
}

test('a music station is its video channel plus a dial position, and the sub-genres fold into it', () => {
  const { db, lib, track, video, channels, done } = fresh('wbtv-names-');
  try {
    const radio = lib('Radio', 'radio'), vids = lib('Videos', 'music');
    for (const g of ['Jazz', 'Acid Jazz', 'Smooth Jazz']) for (let i = 0; i < 3; i++) { track(radio, g, i); video(vids, g, i); }

    inferChannels(db);
    const station = channels().filter((c) => c.kind === 'radio');
    const clips = channels().filter((c) => c.kind === 'music');
    assert.equal(station.length, 1, 'Jazz, Acid Jazz and Smooth Jazz are one station');
    assert.equal(clips.reduce((n, c) => n + c.item_count, 0), 9, 'every video is on a channel');
    const brand = station[0].name.replace(/ \d{2,3}\.\d$/, '');
    assert.equal(MEDIUM.test(brand), false, `the video channel is a brand, not a medium: ${brand}`);
    assert.match(station[0].name, new RegExp(`^${brand} \\d{2,3}\\.\\d$`), `the station leads with it and is known by its dial position: ${station[0].name}`);
    assert.equal(clips.filter((c) => c.name === brand).length, 1, 'the plainest sub-genre keeps the plain name');
    assert.deepEqual(clips.filter((c) => c.network !== station[0].network), [], 'and the whole family is one network');
  } finally { done(); }
});

test('a film channel is its television channel plus a sibling word, on the same network', () => {
  const { db, lib, show, film, channels, done } = fresh('wbtv-net-');
  try {
    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Spooky Show', 'Horror');
    film(films, 'Spooky Film', 'Horror');

    inferChannels(db);
    const tv = channels().filter((c) => c.kind === 'tv');
    const movie = channels().filter((c) => c.kind === 'movie');
    assert.equal(tv.length, 1, 'one television genre channel');
    assert.equal(movie.length, 1, 'and one film channel');
    assert.ok(tv[0].network, 'a genre channel is known by its network');
    assert.equal(movie[0].network, tv[0].network, 'the film channel is the same network');
    assert.ok(movie[0].name.startsWith(`${tv[0].name} `), `the film channel leads with the television one: ${movie[0].name}`);
    assert.deepEqual([tv[0].name, movie[0].name].filter((n) => MEDIUM.test(n)), [], 'neither name says the medium');
  } finally { done(); }
});

test('what the roster cannot place lands in a catch-all of its own brand', () => {
  const { db, lib, show, film, channels, done } = fresh('wbtv-misc-');
  try {
    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Unlabelled Show', null);
    film(films, 'Unlabelled Film', null);

    inferChannels(db);
    const all = channels();
    assert.deepEqual(all.filter((c) => /wbtv/i.test(c.name)), [], 'no channel is named after the product');
    const tv = all.find((c) => c.kind === 'tv'), movie = all.find((c) => c.kind === 'movie');
    assert.ok(tv && movie, 'an item with no genre still reaches a channel');
    assert.ok(tv.network && movie.network && tv.network !== movie.network, 'each medium has its own catch-all brand');
  } finally { done(); }
});

test('a guide number another channel holds is refused, and that channel keeps it', () => {
  // The route used to clear the other row's number first, so saving channel B moved channel A - silently,
  // and for every viewer, since the guide is sorted by number (#32). A refusal is the visible answer.
  const { db, done } = fresh('wbtv-numbers-');
  try {
    const ins = db.prepare("INSERT INTO channels(key,kind,auto_name,number) VALUES(?,?,'',?)");
    const one = Number(ins.run('one', 'tv', 7).lastInsertRowid);
    const two = Number(ins.run('two', 'tv', 8).lastInsertRowid);
    db.prepare("UPDATE channels SET auto_name='One' WHERE id=?").run(one);

    const taken = setChannelNumber(db, two, 7);
    assert.equal(taken.ok, false);
    assert.equal(taken.held.id, one, 'the answer names the channel that holds it');
    assert.equal(taken.held.name, 'One');
    assert.equal(db.prepare('SELECT number FROM channels WHERE id=?').get(one).number, 7, 'the holder was not moved');
    assert.equal(db.prepare('SELECT number FROM channels WHERE id=?').get(two).number, 8, 'and neither was the caller');

    assert.deepEqual(setChannelNumber(db, two, 9), { ok: true, held: null });
    assert.equal(db.prepare('SELECT number FROM channels WHERE id=?').get(two).number, 9);
    assert.equal(setChannelNumber(db, two, 9).ok, true, 'a channel keeping its own number is not a conflict');
    assert.equal(db.prepare('SELECT number_locked FROM channels WHERE id=?').get(two).number_locked, 1, 'and the number is the owner\'s, so the band pass leaves it');
  } finally { done(); }
});

// A guide number is a band, not a creation order: television is 1xx, its films 3xx, the music stations 5xx
// and the radio 8xx, because that is legible from the number alone and because a network added later takes
// the next free slot in its own band instead of renumbering everything below it.

const numbersOf = (db) => Object.fromEntries(db.prepare('SELECT auto_name, number FROM channels').all().map((c) => [c.auto_name, c.number]));

test('a roster channel takes the number its network reserves, not the next one free', () => {
  const { db, lib, show, film, done } = fresh('wbtv-bands-');
  try {
    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Spooky', 'horror');
    film(films, 'Fright', 'horror');

    inferChannels(db);
    const nums = numbersOf(db);
    assert.equal(nums.Nightshade, 110, 'the network reserves 110 for its television channel');
    assert.equal(nums['Nightshade Grindhouse'], 310, 'and 310 for its films, 200 above - the pair a viewer learns');

    assert.deepEqual(renumberBands(db), { moved: 0, done: true }, 'a channel already in its slot has nowhere to go');
    inferChannels(db);
    assert.deepEqual(numbersOf(db), nums, 'a rebuild keeps the numbers it gave');
  } finally { done(); }
});

test('a music station and a radio station are allocated from their own bands', () => {
  const { db, lib, track, video, done } = fresh('wbtv-bandkinds-');
  try {
    const radio = lib('Radio', 'radio'), vids = lib('Videos', 'music');
    for (let i = 0; i < 3; i++) { track(radio, 'Jazz', i); video(vids, 'Jazz', i); }

    inferChannels(db);
    const nums = numbersOf(db);
    assert.ok(nums['Cadence 103.2'] >= 800 && nums['Cadence 103.2'] <= 899, `the station is in the radio band: ${JSON.stringify(nums)}`);
    assert.ok(nums.Cadence >= 500 && nums.Cadence <= 599, `and its video channel in the music band: ${JSON.stringify(nums)}`);
    assert.ok(Object.values(nums).every((n) => n >= 110), 'nothing keeps the old 1-9 ordering');
  } finally { done(); }
});

test('an install that predates the bands is laid out once, and keeps what the owner numbered', () => {
  const { db, lib, show, film, done } = fresh('wbtv-reband-');
  try {
    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Spooky', 'horror');
    film(films, 'Fright', 'horror');
    inferChannels(db);

    // the old shape: creation order, and one number the owner had pinned by hand
    const row = (name) => db.prepare('SELECT id, number, number_locked FROM channels WHERE auto_name=?').get(name);
    db.prepare("UPDATE channels SET number=1 WHERE auto_name='Nightshade'").run();
    const pinned = row('Nightshade Grindhouse');
    assert.equal(setChannelNumber(db, pinned.id, 2).ok, true);

    const first = renumberBands(db);
    assert.equal(first.done, true);
    assert.ok(first.moved >= 1, `the television channel moved: ${first.moved}`);
    assert.equal(row('Nightshade').number, 110, 'into the slot its network reserves');
    assert.equal(row('Nightshade Grindhouse').number, 2, 'and the hand-set number is exactly where the owner put it');
    assert.equal(row('Nightshade Grindhouse').number_locked, 1);
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='numbers'").get().value, 'bands2', 'the marker is written');

    assert.deepEqual(renumberBands(db), { moved: 0, done: false }, 'a second boot changes nothing');
  } finally { done(); }
});

// The guide's Networks chip filters the rows `/api/channels` answers, so it can only filter a field those rows
// carry. The column list is imported rather than restated here: drop `network` from the row the client is
// given and this fails, instead of leaving a chip that quietly lists nothing while both halves look right.
test('the channel row the client is given carries the network the guide filters on', () => {
  const { db, lib, show, film, done } = fresh('wbtv-cols-');
  try {
    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Spooky', 'horror');
    film(films, 'Fright', 'horror');
    inferChannels(db);
    // a third channel the roster does not name: a studio is a brand, but it is not a network
    db.prepare("INSERT INTO channels(key,kind,auto_name,number,item_count) VALUES('tv:studio:indie','tv','Indie',900,1)").run();

    const rows = db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels ORDER BY number`).all();
    const row = (n) => rows.find((c) => c.auto_name === n);
    const tv = row('Nightshade'), movie = row('Nightshade Grindhouse'), studio = row('Indie');
    assert.ok(tv && movie && studio, `every channel answers a row: ${rows.map((c) => c.auto_name)}`);
    assert.equal(tv.network, 'nightshade', 'the television channel names its network');
    assert.equal(movie.network, tv.network, 'its film sibling answers the same one, so one network is one filter');
    assert.equal(studio.network, null, 'a studio channel is outside the roster and carries no network');
    assert.deepEqual(
      ['id', 'key', 'kind', 'name', 'number', 'enabled', 'item_count', 'network'].filter((c) => !(c in tv)),
      [], 'and the row the guide reads is the one the API documents',
    );
  } finally { done(); }
});

// A big library creates its studio channels before any genre channel exists, and `allocate` used to hand the
// first free slot to whichever channel asked first - so a studio took 110, the number Nightshade is promised,
// and every roster channel behind it was pushed off its slot. A reserved number belongs to its channel from
// the start, and is not free to a studio filling in around it.
test('a studio channel does not take a number the roster reserves for a network that is not funded yet', () => {
  const { db, lib, show, film, done } = fresh('wbtv-reserve-');
  try {
    const ins = db.prepare('INSERT INTO channels(key,kind,auto_name,number,item_count) VALUES(?,?,?,?,1)');
    ins.run('tv:studio:bbc', 'tv', 'BBC One', 1);
    ins.run('movie:studio:universal', 'movie', 'Universal Pictures', 2);

    renumberBands(db);
    const opened = numbersOf(db);
    assert.notEqual(opened['BBC One'], 110, 'the studio did not take the slot Nightshade is promised');
    assert.notEqual(opened['Universal Pictures'], 310, 'nor the one its film sibling is promised');

    const shows = lib('Shows', 'tv'), films = lib('Films', 'movies');
    show(shows, 'Spooky', 'horror');
    film(films, 'Fright', 'horror');
    inferChannels(db);

    const nums = numbersOf(db);
    assert.equal(nums.Nightshade, 110, 'the network arrived later and still sits where the roster promises');
    assert.equal(nums['Nightshade Grindhouse'], 310, 'with its films 200 above it');
    assert.equal(nums['BBC One'], opened['BBC One'], 'and the studio keeps the slot it was given');
  } finally { done(); }
});

// The radio band is a band like any other: a source of hundreds of streams fills 6xx and the gap after it, and
// never 8xx - the number a listener reads off the guide for a station.
test('a source of hundreds of streams skips the radio band instead of taking a station number', () => {
  const { db, lib, track, done } = fresh('wbtv-liveband-');
  try {
    db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'News','http://example.test/list.m3u','iptv')").run();
    const ins = db.prepare("INSERT INTO channels(key,kind,auto_name,number,item_count) VALUES(?,'live',?,?,1)");
    for (let n = 600; n <= 799; n++) ins.run(`live:${n}`, `Stream ${n}`, n);
    db.prepare("INSERT INTO live_streams(library_id,name,url,src_kind,alive) VALUES(1,'Late','http://example.test/late.m3u8','hls',1)").run();

    syncLiveChannels(db);
    assert.equal(db.prepare("SELECT number FROM channels WHERE auto_name='Late'").get().number, 900,
      'the stream continues past the radio band rather than onto it');

    const radio = lib('Radio', 'radio');
    for (let i = 0; i < 3; i++) track(radio, 'Jazz', i);
    inferChannels(db);
    assert.equal(db.prepare("SELECT number FROM channels WHERE kind='radio'").get().number, 800,
      'and the station keeps the first number of its own band');
  } finally { done(); }
});

// The guide's video chips filter `network` and `:genre:`, and a station answers both - which is why the chips
// check the kind too (`test/guide-chips.test.js`). This is the row they are checking against.
test('a radio station answers the fields the video chips filter on, which is why they check the kind', () => {
  const { db, lib, track, channels, done } = fresh('wbtv-radiokey-');
  try {
    const radio = lib('Radio', 'radio');
    for (let i = 0; i < 3; i++) track(radio, 'Jazz', i);
    inferChannels(db);

    const station = channels().find((c) => c.kind === 'radio');
    assert.ok(station, 'the station exists');
    assert.ok(station.network, 'it names its brand as a network, like a television channel does');
    assert.match(station.key, /^radio:genre:/, 'and its key carries the genre the Genres chip matches on');
  } finally { done(); }
});
// A genre tag that contains a shorter brand's key is the specific one, not the shorter one: `k-pop`
// contains `pop`, and for a long time Gloss answered for it while Hallyu was unreachable by any spelling.
test('a specific genre key beats a shorter one it contains', () => {
  const { db, lib, video, track, channels, done } = fresh('wbtv-genrekey-');
  try {
    const vids = lib('Videos', 'music'), radio = lib('Radio', 'radio');
    const want = { 'K-Pop': 'Hallyu', 'City Pop': 'Shinkansen', 'Drum & Bass': 'Sublevel', 'Trap': 'Blocks', 'Synthwave': 'Chrome' };
    for (const g of Object.keys(want)) for (let i = 0; i < 3; i++) video(vids, g, i);
    for (let i = 0; i < 3; i++) track(radio, 'Synthwave', i); // a video-only brand has no station to fold a track into

    inferChannels(db);
    const music = channels().filter((c) => c.kind === 'music');
    for (const [genre, brand] of Object.entries(want)) {
      assert.equal(music.some((c) => c.name === brand), true, `${genre} did not reach ${brand} (got ${music.map((c) => c.name).join(', ')})`);
    }
    assert.equal(music.some((c) => c.name === 'Gloss'), false, 'plain Pop was claimed by a genre that is not plain Pop');
    assert.equal(channels().some((c) => c.name === 'Chrome' && c.kind === 'radio'), false, 'a video-only brand invented a station');
  } finally { done(); }
});




// ---- the pop-up house style (POP/P13) ---------------------------------------------------------------
// The lead a pop-up opens with comes from the music family the genre belongs to, and from the network
// when the genre alone cannot place it. A genre the roster does not know gets the neutral lead, never
// invented copy (D8).
test('the lead follows the family the roster already placed, and the network when the genre cannot', () => {
  assert.equal(popupLead({ label: 'hip hop' }), 'From the record: ', 'Blocks is a record shop counter');
  assert.equal(popupLead({ label: 'death metal' }), 'Liner note: ');
  assert.equal(popupLead({ label: 'house' }), 'Studio note: ');
  assert.equal(popupLead({ label: 'soul' }), 'From the sleeve: ');
  assert.equal(popupLead({ label: 'polka' }), 'Did you know? ', 'a genre nobody placed gets the neutral set');
  assert.equal(popupLead({}), 'Did you know? ');
  assert.equal(popupLead({ label: 'polka', network: 'strobe' }), 'Studio note: ', 'the network answers when the genre does not');
});

// A franchise is a roster entry like a genre, but its membership is a rule over the library: the film
// channel and the television channel are two, 200 apart, and a title that only carries a brand's word
// inside another one stays off them.
test('a franchise is two channels, and a title that sounds like one is not on them', () => {
  const { db, lib, film, show, channels, done } = fresh('wbtv-franchise-');
  try {
    const films = lib('Films', 'movies'), shows = lib('Shows', 'tv');
    for (const t of ['Iron Man', 'The Avengers', 'Blade']) film(films, t, 'Action');
    film(films, 'Sling Blade', 'Drama');
    film(films, 'Blade Runner', 'Science Fiction');
    show(shows, "X-Men '97", 'Animation');

    inferChannels(db);
    const marvel = channels().filter((c) => c.network === 'marvel');
    const movie = marvel.find((c) => c.kind === 'movie');
    const tv = marvel.find((c) => c.kind === 'tv');
    assert.ok(movie && tv, `Marvel made ${marvel.map((c) => c.name).join(', ') || 'no channel'}`);
    assert.equal(movie.name, 'Marvel Multiverse');
    assert.equal(movie.number, 397);
    assert.equal(movie.item_count, 3, 'Blade is Marvel; Sling Blade and Blade Runner are not');
    assert.equal(tv.name, 'Marvel');
    assert.equal(tv.number, 197);
    assert.equal(tv.item_count, 3, 'the show is one unit, and its three episodes are its items');
    const titles = db.prepare(`SELECT i.title FROM channel_items ci JOIN items i ON i.id=ci.item_id
      WHERE ci.channel_id=(SELECT id FROM channels WHERE key='franchise:marvel:movie')`).all().map((r) => r.title).sort();
    assert.deepEqual(titles, ['Blade', 'Iron Man', 'The Avengers']);
  } finally { done(); }
});
