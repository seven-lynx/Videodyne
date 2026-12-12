import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { ANTENNA_CHIP, CUSTOM_CHIP, SIGNATURE_CHIP, createCustomChannel, inferChannels, setCustomChannelSources, stampChannelSets, syncLiveChannels } from '../src/channels.js';

// The guide's filter chips are declared in the clients and one of them is built per distinct
// `channels.grp` (`public/app.js:58`, `android/.../AppVm.kt:75-76`), so the *server* decides what the chip
// row looks like. The rule this file pins: a chip names a category, never a single channel. A group that
// holds one channel - a starter pack, a custom channel, a replay channel - carries one of the set labels
// instead, so a viewer can filter to "what came with it", "what I made" or "the place I installed" without
// a tab per channel.
const LABELS = [SIGNATURE_CHIP, CUSTOM_CHIP, ANTENNA_CHIP];

function setup() {
  const db = openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sets-')));
  setSettings(db, { minChannelMinutes: 1 });
  const lib = (name, type, extra = {}) => {
    const row = { channel_group: null, group_mode: 'inferred', ...extra };
    return Number(db.prepare('INSERT INTO libraries(name,path,type,channel_group,group_mode,live_pick) VALUES(?,?,?,?,?,?)')
      .run(name, `/media/${name}`, type, row.channel_group, row.group_mode, row.live_pick || null).lastInsertRowid);
  };
  const item = (libraryId, kind, title, runtime = 1800) => Number(db.prepare('INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,?,?,?,?,1)')
    .run(libraryId, kind, `/media/${libraryId}/${title}.mkv`, title, runtime).lastInsertRowid);
  const chip = (where, ...args) => db.prepare(`SELECT grp FROM channels WHERE ${where}`).get(...args)?.grp;
  const labels = () => db.prepare('SELECT DISTINCT grp FROM channels WHERE grp IS NOT NULL').all().map((r) => r.grp).sort();
  return { db, lib, item, chip, labels };
}

test('a guide with nothing of either set carries neither chip', () => {
  const { db, lib, item, labels } = setup();
  const films = lib('Films', 'movies');
  item(films, 'movie', 'A Film');
  inferChannels(db);
  assert.deepEqual(labels().filter((l) => LABELS.includes(l)), [], 'a set chip appeared with nothing in it');
});

test('two custom channels share one chip, and neither is a chip of its own', () => {
  const { db, lib, item, chip } = setup();
  const a = lib('Films A', 'movies'); item(a, 'movie', 'A Film');
  const b = lib('Films B', 'movies'); item(b, 'movie', 'B Film');
  const one = createCustomChannel(db, { name: 'Late Night', kind: 'movies', libraryIds: [a] }).channel;
  const two = createCustomChannel(db, { name: 'Grindhouse', kind: 'movies', libraryIds: [b] }).channel;
  assert.equal(chip('id=?', one.id), CUSTOM_CHIP);
  assert.equal(chip('id=?', two.id), CUSTOM_CHIP, 'the second custom channel got a chip of its own');
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM channels WHERE grp IN (?,?)').get('Late Night', 'Grindhouse').n, 0, 'a custom channel is still a chip named after itself');
});

test('a custom channel that loses every folder keeps no chip at all', () => {
  const { db, lib, item, chip } = setup();
  const a = lib('Films', 'movies'); item(a, 'movie', 'A Film');
  const ch = createCustomChannel(db, { name: 'Solo', kind: 'movies', libraryIds: [a] }).channel;
  setCustomChannelSources(db, ch.id, { libraryIds: [] });
  assert.equal(chip('id=?', ch.id), null, 'an emptied channel stayed under the Custom chip');
});

test('a pack channel is Signature, a picked live stream is Custom, and nothing else is either', () => {
  const { db, lib, chip } = setup();
  // a starter pack's own channel, as `ensureStarterPacks` leaves it
  const pack = lib('Dragnet', 'starter', { channel_group: 'Dragnet', group_mode: 'single' });
  db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,'episode','https://archive.org/download/d/e.mp4','The Human Bomb',1800,1)").run(pack);
  // a live pack: a starter library holding one stream
  const livePack = lib('NASA TV', 'starter', { channel_group: 'NASA TV', group_mode: 'single' });
  db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'NASA TV','https://example.test/nasa.m3u8','','hls')").run(livePack);
  // a playlist the owner picked one entry out of, and an ordinary IPTV playlist
  const picked = lib('City', 'iptv', { live_pick: JSON.stringify(['https://example.test/fox.m3u8']) });
  db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'Fox','https://example.test/fox.m3u8','','hls')").run(picked);
  const plain = lib('Stations', 'iptv');
  db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'Some Station','https://example.test/s.m3u8','','hls')").run(plain);
  inferChannels(db);
  syncLiveChannels(db);
  assert.equal(chip('auto_name=?', 'Dragnet'), SIGNATURE_CHIP, 'a pack channel is not under Signature');
  assert.equal(chip('auto_name=?', 'NASA TV'), SIGNATURE_CHIP, "a pack's stream is not under Signature");
  assert.equal(chip('auto_name=?', 'Fox'), CUSTOM_CHIP, 'a stream picked from a playlist is not under Custom');
  assert.equal(chip('auto_name=?', 'Some Station'), null, 'an ordinary IPTV channel joined a set chip');
});

// A pack that declares what its feed carries is not a Signature channel. `Signature` is the television a
// fork ships, so a music or radio station is listed under its medium instead, and the row's `medium` is what
// every chip on that shelf reads. A stream that declares none - every pasted link, and the television packs -
// keeps the chip it had, and an install whose music channel already holds it loses it on the next sync.
test('a music pack carries its medium and no Signature chip, and a television pack keeps its chip', () => {
  const { db, lib, chip } = setup();
  const tv = lib('NASA TV', 'starter', { channel_group: 'NASA TV', group_mode: 'single' });
  db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'NASA TV','https://example.test/nasa.m3u8','','hls')").run(tv);
  const music = lib('Rhino 70s', 'starter', { channel_group: 'Rhino 70s', group_mode: 'single' });
  db.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind,medium) VALUES(?,'Rhino 70s','https://example.test/rhino.m3u8','','hls','music')").run(music);
  syncLiveChannels(db);
  assert.equal(chip('auto_name=?', 'Rhino 70s'), null, 'a music pack kept the Signature chip');
  assert.equal(db.prepare('SELECT medium FROM channels WHERE auto_name=?').get('Rhino 70s').medium, 'music', 'the channel did not take the medium its feed declares');
  assert.equal(chip('auto_name=?', 'NASA TV'), SIGNATURE_CHIP, 'a television feed lost its Signature chip');
  assert.equal(db.prepare('SELECT medium FROM channels WHERE auto_name=?').get('NASA TV').medium, null, 'a feed that declares nothing answered a medium');
  // the upgrade: the channel exists and already holds the chip, which is what an install from before the
  // column has, so the next sync has to take it back rather than leave it for ever
  db.prepare('UPDATE channels SET grp=? WHERE auto_name=?').run(SIGNATURE_CHIP, 'Rhino 70s');
  syncLiveChannels(db);
  assert.equal(chip('auto_name=?', 'Rhino 70s'), null, 'a music channel that already held Signature kept it');
});

// re-stamped under the new name, so an upgraded install needs no migration - but a channel no stamp reaches
// (its programmes gone, its stream gone, the shape a removed library leaves before the next full re-plan)
// would keep the old label for ever, and the guide would show an `Included` chip holding that one channel
// beside the `Signature` chip. The boot pass takes the retired label back itself, which is what this pins.
test('a retired chip label is taken back, once, from a channel no stamp reaches', () => {
  const { db, lib, chip } = setup();
  const pack = lib('Dragnet', 'starter', { channel_group: 'Dragnet', group_mode: 'single' });
  db.prepare("INSERT INTO items(library_id,kind,path,title,runtime,probed) VALUES(?,'episode','https://archive.org/download/d/e.mp4','The Human Bomb',1800,1)").run(pack);
  inferChannels(db);
  const ch = db.prepare('SELECT id FROM channels WHERE auto_name=?').get('Dragnet');
  assert.equal(chip('id=?', ch.id), SIGNATURE_CHIP, 'a pack channel is not under the Signature chip');

  // the programmes are gone, so neither stamp matches this row: it is what the old label survives on
  db.prepare('DELETE FROM items').run();
  db.prepare('UPDATE channels SET grp=? WHERE id=?').run('Included', ch.id);
  const first = stampChannelSets(db);
  assert.equal(first.retired, 1, 'the boot pass did not take the retired label back');
  assert.equal(chip('id=?', ch.id), null, 'a channel still carries the chip label the code retired');
  assert.equal(stampChannelSets(db).retired, 0, 'taking the label back is not idempotent');
});

