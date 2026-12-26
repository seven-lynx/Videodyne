// Signing in to Plex with its own strong-pin flow (PLEX2/P2), so a Plex token is never pasted when
// plex.tv can be reached. The browser shows a short code, the viewer authorises it at
// app.plex.tv/auth, and the server polls plex.tv, keeps the token and stores one source whose
// `conns` lists every connection the account's server offers (local, remote, relay).
//
// Every request to plex.tv and to the Plex server goes through an injected `fetch` in the tests:
// no test here reaches the network, exactly as test/plex.test.js injects one.
import { plexClientId, discoverPlex, rank, plexCheck, plexRefresh } from './plex.js';
import { upsertSource, forgetSource, getSource, normalizeUrl } from './mediaserver.js';

export const PLEX_TV = 'https://plex.tv';
export const PIN_TTL_MS = 30 * 60 * 1000; // a Plex pin expires after 30 minutes
const PRODUCT = 'Videodyne';

/** One request, with the two faults a caller has to tell apart: plex.tv unreachable, and an answer it refused. */
async function request(url, opts, doFetch, timeout = 30000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    return await doFetch(url, { ...opts, signal: ctl.signal });
  } catch (e) {
    throw new Error('could not reach plex.tv' + (e?.message ? ` (${e.message})` : ''));
  } finally { clearTimeout(t); }
}

const headers = (clientId) => ({
  Accept: 'application/json',
  'X-Plex-Product': PRODUCT,
  ...(clientId ? { 'X-Plex-Client-Identifier': clientId } : {}),
});

/**
 * Ask plex.tv for a strong pin -> `{ id, code, authUrl }`. The viewer opens `authUrl` and enters the
 * code. Plex binds the pin to the client identifier, so the install's own `plexClientId` is sent.
 */
export async function requestPin(clientId, { doFetch = fetch } = {}) {
  const id = String(clientId || '').trim();
  if (!id) throw new Error('a Plex client identifier is needed for sign-in');
  const r = await request(`${PLEX_TV}/api/v2/pins?strong=true`, {
    method: 'POST',
    headers: { ...headers(id), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'strong=true',
  }, doFetch);
  if (!r.ok) throw new Error(`plex.tv refused the sign-in (${r.status})`);
  const pin = await r.json();
  if (!pin?.id || !pin?.code) throw new Error('plex.tv answered without a pin code');
  return {
    id: String(pin.id),
    code: String(pin.code),
    authUrl: `https://app.plex.tv/auth#?clientID=${encodeURIComponent(id)}&code=${encodeURIComponent(String(pin.code))}`,
  };
}

/**
 * One poll of a pin -> the authToken once the viewer has authorised it, else null. The pin is given
 * up after PIN_TTL_MS from `startedAt`; a 404 from plex.tv is the pin already expired there.
 */
export async function pollPin(pinId, clientId, code, { doFetch = fetch, now = Date.now, startedAt = now() } = {}) {
  if (now() - startedAt > PIN_TTL_MS) return null;
  const q = code ? `?code=${encodeURIComponent(String(code))}` : '';
  const r = await request(`${PLEX_TV}/api/v2/pins/${encodeURIComponent(String(pinId))}${q}`, {
    headers: headers(clientId),
  }, doFetch);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`plex.tv refused the sign-in check (${r.status})`);
  const pin = await r.json();
  return pin?.authToken ? String(pin.authToken) : null;
}

/**
 * The account's servers with every connection each offers -> `[{ name, machineIdentifier,
 * connections: [{uri, local, relay}] }]`. Devices that are not servers (players, apps) are dropped.
 */
export async function resources(token, { doFetch = fetch, clientId = '' } = {}) {
  if (!token) throw new Error('a Plex token is needed to read the account\'s servers');
  const r = await request(`${PLEX_TV}/api/v2/resources?includeHttps=1&includeRelay=1`, {
    headers: { ...headers(clientId), 'X-Plex-Token': String(token) },
  }, doFetch);
  if (!r.ok) throw new Error(`plex.tv refused the server list (${r.status})`);
  const list = await r.json();
  return (Array.isArray(list) ? list : [])
    .filter((d) => String(d?.provides || '').split(',').includes('server'))
    .map((d) => ({
      name: d.name || 'Plex',
      machineIdentifier: d.clientIdentifier || '',
      connections: (Array.isArray(d.connections) ? d.connections : [])
        .filter((c) => c && c.uri)
        .map((c) => ({ uri: String(c.uri), local: !!c.local, relay: !!c.relay })),
    }))
    .filter((s) => s.connections.length > 0);
}

/**
 * The Plex routes: the three of the sign-in, and the reachability check. The token stays on the server: the poll
 * answer is only `{ authorized }`, the claim answer is the public source (no token, no `conns`), and the pending
 * pin holds the token between them. `o.doFetch` and `o.now` are the tests' seams.
 */
export function registerPlexAuth(app, db, o = {}) {
  const doFetch = typeof o.doFetch === 'function' ? o.doFetch : fetch;
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const pins = new Map(); // pin id -> { clientId, code, at, token }
  // Queues Videodyne's own scan of the libraries a rescan touched. It is the server's to start (`runScan`), so
  // it arrives as a seam, and it is called without awaiting: the route answers while the scan is still going.
  const rescan = typeof o.rescan === 'function' ? o.rescan : () => {};

  // Which of the server's addresses answers now, and how long it took: `{reachable, link, ms}`, the same walk a
  // scan takes, so Setup reports the address it will use. `link` is `local`, `remote`, `relay` or `direct`.
  app.get('/api/sources/:id/check', async (req, reply) => {
    const src = getSource(db, Number(req.params.id));
    if (!src) return reply.code(404).send({ error: 'no such source' });
    if (src.kind !== 'plex') return reply.code(400).send({ error: 'only a Plex source reports which address answered; a Jellyfin or Emby source is checked by its scan' });
    return plexCheck(src, { doFetch });
  });

  // Plex rescans one section at a time, and Videodyne's own scan is a second read of the same server, so one
  // button does both: Plex is asked to rescan every section this source has installed here, then a scan of those
  // libraries is queued. The answer returns before that scan finishes - whether one is running is `/api/scan`'s
  // to say, not this reply's - and a server that will not answer is a sentence, not an error page (PLEX2/P10).
  app.post('/api/sources/:id/refresh', async (req, reply) => {
    const src = getSource(db, Number(req.params.id));
    if (!src) return reply.code(404).send({ error: 'no such source' });
    if (src.kind !== 'plex') return reply.code(400).send({ error: 'only a Plex source is asked to rescan its own sections; a Jellyfin, Emby or Navidrome source is refreshed by scanning its libraries' });
    const prefix = `ms://${src.id}/`;
    const libs = db.prepare('SELECT id, path FROM libraries WHERE substr(path,1,length(?))=?')
      .all(prefix, prefix);
    const keys = libs.map((l) => String(l.path).slice(prefix.length)).filter(Boolean);
    let asked;
    try {
      asked = await plexRefresh(src, keys, { doFetch });
    } catch (e) {
      return reply.code(502).send({ error: `Plex did not take the rescan: ${String(e?.message || e).split('\n')[0]}` });
    }
    if (libs.length) rescan(libs.map((l) => l.id));
    return { ok: true, sections: asked, scanning: libs.length };
  });

  app.post('/api/sources/plex/pin', async (req, reply) => {
    const clientId = plexClientId(db);
    try {
      const pin = await requestPin(clientId, { doFetch });
      pins.set(pin.id, { clientId, code: pin.code, at: now(), token: '' });
      return { id: pin.id, code: pin.code, authUrl: pin.authUrl };
    } catch (e) {
      return reply.code(502).send({ error: e.message });
    }
  });

  app.get('/api/sources/plex/pin/:id', async (req, reply) => {
    const id = String(req.params.id);
    const pending = pins.get(id);
    if (!pending) return reply.code(404).send({ error: 'no such Plex sign-in; ask for a new code' });
    if (now() - pending.at > PIN_TTL_MS) {
      pins.delete(id);
      return reply.code(410).send({ error: 'the Plex sign-in expired after 30 minutes; ask for a new code' });
    }
    try {
      const token = pending.token || (await pollPin(id, pending.clientId, pending.code, { doFetch, now, startedAt: pending.at })) || '';
      if (token) pending.token = token;
      return { authorized: Boolean(pending.token) };
    } catch (e) {
      return reply.code(502).send({ error: e.message });
    }
  });

  app.post('/api/sources/plex/claim', async (req, reply) => {
    const id = String(req.body?.id ?? '');
    const pending = id ? pins.get(id) : null;
    if (!pending) return reply.code(404).send({ error: 'no such Plex sign-in; ask for a new code' });
    if (now() - pending.at > PIN_TTL_MS) {
      pins.delete(id);
      return reply.code(410).send({ error: 'the Plex sign-in expired after 30 minutes; ask for a new code' });
    }
    let token = pending.token;
    if (!token) {
      try {
        token = (await pollPin(id, pending.clientId, pending.code, { doFetch, now, startedAt: pending.at })) || '';
      } catch (e) { return reply.code(502).send({ error: e.message }); }
      if (token) pending.token = token;
    }
    if (!token) return reply.code(409).send({ error: 'the Plex sign-in is not authorised yet' });
    try {
      const servers = await resources(token, { doFetch, clientId: pending.clientId });
      if (!servers.length) return reply.code(400).send({ error: 'no Plex server is shared with that account' });
      // The connection to store as the source `url`: local first, then a remote HTTPS, then a relay.
      const conns = [...servers[0].connections].sort((a, b) => rank(a) - rank(b));
      const url = normalizeUrl(conns[0].uri);
      if (!url) return reply.code(400).send({ error: 'the Plex server offered no usable address' });
      const d = await discoverPlex(url, token, { doFetch, clientId: pending.clientId, conns });
      // The machine identifier is the server (#28): a second sign-in after the box's address changed updates the
      // row already stored and keeps one connection list, rather than refusing the sign-in outright.
      const srcId = upsertSource(db, { kind: 'plex', name: d.name, url: d.url, token, userId: d.userId, conns });
      forgetSource(srcId);
      pins.delete(id);
      return { id: srcId, kind: 'plex', name: d.name, url: d.url, product: d.product, version: d.version, userId: d.userId, views: d.views };
    } catch (e) { return reply.code(400).send({ error: e.message }); }
  });
}
