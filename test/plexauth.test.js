import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { SCHEMA } from '../src/db.js';
import { requestPin, pollPin, resources, registerPlexAuth, PLEX_TV, PIN_TTL_MS } from '../src/plexauth.js';

// Plex signs in with its own strong-pin flow: the server asks plex.tv for a pin, the viewer enters
// the code at app.plex.tv/auth, the server polls, then stores one source with the account's three
// connections (local, remote, relay) in `sources.conns`. Nothing here reaches the network: every
// plex.tv and Plex-server answer comes from the injected fetch, the same way test/plex.test.js
// answers with one.

const CLIENT_ID = 'cid-test';
const GRANT = 'grant-from-plex-123';
const PLEX = 'http://192.168.1.20:32400';
const PIN = { id: 42, code: 'ABCD' };

const jsonRes = (o, code = 200) => ({ ok: code < 400, status: code, json: async () => o });

function fake({ authorized = false, down = false } = {}) {
  const state = { authorized };
  const seen = [];
  const f = async (u, opts = {}) => {
    const url = new URL(u);
    seen.push({ url: u, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body || '' });
    if (down) throw new TypeError('fetch failed');
    if (url.host === 'plex.tv') {
      if (url.pathname === '/api/v2/pins' && (opts.method || 'GET') === 'POST') return jsonRes({ id: PIN.id, code: PIN.code });
      if (url.pathname === `/api/v2/pins/${PIN.id}`) return jsonRes({ id: PIN.id, code: PIN.code, authToken: state.authorized ? GRANT : null });
      if (url.pathname === '/api/v2/resources') {
        return jsonRes([
          { name: 'Test Plex', clientIdentifier: 'abc', provides: 'server', connections: [
            { uri: 'https://plex.example.com:32400', local: false, relay: false },
            { uri: PLEX, local: true, relay: false },
            { uri: 'https://relay.plex.direct:32400', local: false, relay: true },
          ] },
          { name: 'My Phone', clientIdentifier: 'phone', provides: 'client,player', connections: [] },
        ]);
      }
      return jsonRes({}, 404);
    }
    // the Plex server itself, for discoverPlex
    if (opts.headers['X-Plex-Token'] !== GRANT) return jsonRes({}, 401);
    if (url.pathname === '/') return jsonRes({ MediaContainer: { friendlyName: 'Test Plex', machineIdentifier: 'abc', version: '1.40.0' } });
    if (url.pathname === '/library/sections') return jsonRes({ MediaContainer: { Directory: [
      { key: '1', type: 'movie', title: 'Films' }, { key: '2', type: 'show', title: 'Shows' }] } });
    return jsonRes({}, 404);
  };
  f.seen = seen;
  f.authorize = () => { state.authorized = true; };
  return f;
}

function setup(o = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const f = fake(o);
  const app = Fastify();
  registerPlexAuth(app, db, { doFetch: f, ...(o.now ? { now: o.now } : {}) });
  return { db, app, f };
}

test('a sign-in asks plex.tv for a strong pin and names the code and auth link', async () => {
  const f = fake();
  const pin = await requestPin(CLIENT_ID, { doFetch: f });
  assert.deepEqual(pin, { id: '42', code: 'ABCD', authUrl: `https://app.plex.tv/auth#?clientID=${CLIENT_ID}&code=ABCD` });
  const call = f.seen[0];
  assert.equal(call.method, 'POST');
  assert.equal(call.url, `${PLEX_TV}/api/v2/pins?strong=true`);
  assert.equal(call.headers['X-Plex-Product'], 'Videodyne');
  assert.equal(call.headers['X-Plex-Client-Identifier'], CLIENT_ID);
  assert.equal(call.body, 'strong=true');
});

test('the poll answers null until the viewer authorises the pin, and gives up after 30 minutes', async () => {
  const f = fake();
  assert.equal(await pollPin('42', CLIENT_ID, 'ABCD', { doFetch: f }), null);
  f.authorize();
  assert.equal(await pollPin('42', CLIENT_ID, 'ABCD', { doFetch: f }), GRANT);
  const before = f.seen.length;
  const old = await pollPin('42', CLIENT_ID, 'ABCD', { doFetch: f, now: () => 1000, startedAt: 1000 - PIN_TTL_MS - 1 });
  assert.equal(old, null);
  assert.equal(f.seen.length, before, 'a pin past 30 minutes is not asked again');
});

test('the account resources give each server its three connections and drop non-servers', async () => {
  const f = fake();
  const servers = await resources(GRANT, { doFetch: f, clientId: CLIENT_ID });
  assert.equal(servers.length, 1);
  assert.equal(servers[0].name, 'Test Plex');
  assert.equal(servers[0].machineIdentifier, 'abc');
  assert.deepEqual(servers[0].connections, [
    { uri: 'https://plex.example.com:32400', local: false, relay: false },
    { uri: PLEX, local: true, relay: false },
    { uri: 'https://relay.plex.direct:32400', local: false, relay: true },
  ]);
  const call = f.seen[0];
  assert.equal(call.headers['X-Plex-Token'], GRANT);
  assert.ok(call.url.includes('includeHttps=1') && call.url.includes('includeRelay=1'));
});

test('the three calls: a code, the authorisation, and one source whose conns holds three connections', async () => {
  const { db, app, f } = setup();
  const started = await app.inject({ method: 'POST', url: '/api/sources/plex/pin', payload: {} });
  assert.equal(started.statusCode, 200);
  const pin = started.json();
  assert.equal(pin.code, 'ABCD');
  assert.equal(pin.authUrl, `https://app.plex.tv/auth#?clientID=${f.seen[0].headers['X-Plex-Client-Identifier']}&code=ABCD`);

  const pending = await app.inject({ method: 'GET', url: `/api/sources/plex/pin/${pin.id}` });
  assert.deepEqual(pending.json(), { authorized: false });

  f.authorize();
  const ready = await app.inject({ method: 'GET', url: `/api/sources/plex/pin/${pin.id}` });
  assert.deepEqual(ready.json(), { authorized: true });
  assert.ok(!ready.body.includes(GRANT), 'the poll answer carries no token');

  const claimed = await app.inject({ method: 'POST', url: '/api/sources/plex/claim', payload: { id: pin.id } });
  assert.equal(claimed.statusCode, 200);
  const d = claimed.json();
  assert.ok(!claimed.body.includes(GRANT), 'the claim answer carries no token');
  assert.ok(!claimed.body.includes('conns'), 'the claim answer carries no conns list');
  assert.equal(d.kind, 'plex');
  assert.equal(d.name, 'Test Plex');
  assert.deepEqual(d.views, [{ id: '1', name: 'Films', type: 'movies' }, { id: '2', name: 'Shows', type: 'tv' }]);

  const rows = db.prepare('SELECT * FROM sources').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'plex');
  assert.equal(rows[0].token, GRANT);
  assert.equal(rows[0].user_id, 'abc');
  assert.equal(rows[0].url, PLEX);
  const conns = JSON.parse(rows[0].conns);
  assert.equal(conns.length, 3);
  assert.deepEqual(conns.map((c) => [c.local, c.relay]), [[true, false], [false, false], [false, true]]);
  assert.equal(conns[0].uri, PLEX, 'the local connection is stored first');
});

test('a claim before the viewer authorised the pin is refused and stores nothing', async () => {
  const { db, app } = setup();
  const pin = (await app.inject({ method: 'POST', url: '/api/sources/plex/pin', payload: {} })).json();
  const r = await app.inject({ method: 'POST', url: '/api/sources/plex/claim', payload: { id: pin.id } });
  assert.equal(r.statusCode, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sources').get().n, 0);
});

test('a sign-in not finished in 30 minutes is 410', async () => {
  let clock = 1_000_000;
  const { app } = setup({ now: () => clock });
  const pin = (await app.inject({ method: 'POST', url: '/api/sources/plex/pin', payload: {} })).json();
  clock += PIN_TTL_MS + 1;
  const r = await app.inject({ method: 'GET', url: `/api/sources/plex/pin/${pin.id}` });
  assert.equal(r.statusCode, 410);
  assert.match(r.json().error, /expired after 30 minutes/);
});

test('plex.tv unreachable answers 502 so the form falls back to the token box', async () => {
  const { app } = setup({ down: true });
  const r = await app.inject({ method: 'POST', url: '/api/sources/plex/pin', payload: {} });
  assert.equal(r.statusCode, 502);
  assert.match(r.json().error, /could not reach plex\.tv/);
});
