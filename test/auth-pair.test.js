// Pairing is the one place where the access key is handed to a caller that has no credential yet, so the
// questions worth asking are all about the exceptions: is it spent once, does it die on time, can it be
// guessed, and does the panel's own button stay the owner's. The clock is injected (the same seam
// `auth-delay.test.js` uses), so expiry is asserted in virtual milliseconds and nothing here waits; the
// limiter is the real one, because ten tries a minute is the property under test. No port, no ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { initAuth, mintPin, readPin, PIN_ALPHABET, PIN_LENGTH, PIN_TTL_MS } from '../src/auth.js';

const PASSWORD = 'hunter2!';
const KEY = 'k'.repeat(24);
const SECRET = 'secret-that-signs-the-cookie';
const SALT = 'salt-that-goes-with-the-password';

const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('base64url');

const fakeClock = () => {
  let t = 1_700_000_000_000;
  return { now: () => t, advance: (ms) => { t += ms; } };
};

/** A server with a password stored, the owner's key as the credential, and the log kept for inspection. */
const setup = async ({ password = PASSWORD } = {}) => {
  const clock = fakeClock();
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  if (password) {
    const record = { salt: SALT, hash: hashPw(password, SALT), apiKey: KEY, secret: SECRET };
    db.prepare("INSERT INTO settings(key,value) VALUES('auth',?)").run(JSON.stringify(record));
  }
  const said = [];
  const app = Fastify({ logger: { level: 'info', stream: { write: (line) => said.push(String(line)) } } });
  initAuth(app, db, { now: clock.now });
  await app.ready();
  const owner = { 'x-videodyne-key': KEY };
  return {
    clock, app, said,
    // the owner arming a pairing: the only caller that may
    arm: () => app.inject({ method: 'POST', url: '/api/pair/start', headers: owner }),
    status: (headers = owner) => app.inject({ method: 'GET', url: '/api/pair/status', headers }),
    redeem: (pin) => app.inject({ method: 'POST', url: '/api/pair', payload: { pin } }),
    cancel: (headers = owner) => app.inject({ method: 'DELETE', url: '/api/pair', headers }),
  };
};

test('the alphabet is 30 glyphs with nothing a person reads twice', () => {
  assert.equal(PIN_ALPHABET.length, 30);
  for (const glyph of '01IOLU') assert.ok(!PIN_ALPHABET.includes(glyph), `${glyph} is not in a PIN`);
  assert.equal(new Set(PIN_ALPHABET).size, 30); // no glyph twice, so the draw is even
  assert.match(PIN_ALPHABET, /^[A-Z0-9]+$/);
});

test('a minted PIN is eight glyphs of that alphabet, and no two mints agree', () => {
  const pins = new Set(Array.from({ length: 50 }, mintPin));
  assert.equal(pins.size, 50); // a repeated PIN would mean the draw is not a draw
  for (const pin of pins) {
    assert.equal(pin.length, PIN_LENGTH);
    for (const glyph of pin) assert.ok(PIN_ALPHABET.includes(glyph), `${glyph} is outside the alphabet`);
  }
});

test('what a person types is read past: lower case, spaces and the dash the screen draws', () => {
  assert.equal(readPin(' k7m3-qr9x '), 'K7M3QR9X');
  assert.equal(readPin('K7M3 QR9X'), 'K7M3QR9X');
  assert.equal(readPin(undefined), '');
  assert.equal(readPin('0'), '0'); // kept, so the route can name the glyph that cannot be there
});

test('a PIN is handed out once, and the second call finds nothing open', async () => {
  const s = await setup();
  const armed = await s.arm();
  assert.equal(armed.statusCode, 200);
  const { pin, expiresAt } = armed.json();
  assert.equal(pin.length, PIN_LENGTH);
  assert.equal(expiresAt, s.clock.now() + PIN_TTL_MS);
  assert.deepEqual((await s.status()).json(), { open: true, expiresAt });

  // typed the way a person types it: lower case, with the dash the screen put in
  const spent = await s.redeem(pin.toLowerCase().replace(/^(.{4})/, '$1-'));
  assert.equal(spent.statusCode, 200);
  assert.deepEqual(spent.json(), { key: KEY });

  assert.equal((await s.redeem(pin)).statusCode, 401); // spent, so it is not a second key
  assert.deepEqual((await s.status()).json(), { open: false, expiresAt: null });
});

test('a PIN that is not spent dies on its own five minutes later', async () => {
  const s = await setup();
  const { pin } = (await s.arm()).json();
  s.clock.advance(PIN_TTL_MS);
  assert.equal((await s.redeem(pin)).statusCode, 401);
  assert.deepEqual((await s.status()).json(), { open: false, expiresAt: null });
});

test('with no password there is nothing to hand out, so arming says so', async () => {
  const s = await setup({ password: null });
  const r = await s.arm();
  assert.equal(r.statusCode, 409);
  assert.match(r.json().error, /password/i);
  // and with no password the hook is quiet, so the redeem exists but has nothing armed to match
  assert.equal((await s.redeem('K7M3QR9X')).statusCode, 401);
});

test("arming and the cancel are the owner's; the redeem and the status are the two the hook opens", async () => {
  const s = await setup();
  assert.equal((await s.app.inject({ method: 'POST', url: '/api/pair/start' })).statusCode, 401);
  // #192: a phone that has not paired yet cannot send a cookie, and a 401 here is the same answer a wrong
  // PIN gets - so the probe is open and answers the arming state, while both owner routes stay shut
  const idle = await s.status({});
  assert.equal(idle.statusCode, 200);
  assert.deepEqual(idle.json(), { open: false, expiresAt: null });
  // open by the hook, but nothing is armed: the sentence says which of the two it is
  const nothing = await s.redeem('K7M3QR9X');
  assert.equal(nothing.statusCode, 401);
  assert.match(nothing.json().error, /No pairing is open/);
  // the cancel is opened by the hook too, so the route refuses it itself
  assert.equal((await s.cancel({})).statusCode, 401);
  // and what the open probe answers is the arming state alone - the PIN is the screen's, not the wire's
  const { pin } = (await s.arm()).json();
  const armedNow = await s.status({});
  assert.equal(armedNow.statusCode, 200);
  assert.deepEqual(Object.keys(armedNow.json()).sort(), ['expiresAt', 'open']);
  assert.equal(armedNow.json().open, true);
  assert.equal(JSON.stringify(armedNow.json()).includes(pin), false, "the PIN is the screen's, not the wire's");
});

test('a wrong PIN is counted like a wrong key, and the eleventh guess in a minute is refused', async () => {
  const s = await setup();
  const { pin } = (await s.arm()).json();
  const wrong = pin === 'AAAA2222' ? 'AAAA2223' : 'AAAA2222';
  for (let i = 0; i < 10; i++) assert.equal((await s.redeem(wrong)).statusCode, 401);
  const limited = await s.redeem(wrong);
  assert.equal(limited.statusCode, 429);
  assert.ok(Number(limited.headers['retry-after']) >= 1);
  // the right PIN is no longer an option either: the count is per peer, not per guess
  assert.equal((await s.redeem(pin)).statusCode, 429);
});

test('a malformed PIN is a typo, not a guess: it names the glyph and spends none of the ten', async () => {
  const s = await setup();
  const { pin } = (await s.arm()).json();
  const named = await s.redeem('0OIL7AAA');
  assert.equal(named.statusCode, 400);
  assert.match(named.json().error, /"0"/);
  const short = await s.redeem('AAAA');
  assert.equal(short.statusCode, 400);
  assert.match(short.json().error, /8 characters/);
  // twelve typos in a row, and the real PIN still pairs: a shape error never reached the counter
  for (let i = 0; i < 12; i++) await s.redeem('AAAA');
  assert.equal((await s.redeem(pin)).statusCode, 200);
});

test('a cancel ends a PIN before its five minutes are up', async () => {
  const s = await setup();
  const { pin } = (await s.arm()).json();
  assert.deepEqual((await s.cancel()).json(), { open: false, expiresAt: null });
  assert.equal((await s.redeem(pin)).statusCode, 401);
});

test('the PIN never reaches a log line, and the arming does', async () => {
  const s = await setup();
  const { pin } = (await s.arm()).json();
  await s.redeem(pin);
  const written = s.said.join('\n');
  assert.ok(written.includes('pairing armed'), 'the log says a pairing happened');
  assert.ok(written.includes('device paired'), 'the log says a device paired, so a support question is answerable');
  assert.ok(!written.includes(pin), 'the PIN itself is in the log');
});
