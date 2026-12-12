// The second listener the window can serve (#259). `src/tls.js` owns what a certificate pair means at
// boot - it parses it, checks the key against it, and stops the server when the material is wrong - so
// this file owns only what belongs to the shell: the profile's wish, whether there is a pair to hand over,
// the folder the pair defaults to, and whether a different pair is worth a restart. It requires no
// `electron` and touches no disk at import, so test/ drives every rule with a fake `readable` and a fake
// `mkdir`, the shape `desktop/deps.js` and `desktop/ffmpeg.js` established.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PORT = 8443;

/** The folder the pair lives in when nobody says otherwise: `tls` inside the profile. */
const folder = (userData) => path.join(userData || '', 'tls');

/** Where the pair goes when nobody says otherwise: the folder `docs/ENVIRONMENT.md` names for a container. */
const defaultPaths = (userData) => ({
  cert: path.join(folder(userData), 'cert.pem'),
  key: path.join(folder(userData), 'key.pem'),
});

/**
 * Make the default folder, so the picker opens on a path that exists and the button beside the switch has
 * something to reveal.
 *
 * Injected `mkdir`, like `plan`'s `readable`: a profile that cannot be written is a sentence on the screen
 * that names the folder, not a throw out of an IPC handler. Nothing but the directory is created.
 */
function prepareFolder(userData, o = {}) {
  const dir = folder(userData);
  const mkdir = o.mkdir || ((p, opts) => fs.mkdirSync(p, opts));
  try {
    mkdir(dir, { recursive: true });
  } catch {
    return { path: dir, error: `could not make the folder ${dir}` };
  }
  return { path: dir, error: '' };
}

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

/**
 * Whether the child has to start again: only when the pair or the port it would be handed changed.
 *
 * `plan(...).pass` is the whole of what `serverEnv` writes for TLS, so a typed path that leaves the plan
 * where it was - half a pair, or the same pair on the same port - is a setting saved for the next start and
 * nothing more. A restart for it would stop every channel for ten seconds to change nothing the child reads.
 */
const samePass = (a, b) => a === b
  || (!!a && !!b && a.cert === b.cert && a.key === b.key && a.port === b.port);
const needsRestart = (before, after) => !samePass(before.pass, after.pass);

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

module.exports = { DEFAULT_PORT, folder, defaultPaths, prepareFolder, profile, plan, needsRestart, snapshot };
