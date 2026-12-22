import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { SCHEMA } from '../src/db.js';
import { initAuth } from '../src/auth.js';
import { initDevices } from '../src/devices.js';

// The three routes behind the Setup > Access panel: list, rename, remove. What matters here is that the
// answer never carries a token, that an id the table does not hold is a 404, that removing a row closes
// that device's API and stream and no other row, and that a paired device cannot do any of it - a
// television that could remove the phone beside it is a worse door than the one it replaced.
// `:memory:`, no port, no ffmpeg.

const PASSWORD = crypto.randomBytes(12).toString('base64url');
const KEY = 'k'.repeat(24);
const SALT = 'salt-that-goes-with-the-password';
const SECRET = 'secret-that-signs-the-cookie';
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('base64url');
const owner = { 'x-videodyne-key': KEY };

const setup = async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare("INSERT INTO settings(key,value) VALUES('auth',?)")
    .run(JSON.stringify({ salt: SALT, hash: hashPw(PASSWORD, SALT), apiKey: KEY, secret: SECRET }));
  const app = Fastify({ logger: false });
  const auth = initAuth(app, db);
  initDevices(app, db, auth.devices);
  // One protected API route and one stream route: the two things a removed device must lose.
  app.get('/api/channels', async () => ({ ok: true }));
  app.get('/live/:id/:seg', async (req) => ({ channel: Number(req.params.id) }));
  await app.ready();

  const call = (token, method, url, body) => app.inject({
    method, url, headers: { 'x-videodyne-key': token }, ...(body ? { payload: body } : {}),
  });
  return {
    app, db,
    pair: async (name) => {
      const { pin } = (await app.inject({ method: 'POST', url: '/api/pair/start', headers: owner })).json();
      const r = await app.inject({ method: 'POST', url: '/api/pair', payload: name ? { pin, name } : { pin } });
      return r.json().key;
    },
    list: (token = KEY) => call(token, 'GET', '/api/devices'),
    rename: (token, id, name) => call(token, 'PATCH', `/api/devices/${id}`, { name }),
    remove: (token, id) => call(token, 'DELETE', `/api/devices/${id}`),
    api: (token) => call(token, 'GET', '/api/channels'),
    stream: (token) => call(token, 'GET', '/live/12/seg1.ts'),
  };
};

test('the list names every paired device, newest seen first, and never a token', async () => {
  const s = await setup();
  const phone = await s.pair('Phone');
  const tv = await s.pair('Kitchen TV');
  const answer = await s.list();
  assert.equal(answer.statusCode, 200);
  const { devices } = answer.json();
  assert.equal(devices.length, 2);
  assert.deepEqual(devices.map((d) => d.name).sort(), ['Kitchen TV', 'Phone']);
  for (const d of devices) {
    assert.equal(Object.hasOwn(d, 'token'), false, 'the panel is holding the string that opens the door');
    for (const field of ['id', 'name', 'ua', 'created', 'first_ip', 'last_ip', 'last_seen', 'last_channel']) {
      assert.equal(Object.hasOwn(d, field), true, `${field} is not on the row the panel draws`);
    }
  }
  // newest first: the second pairing is the top row, which is the one the owner is looking for
  assert.equal((await s.list()).json().devices[0].name, 'Kitchen TV');
  assert.notEqual(phone, tv);
});

test('a rename is kept, an empty name clears it, and an id the table does not hold is a 404', async () => {
  const s = await setup();
  await s.pair('Phone');
  const [row] = (await s.list()).json().devices;
  const named = await s.rename(KEY, row.id, '  Kitchen   television  ');
  assert.equal(named.statusCode, 200);
  assert.equal(named.json().device.name, 'Kitchen television', 'the name is not the one line the registry keeps');
  assert.equal((await s.list()).json().devices[0].name, 'Kitchen television', 'the rename did not survive the request');

  const cleared = await s.rename(KEY, row.id, '');
  assert.equal(cleared.json().device.name, null, 'an empty name did not go back to the user-agent');

  assert.equal((await s.rename(KEY, 'nosuchid', 'x')).statusCode, 404);
  assert.equal((await s.remove(KEY, 'nosuchid')).statusCode, 404);
});

test('removing a row closes that device and no other', async () => {
  const s = await setup();
  const phone = await s.pair('Phone');
  const tv = await s.pair('Kitchen TV');
  assert.equal((await s.api(phone)).statusCode, 200);
  assert.equal((await s.stream(phone)).statusCode, 200);

  const rows = (await s.list()).json().devices;
  const gone = rows.find((d) => d.name === 'Phone');
  assert.equal((await s.remove(KEY, gone.id)).statusCode, 200);

  assert.equal((await s.api(phone)).statusCode, 401, 'the removed device still opens the API');
  assert.equal((await s.stream(phone)).statusCode, 401, 'the removed device still opens the stream');
  assert.equal((await s.api(tv)).statusCode, 200, 'removing one device closed another');
  assert.equal((await s.list()).json().devices.length, 1);
});

test('a paired device cannot list, rename or remove, however valid its own key is', async () => {
  const s = await setup();
  const phone = await s.pair('Phone');
  const tv = await s.pair('Kitchen TV');
  const rows = (await s.list()).json().devices;
  const tvRow = rows.find((d) => d.name === 'Kitchen TV');

  assert.equal((await s.list(phone)).statusCode, 403, 'a device read the list of devices');
  assert.equal((await s.rename(phone, tvRow.id, 'Mine now')).statusCode, 403);
  assert.equal((await s.remove(phone, tvRow.id)).statusCode, 403, 'a device un-paired the one beside it');
  assert.equal((await s.api(tv)).statusCode, 200, 'the refused press closed a device anyway');
  assert.equal((await s.list()).json().devices.length, 2);
});
