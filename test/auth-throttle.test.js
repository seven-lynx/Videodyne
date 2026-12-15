// A port that is reachable from the internet is scanned, and two things go wrong at once: every guess the
// server answers costs it a socket, so a delay is the wrong answer to a machine, and every one of those
// requests arrives carrying `?key=` in its URL. So the counter is asserted in virtual minutes (no test
// here waits) and the log line is captured off a real pino stream - a key in a log is the kind of defect
// that is invisible until someone pastes the line into an issue.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Writable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { createLimiter, initAuth, reqSerializer } from '../src/auth.js';

const PASSWORD = 'hunter2!';
const KEY = 'k'.repeat(24);
const SECRET = 'secret-that-signs-the-cookie';
const SALT = 'salt-that-goes-with-the-password';
const MINUTE = 60_000;
// two addresses that are nobody's: a peer must never be confused with its neighbour
const PEER = '203.0.113.9';
const OTHER = '198.51.100.4';
const WRONG_KEY = `?key=${'x'.repeat(24)}`;

// the same two primitives src/auth.js uses, so the fixture is a record it can verify
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('base64url');
const sign = (exp) => crypto.createHmac('sha256', SECRET).update(String(exp)).digest('base64url');

const fakeClock = () => {
  let t = 1_700_000_000_000;
  return { now: () => t, advance: (ms) => { t += ms; } };
};

// a logger that writes nowhere but into an array, so what the server would print can be read back
const capture = () => {
  const lines = [];
  const stream = new Writable({ write(chunk, _enc, done) { lines.push(String(chunk)); done(); } });
  return { lines, stream };
};

const setup = async ({ clock = fakeClock(), limiter, logging = false } = {}) => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  // the access hook reads the paired-device table (`src/devices.js`), which every install's schema holds
  db.exec('CREATE TABLE devices (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT, ua TEXT, created INTEGER NOT NULL, first_ip TEXT, last_ip TEXT, last_seen INTEGER, last_channel INTEGER)');
  const record = { salt: SALT, hash: hashPw(PASSWORD, SALT), apiKey: KEY, secret: SECRET };
  db.prepare("INSERT INTO settings(key,value) VALUES('auth',?)").run(JSON.stringify(record));
  const { lines, stream } = capture();
  const app = Fastify({ logger: logging ? { level: 'warn', stream, serializers: { req: reqSerializer } } : false });
  initAuth(app, db, { now: clock.now, sleep: async () => {}, ...(limiter ? { limiter } : {}) });
  // nowhere in src/ sits under a protected prefix, so the test registers the route it is guarding
  app.get('/api/probe', async () => ({ ok: true }));
  app.get('/api/boom', async () => { throw new Error('the route failed on purpose'); });
  await app.ready();
  const login = (password, peer = PEER) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { password }, remoteAddress: peer });
  const probe = (url, peer = PEER, headers) => app.inject({ method: 'GET', url, remoteAddress: peer, headers });
  return { clock, lines, login, probe };
};

test('the count is a rolling minute, and a refusal says how long it is for', () => {
  const clock = fakeClock();
  const l = createLimiter({ now: clock.now, max: 2 });
  assert.equal(l.take('p').limited, false);
  clock.advance(30_000);
  assert.equal(l.take('p').limited, false);
  assert.deepEqual(l.take('p'), { limited: true, retryAfter: 30 }); // the older stamp leaves in half a minute
  clock.advance(30_000); // that stamp is now a minute old and no longer counts
  assert.equal(l.take('p').limited, false);
});

test('the counter forgets an address that never comes back', () => {
  const l = createLimiter({ peers: 3 });
  for (const peer of ['a', 'b', 'c', 'd']) assert.equal(l.take(peer).limited, false);
  assert.equal(l.size(), 3); // bounded: the first address seen went, the newest stayed
  assert.equal(l.take('d').limited, false); // and the peer still there is not the one evicted
});

test('the eleventh attempt in a minute is refused, and the window is what it waits for', async () => {
  const { clock, login } = await setup();
  for (let i = 0; i < 10; i++) assert.equal((await login('wrong')).statusCode, 401);
  const over = await login('wrong');
  assert.equal(over.statusCode, 429);
  assert.equal(over.headers['retry-after'], '60');
  assert.deepEqual(over.json(), { error: 'too many attempts, wait a minute' });
  clock.advance(MINUTE);
  assert.equal((await login(PASSWORD)).statusCode, 200); // the right password is never locked out for ever
});

test('one noisy address does not lock the others out', async () => {
  const { login } = await setup();
  for (let i = 0; i < 10; i++) await login('wrong');
  assert.equal((await login('wrong')).statusCode, 429);
  assert.equal((await login('wrong', OTHER)).statusCode, 401); // the neighbour is answering its own guesses
  assert.equal((await login(PASSWORD, OTHER)).statusCode, 200);
});

test('a correct password starts the count over', async () => {
  const { login } = await setup();
  for (let i = 0; i < 5; i++) await login('wrong');
  assert.equal((await login(PASSWORD)).statusCode, 200);
  for (let i = 0; i < 10; i++) assert.equal((await login('wrong')).statusCode, 401); // ten more, none refused
  assert.equal((await login('wrong')).statusCode, 429);
});

test('a wrong key is counted like a wrong password', async () => {
  const { probe } = await setup();
  for (let i = 0; i < 10; i++) assert.equal((await probe(`/api/probe${WRONG_KEY}`)).statusCode, 401);
  const over = await probe(`/api/probe${WRONG_KEY}`);
  assert.equal(over.statusCode, 429);
  assert.equal(over.headers['retry-after'], '60');
});

test('a cookie that ran out is not a guess, so it is never counted', async () => {
  const { probe } = await setup();
  const exp = Math.floor(Date.now() / 1000) - 60; // signed by the server, expired by a minute
  const headers = { cookie: `videodyne_session=${exp}.${sign(exp)}` };
  for (let i = 0; i < 12; i++) {
    // a viewer whose thirty days are up logs in again; a stale cookie is not a scanner and is not refused
    assert.equal((await probe('/api/probe', PEER, headers)).statusCode, 401);
  }
});

test('a line for a ?key= request carries the path and the peer, and no key', async () => {
  const { lines, probe } = await setup({ logging: true });
  assert.equal((await probe(`/api/probe${WRONG_KEY}`)).statusCode, 401);
  const text = lines.join('');
  assert.match(text, /"route":"\/api\/probe"/);
  assert.match(text, /"peer":"203\.0\.113\.9"/);
  assert.ok(!text.includes('x'.repeat(24)), 'the key reached the log');
  assert.ok(!text.includes('key='), 'the query string reached the log');
});

test('the request a Fastify error line names has no query string either', async () => {
  const { lines, probe } = await setup({ logging: true });
  const key = 'k'.repeat(24);
  assert.equal((await probe(`/api/boom?key=${key}`, PEER, { 'x-videodyne-key': key })).statusCode, 500);
  const text = lines.join('');
  assert.match(text, /"url":"\/api\/boom"/); // the path survives: a failing route is still findable
  assert.ok(!text.includes(key), 'the key reached the error line');
});
