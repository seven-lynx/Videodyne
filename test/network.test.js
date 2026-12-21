import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { getSettings, SCHEMA } from '../src/db.js';
import { describe, ipKind, lookup, recall, registerNetwork, remember, updateName } from '../src/network.js';

// What the internet sees is the one thing this server cannot ask itself, so the panel's answer is proved
// here with an injected adapter list and an injected fetch: no real addresses, no network, no port.
//
// The remembered address is the second thing worth pinning. It lives in the `settings` table under a key
// that is not in `DEFAULTS`, so `getSettings` never publishes it and `PUT /api/settings` can never write
// it: a client cannot claim an address it never had, and `docs/SETTINGS.md` grows no row for a value
// nobody sets.

const NIC = {
  lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  eth0: [{ address: '192.168.1.110', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
  wifi0: [{ address: '10.0.0.7', family: 4, internal: false }],
};
const PLAIN = { on: false };
const TIGHT = { on: true, subject: 'CN=videodyne', expiresInDays: 87, port: 8443 };

const answer = (text) => async () => ({ ok: true, status: 200, text: async () => text });
const refuse = (status) => async () => ({ ok: false, status, text: async () => '' });
const mustNotCall = () => { throw new Error('the echo URL was called when it must not be'); };

const CFG = { port: 8420, tlsPort: 8443, echoUrl: 'https://echo.test' };

function setup(cfg = CFG, more = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const app = Fastify();
  registerNetwork(app, { db, cfg, interfaces: NIC, ...more });
  return { db, app };
}

test('the LAN rows carry the port, and loopback and IPv6 adapters stay out', () => {
  const out = describe({ interfaces: NIC, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl });
  assert.deepEqual(out.lan.map((r) => r.address), ['10.0.0.7', '192.168.1.110']);
  assert.deepEqual(out.lan[1], { iface: 'eth0', address: '192.168.1.110', url: 'http://192.168.1.110:8420' });
  assert.deepEqual(out.lan6, [], 'and a link-local v6 address is not one to type, so the v6 list is empty');
  assert.equal(out.port, 8420);
  assert.equal(out.public, null, 'and nothing is claimed about the internet before a look');
});

// #271: the v6 addresses a machine holds are addresses a phone can type, and they belong beside the v4 rows
// rather than inside them - `lan` is the list a TV and the pairing card dial, and it stays v4-only.
test('a v6 address is listed beside the v4 rows, bracketed, and a link-local one is not', () => {
  const box = {
    eth0: [{ address: '192.168.1.110', family: 'IPv4', internal: false },
      { address: 'fe80::1', family: 'IPv6', internal: false },
      { address: '2606:4700:4700::1111', family: 'IPv6', internal: false }],
    lo: [{ address: '::1', family: 'IPv6', internal: true }],
  };
  const out = describe({ interfaces: box, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl });
  assert.deepEqual(out.lan.map((r) => r.address), ['192.168.1.110'], 'the v4 list is what it was');
  assert.deepEqual(out.lan6, [{ iface: 'eth0', address: '2606:4700:4700::1111', url: 'http://[2606:4700:4700::1111]:8420' }],
    'the global row, in brackets; the link-local and the loopback are not addresses to type');
  assert.equal(out.pair.address, '192.168.1.110', 'and the pairing card still hands over the v4 row');
});

test('the answer says which address the server is bound to, because that is why a phone cannot reach it', () => {
  assert.equal(describe({ interfaces: NIC, port: 8420, bind: '127.0.0.1' }).bind, '127.0.0.1');
  assert.equal(describe({ interfaces: NIC, port: 8420, bind: '0.0.0.0' }).bind, '0.0.0.0');
  assert.equal(describe({ interfaces: NIC, port: 8420 }).bind, null, 'a caller that does not say answers null, not a guess');
  // and the route the panel reads passes the same value the listen call would use
  const { app } = setup({ ...CFG, host: '0.0.0.0' });
  return app.inject({ method: 'GET', url: '/api/network' }).then((r) => assert.equal(r.json().bind, '0.0.0.0'));
});

test('a box with only loopback answers an empty list rather than a wrong address', () => {
  const out = describe({ interfaces: { lo: NIC.lo }, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl });
  assert.deepEqual(out.lan, []);
  assert.equal(out.pair, null, 'and there is nothing to type into a phone');
});

test('the address a phone is handed is the physical NIC, not a VPN or a hypervisor switch', () => {
  // The shapes a workstation with Docker, WSL or Tailscale really holds. Every row here is private or
  // private-adjacent, so the address kind alone would hand the phone a switch it cannot reach (#193).
  const box = {
    'vEthernet (Default Switch)': [{ address: '172.29.16.1', family: 'IPv4', internal: false }],
    Tailscale: [{ address: '100.101.102.103', family: 'IPv4', internal: false }],
    Ethernet: [{ address: '192.168.1.110', family: 'IPv4', internal: false }],
  };
  const out = describe({ interfaces: box, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl });
  assert.deepEqual(out.lan.map((r) => r.iface), ['Tailscale', 'vEthernet (Default Switch)', 'Ethernet'],
    'lan still lists every row the machine holds, in address order');
  assert.deepEqual(out.pair, { iface: 'Ethernet', address: '192.168.1.110', url: 'http://192.168.1.110:8420' });

  // A private address beats a public one and a carrier-grade one without any name being consulted: the
  // kind is the first thing the ranking reads, and a phone on the wifi cannot reach the internet's address.
  const kinds = {
    wan: [{ address: '203.0.113.9', family: 'IPv4', internal: false }],
    phone: [{ address: '100.101.102.103', family: 'IPv4', internal: false }],
    lan0: [{ address: '10.0.0.7', family: 'IPv4', internal: false }],
  };
  assert.equal(describe({ interfaces: kinds, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl }).pair.address, '10.0.0.7');

  // Ranked, never dropped: with nothing but a tunnel to offer, the tunnel is still the answer.
  const vpn = describe({ interfaces: { Tailscale: box.Tailscale }, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl });
  assert.equal(vpn.pair.address, '100.101.102.103');
  assert.equal(vpn.lan.length, 1, 'and the row it was ranked from is untouched');
});

test('an address is classified by the block it sits in', () => {
  const kinds = {
    '127.0.0.1': 'loopback',
    '100.64.0.1': 'cgnat',
    '100.127.255.254': 'cgnat',
    '100.128.0.1': 'public',
    '10.1.2.3': 'private',
    '172.16.0.1': 'private',
    '172.31.255.1': 'private',
    '172.32.0.1': 'public',
    '192.168.1.110': 'private',
    '169.254.10.1': 'link',
    '81.2.3.4': 'public',
  };
  for (const [address, kind] of Object.entries(kinds)) assert.equal(ipKind(address), kind, address);
  assert.equal(ipKind('::1'), 'public', 'an IPv6 answer is not one of the blocks a home connection hides behind');
});

test('the address is remembered, and the next look says whether it moved', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  assert.equal(recall(db), null, 'nothing has been looked up yet');
  const first = remember(db, { address: '81.2.3.4', at: '2026-12-03T10:00:00.000Z' });
  assert.deepEqual(first.prev, null);
  const one = describe({ interfaces: NIC, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl, last: recall(db) });
  assert.equal(one.public.address, '81.2.3.4');
  assert.equal(one.public.seenAt, '2026-12-03T10:00:00.000Z');
  assert.equal(one.public.changed, null, 'one look cannot have changed');
  remember(db, { address: '81.2.3.9', at: '2026-12-04T10:00:00.000Z' });
  const two = describe({ interfaces: NIC, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl, last: recall(db) });
  assert.deepEqual([two.public.address, two.public.changed, two.public.previous], ['81.2.3.9', true, '81.2.3.4']);
  remember(db, { address: '81.2.3.9', at: '2026-12-05T10:00:00.000Z' });
  const three = describe({ interfaces: NIC, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl, last: recall(db) });
  assert.equal(three.public.changed, false, 'a static address is a static address');
});

test('a public address is only offered as a URL when the TLS listener is up', () => {
  const last = { address: '81.2.3.4', at: '2026-12-03T10:00:00.000Z', prev: null };
  const off = describe({ interfaces: NIC, port: 8420, tls: PLAIN, echoUrl: CFG.echoUrl, last });
  assert.equal(off.public.url, null);
  assert.match(off.public.note, /refuses a public address over cleartext/);
  const on = describe({ interfaces: NIC, tlsPort: 8443, tls: TIGHT, echoUrl: CFG.echoUrl, last });
  assert.equal(on.public.url, 'https://81.2.3.4:8443');
  assert.equal(on.public.note, null);
  assert.equal(on.tls.expiresInDays, 87, 'the certificate is reported through, days left and all');
});

test('the lookup asks the one configured URL, and an empty one is a documented no', async () => {
  const at = Date.UTC(2026, 11, 3, 10, 0, 0);
  const seen = await lookup({ echoUrl: 'https://echo.test', doFetch: answer('81.2.3.4\n'), now: at });
  assert.deepEqual(seen, { address: '81.2.3.4', at: '2026-12-03T10:00:00.000Z' });
  assert.deepEqual(await lookup({ echoUrl: '', doFetch: mustNotCall }), { skipped: 'disabled' });
});

test('a failed look is a sentence, never a stored address', async () => {
  await assert.rejects(() => lookup({ echoUrl: 'https://echo.test', doFetch: refuse(503) }), /answered 503/);
  await assert.rejects(() => lookup({ echoUrl: 'https://echo.test', doFetch: answer('<html>nope</html>') }), /did not answer an address/);
  await assert.rejects(() => lookup({
    echoUrl: 'https://echo.test',
    doFetch: async () => { throw new Error('ECONNREFUSED'); },
  }), /could not reach https:\/\/echo\.test: ECONNREFUSED/);
});

test('GET /api/network answers without dialling out, even once', async () => {
  const { app } = setup(CFG, { tls: PLAIN, doFetch: mustNotCall });
  const r = await app.inject({ method: 'GET', url: '/api/network' });
  await app.close();
  assert.equal(r.statusCode, 200);
  const body = r.json();
  assert.equal(body.lan.length, 2);
  assert.deepEqual(body.echo, { url: CFG.echoUrl, enabled: true, default: 'https://api.ipify.org' });
  assert.deepEqual(body.tls, { on: false });
  assert.equal(body.public, null);
});

// #284: a renewal is served while the server runs, so the panel cannot be handed the block this process read at
// boot. A function is asked on every request; the panel then reports the pair on disk.
test('the TLS block the panel reads is asked for each time, not captured when the route was registered', async () => {
  let now = TIGHT;
  const { app } = setup(CFG, { tls: () => now, doFetch: mustNotCall });
  const first = await app.inject({ method: 'GET', url: '/api/network' });
  assert.equal(first.json().tls.expiresInDays, 87);
  now = { on: true, subject: 'CN=renewed.videodyne.test', expiresInDays: 90, port: 8443 };
  const second = await app.inject({ method: 'GET', url: '/api/network' });
  await app.close();
  assert.equal(second.json().tls.expiresInDays, 90, 'the count follows the pair on disk, not the boot-time read');
  assert.equal(second.json().tls.subject, 'CN=renewed.videodyne.test');
});

test('the look route stores what it saw, and the second look reports the change', async () => {
  const texts = ['81.2.3.4', '81.2.3.9'];
  let i = 0;
  const doFetch = async () => ({ ok: true, status: 200, text: async () => texts[Math.min(i++, texts.length - 1)] });
  const { app, db } = setup(CFG, { tls: TIGHT, doFetch });
  const first = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().public.address, '81.2.3.4');
  assert.equal(first.json().public.changed, null, 'the first look has nothing to compare against');
  assert.equal(first.json().public.url, 'https://81.2.3.4:8443');
  const second = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  assert.deepEqual([second.json().public.address, second.json().public.changed, second.json().public.previous],
    ['81.2.3.9', true, '81.2.3.4']);
  const third = await app.inject({ method: 'GET', url: '/api/network' });
  assert.equal(third.json().public.address, '81.2.3.9', 'a panel load reads the record, it does not spend a lookup');
  await app.close();
  // The record is not a setting: `getSettings` skips a key that is not a default, so `PUT /api/settings`
  // can never claim an address this server did not see.
  assert.equal('netPublicAddress' in getSettings(db), false);
});

test('a failed look answers 502 and keeps the address it already had', async () => {
  let ok = true;
  const doFetch = async () => (ok
    ? { ok: true, status: 200, text: async () => '81.2.3.4' }
    : { ok: false, status: 503, text: async () => '' });
  const { app } = setup(CFG, { tls: TIGHT, doFetch });
  assert.equal((await app.inject({ method: 'POST', url: '/api/network/lookup' })).statusCode, 200);
  ok = false;
  const bad = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  await app.close();
  assert.equal(bad.statusCode, 502);
  assert.match(bad.json().error, /answered 503/);
  assert.equal(bad.json().public.address, '81.2.3.4', 'the last known address is still the last known address');
});

test('an empty echo URL leaves everything but the public address on the panel', async () => {
  const { app } = setup({ port: 8420, tlsPort: 8443, echoUrl: '' }, { tls: PLAIN, doFetch: mustNotCall });
  const r = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  await app.close();
  assert.equal(r.statusCode, 200);
  const body = r.json();
  assert.equal(body.echo.enabled, false);
  assert.equal(body.public, null);
  assert.equal(body.lan.length, 2, 'the LAN rows are what is left, and they are the useful half');
});

// #264: the free name follows the address, once. Every case injects the fetch the route already takes, so
// nothing below dials out, and the change is what decides - not a timer, not a boot.
const DDNS_CFG = { ...CFG, ddnsHost: 'home.duckdns.org', ddnsToken: 'secret-token' };
const isDdns = (url) => String(url).includes('duckdns');

test('the name is updated once when a look records a change, and never when it did not', async () => {
  const calls = [];
  const seen = ['81.2.3.4', '81.2.3.9', '81.2.3.9'];
  let i = 0;
  const doFetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://echo.test')) return { ok: true, status: 200, text: async () => seen[Math.min(i++, seen.length - 1)] };
    return { ok: true, status: 200, text: async () => 'OK' };
  };
  const { app } = setup(DDNS_CFG, { tls: TIGHT, doFetch });
  const first = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  assert.equal(first.statusCode, 200);
  assert.equal(calls.filter(isDdns).length, 0, 'the first look has nothing to compare against');
  const second = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  const ddns = calls.filter(isDdns);
  assert.equal(ddns.length, 1, 'a changed address is one call');
  assert.ok(ddns[0].includes('domains=home.duckdns.org'), 'the name the owner registered');
  assert.ok(ddns[0].includes('ip=81.2.3.9'), 'the address the look took, not a second measurement of it');
  assert.equal(second.json().public.changed, true);
  await app.inject({ method: 'POST', url: '/api/network/lookup' });
  await app.close();
  assert.equal(calls.filter(isDdns).length, 1, 'the same address again calls nothing');
});

// #271: an address with a colon is a v6 record, and the provider reads the family from the field name. Posted
// as `ip` it would leave the name on the old v4 row while the log line said it had pointed it.
test('a v6 address goes to the provider as ipv6, and nothing is posted as ip', async () => {
  const calls = [];
  const seen = ['81.2.3.4', '2606:4700:4700::1111'];
  let i = 0;
  const doFetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://echo.test')) return { ok: true, status: 200, text: async () => seen[Math.min(i++, seen.length - 1)] };
    return { ok: true, status: 200, text: async () => 'OK' };
  };
  const { app } = setup(DDNS_CFG, { tls: TIGHT, doFetch });
  await app.inject({ method: 'POST', url: '/api/network/lookup' });
  const second = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  await app.close();
  const [ddns] = calls.filter(isDdns);
  assert.ok(ddns, 'a changed address is one call');
  assert.ok(ddns.includes('ipv6=2606%3A4700%3A4700%3A%3A1111'), 'the v6 record, in the field its family names');
  assert.equal(/(^|&)ip=/.test(ddns), false, 'and never the v4 field beside it');
  assert.equal(second.json().public.address, '2606:4700:4700::1111');
});

test('an unset token somewhere leaves the call off, and the look still lands', async () => {
  const calls = [];
  const seen = ['81.2.3.4', '81.2.3.9'];
  let i = 0;
  const doFetch = async (url) => {
    calls.push(String(url));
    return { ok: true, status: 200, text: async () => seen[Math.min(i++, seen.length - 1)] };
  };
  const { app } = setup({ ...CFG, ddnsHost: 'home.duckdns.org' }, { tls: TIGHT, doFetch });
  await app.inject({ method: 'POST', url: '/api/network/lookup' });
  const r = await app.inject({ method: 'POST', url: '/api/network/lookup' });
  await app.close();
  assert.equal(r.json().public.address, '81.2.3.9', "the look is the panel's answer either way");
  assert.deepEqual(calls.filter(isDdns), [], 'no token, no call');
});

test('a refused update is one line naming the provider, the host and what came back - never the token', async () => {
  const lines = [];
  const real = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    const seen = ['81.2.3.4', '81.2.3.9'];
    let i = 0;
    const doFetch = async (url) => (String(url).startsWith('https://echo.test')
      ? { ok: true, status: 200, text: async () => seen[Math.min(i++, seen.length - 1)] }
      : { ok: false, status: 500, text: async () => 'KO' });
    const { app } = setup(DDNS_CFG, { tls: TIGHT, doFetch });
    await app.inject({ method: 'POST', url: '/api/network/lookup' });
    await app.inject({ method: 'POST', url: '/api/network/lookup' });
    await app.close();
  } finally { console.log = real; }
  const said = lines.filter((l) => l.startsWith('[ddns]'));
  assert.equal(said.length, 1, 'one line per recorded change');
  assert.match(said[0], /duckdns/);
  assert.match(said[0], /home\.duckdns\.org/);
  assert.match(said[0], /KO/, 'what the provider answered is the whole diagnosis');
  assert.equal(said[0].includes('secret-token'), false, 'the token never reaches a log line');
});

test('a provider that cannot be reached is a sentence of ours, never the error it threw', async () => {
  const out = await updateName({
    host: 'home.duckdns.org', token: 'secret-token', address: '81.2.3.9',
    doFetch: async (url) => { throw new Error(`connect ECONNREFUSED ${url}`); },
  });
  assert.equal(out.ok, false);
  assert.equal(out.error, 'the provider could not be reached');
  assert.equal(JSON.stringify(out).includes('secret-token'), false, 'the URL carries the token, so the message is ours');
});
