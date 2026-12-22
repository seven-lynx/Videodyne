// The TLS listener's two decisions in one place: what material to serve, and how long it has left.
//
// HTTPS here is opt-in and *additive*. A certificate covers the name or address the internet dials, and
// never the LAN's: `https://192.168.1.42:8080` fails hostname verification in the Android client when the
// certificate is for a public name, so the plaintext listener keeps answering the TVs, the desktop window
// and the web UI (`docs/ENVIRONMENT.md`, "Exposure"). Nothing in this module fetches, renews or writes a
// certificate - the files are the owner's, put there by whatever ACME client they run - and a pair that
// cannot be read stops the boot rather than leaving the server quietly on cleartext. The pair is read again
// while the server runs (`rereadTls`), so a renewal placed in the same two files is served without a restart.

import fs from 'node:fs';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';

const DAY_MS = 86400000;

/**
 * Whole days from `now` until the certificate's `notAfter`.
 *
 * Negative once it has expired, and reported rather than hidden: a server whose certificate ran out
 * yesterday is a fact a person needs on the Diagnostics screen, not a `null` they have to interpret.
 */
export function daysLeft(validTo, now = Date.now()) {
  const end = new Date(validTo).getTime();
  if (!Number.isFinite(end)) throw new Error(`cannot read a certificate date: ${validTo}`);
  return Math.floor((end - now) / DAY_MS);
}

function readFile(file, name) {
  if (!fs.existsSync(file)) throw new Error(`${name} points at ${file}, which does not exist`);
  return fs.readFileSync(file);
}

/**
 * The TLS listener's configuration, or `undefined` when TLS is not set up at all.
 *
 * Both files or neither: half a pair is a typo, not a choice, and the message names the half that is
 * missing. The certificate is parsed and the pair is checked here, at boot, because a mismatched key
 * otherwise fails at the first handshake - in the middle of a programme rather than in the log at
 * start-up.
 */
export function readTls({ cert = '', key = '', port = 8443 } = {}, now = Date.now()) {
  if (!cert && !key) return undefined;
  if (!cert) throw new Error('VIDEODYNE_TLS_KEY is set but VIDEODYNE_TLS_CERT is not: TLS needs both files');
  if (!key) throw new Error('VIDEODYNE_TLS_CERT is set but VIDEODYNE_TLS_KEY is not: TLS needs both files');
  const keyPem = readFile(key, 'VIDEODYNE_TLS_KEY');
  const certPem = readFile(cert, 'VIDEODYNE_TLS_CERT');
  let parsed;
  try {
    parsed = new X509Certificate(certPem);
  } catch {
    throw new Error(`VIDEODYNE_TLS_CERT (${cert}) is not a certificate`);
  }
  try {
    tls.createSecureContext({ key: keyPem, cert: certPem });
  } catch {
    throw new Error(`VIDEODYNE_TLS_KEY (${key}) does not match the certificate ${cert}`);
  }
  return {
    key: keyPem,
    cert: certPem,
    port: Number(port) || 8443,
    subject: parsed.subject,
    validTo: parsed.validTo,
    expiresInDays: daysLeft(parsed.validTo, now),
  };
}

/**
 * What `/api/status` publishes: the state and the expiry, never a byte of the material.
 *
 * The Diagnostics tab and the Network panel both read this, so a certificate that is about to lapse is
 * visible on a screen a person already opens, and the key is not a field any client can ask for. The count
 * is taken here, when it is asked for rather than once at boot (`validTo`): a server that has been up for a
 * fortnight must not report the number it read on the first day.
 */
export function statusOf(state, now = Date.now()) {
  if (!state) return { on: false };
  return {
    on: true,
    subject: state.subject,
    expiresInDays: state.validTo ? daysLeft(state.validTo, now) : state.expiresInDays,
    port: state.port,
  };
}

/** Whether two reads are the same pair to serve. Pure: the two PEM buffers, and nothing that moves on its own. */
export function sameMaterial(a, b) {
  if (!a || !b) return !a && !b;
  return Buffer.isBuffer(a.cert) && Buffer.isBuffer(a.key) && a.cert.equals(b.cert) && a.key.equals(b.key);
}

/**
 * The pair to serve after reading the two files again, which is what keeps a renewal from needing a restart (#284).
 *
 * `read` is `readTls`, injected so a test drives this without two files on disk. A read that throws keeps the
 * pair already being served: a certificate client replaces the two files in place, so half a pair is a moment
 * rather than a fault, and the door going down would be the worst answer to a renewal in progress. No read at
 * all means TLS is not set up, which is not a change either.
 */
export function rereadTls(current, opts = {}, o = {}) {
  const read = o.read || readTls;
  let next;
  try {
    next = read(opts, o.now);
  } catch (e) {
    return { state: current, changed: false, reason: e.message };
  }
  if (!next || sameMaterial(current, next)) return { state: current, changed: false, reason: '' };
  return { state: next, changed: true, reason: '' };
}
