import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA, migrate } from '../src/db.js';

// `openDb()` runs `SCHEMA` and then `migrate()`, so every other database test sees the union of the
// two and cannot tell which one supplied a column. This one reads `SCHEMA` alone: a fresh install
// must be correct by construction, with `migrate()` left as the upgrade path for databases written
// before a column existed. Three columns used to live in `migrate()` alone, which is why `SCHEMA`
// stopped describing the database it builds.
//
// It is a file of its own rather than a case in `test/db.test.js` on purpose: that file does not
// exist upstream, so a patch that appends to it is not cherry-pickable, and L5 refuses a fix that
// only applies on top of fork commits.

/** Column names of a table; the pragma's argument is bound, not concatenated (SQLite >= 3.16). */
const columns = (db, table) => db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((c) => c.name);

test('SCHEMA builds the columns that used to live only in migrate()', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    assert.ok(columns(db, 'libraries').includes('channel_group'));
    assert.ok(columns(db, 'libraries').includes('group_mode'));
    assert.ok(columns(db, 'libraries').includes('enabled'));
    assert.ok(columns(db, 'libraries').includes('live_pick'));
    assert.ok(columns(db, 'libraries').includes('antenna'));
    assert.ok(columns(db, 'libraries').includes('genres'));
    assert.ok(columns(db, 'channels').includes('grp'));
    assert.ok(columns(db, 'channels').includes('number_locked'));
    assert.ok(columns(db, 'channels').includes('medium'));
    // At the end of each block, so a fresh table's order is what migrate() leaves on an old one.
    assert.deepEqual(columns(db, 'libraries').slice(-6), ['channel_group', 'group_mode', 'enabled', 'live_pick', 'antenna', 'genres']);
    assert.deepEqual(columns(db, 'channels').slice(-6), ['network', 'number_locked', 'ads', 'popups', 'medium', 'source_id']);
    assert.deepEqual(columns(db, 'live_streams').slice(-1), ['medium'], 'a live stream keeps the medium its pack declares, at the end of the block like the ALTER leaves it');
    assert.deepEqual(columns(db, 'shows').slice(-1), ['audio_pref'], 'a show keeps the track the viewer chose, at the end of the block like the ALTER leaves it');
    assert.deepEqual(columns(db, 'items').slice(-4), ['streams', 'provider_ids', 'content_hash', 'missing_since'], 'the stream facts, provider ids, fingerprint and missing marker sit at the end, like the ALTER leaves them');
    db.exec('ALTER TABLE items DROP COLUMN missing_since; ALTER TABLE items DROP COLUMN content_hash');
    migrate(db);
    assert.ok(columns(db, 'items').includes('streams'), 'migrate() adds items.streams to an older database');
    assert.ok(columns(db, 'items').includes('provider_ids'), 'and items.provider_ids beside it');
    assert.ok(columns(db, 'items').includes('content_hash'), 'and the fingerprint for move recovery');
    assert.ok(columns(db, 'items').includes('missing_since'), 'and the missing marker');
    db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
    assert.equal(db.prepare('SELECT group_mode FROM libraries WHERE id=1').get().group_mode, 'inferred', 'the NOT NULL default is half the fix');
    assert.equal(db.prepare('SELECT enabled FROM libraries WHERE id=1').get().enabled, 1, 'a new source is on');
    assert.equal(db.prepare('SELECT live_pick FROM libraries WHERE id=1').get().live_pick, null, 'and mirrors every entry of a playlist until a channel picks one');
    assert.equal(db.prepare('SELECT antenna FROM libraries WHERE id=1').get().antenna, null, 'a folder is not a place iptv-org publishes');
    assert.equal(db.prepare('SELECT genres FROM libraries WHERE id=1').get().genres, null, 'and carries no genre until it is added as a music channel');
    db.prepare("INSERT INTO channels(id,key,kind,auto_name) VALUES(1,'tv:misc','tv','Catch-all')").run();
    assert.equal(db.prepare('SELECT ads FROM channels WHERE id=1').get().ads, 1, 'a channel takes advert breaks until its owner says otherwise');
    assert.equal(db.prepare('SELECT popups FROM channels WHERE id=1').get().popups, 1, 'and pop-up facts on its music videos until its owner says otherwise');
    assert.equal(db.prepare('SELECT medium FROM channels WHERE id=1').get().medium, null, 'and no medium: the kind is the medium until a pack declares one');
    assert.equal(db.prepare('SELECT source_id FROM channels WHERE id=1').get().source_id, null, 'and no source: a channel is the folders\' until a media server built it');
  } finally {
    db.close();
  }
});

test('a custom channel owns its sources in tables the planner reads', () => {
  // `inferChannels` deletes `channel_items` and rebuilds it on every plan, so what the owner picked has
  // to live somewhere a re-plan does not touch. The source row cascades from the channel record and from
  // the library, so a removed folder takes its picks with it rather than leaving a path no library holds.
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    assert.equal(columns(db, 'custom_channels').join(','), 'key,name,kind');
    assert.equal(columns(db, 'custom_channel_sources').join(','), 'channel_key,library_id,path,kind');
    db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'Films','/media/films','movies')").run();
    db.prepare("INSERT INTO custom_channels(key,name) VALUES('group:bond','Bond')").run();
    assert.equal(db.prepare('SELECT kind FROM custom_channels WHERE key=?').get('group:bond').kind, 'tv', 'a channel is TV until the form says which medium it is');
    db.prepare("INSERT INTO custom_channel_sources(channel_key,library_id,path,kind) VALUES('group:bond',1,'/media/films/bond','folder')").run();
    assert.equal(db.prepare('SELECT kind FROM custom_channel_sources WHERE channel_key=?').get('group:bond').kind, 'folder', 'a source is a folder until a single title is picked');
    db.prepare('PRAGMA foreign_keys=ON').run();
    db.prepare("DELETE FROM libraries WHERE id=1").run();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM custom_channel_sources').get().n, 0, 'removing the library leaves no pick behind');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM custom_channels').get().n, 1, 'and the channel record is not the library');
  } finally {
    db.close();
  }
});

test('items has no channel_id, and no index for one', () => {
  // Membership has always been `channel_items`: the column was written by nothing, and it carried an
  // index on the largest table. Dropping it is the schema change issue #34 asked for.
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    assert.equal(columns(db, 'items').includes('channel_id'), false);
    const idx = db.prepare("SELECT name FROM pragma_index_list('items')").all().map((i) => i.name);
    assert.equal(idx.includes('idx_items_channel'), false);
  } finally {
    db.close();
  }
});

test('a spot carries its own level, and the record of what was done to it outlives the spot', () => {
  // A gain is a column of `ads` (dB, applied by `runContent`), so it needs no second table to survive a
  // scan or a plan. The record does: a removal deletes the `ads` row, so the only account of the spot is
  // the `ad_actions` row that names it, which is why that table has no foreign key at all.
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    // At the end of the block, where the ALTER leaves it on an old database: a fresh install and an
    // upgraded one describe the same table.
    assert.deepEqual(columns(db, 'ads').slice(-2), ['cuts', 'gain']);
    assert.equal(columns(db, 'ad_actions').join(','), 'id,at,action,ad_id,title,source,channel_id,detail');
    db.prepare("INSERT INTO ads(title,source) VALUES('Spike','https://example.invalid/a')").run();
    assert.equal(db.prepare("SELECT gain FROM ads WHERE title='Spike'").get().gain, 0, 'a spot airs at its own level until its owner says otherwise');
    db.prepare("INSERT INTO ad_actions(at,action,ad_id,title) VALUES('2026-12-14T00:00:00Z','removed',999,'Spike')").run();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ad_actions').get().n, 1, 'a record may name a spot no row holds');
    db.exec('DELETE FROM ads');
    assert.equal(db.prepare('SELECT title FROM ad_actions').get().title, 'Spike', 'and nothing cascades it away');
  } finally {
    db.close();
  }
});

test('a pairing is a row, and that row is the credential that un-pairs it', () => {
  // `devices` is what makes a pairing a record: the client's token lives on the row, so `DELETE` is the
  // revocation and nothing cascades it - the same reason `ad_actions` carries no foreign key. `SCHEMA`
  // alone builds it, so a fresh install does not depend on `migrate()`.
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    assert.equal(columns(db, 'devices').join(','), 'id,token,name,ua,created,first_ip,last_ip,last_seen,last_channel');
    db.prepare("INSERT INTO devices(id,token,name,created,first_ip,last_ip,last_seen) VALUES('abc','t1','Phone',1,'10.0.0.2','10.0.0.2',1)").run();
    db.prepare("INSERT INTO devices(id,token,created) VALUES('abd','t2',2)").run();
    assert.throws(() => db.prepare("INSERT INTO devices(id,created) VALUES('abe',3)").run(), 'a row with no token is not a device');
    assert.throws(() => db.prepare("INSERT INTO devices(id,token,created) VALUES('abf','t1',3)").run(), 'two devices cannot share one credential');
    db.exec("DELETE FROM devices WHERE id='abc'");
    assert.deepEqual(db.prepare('SELECT name FROM devices').all().map((r) => r.name), [null], 'one removal leaves the other device alone');
  } finally {
    db.close();
  }
});

test('migrate() adds ads.gain to a database written before it', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    db.exec('ALTER TABLE ads DROP COLUMN gain');
    assert.equal(columns(db, 'ads').includes('gain'), false, 'the old shape is what the upgrade sees');
    migrate(db);
    assert.deepEqual(columns(db, 'ads').slice(-1), ['gain'], 'the ALTER leaves it at the end, where SCHEMA declares it');
    db.prepare("INSERT INTO ads(title,source) VALUES('Old','https://example.invalid/b')").run();
    assert.equal(db.prepare("SELECT gain FROM ads WHERE title='Old'").get().gain, 0, 'every spot that was already there airs at its own level');
  } finally {
    db.close();
  }
});

test('migrate() drops items.channel_id from a database that still has it', () => {
  // SCHEMA alone cannot be the fix: a user's existing `videodyne.db` was built by the old statement and
  // `CREATE TABLE IF NOT EXISTS` leaves it alone. The second half of the rule is the migrate() block, so
  // this test rebuilds the old shape by hand and asks the upgrade path to remove it.
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    db.exec('ALTER TABLE items ADD COLUMN channel_id INTEGER');
    db.exec('CREATE INDEX idx_items_channel ON items(channel_id)');
    assert.ok(columns(db, 'items').includes('channel_id'), 'the old shape is what the migration sees');
    migrate(db);
    assert.equal(columns(db, 'items').includes('channel_id'), false);
    assert.equal(db.prepare("SELECT name FROM pragma_index_list('items')").all().map((i) => i.name).includes('idx_items_channel'), false);
  } finally {
    db.close();
  }
});
