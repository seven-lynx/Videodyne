// The second listener the window can serve (#259). `src/tls.js` owns what a certificate pair means at
// boot - it parses it, checks the key against it, and stops the server when the material is wrong - so
// this file owns only two things: what the profile asked for, and whether there is a pair to hand over.
// It requires no `electron` and touches no disk at import, so test/ drives every rule with a fake
// `readable`, the shape `desktop/deps.js` and `desktop/ffmpeg.js` established.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PORT = 8443;

/** Where the pair goes when nobody says otherwise: the folder `docs/ENVIRONMENT.md` names for a container. */
const defaultPaths = (userData) => ({
  cert: path.join(userData || '', 'tls', 'cert.pem'),
  key: path.join(userData || '', 'tls', 'key.pem'),
});

const text = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * The profile's wish: the switch, the two paths it points at, and the port it would answer on.
 *
 * This reads a file a person can edit, so a value that cannot be what it claims is ignored rather than
 * trusted - a number where a path belongs must not become a path, and a port outside 1-65535 falls back
 * to the one `src/config.js:151` already defaults to.
 */
function profile(stored, userData) {
  const o = stored && typeof stored === 'object' ? stored : {};
  const d = defaultPaths(userData);
  const port = Number(o.port);
  return {
    on: o.on === true,
    cert: text(o.cert) || d.cert,
    key: text(o.key) || d.key,
    port: Number.isFinite(port) && port > 0 && port < 65536 ? Math.round(port) : DEFAULT_PORT,
  };
}

/**
 * What the child may be given: the three values `src/config.js:149-151` reads, or nothing at all.
 *
 * Both files, readable, and no more than that. A key that does not match the certificate is
 * `src/tls.js`'s check at boot, and a switch that claimed to have made it would be reporting a check
 * nobody ran. The reason names the file, because "unreadable" without a path is a sentence that sends
 * someone looking in the wrong folder.
 */
function plan(p, o = {}) {
  if (!p.on) return { pass: null, reason: 'off' };
  const readable = o.readable || ((file) => {
    try { fs.accessSync(file, fs.constants.R_OK); return true; } catch { return false; }
  });
  const missing = ['cert', 'key'].filter((k) => !readable(p[k]));
  if (missing.length) {
    return {
      pass: null,
      reason: missing.length === 2
        ? `there is no certificate pair at ${p.cert} and ${p.key}`
        : `the ${missing[0] === 'cert' ? 'certificate' : 'key'} is not readable at ${p[missing[0]]}`,
    };
  }
  return { pass: { cert: p.cert, key: p.key, port: p.port }, reason: '' };
}

/** What the page prints: the wish, whether it could be handed over, and why not when it could not. */
function snapshot(p, planned) {
  return {
    on: !!planned.pass,
    requested: p.on,
    cert: p.cert,
    key: p.key,
    port: p.port,
    reason: planned.reason,
  };
}

module.exports = { DEFAULT_PORT, defaultPaths, profile, plan, snapshot };
