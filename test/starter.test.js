import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PACKS, row } from '../src/starters/index.js';
import { downloadUrl } from '../src/archive.js';
import { openDb } from '../src/db.js';
import { inferChannels, syncLiveChannels, stampChannelSets, SIGNATURE_CHIP, CUSTOM_CHIP } from '../src/channels.js';
import { syncStarterLibrary, ensureStarterPacks, addStarterPack, removeStarterPack, starterCatalog, SEEDED } from '../src/starter.js';

// The catalog is data, so its tests are invariants rather than behaviour: a row that cannot air, a
// duplicate identifier, or a licence claim nobody recorded is caught here rather than at 3am on a
// channel that has stopped. Nothing in this file touches the network - `tools/starter.mjs` is what
// asks archive.org, and it is a tool precisely because a test must not.
//
// Twenty-one packs have no rows to check at all: a `live` pack is one stream URL and nothing pinned, and
// every one of them is `optIn`, so it is offered in the catalog and never seeded. Both are asserted below.

const BASES = new Set(['pd-us', 'cc-by', 'us-gov', 'artist-permitted', 'official']);
const TYPES = new Set(['tv', 'movies', 'clips', 'talk_interviews', 'live']);
// A spoken-word pack is a `talk` library: its items are MP3s, and the video ladder would refuse them.
const AUDIO_TYPES = new Set(['talk_interviews']);
const VIDEO = /\.(mp4|m4v|mkv|webm|ogv)$/i;
const AUDIO = /\.(mp3|ogg|oga)$/i;
// D7: a "restored", "colorized" or "HD" upload is a recent derivative work, not the public-domain
// film it claims to be. A CC BY row may name a resolution (the uploader is the rights holder).
const DERIVATIVE = /restored|colorized|remaster|upscal|4k|1080p|720p|blu-?ray|x265/i;
const ITEM_PACKS = PACKS.filter((p) => p.type !== 'live');
// The packs a first boot may seed: an `optIn` one is offered in the catalog and added by the owner.
const SEEDABLE = PACKS.filter((p) => !p.optIn);
const all = ITEM_PACKS.flatMap((p) => p.items.map((it) => ({ pack: p, it })));

test('every pack declares what a channel and a licence need', () => {
  assert.ok(PACKS.length >= 6, 'a first run should have a choice of channels');
  for (const p of PACKS) {
    assert.match(p.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${p.id} is not a kebab-case id`);
    assert.ok(p.name && p.name.length <= 60, `${p.id} needs a channel name`);
    assert.ok(TYPES.has(p.type), `${p.id}: unknown library type ${p.type}`);
    assert.ok(BASES.has(p.basis), `${p.id}: basis must be one of ${[...BASES].join(', ')}`);
    assert.match(p.source, /^https:\/\//, `${p.id} must name where it came from`);
    assert.match(p.verified, /^\d{4}-\d{2}-\d{2}$/, `${p.id} needs the date it was verified`);
    assert.ok(p.pdMark == null || typeof p.pdMark === 'boolean', `${p.id}: pdMark must be a boolean when present`);
    if (p.pdMark) assert.equal(p.basis, 'pd-us', `${p.id}: pdMark is a public-domain claim, so its basis must be pd-us`);
    // What a feed carries, when the stream cannot say it: a live pack declares `music` (or `radio`) and the
    // guide lists its channel by that medium instead of under Signature. A scheduled pack needs none - its
    // channel's medium is its kind - so declaring one there would be a claim nothing reads (CHIP/C2).
    assert.ok(p.medium == null || p.medium === 'music' || p.medium === 'radio', `${p.id}: medium must be music or radio when present`);
    if (p.medium) assert.equal(p.type, 'live', `${p.id}: only a live pack declares a medium`);
  }
});

test('a pack id and an archive.org identifier are both unique', () => {
  const ids = PACKS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'two packs share an id');
  const seen = new Map();
  for (const { pack, it } of all) {
    if (seen.has(it.ia)) assert.fail(`${it.ia} is in both ${seen.get(it.ia)} and ${pack.id}`);
    seen.set(it.ia, pack.id);
  }
});

// An identifier is one way to address a work, not the work itself. The archive holds the same film more
// than once, and a Library of Congress row would carry no archive.org identifier at all - so a pack could
// pin `Duck and Cover` a second time from the Library's own copy and the guard above would see nothing.
// The title is what a viewer reads off the guide, so the title is the key: one work, one channel.
test('no work airs on two channels, however it is addressed', () => {
  const key = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
  const seen = new Map();
  for (const { pack, it } of all) {
    const k = key(it.title);
    assert.ok(k, `${pack.id}: "${it.title}" has nothing to compare, so a duplicate could not be seen`);
    if (seen.has(k)) assert.fail(`"${it.title}" is in both ${seen.get(k)} and ${pack.id}`);
    seen.set(k, pack.id);
  }
});

test('a row can air: a real identifier, a pinned file, and a runtime the scheduler can place', () => {
  for (const { pack, it } of all) {
    assert.match(it.ia, /^[A-Za-z0-9._-]+$/, `${pack.id}: "${it.ia}" is not an archive.org identifier`);
    assert.ok(it.file && (AUDIO_TYPES.has(pack.type) ? AUDIO : VIDEO).test(it.file), `${pack.id}/${it.ia}: no playable file pinned`);
    assert.ok(Number.isInteger(it.runtime) && it.runtime > 60, `${pack.id}/${it.ia}: runtime ${it.runtime}`);
    assert.ok(it.title && it.title.length <= 120, `${pack.id}/${it.ia}: needs a title`);
    assert.doesNotMatch(it.title, /\(\d{4}\)\s*$/, `${pack.id}/${it.ia}: the year belongs in its own field`);
    assert.ok(it.year == null || (it.year >= 1900 && it.year <= 2100), `${pack.id}/${it.ia}: year ${it.year}`);
    const url = downloadUrl(it.ia, it.file);
    assert.ok(url.startsWith(`https://archive.org/download/${it.ia}/`), `${pack.id}/${it.ia}: ${url}`);
  }
});

test('no public-domain row is a modern restoration, and no row is missing a basis', () => {
  for (const { pack, it } of all) {
    const basis = it.basis || pack.basis;
    assert.ok(BASES.has(basis), `${pack.id}/${it.ia}: basis "${basis}"`);
    if (basis === 'pd-us') {
      assert.doesNotMatch(`${it.ia} ${it.file} ${it.title}`, DERIVATIVE, `${pack.id}/${it.ia} looks like a derivative, not the PD master`);
    }
  }
});

test('a TV pack names its show and plays in an order; a film or clip pack does not need one', () => {
  for (const p of PACKS) {
    if (p.type === 'tv') assert.ok(p.show?.title, `${p.id}: a TV pack needs a show row`);
    else assert.equal(p.show, undefined, `${p.id}: only a TV pack carries a show`);
  }
});

test('every pack can run for a while before it repeats', () => {
  for (const p of ITEM_PACKS) {
    const seconds = p.items.reduce((n, it) => n + it.runtime, 0);
    assert.ok(seconds >= 45 * 60, `${p.id} loops after ${Math.round(seconds / 60)} minutes`);
  }
});

test('row() keeps the manifest readable and lets a row override the pack basis', () => {
  const r = row('an-item', 'a-file.mp4', 600, 'A Title', 1954, { episode: 3, basis: 'cc-by' });
  assert.deepEqual(r, { ia: 'an-item', file: 'a-file.mp4', runtime: 600, title: 'A Title', year: 1954, episode: 3, basis: 'cc-by' });
  assert.equal(row('an-item', 'a-file.mp4', 600, 'A Title', null).year, null);
});

// The sync is what makes the catalog into a library, and adding a pack is the one write it does not do:
// the `libraries` row below is built the way the add route builds it (the pack's name as the channel
// group, `group_mode='single'`), because `PUT /api/libraries` lets a user change that afterwards and a
// scan must never write it back.
function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-starter-'));
  const db = openDb(dir);
  return { db, done: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

function addPack(db, pack) {
  return Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES(?,?,'starter',?,'single')")
    .run(pack.name, `starter://${pack.id}`, pack.name).lastInsertRowid);
}

// A pack's `libraries.type` is `starter` and its path is the pack's URL (`src/starters/index.js:4`): the
// pack's own type (tv / movies / clips / talk_interviews) is what the item kind comes from, which is why a
// scan must look the pack up rather than trust the row.
const asLib = (pack, id) => ({ id, name: pack.name, path: `starter://${pack.id}`, type: 'starter' });
const channels = (db) => db.prepare('SELECT key, kind, COALESCE(name_override, auto_name) AS name, item_count FROM channels WHERE item_count > 0 ORDER BY key').all();

test('a pack becomes one channel, and every row of it is on that channel', () => {
  const { db, done } = fresh();
  try {
    for (const p of ITEM_PACKS) syncStarterLibrary(db, asLib(p, addPack(db, p)), {});
    inferChannels(db);
    const all = channels(db);
    assert.equal(all.length, ITEM_PACKS.length, `a first run should be one channel per pack, not genre or studio channels too: ${all.map((c) => c.name).join(', ')}`);
    for (const p of ITEM_PACKS) {
      const named = all.filter((c) => c.name === p.name);
      assert.equal(named.length, 1, `${p.id}: no single channel named ${p.name}`);
      assert.equal(named[0].item_count, p.items.length, `${p.id}: the channel is missing rows`);
    }
  } finally { done(); }
});

// A pack's `channel_group` is what makes it one channel - and the guide draws a chip per channel group,
// so a pack used to arrive as a tab holding a single channel, beside the TV or Movies chip that already
// lists it. A pack is now under one chip for the whole set (`Signature`), and `stampChannelSets` is what
// writes it, on every scan and once at boot for an install that never re-plans.
const packChannels = (db) => {
  const names = new Set(SEEDABLE.map((p) => p.name));
  return db.prepare('SELECT key, kind, auto_name, grp FROM channels WHERE item_count>0 ORDER BY key').all().filter((c) => names.has(c.auto_name));
};

test('the packs share one chip instead of one each', () => {
  const { db, done } = fresh();
  try {
    ensureStarterPacks(db);
    inferChannels(db);
    const packs = packChannels(db);
    assert.equal(packs.length, SEEDABLE.length, 'a seeded pack did not become one channel named after it');
    assert.deepEqual([...new Set(packs.map((c) => c.grp))], [SIGNATURE_CHIP], 'a pack is not under the chip for the set');
    // and the chip that already lists it is the one the normal categories give, so nothing has to unfold
    for (const c of packs) assert.ok(['tv', 'movie', 'clips', 'radio'].includes(c.kind), `${c.key}: kind ${c.kind} has no chip in the guide`);

    // a guide planned before the sets still holds the old value: the boot pass replaces it, once
    const pack = SEEDABLE[0];
    const ch = db.prepare('SELECT id FROM channels WHERE auto_name=?').get(pack.name);
    db.prepare('UPDATE channels SET grp=? WHERE id=?').run(pack.name, ch.id);
    assert.equal(stampChannelSets(db).cleared, 1, 'the chip a pack carried before the sets was not taken back');
    assert.equal(db.prepare('SELECT grp FROM channels WHERE id=?').get(ch.id).grp, SIGNATURE_CHIP, 'and the pack did not get the set chip instead');
    assert.equal(stampChannelSets(db).cleared, 0, 'the repair is not idempotent');
  } finally { done(); }
});

test('a group the owner sets is a set label for one channel, and a chip for a category', () => {
  const { db, done } = fresh();
  try {
    ensureStarterPacks(db);
    const mine = Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES('Mine','C:/media/films','movies','Stand Up','single')").run().lastInsertRowid);
    db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,'movie','C:/media/films/a.mkv','A',5400,1)").run(mine);
    inferChannels(db);
    const chip = (name) => db.prepare('SELECT grp FROM channels WHERE auto_name=?').get(name)?.grp;
    assert.equal(chip('Stand Up'), CUSTOM_CHIP, 'a group of one channel is a chip of its own instead of a set label');
    assert.equal(stampChannelSets(db).cleared, 0, 'the boot pass took a chip away from a group the owner set');
    assert.equal(chip('Stand Up'), CUSTOM_CHIP);
    // the same library as a category - its genre channels exist beside it - keeps a chip that names it
    db.prepare("UPDATE libraries SET group_mode='both' WHERE id=?").run(mine);
    inferChannels(db);
    assert.equal(chip('Stand Up'), 'Stand Up', 'a both-mode group lost the chip that names its category');
  } finally { done(); }
});


test('a second sync writes nothing, so a rescan is free', () => {
  const { db, done } = fresh();
  try {
    for (const p of PACKS) {
      const lib = asLib(p, addPack(db, p));
      syncStarterLibrary(db, lib, {});
      const before = db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n;
      const again = {};
      syncStarterLibrary(db, lib, again);
      assert.equal(again.changed, 0, `${p.id}: re-reading the same manifest counted ${again.changed} changes`);
      assert.equal(again.removed, undefined, `${p.id}: a rescan removed rows`);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, before, `${p.id}: a rescan changed the row count`);
    }
  } finally { done(); }
});

test('a synced pack writes its picture as a URL, on the row and on the show', () => {
  const { db, done } = fresh();
  try {
    const film = PACKS.find((x) => x.type === 'movies');
    const flib = asLib(film, addPack(db, film));
    syncStarterLibrary(db, flib, {});
    const rows = db.prepare('SELECT path, poster FROM items WHERE library_id=?').all(flib.id);
    assert.equal(rows.length, film.items.length);
    for (const r of rows) {
      const id = film.items.find((it) => downloadUrl(it.ia, it.file) === r.path).ia;
      assert.equal(r.poster, `https://archive.org/services/img/${id}`, `${film.id}: a film row carries no picture`);
    }

    const tv = PACKS.find((x) => x.type === 'tv');
    const tlib = asLib(tv, addPack(db, tv));
    syncStarterLibrary(db, tlib, {});
    const show = db.prepare('SELECT poster FROM shows WHERE library_id=?').get(tlib.id);
    assert.equal(show.poster, `https://archive.org/services/img/${tv.items[0].ia}`, 'a series tile is drawn from its first programme');

    const again = {};
    syncStarterLibrary(db, flib, again);
    assert.equal(again.changed, 0, 'the URL a row already carries is not a change on the next scan');
  } finally { done(); }
});

test('a row the catalog dropped leaves the library, and the channel with it', () => {
  const { db, done } = fresh();
  try {
    const p = PACKS.find((x) => x.id === 'dragnet');
    const lib = asLib(p, addPack(db, p));
    syncStarterLibrary(db, lib, {});
    const gone = p.items[0];
    const fewer = PACKS.map((x) => (x.id === p.id ? { ...x, items: x.items.slice(1) } : x));

    const prog = {};
    syncStarterLibrary(db, lib, prog, fewer);
    assert.equal(prog.removed, 1, 'the dropped row was not counted');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE path=?').get(downloadUrl(gone.ia, gone.file)).n, 0, 'a row the catalog dropped is still in the database');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, p.items.length - 1);
    inferChannels(db);
    assert.equal(channels(db).find((c) => c.name === p.name).item_count, p.items.length - 1, 'the channel kept the dropped row');
  } finally { done(); }
});

test('a TV pack is one show in manifest order, with the runtimes the scheduler places by', () => {
  const { db, done } = fresh();
  try {
    const p = PACKS.find((x) => x.id === 'dragnet');
    const lib = asLib(p, addPack(db, p));
    syncStarterLibrary(db, lib, {});
    const rows = db.prepare('SELECT show_id, episode, runtime, probed, path, title FROM items WHERE library_id=? ORDER BY episode').all(lib.id);
    assert.equal(rows.length, p.items.length);
    assert.equal(new Set(rows.map((r) => r.show_id)).size, 1, "every episode belongs to the pack's one show");
    assert.deepEqual(rows.map((r) => r.episode), p.items.map((_, i) => i + 1), 'the manifest order is the running order');
    assert.equal(rows.every((r) => r.probed === 1), true, 'a manifest row needs no ffprobe, because its duration is already known');
    assert.deepEqual(rows.map((r) => r.runtime), p.items.map((it) => it.runtime), 'a row with no runtime is dropped by the channel planner');
    assert.equal(rows.every((r, i) => r.title === p.items[i].title), true);
    assert.equal(rows.every((r) => r.path.startsWith('https://archive.org/download/')), true, 'the path is the archive.org URL itself');
    const show = db.prepare('SELECT title, plot, genres FROM shows WHERE library_id=?').get(lib.id);
    assert.equal(show.title, p.show.title);
    assert.equal(show.plot, p.show.plot);
    assert.equal(show.genres, JSON.stringify(p.show.genres));
  } finally { done(); }
});

test('a library whose pack the catalog does not have is left alone, not emptied', () => {
  const { db, done } = fresh();
  try {
    const lib = { id: Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES('Gone','starter://no-such-pack','movies','Gone','single')").run().lastInsertRowid),
      name: 'Gone', path: 'starter://no-such-pack', type: 'movies' };
    db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,'movie','https://archive.org/download/x/y.mp4','Y',600,1)").run(lib.id);

    assert.throws(() => syncStarterLibrary(db, lib, {}), /no pack in the catalog has/, 'a path no pack answers to must not read as an empty manifest');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, 1, 'the guard deleted a row it could not verify');
  } finally { done(); }
});

test('a boot retires the library of a pack the catalog dropped, and its rows with it', () => {
  const { db, done } = fresh();
  try {
    const kept = asLib(PACKS.find((p) => p.id === 'dragnet'), addPack(db, PACKS.find((p) => p.id === 'dragnet')));
    syncStarterLibrary(db, kept, {});
    // the shape an install carries after a catalog edit: a library, its show, its rows and its channel
    const gone = Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES('Open Movies','starter://open-movies','starter','Open Movies','single')").run().lastInsertRowid);
    const show = Number(db.prepare("INSERT INTO shows(library_id,path,title) VALUES(?, 'starter://open-movies/show','Open Movies')").run(gone).lastInsertRowid);
    db.prepare("INSERT INTO items(library_id,show_id,kind,path,title,runtime,probed) VALUES(?,?,'episode','https://archive.org/download/x/y.mp4','Y',600,1)").run(gone, show);
    inferChannels(db);

    const r = ensureStarterPacks(db);
    assert.deepEqual(r.retired, ['Open Movies (starter://open-movies)'], 'the boot did not name what it retired');
    assert.equal(db.prepare('SELECT 1 FROM libraries WHERE id=?').get(gone), undefined, 'the library of a pack nobody can add is still here');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(gone).n, 0, 'its frozen rows stayed behind');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shows WHERE library_id=?').get(gone).n, 0);
    assert.ok(db.prepare('SELECT 1 FROM items WHERE library_id=?').get(kept.id), 'a pack the catalog still carries was retired with it');

    assert.deepEqual(ensureStarterPacks(db).retired, [], 'a second boot retires nothing');
  } finally { done(); }
});

// The seed is the first boot: an empty config dir must have something to air before a folder is added, and
// it must never touch a library the owner built. `ensureStarterPacks` is synchronous and offline, and the
// marker it writes on both paths is what keeps the second half true on the second boot.
const seedMarker = (db) => db.prepare('SELECT value FROM settings WHERE key=?').get(SEEDED);

test('a first boot seeds every pack it may seed as its own channel, and leaves the marker', () => {
  const { db, done } = fresh();
  try {
    const r = ensureStarterPacks(db);
    assert.equal(r.seeded, SEEDABLE.length, 'the seed did not add every pack it may seed');
    assert.equal(r.programmes, SEEDABLE.reduce((n, p) => n + p.items.length, 0), 'the seed counts the programmes it wrote');
    const libs = db.prepare("SELECT name,channel_group,group_mode,path FROM libraries WHERE type='starter' ORDER BY id").all();
    assert.deepEqual(libs.map((l) => l.path), SEEDABLE.map((p) => `starter://${p.id}`), 'a pack is one library whose path is its id');
    assert.equal(libs.every((l) => l.group_mode === 'single' && l.channel_group === l.name), true, 'without the group + single pair a pack becomes genre channels instead of one channel');
    assert.ok(seedMarker(db), 'no marker was written, so the next boot seeds again');

    inferChannels(db);
    const chans = channels(db);
    assert.equal(chans.length, SEEDABLE.length, `a first boot should be one channel per pack: ${chans.map((c) => c.name).join(', ')}`);
    for (const p of SEEDABLE) assert.equal(chans.find((c) => c.name === p.name)?.item_count, p.items.length, `${p.id}: its channel is missing rows`);

    const cat = starterCatalog(db);
    assert.equal(cat.length, PACKS.length, 'the catalog lists the packs it may not seed too');
    assert.equal(cat.filter((p) => p.added).every((p) => p.items === PACKS.find((x) => x.id === p.id).items.length), true, 'the catalog does not report the seeded packs as added');
    // A first boot must not depend on a request that can be refused, so a live pack is offered
    // here and added by the owner. An optional archive pack is offered for the same reason: the
    // owner may not want another shelf, and the catalog must not grow a first boot behind their back.
    for (const p of PACKS.filter((x) => x.optIn)) assert.equal(cat.find((x) => x.id === p.id)?.added, false, `${p.id} is opt-in and a first boot added it anyway`);
    assert.equal(cat.find((p) => p.id === 'nasa')?.live, true, 'the catalog does not mark the live pack as live');
    assert.throws(() => addStarterPack(db, 'dragnet'), (e) => e.statusCode === 409, 'adding a pack twice must be refused, not duplicated');
    assert.throws(() => addStarterPack(db, 'no-such-pack'), (e) => e.statusCode === 404);
  } finally { done(); }
});

test('a second boot seeds nothing and writes nothing', () => {
  const { db, done } = fresh();
  try {
    ensureStarterPacks(db);
    const items = db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
    const libs = db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n;
    const again = ensureStarterPacks(db);
    assert.equal(again.seeded, 0);
    assert.match(again.reason, /already seeded/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, items, 'a second boot wrote items');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, libs, 'a second boot wrote libraries');
  } finally { done(); }
});

test('an install that already has a library gains no packs, now or later', () => {
  const { db, done } = fresh();
  try {
    db.prepare("INSERT INTO libraries(name,path,type) VALUES('Mine','C:/media/films','movies')").run();
    const r = ensureStarterPacks(db);
    assert.equal(r.seeded, 0);
    assert.match(r.reason, /already has a library/);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM libraries WHERE type='starter'").get().n, 0, 'an upgrade gained starter channels nobody asked for');
    assert.ok(seedMarker(db), 'the marker was not written, so removing that library would seed packs on the next boot');
    db.prepare('DELETE FROM libraries').run();
    assert.equal(ensureStarterPacks(db).seeded, 0, 'the packs arrived after the owner removed their only library');
  } finally { done(); }
});

test('a pack the owner removed does not come back on the next boot', () => {
  const { db, done } = fresh();
  try {
    ensureStarterPacks(db);
    inferChannels(db);
    for (const p of SEEDABLE) removeStarterPack(db, p.id);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 0, 'a removed pack left its library row');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0, 'a removed pack left its items behind');
    assert.throws(() => removeStarterPack(db, 'dragnet'), (e) => e.statusCode === 404);
    assert.equal(starterCatalog(db).every((p) => !p.added), true, 'the catalog still reports a removed pack as added');

    const again = ensureStarterPacks(db);
    assert.equal(again.seeded, 0, 'a deleted pack came back on the next boot');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 0, 'the seed wrote a library after the packs were removed');
  } finally { done(); }
});

test('an optional archive pack is offered but not seeded, and becomes one chip-less channel when added', () => {
  const { db, done } = fresh();
  try {
    const optional = ITEM_PACKS.find((p) => p.optIn);
    assert.ok(optional, 'the catalog has an optional archive pack');
    const r = ensureStarterPacks(db);
    assert.equal(r.packs.includes(optional.id), false, 'a first boot seeded an optional pack');
    assert.equal(db.prepare('SELECT 1 FROM libraries WHERE path=?').get(`starter://${optional.id}`), undefined, 'an optional pack wrote a library on first boot');
    const cat = starterCatalog(db).find((p) => p.id === optional.id);
    assert.equal(cat.added, false, 'the catalog reports an optional pack as added');
    assert.equal(cat.optIn, true, 'the catalog does not expose the opt-in flag');

    const lib = asLib(optional, addPack(db, optional));
    syncStarterLibrary(db, lib, {});
    inferChannels(db);
    const ch = channels(db).find((c) => c.name === optional.name);
    assert.ok(ch, 'an optional pack did not become a channel when added');
    assert.equal(ch.item_count, optional.items.length, 'an optional pack channel is missing rows');
    assert.equal(db.prepare('SELECT grp FROM channels WHERE auto_name=?').get(optional.name).grp, SIGNATURE_CHIP, 'an optional pack is not under the chip for the set');
  } finally { done(); }
});

// One pack is a stream rather than a manifest. `src/starter.js` writes the `live_streams` row an `iptv`
// library writes for a pasted link, and `syncLiveChannels` makes the channel; everything after that -
// the guide entry, the health check, the player - is what a pasted YouTube link already uses. So what is
// provable here is the row and the channel: whether the feed answers is a viewer's question, and on a
// host without `yt-dlp` the channel is listed and plays nothing, which is the same degradation.
const livePack = () => PACKS.find((p) => p.type === 'live');

test('a live pack is one stream, one live channel, and nothing to fold', () => {
  const { db, done } = fresh();
  try {
    const p = livePack();
    assert.ok(p, 'the catalog has no live pack');
    assert.match(p.url, /^https:\/\//, `${p.id}: a live pack needs the URL to air`);
    const lib = asLib(p, addPack(db, p));
    syncStarterLibrary(db, lib, {});

    // node:sqlite hands back null-prototype rows, so they are spread before a deepEqual against an object.
    assert.deepEqual(db.prepare('SELECT name,url,grp,src_kind,medium FROM live_streams WHERE library_id=?').all(lib.id).map((r) => ({ ...r })),
      [{ name: p.name, url: p.url, grp: p.name, src_kind: 'youtube', medium: p.medium ?? null }], 'the pack did not become one YouTube live stream');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, 0, 'a live pack wrote items');

    syncLiveChannels(db);
    assert.deepEqual(db.prepare("SELECT auto_name,kind,item_count,enabled FROM channels WHERE kind='live'").all().map((r) => ({ ...r })),
      [{ auto_name: p.name, kind: 'live', item_count: 1, enabled: 1 }], 'the pack is not one live channel with one programme');
    // `/api/epg` gives a live channel a rolling two-hour entry only for `item_count > 0` (`src/guide.js:76-82`),
    // so this row is what puts the pack in the guide; the entry itself belongs to that function's own test.
    assert.ok(db.prepare("SELECT 1 FROM channels WHERE kind='live' AND enabled=1 AND item_count>0").get(), 'the guide will not list the pack');

    const again = {};
    syncStarterLibrary(db, lib, again);
    assert.equal(again.changed, 0, 'a rescan of an unchanged live pack wrote a row');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM live_streams WHERE library_id=?').get(lib.id).n, 1, 'a rescan duplicated the stream');
  } finally { done(); }
});

test('a live pack whose URL the catalog moves replaces its stream, and one with no URL is refused', () => {
  const { db, done } = fresh();
  try {
    const p = livePack();
    const lib = asLib(p, addPack(db, p));
    syncStarterLibrary(db, lib, {});

    const moved = PACKS.map((x) => (x.id === p.id ? { ...x, url: 'https://example.test/live.m3u8' } : x));
    const prog = {};
    syncStarterLibrary(db, lib, prog, moved);
    assert.deepEqual(db.prepare('SELECT url,src_kind FROM live_streams WHERE library_id=?').all(lib.id).map((r) => ({ ...r })),
      [{ url: 'https://example.test/live.m3u8', src_kind: 'hls' }], 'the catalog moved the URL and the pack still airs the old stream');
    assert.ok(prog.changed >= 1, 'the rescan did not report the move');

    const broken = PACKS.map((x) => (x.id === p.id ? { ...x, url: '' } : x));
    assert.throws(() => syncStarterLibrary(db, lib, {}, broken), /no stream URL to air/, 'a live pack with no URL became a library that airs nothing');
  } finally { done(); }
});

// The other half of a live pack is what it costs a first boot. A relay needs yt-dlp and a network call,
// so a pack is offered rather than seeded, and the URL it holds is one of two things: a channel's own
// feed (`/@handle/live`, which follows the channel through every upload), or **one themed 24/7 station of
// a channel's own** (`watch?v=<id>`). The second form exists because a channel like RHINO runs several
// stations at once and `/live` resolves to only one of them, so a station has no channel-shaped address.
// It costs what the first form does not: a station whose loop is restarted mints a new id, and this row
// then has to move with it - `node tools/starter.mjs --live` is what catches that. Neither form may be a
// playlist, a bare channel page or a `youtu.be` short, and a finished upload is still exactly what this
// is not.
const CHANNEL_FEED = /^https:\/\/www\.youtube\.com\/(?:@[A-Za-z0-9._-]+\/live|watch\?v=[A-Za-z0-9_-]{11})$/;
const livePacks = () => PACKS.filter((p) => p.type === 'live');

test('every live pack is offered rather than seeded, and airs a channel or one of its stations', () => {
  const live = livePacks();
  assert.ok(live.length >= 2, 'the catalog should carry more than one live pack');
  for (const p of live) {
    assert.equal(p.optIn, true, `${p.id}: a first boot must not wait on a request, so a live pack is offered only`);
    assert.deepEqual(p.items, [], `${p.id}: a live pack has nothing to fold`);
    assert.equal(p.url, p.source, `${p.id}: the source is the URL it airs`);
    assert.match(p.url, CHANNEL_FEED, `${p.id}: ${p.url} is not a channel's feed or one of its stations`);
  }
});

// Widening that form is only safe while it still refuses what it was written against: a playlist is
// somebody's list rather than a feed, a channel page has no stream behind it, a short link hides which of
// the two it is, and a video inside a playlist is the playlist again by another name.
test('a live pack airs a feed or a station, and nothing else', () => {
  for (const url of [
    'https://www.youtube.com/@nasa/live',
    'https://www.youtube.com/@The_FirstTake/live',
    'https://www.youtube.com/watch?v=lTBjUv3-fsM',
  ]) assert.match(url, CHANNEL_FEED, `${url} should be acceptable`);
  for (const url of [
    'https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
    'https://www.youtube.com/@nasa',
    'https://www.youtube.com/watch?v=lTBjUv3-fsM&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
    'https://youtu.be/lTBjUv3-fsM',
    'https://www.youtube.com/watch?v=too-short',
  ]) assert.doesNotMatch(url, CHANNEL_FEED, `${url} should be refused`);
});


// Two packs are two libraries, so two live streams and two channels: nothing in the catalog shares a
// stream between channels, and a key collision here would show one channel's picture under another's name.
test('two live packs are two channels of their own, not one shared stream', () => {
  const { db, done } = fresh();
  try {
    const [a, b] = livePacks();
    const la = asLib(a, addPack(db, a));
    const lb = asLib(b, addPack(db, b));
    syncStarterLibrary(db, la, {});
    syncStarterLibrary(db, lb, {});
    assert.deepEqual(db.prepare('SELECT name,url FROM live_streams').all().map((r) => `${r.name} ${r.url}`).sort(),
      [a, b].map((p) => `${p.name} ${p.url}`).sort(), 'two packs wrote one stream between them');

    syncLiveChannels(db);
    const chans = db.prepare("SELECT key,auto_name,item_count,enabled FROM channels WHERE kind='live'").all().map((r) => ({ ...r }));
    assert.equal(chans.length, 2, `two live packs became ${chans.length} live channel(s)`);
    assert.deepEqual(chans.map((c) => c.auto_name).sort(), [a.name, b.name].sort(), 'a live pack airs under its own name');
    assert.equal(new Set(chans.map((c) => c.key)).size, 2, 'the two live packs share a channel key, so one would shadow the other');
    assert.equal(chans.every((c) => c.item_count === 1 && c.enabled === 1), true, 'a live channel needs its one programme, and to be on for the guide');
  } finally { done(); }
});


// The Libraries tab renames a pack's channel where the pack is listed, so the catalog has to say which
// channel a pack became - nothing else on that page carries a channel id. The rename is the channel's
// `name_override` (`PATCH /api/channels/:id`), never the pack's group: the group is what the channel's
// key is built from, so leaving it alone is what keeps the number, the logo and what has aired.
test('the catalog names the channel behind an added pack, and a rename reaches it', () => {
  const { db, done } = fresh();
  try {
    const packed = ITEM_PACKS[0];
    syncStarterLibrary(db, asLib(packed, addPack(db, packed)), {});
    inferChannels(db);
    const live = livePacks()[0];
    syncStarterLibrary(db, asLib(live, addPack(db, live)), {});
    syncLiveChannels(db);

    const ch = db.prepare('SELECT id, key, number FROM channels WHERE auto_name=?').get(packed.name);
    const row = starterCatalog(db).find((p) => p.id === packed.id);
    assert.equal(row.channelId, ch.id, 'the catalog does not name the channel a pack became');
    assert.equal(row.channelName, packed.name, 'the catalog renames a pack nobody renamed');

    // a rename is the channel's, and a re-plan keeps it: inference writes `auto_name` only
    db.prepare('UPDATE channels SET name_override=? WHERE id=?').run('Renamed By Hand', ch.id);
    assert.equal(starterCatalog(db).find((p) => p.id === packed.id).channelName, 'Renamed By Hand', 'the tab would not show the owner\'s name');
    inferChannels(db);
    assert.equal(starterCatalog(db).find((p) => p.id === packed.id).channelName, 'Renamed By Hand', 'a re-plan took the owner\'s name away');
    assert.equal(db.prepare('SELECT key FROM channels WHERE id=?').get(ch.id).key, ch.key, 'the rename re-keyed the channel, which would cost it its number');
    assert.equal(db.prepare('SELECT number FROM channels WHERE id=?').get(ch.id).number, ch.number, 'the rename moved the channel to another number');

    // a live pack answers its own channel too, which `syncLiveChannels` writes `channel_id` for
    const liveRow = starterCatalog(db).find((p) => p.id === live.id);
    assert.equal(liveRow.channelId, db.prepare('SELECT channel_id FROM live_streams WHERE url=?').get(live.url).channel_id, 'a live pack does not name its channel');
    assert.equal(liveRow.channelName, live.name, 'a live pack does not answer the name it airs under');

    // and a pack nobody added answers null, so the tab draws no box for it
    const absent = starterCatalog(db).find((p) => !p.added);
    assert.equal(absent.channelId, null);
    assert.equal(absent.channelName, null);
  } finally { done(); }
});

// One channel, one row. A pack and a music-video curator each have their own table with their own Add,
// on/off and Remove, and the Channels tab draws both, so the generic library table has to filter those
// two types out - otherwise each channel arrives twice, with two checkboxes to switch it on. The page is
// a classic script no test can import, so this reads the lines that own the rule (precedent:
// `test/guide-chips.test.js`).
test('the library table cannot list a pack or a curator a second time', () => {
  const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(web, /const isOfferLib = \(l\) => l\.type === 'starter' \|\| l\.type === 'youtube_music'/,
    'no predicate says which two types the offer tables own');
  const tab = web.slice(web.indexOf('async function tabLibraries'), web.indexOf('function addLibraryForm'));
  assert.match(tab.split('\n').filter((l) => l.includes('/api/libraries')).join('\n'), /!isOfferLib\(l\)/,
    'the library table lists a pack or a curator again, so one channel has two rows and two switches');
});

