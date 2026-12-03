// `src/tls.js` is the whole of the TLS decision, so this is the whole of its proof: half a pair, a file
// that is not a certificate, a key that belongs to a different one, and the two numbers `/api/status`
// publishes. No handshake and no socket - the suite stays hardware-free and binds no port, and the
// listener itself is proven by a real boot (a self-signed pair on a throwaway config directory, with
// `/api/status` answering on both doors).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { daysLeft, readTls, statusOf } from '../src/tls.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'fixtures', 'tls');
const CERT = path.join(dir, 'cert.pem');
const KEY = path.join(dir, 'key.pem');
const OTHER_KEY = path.join(dir, 'other-key.pem');

/** The day the fixture was made, so the count below is fixed rather than "today". */
const MADE = Date.parse('2026-12-03T00:00:00Z');

test('no knobs means no listener at all', () => {
  assert.equal(readTls(), undefined, 'an unconfigured server must stay exactly as it was');
  assert.equal(readTls({ cert: '', key: '', port: 8443 }), undefined);
});

test('half a pair is a typo, and the message names the half that is missing', () => {
  assert.throws(() => readTls({ cert: CERT }), /VIDEODYNE_TLS_KEY is not/);
  assert.throws(() => readTls({ key: KEY }), /VIDEODYNE_TLS_CERT is not/);
});

test('a path that does not exist is refused with the path in the message', () => {
  const missing = path.join(dir, 'no-such-cert.pem');
  assert.throws(() => readTls({ cert: missing, key: KEY }), (e) => e.message.includes(missing));
});

test('a file that is not a certificate is refused by name, not by stack trace', () => {
  const junk = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vd-tls-')), 'junk.pem');
  fs.writeFileSync(junk, 'this is not a certificate\n');
  assert.throws(() => readTls({ cert: junk, key: KEY }), /is not a certificate/);
});

test('a key that belongs to another certificate fails at boot, not at the first handshake', () => {
  assert.throws(() => readTls({ cert: CERT, key: OTHER_KEY }), /does not match the certificate/);
});

test('a good pair carries the subject, the port and the days it has left', () => {
  const t = readTls({ cert: CERT, key: KEY, port: 8443 }, MADE);
  assert.match(t.subject, /CN=videodyne-test/);
  assert.equal(t.port, 8443);
  assert.ok(Buffer.isBuffer(t.key) && Buffer.isBuffer(t.cert), 'the material is read once, here');
  assert.ok(t.expiresInDays >= 3648 && t.expiresInDays <= 3650, `ten years from the fixture: got ${t.expiresInDays}`);
});

test('an expired certificate reports a negative count rather than hiding', () => {
  assert.ok(daysLeft('Dec  1 12:00:00 2025 GMT', MADE) <= -360);
  assert.throws(() => daysLeft('not a date'), /cannot read a certificate date/);
});

test('the status block publishes the state and the expiry, never the material', () => {
  assert.deepEqual(statusOf(undefined), { on: false });
  const on = statusOf(readTls({ cert: CERT, key: KEY, port: 9443 }, MADE));
  assert.equal(on.on, true);
  assert.equal(on.port, 9443);
  assert.match(on.subject, /CN=videodyne-test/);
  assert.ok(Number.isInteger(on.expiresInDays));
  assert.deepEqual(Object.keys(on).sort(), ['expiresInDays', 'on', 'port', 'subject'], 'no key, no certificate, no path');
});
