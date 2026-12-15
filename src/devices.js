// The paired devices: one row per client that redeemed a pairing PIN, and the row *is* the credential.
// `token` is what that client sends on every request, so removing the row un-pairs that device and nothing
// else - which is the whole point of a table when `settings.auth` holds a single key for everybody. That
// shared key stays valid beside these rows, because a client installed before this module existed still
// holds it (`auth.js`, `valid()`). `touch()` is the only writer on the request path: a player asks for a
// segment every couple of seconds, so a row is written at most once a minute and the rest is held in memory.
import crypto from 'node:crypto';

const rand = (n) => crypto.randomBytes(n).toString('base64url');
const ID_BYTES = 6; // 8 characters: what the panel shows, and never the credential
const TOKEN_BYTES = 24; // 32 characters, the same shape as the shared key, so nothing carrying one can tell them apart
export const NAME_MAX = 40;
export const UA_MAX = 200;
export const TOUCH_MS = 60000;

// What a reader may see. `token` is not among these: the panel names a device and never holds the string
// that opens the door, the same rule the pairing PIN is under.
const COLUMNS = 'id, name, ua, created, first_ip, last_ip, last_seen, last_channel';

/** What a client or the owner calls a device: one line, no control characters, forty characters at most. */
export function cleanName(v) {
  if (typeof v !== 'string') return null;
  const name = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return name.slice(0, NAME_MAX).trim() || null;
}

/** The user-agent as it arrived, cut to what a row keeps: a hint about the kind of device, not a record. */
export const cleanUa = (v) => (typeof v === 'string'
  ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, UA_MAX) || null
  : null);

/**
 * The registry over one open database. `mint` is the only way a row appears and `remove` the only way it
 * goes, so a caller never holds an id it did not get from here; `byToken` is the one question the access
 * hook asks of it, and the answer is the row whose token that was.
 */
export function openDevices(db) {
  const pending = new Map(); // id -> the address and channel the next write will carry
  const written = new Map(); // id -> when the row was last written, which is what paces the next one

  return {
    /** A new device: the id the panel shows, and the token the client keeps. */
    mint({ name = null, ua = null, ip = null, now = Date.now() } = {}) {
      const device = { id: rand(ID_BYTES), token: rand(TOKEN_BYTES) };
      db.prepare('INSERT INTO devices(id,token,name,ua,created,first_ip,last_ip,last_seen) VALUES(?,?,?,?,?,?,?,?)')
        .run(device.id, device.token, cleanName(name), cleanUa(ua), now, ip, ip, now);
      written.set(device.id, now);
      return device;
    },
    /** Every device, seen most recently first; one that was never seen falls back to when it paired. */
    list: () => db.prepare(`SELECT ${COLUMNS} FROM devices ORDER BY COALESCE(last_seen, created) DESC, created DESC`).all(),
    get: (id) => (id ? db.prepare(`SELECT ${COLUMNS} FROM devices WHERE id=?`).get(String(id)) : undefined),
    /** Does this string belong to a device that is still here? */
    byToken: (token) => (token ? db.prepare(`SELECT ${COLUMNS} FROM devices WHERE token=?`).get(String(token)) : undefined),
    /** An empty name clears it, so the row goes back to whatever kind the user-agent says it is. */
    rename(id, name) {
      const clean = cleanName(name);
      const { changes } = db.prepare('UPDATE devices SET name=? WHERE id=?').run(clean, String(id));
      return changes ? clean : null;
    },
    /** Removing the row is the revocation: the token it held matches nothing on the next request. */
    remove(id) {
      const key = String(id);
      const { changes } = db.prepare('DELETE FROM devices WHERE id=?').run(key);
      if (changes) { pending.delete(key); written.delete(key); }
      return changes > 0;
    },
    /** Every row at once - what a new access key does, and why that still un-pairs them all. */
    clear() {
      const { changes } = db.prepare('DELETE FROM devices').run();
      pending.clear();
      written.clear();
      return changes;
    },
    /**
     * This device just made a request: keep the address and the channel it asked for, and write the row
     * only when a minute has passed since the last write. Says whether the row was written.
     */
    touch(id, { ip = null, channel = null, now = Date.now() } = {}) {
      const held = pending.get(id) || {};
      const next = { ip: ip || held.ip || null, channel: channel ?? held.channel ?? null };
      pending.set(id, next);
      if (now - (written.get(id) || 0) < TOUCH_MS) return false;
      db.prepare('UPDATE devices SET last_seen=?, last_ip=COALESCE(?,last_ip), last_channel=COALESCE(?,last_channel) WHERE id=?')
        .run(now, next.ip, next.channel, id);
      pending.delete(id);
      written.set(id, now);
      return true;
    },
  };
}

/**
 * The three routes Setup > Access reads (`docs/API.md`): list, rename, remove. They sit behind the access
 * hook like every other `/api/` route, and they refuse a **paired device** by name: a television that could
 * read the list could remove the phone beside it, so the owner's own cookie or the owner key is what
 * answers here. Removing a row is the revocation - the token it held matches nothing on the next request.
 */
export function initDevices(app, db, devices = openDevices(db)) {
  const only = (req, reply) => {
    if (!req.device) return true;
    reply.code(403).send({ error: "paired devices are the owner's: use the server's own screen, or its access key" });
    return false;
  };
  app.get('/api/devices', async (req, reply) => {
    if (!only(req, reply)) return reply;
    return { devices: devices.list() };
  });
  app.patch('/api/devices/:id', async (req, reply) => {
    if (!only(req, reply)) return reply;
    const row = devices.get(req.params.id);
    if (!row) return reply.code(404).send({ error: 'no such device' });
    const name = devices.rename(row.id, req.body?.name); // an empty name clears it, back to what the user-agent says
    return { ok: true, device: devices.get(row.id) };
  });
  app.delete('/api/devices/:id', async (req, reply) => {
    if (!only(req, reply)) return reply;
    if (!devices.remove(req.params.id)) return reply.code(404).send({ error: 'no such device' });
    return { ok: true };
  });
  return devices;
}
