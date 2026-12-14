import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/db.js';
import { openDevices, cleanName, cleanUa, NAME_MAX, UA_MAX, TOUCH_MS } from '../src/devices.js';

// The registry is what makes a pairing a record: one row per client, and the token on that row is the only
// credential that client has, so removing the row is the revocation and no other device notices. These
// cases run against `:memory:` - `SCHEMA` is the whole fixture, and nothing here opens a port or reaches
// the network.

const fresh = () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  return db;
};

test('a paired device is a row, and the token it keeps is not a column a reader gets', () => {
  const db = fresh();
  try {
    const devices = openDevices(db);
    const phone = devices.mint({ name: 'Kitchen TV', ua: 'okhttp/4.12.0', ip: '10.0.0.4', now: 1_000 });
    assert.equal(phone.id.length, 8, 'an id is short enough to read off a screen');
    assert.equal(phone.token.length, 32, 'a token is the same shape as the shared key, so a client cannot tell them apart');
    const [row] = devices.list();
    assert.equal(row.id, phone.id);
    assert.equal(row.name, 'Kitchen TV');
    assert.equal(row.ua, 'okhttp/4.12.0');
    assert.equal(row.created, 1_000);
    assert.equal(row.first_ip, '10.0.0.4');
    assert.equal(row.last_ip, '10.0.0.4', 'the address it paired from is the address it was last seen at');
    assert.equal(row.last_seen, 1_000);
    assert.equal(Object.hasOwn(row, 'token'), false, 'the panel names the device and never holds the string that opens the door');
    assert.equal(devices.byToken(phone.token).id, phone.id, 'and the token is how the access hook finds it');
    assert.equal(devices.get(phone.id).id, phone.id);
    assert.equal(devices.byToken('not-a-token'), undefined);
    assert.equal(devices.byToken(''), undefined, 'no key at all is not a device');
  } finally {
    db.close();
  }
});

test('the device seen most recently comes first, and one never seen falls back to when it paired', () => {
  const db = fresh();
  try {
    const devices = openDevices(db);
    const older = devices.mint({ now: 5_000 });
    const newer = devices.mint({ now: 9_000 });
    assert.deepEqual(devices.list().map((d) => d.id), [newer.id, older.id]);
    devices.touch(older.id, { now: 9_000 + TOUCH_MS });
    assert.deepEqual(devices.list().map((d) => d.id), [older.id, newer.id], 'the one that just asked is at the top');
  } finally {
    db.close();
  }
});

test('a name is one line of forty characters, and an empty one clears it', () => {
  assert.equal(cleanName('  Alice\u0007 s\t Stick  '), 'Alice s Stick', 'control characters and runs of space are not a name');
  assert.equal(cleanName('x'.repeat(100)).length, NAME_MAX);
  assert.equal(cleanName('   '), null);
  assert.equal(cleanName(''), null);
  assert.equal(cleanName(null), null);
  assert.equal(cleanName(42), null, 'a number is not what anybody typed into a name box');
  const db = fresh();
  try {
    const devices = openDevices(db);
    const { id } = devices.mint({ now: 1_000 });
    assert.equal(devices.rename(id, 'Bedroom'), 'Bedroom');
    assert.equal(devices.get(id).name, 'Bedroom');
    assert.equal(devices.rename(id, '  '), null, 'the answer for a name nobody gave');
    assert.equal(devices.get(id).name, null, 'and the row goes back to its user-agent');
    assert.equal(devices.rename('nosuchid', 'Anything'), null, 'an id that is not here is not renamed');
  } finally {
    db.close();
  }
});

test('removing one device closes its token and leaves every other device working', () => {
  const db = fresh();
  try {
    const devices = openDevices(db);
    const gone = devices.mint({ now: 1_000 });
    const kept = devices.mint({ now: 2_000 });
    assert.equal(devices.remove(gone.id), true);
    assert.equal(devices.byToken(gone.token), undefined, 'the removed device is refused on its next request');
    assert.equal(devices.byToken(kept.token).id, kept.id, 'and the other one never noticed');
    assert.equal(devices.remove(gone.id), false, 'removing what is not there is not an error, it is nothing to do');
    assert.deepEqual(devices.list().map((d) => d.id), [kept.id]);
  } finally {
    db.close();
  }
});


test('a new access key clears every row, which is why it still un-pairs them all', () => {
  const db = fresh();
  try {
    const devices = openDevices(db);
    devices.mint({ now: 1_000 });
    devices.mint({ now: 2_000 });
    assert.equal(devices.clear(), 2);
    assert.deepEqual(devices.list(), []);
    assert.equal(devices.clear(), 0, 'a second rotation has nothing left to clear');
  } finally {
    db.close();
  }
});

test('a touch writes once a minute, and holds the channel for the write that follows', () => {
  const db = fresh();
  try {
    const devices = openDevices(db);
    const { id } = devices.mint({ ip: '10.0.0.4', now: 1_000_000 });
    assert.equal(devices.touch(id, { ip: '10.0.0.9', channel: 7, now: 1_001_000 }), false, 'a minute has not passed');
    assert.equal(devices.get(id).last_seen, 1_000_000, 'so the row is not written again');
    assert.equal(devices.get(id).last_ip, '10.0.0.4');
    assert.equal(devices.get(id).last_channel, null);
    assert.equal(devices.touch(id, { channel: 7, now: 1_000_000 + TOUCH_MS }), true);
    const row = devices.get(id);
    assert.equal(row.last_seen, 1_000_000 + TOUCH_MS);
    assert.equal(row.last_ip, '10.0.0.9', 'the address held in memory is the one the write carries');
    assert.equal(row.last_channel, 7, 'and so is the channel');
    assert.equal(devices.touch(id, { now: 1_000_000 + 2 * TOUCH_MS }), true);
    assert.equal(devices.get(id).last_channel, 7, 'a request that names no channel keeps the last one it named');
  } finally {
    db.close();
  }
});

test('the user-agent is kept as a hint, not as a record', () => {
  assert.equal(cleanUa('okhttp/4.12.0'), 'okhttp/4.12.0');
  assert.equal(cleanUa('a\u0000b'), 'a b');
  assert.equal(cleanUa('u'.repeat(500)).length, UA_MAX);
  assert.equal(cleanUa(''), null);
  assert.equal(cleanUa(undefined), null);
  const db = fresh();
  try {
    const devices = openDevices(db);
    const { id } = devices.mint({ ua: 'Roku/DVP-14.0', now: 1_000 });
    assert.equal(devices.get(id).ua, 'Roku/DVP-14.0');
  } finally {
    db.close();
  }
});
