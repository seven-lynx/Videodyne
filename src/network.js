import net from 'node:net';
import os from 'node:os';

// What this connection actually is, answered where a person asks it: the LAN addresses the server answers
// on, the address the internet sees as one configured echo URL reports it, whether that address is
// carrier-grade NAT, and the TLS state `src/tls.js` already publishes. Nothing here dials out at boot or
// when the panel opens - `lookup()` is the one call, and `GET /api/network` never makes it
// (`docs/REMOTE.md` §5, `docs/ENVIRONMENT.md`).
//
// The last observation is kept in the `settings` table under a key deliberately absent from
// `db.js DEFAULTS`: `getSettings` skips it and `setSettings` can never write it, so no client can claim an
// address it never had while `PUT /api/settings` keeps its one contract. It is a record of what was seen,
// not a setting anybody toggles - which is why it does not want a `docs/SETTINGS.md` row.

const KEY = 'netPublicAddress';
const DEFAULT_ECHO = 'https://api.ipify.org';
// The one provider the name update speaks to (#264): one HTTPS GET, no client id, and an answer of `OK`
// or `KO`. A second provider is a second shape and out of this change's scope.
const DDNS = 'https://www.duckdns.org/update';
const UA = 'Videodyne/1.0';

/**
 * Which kind of address this is, judged from the text alone: `loopback`, `cgnat` (100.64.0.0/10, what a
 * mobile or carrier network hands out), `private` (RFC 1918), `link` (169.254/16) or `public`. An IPv6
 * answer is `public`: it is not one of the blocks a home connection hides behind.
 */
export function ipKind(address) {
  const parts = String(address || '').split('.');
  if (parts.length !== 4 || parts.some((n) => !/^\d{1,3}$/.test(n) || Number(n) > 255)) return 'public';
  const [a, b] = parts.map(Number);
  if (a === 127) return 'loopback';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 169 && b === 254) return 'link';
  return 'public';
}

/**
 * The adapters a phone on the same wifi cannot dial: a hypervisor's switch, a container bridge, a tunnel or
 * a VPN. Each is a real interface with a real address, so `lan` keeps it - but none of them is the address
 * to type into a phone, and the one that sorts first used to be handed over anyway (`#193`).
 */
const VIRTUAL = /^(vEthernet|Hyper-V|VMware|VirtualBox|vboxnet|tailscale|ZeroTier|zt|wg|tun|tap|utun|ppp|docker|br-|virbr|veth)/i;

/**
 * The whole answer, from what the process can see without asking anyone: `{port, bind, lan, lan6, pair,
 * tls, echo, public}`. `pair` is the one row of `lan` a phone should type (`#193`).
 * `interfaces` is injected by the suite (a workstation's real addresses are not a fixture); `tls` is
 * `statusOf(tlsState)` from `src/tls.js`, and `last` is `recall(db)`.
 */
export function describe(o = {}) {
  const interfaces = o.interfaces ?? os.networkInterfaces();
  const port = Number(o.port) || 8080;
  const tlsPort = Number(o.tlsPort) || 8443;
  const tls = o.tls || { on: false };
  // Which address the server is actually bound to. Without it the LAN rows read as reachable when the
  // process is on loopback, which is the exact confusion a phone saying "nothing is listening" produces:
  // the addresses this machine holds and the addresses this server answers on are two different lists.
  const bind = o.bind === undefined ? null : String(o.bind);
  const echoUrl = o.echoUrl === undefined ? DEFAULT_ECHO : String(o.echoUrl);
  const last = o.last || null;
  const lan = [];
  const lan6 = [];
  for (const [iface, addrs] of Object.entries(interfaces || {})) {
    for (const a of addrs || []) {
      // A TV, a phone and a tuner all dial IPv4 here, and a container's loopback is nobody's front door.
      if (a.internal) continue;
      const v6 = a.family === 'IPv6' || a.family === 6;
      if (!v6 && a.family !== 'IPv4' && a.family !== 4) continue;
      // A link-local v6 address needs a zone id before anything can dial it, so it is not one to type; a
      // global or unique-local one is, and on a house that answers on v6 alone it is the only row a phone
      // can reach this server through (#271). A URL carries a v6 literal in brackets.
      if (v6 && /^fe[89ab][0-9a-f]:/i.test(a.address)) continue;
      (v6 ? lan6 : lan).push({ iface, address: a.address, url: v6 ? `http://[${a.address}]:${port}` : `http://${a.address}:${port}` });
    }
  }
  lan.sort((x, y) => x.address.localeCompare(y.address, undefined, { numeric: true }));
  lan6.sort((x, y) => x.address.localeCompare(y.address, undefined, { numeric: true }));
  // Which of those rows the pairing card hands over. Ranked rather than filtered, because `lan` is the
  // machine's list and the panel should still show what `ipconfig` shows: a private address is what the
  // house's own wifi dials, carrier-grade NAT is next (a phone on mobile data reaches it through the
  // carrier), then a link-local one, and a public address last - it is not what a device on the sofa should
  // be told to type. An adapter named like a hypervisor switch or a VPN is ranked behind every row of its
  // own kind: `vEthernet (Default Switch)` and a Tailscale 100.x are private on paper and undiallable from
  // the next room. Address order - the sort above - breaks the last tie, so the answer is stable.
  const rank = { private: 0, cgnat: 1, link: 2, public: 3, loopback: 4 };
  const [best] = lan
    .map((row, i) => ({ row, i, virtual: VIRTUAL.test(row.iface) }))
    .sort((x, y) => (rank[ipKind(x.row.address)] ?? 5) - (rank[ipKind(y.row.address)] ?? 5)
      || Number(x.virtual) - Number(y.virtual) || x.i - y.i);
  const seen = last && last.address ? last.address : null;
  const previous = last && last.prev && last.prev.address ? last.prev.address : null;
  return {
    port,
    bind,
    lan,
    // the same machine's v6 rows: empty on a house with no v6, which is why the panel draws them when they
    // are there rather than expecting them
    lan6,
    // the one row a phone should type; null when this machine holds no address to dial at all
    pair: best ? best.row : null,
    tls,
    echo: { url: echoUrl, enabled: !!echoUrl, default: DEFAULT_ECHO },
    public: seen ? {
      address: seen,
      kind: ipKind(seen),
      seenAt: (last && last.at) || null,
      previous,
      changed: previous ? previous !== seen : null,
      // A public address is only offered over the TLS listener: cleartext to it is what the phone refuses
      // (D4), so the panel says that rather than handing out a URL that cannot be typed.
      url: tls.on ? `https://${seen}:${tlsPort}` : null,
      note: tls.on ? null : 'no TLS listener, so there is no URL to type: the app refuses a public address over cleartext',
    } : null,
  };
}

/** The last observation, or null. A missing or unreadable row reads as "not looked up yet". */
export function recall(db) {
  try {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY);
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}

/** Record a look, keeping the one before it so "has it changed" is answered by observation, not a guess. */
export function remember(db, seen) {
  const last = recall(db);
  const row = { address: seen.address, at: seen.at, prev: last && last.address ? { address: last.address, at: last.at || null } : null };
  const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  st.run(KEY, JSON.stringify(row));
  return row;
}

/**
 * Ask the one echo URL what the internet sees. `doFetch` is the seam every other outbound call in this
 * tree uses (`src/logodl.js:136`), so the suite proves this with no network and no port. An empty URL is
 * not an error: it is the documented way to keep the call off entirely.
 */
export async function lookup(o = {}) {
  const url = o.echoUrl === undefined ? DEFAULT_ECHO : String(o.echoUrl);
  if (!url) return { skipped: 'disabled' };
  const doFetch = o.doFetch || ((...a) => fetch(...a));
  let r;
  try {
    r = await doFetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(o.timeout || 8000) });
  } catch (e) {
    throw new Error(`could not reach ${url}: ${e.message}`);
  }
  if (!r.ok) throw new Error(`${url} answered ${r.status}; the last known address is unchanged`);
  const text = String(await r.text()).trim();
  const address = text.split(/\s+/)[0] || '';
  if (!net.isIP(address)) throw new Error(`${url} did not answer an address (it said "${text.slice(0, 60)}")`);
  return { address: address, at: new Date(o.now === undefined ? Date.now() : o.now).toISOString() };
}

/**
 * Tell one provider the address a look just recorded (#264).
 *
 * The address is the one the echo lookup already took, passed in the field its family names: `ip` for a v4
 * address and `ipv6` for one with a colon in it, because the provider reads each field as the record it
 * writes and a v6 address posted as `ip` leaves the name on the old v4 row (`#271`). Asking the provider to
 * work the address out for itself would be a second measurement of the same fact. DuckDNS answers `OK` or
 * `KO` and nothing else, so that text is the whole answer. A missing hostname or token is the documented way
 * to keep the call off, exactly as an empty `VIDEODYNE_ECHO_URL` keeps the lookup off. Nothing returned here
 * carries the token or the URL that held it, because the one place that prints this is a log.
 */
export async function updateName(o = {}) {
  const host = String(o.host || '').trim();
  const token = String(o.token || '').trim();
  const address = String(o.address || '').trim();
  if (!host || !token) return { skipped: 'disabled' };
  if (!address) return { skipped: 'no-address' };
  const doFetch = o.doFetch || ((...a) => fetch(...a));
  const field = net.isIP(address) === 6 ? 'ipv6' : 'ip';
  const query = `domains=${encodeURIComponent(host)}&token=${encodeURIComponent(token)}&${field}=${encodeURIComponent(address)}`;
  let r;
  let text = '';
  try {
    r = await doFetch(`${DDNS}?${query}`, { signal: AbortSignal.timeout(o.timeout || 8000) });
    text = String(await r.text()).trim();
  } catch (e) {
    // a thrown message can carry the URL, and the URL carries the token: the sentence printed is ours
    const why = e && e.name === 'TimeoutError' ? 'the provider did not answer in time' : 'the provider could not be reached';
    return { provider: 'duckdns', host, ok: false, error: why };
  }
  return { provider: 'duckdns', host, ok: r.ok && text === 'OK', answer: text.slice(0, 40) };
}

/**
 * `GET /api/network` is the honest, network-free answer; `POST /api/network/lookup` is the button, and it
 * is the only thing in this file that can reach the internet. A failed look answers `502` with the sentence
 * and the unchanged record, so the panel can show both.
 */
export function registerNetwork(app, { db, cfg = {}, tls = { on: false }, doFetch, interfaces } = {}) {
  // `tls` may be a function: the certificate's days left move while the server runs, and a block captured
  // here, at registration, would keep reporting the count this process read at boot (#284).
  const tlsNow = typeof tls === 'function' ? tls : () => tls;
  const state = () => describe({
    interfaces: interfaces, port: cfg.port, tlsPort: cfg.tlsPort, echoUrl: cfg.echoUrl, tls: tlsNow(), last: recall(db),
    // the bind comes from the same config the listen call reads (src/config.js:106), so the panel states
    // where this server answers rather than assuming the addresses it holds are the ones it serves
    bind: cfg.host,
  });
  app.get('/api/network', () => state());
  /**
   * The name follows the address, once, and only when a look recorded a change (#264). The first look a
   * server ever takes, and a look that found the same address again, call nothing: "the address changed"
   * is the only fact that makes the call worth making, and a provider's rate limit is what a timer would
   * spend. The log line names the provider, the host and the outcome - never the token, never the URL.
   */
  const followName = async (seen, before) => {
    const moved = !!before && before.address !== seen.address;
    if (!moved) return { skipped: 'unchanged' };
    const out = await updateName({ host: cfg.ddnsHost, token: cfg.ddnsToken, address: seen.address, doFetch: doFetch });
    if (out.skipped) return out;
    const how = out.ok
      ? `pointed ${out.host} at the new address`
      : `left ${out.host} alone (${out.answer ? `answered ${out.answer}` : out.error})`;
    console.log(`[ddns] ${out.provider} ${how}`);
    return out;
  };
  app.post('/api/network/lookup', async (req, reply) => {
    try {
      const seen = await lookup({ echoUrl: cfg.echoUrl, doFetch: doFetch });
      if (!seen.skipped) {
        const before = recall(db);
        remember(db, seen);
        await followName(seen, before);
      }
    } catch (e) {
      reply.code(502);
      return { error: e.message, ...state() };
    }
    return state();
  });
}
