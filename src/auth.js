// Optional access control. Off by default (Videodyne is meant for a home LAN). When a password is set:
//  - browsers log in once and get a signed cookie
//  - other apps (Android TV app, IPTV players, Plex/Jellyfin) use the API key: header "Authorization: Bearer <key>", "x-videodyne-key", or "?key=<key>"
import crypto from 'node:crypto';

// Only the new names are issued, both are read: a viewer's browser still holds the pre-rename cookie,
// and an Android build in the field still sends the old header (BRAND/B5).
const COOKIE = 'videodyne_session';
const LEGACY_COOKIE = 'wbtv_session';
const DAYS = 30;
// `/vod/` is a media file served straight off the owner's disk (src/vod.js), so it is behind the lock with
// everything else that hands out bytes rather than metadata.
const PROTECTED = ['/api/', '/live/', '/iptv/', '/auto/', '/vod/', '/lineup', '/discover.json', '/device.xml'];
const OPEN = new Set(['/api/auth/status', '/api/auth/login', '/api/auth/logout']);

const rand = (n) => crypto.randomBytes(n).toString('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('base64url');
// The three shapes an app can present a key in - and `?key=` last because only a URL-only player needs it.
const keyOf = (req) => req.headers['x-videodyne-key'] || req.headers['x-wbtv-key']
  || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.query?.key;

// Throttling for a wrong password: each failure costs the next attempt a little more time, but the
// wait must not outlive the guessing. A quiet minute halves the count, so a mistyped password fades
// instead of slowing the owner for ever, and the cap bounds what a hostile client can hold open.
const THROTTLE_STEP_MS = 600;
const THROTTLE_CAP_MS = 3000;
const THROTTLE_QUIET_MS = 60000;

export function createThrottle({ now = Date.now } = {}) {
  let failures = 0;
  let lastFailure = 0;
  // decay before every read, and advance the stamp by the minutes it consumed - otherwise the same
  // quiet spell would be subtracted again ten seconds later
  const decay = () => {
    if (failures > 0) {
      const quiet = Math.floor((now() - lastFailure) / THROTTLE_QUIET_MS);
      if (quiet > 0) {
        failures = Math.floor(failures / 2 ** quiet);
        lastFailure += quiet * THROTTLE_QUIET_MS;
      }
    }
    return failures;
  };
  return {
    delay: () => Math.min(decay() * THROTTLE_STEP_MS, THROTTLE_CAP_MS),
    fail: () => { failures = decay() + 1; lastFailure = now(); },
    reset: () => { failures = 0; lastFailure = 0; },
  };
}

// A public port is scanned, and the throttle above answers every guess: it asks a hostile client to wait,
// holding a socket open. So a second gate counts attempts per peer address over a rolling minute and
// refuses past the limit - the count is per peer, so one noisy address cannot lock the owner out.
const LIMIT_WINDOW_MS = 60000;
const LIMIT_MAX = 10;
const LIMIT_PEERS = 1000; // the map must not grow for ever on an address that never comes back

export function createLimiter({ now = Date.now, windowMs = LIMIT_WINDOW_MS, max = LIMIT_MAX, peers = LIMIT_PEERS } = {}) {
  const seen = new Map(); // peer -> the stamps of the attempts still inside the window
  // a read drops what has aged out, so the count is the last minute's and not the last day's
  const fresh = (peer) => {
    const hits = (seen.get(peer) || []).filter((t) => now() - t < windowMs);
    if (hits.length) seen.set(peer, hits); else seen.delete(peer);
    return hits;
  };
  return {
    /** records one attempt, and says whether that attempt was one too many: a refused one is not recorded */
    take: (peer) => {
      const hits = fresh(peer);
      if (hits.length >= max) return { limited: true, retryAfter: Math.max(1, Math.ceil((hits[0] + windowMs - now()) / 1000)) };
      hits.push(now());
      seen.set(peer, hits);
      // first seen, first out: an address that keeps guessing stays, one that tried once and left goes
      for (const old of seen.keys()) {
        if (seen.size <= peers) break;
        seen.delete(old);
      }
      return { limited: false, retryAfter: 0 };
    },
    /** a correct password is not a guess: the peer starts from nothing again */
    clear: (peer) => seen.delete(peer),
    size: () => seen.size,
  };
}

// What a log line may say about a request: the method, the path, who asked - never the query string,
// because that is where a player that cannot send a header puts the key (`?key=`).
export const reqSerializer = (req) => ({ method: req.method, url: String(req.url || '').split('?')[0], remoteAddress: req.ip });

export function initAuth(app, db, { now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), limiter = createLimiter({ now }) } = {}) {
  const load = () => { try { return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='auth'").get()?.value || 'null'); } catch { return null; } };
  const save = (a) => (a
    ? db.prepare("INSERT INTO settings(key,value) VALUES('auth',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(a))
    : db.prepare("DELETE FROM settings WHERE key='auth'").run());
  let auth = load();

  const sign = (exp) => crypto.createHmac('sha256', auth.secret).update(String(exp)).digest('base64url');
  const makeCookie = () => {
    const exp = Math.floor(Date.now() / 1000) + DAYS * 86400;
    return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}`;
  };
  const cookieOf = (req) => {
    const pairs = (req.headers.cookie || '').split(';').map((s) => s.trim());
    for (const name of [COOKIE, LEGACY_COOKIE]) {
      const pair = pairs.find((s) => s.startsWith(name + '='));
      if (pair) return pair.slice(name.length + 1);
    }
    return undefined;
  };
  const valid = (req) => {
    if (!auth) return true;
    const key = keyOf(req);
    if (key && same(key, auth.apiKey)) return true;
    const c = cookieOf(req);
    if (c) {
      const [exp, sig] = c.split('.');
      if (Number(exp) > Date.now() / 1000 && sig && same(sig, sign(exp))) return true;
    }
    return false;
  };

  app.addHook('onRequest', async (req, reply) => {
    if (!auth) return;
    const p = req.url.split('?')[0];
    if (OPEN.has(p) || !PROTECTED.some((x) => p.startsWith(x))) return;
    if (valid(req)) return;
    // a wrong key is a guess and is counted like a wrong password; a cookie that ran out is not one - it
    // cannot be guessed without the secret, and a viewer whose thirty days are up only has to log in again
    if (keyOf(req)) {
      const lim = limiter.take(req.ip);
      if (lim.limited) return reply.code(429).header('Retry-After', String(lim.retryAfter)).send({ error: 'too many attempts' });
    }
    // the peer and the route, so a lockout is answerable - and never the query string, which is the key
    req.log.warn({ peer: req.ip, route: p }, 'login required');
    return reply.code(401).header('WWW-Authenticate', 'Bearer').send({ error: 'login required' });
  });

  app.get('/healthz', async () => ({ ok: true }));
  app.get('/api/auth/status', async (req) => ({ enabled: !!auth, authed: valid(req) }));

  const throttle = createThrottle({ now });
  app.post('/api/auth/login', async (req, reply) => {
    if (!auth) return { ok: true };
    // counted before the wait: answering a scanner must cost nothing, so the 429 comes first
    const lim = limiter.take(req.ip);
    if (lim.limited) return reply.code(429).header('Retry-After', String(lim.retryAfter)).send({ error: 'too many attempts, wait a minute' });
    const wait = throttle.delay(); // slow down guessing - and only for as long as the guessing lasts
    if (wait > 0) await sleep(wait);
    const pw = String(req.body?.password ?? '');
    if (!same(hashPw(pw, auth.salt), auth.hash)) { throttle.fail(); return reply.code(401).send({ error: 'Wrong password' }); }
    throttle.reset();
    limiter.clear(req.ip); // the owner is in: the count that slowed them down starts from nothing
    return reply.header('Set-Cookie', makeCookie()).send({ ok: true });
  });
  // Both names are cleared: a browser that logged in before the rename still holds the old cookie, and
  // clearing only the new one would leave it signed in after it asked to leave.
  app.post('/api/auth/logout', async (req, reply) => reply
    .header('Set-Cookie', [`${COOKIE}=; Path=/; HttpOnly; Max-Age=0`, `${LEGACY_COOKIE}=; Path=/; HttpOnly; Max-Age=0`])
    .send({ ok: true }));

  // the hook above already requires a login for everything below once a password exists
  app.post('/api/auth/password', async (req, reply) => {
    const pw = typeof req.body?.password === 'string' ? req.body.password : '';
    if (pw.length < 4) return reply.code(400).send({ error: 'Use at least 4 characters' });
    const salt = rand(16);
    auth = { salt, hash: hashPw(pw, salt), apiKey: auth?.apiKey || rand(24), secret: rand(32) };
    save(auth);
    return reply.header('Set-Cookie', makeCookie()).send({ ok: true, key: auth.apiKey });
  });
  app.delete('/api/auth', async () => { auth = null; save(null); return { ok: true }; });
  app.get('/api/auth/key', async () => ({ key: auth?.apiKey || '' }));
  app.post('/api/auth/key', async () => {
    if (!auth) return { key: '' };
    auth.apiKey = rand(24); save(auth);
    return { key: auth.apiKey };
  });

  return { getToken: () => auth?.apiKey || '' };
}
