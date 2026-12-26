import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { esc, registerIptvOut, selfOrigin } from '../src/iptvout.js';
import { HORIZON_HOURS } from '../src/scheduler.js';

test('xml escaping handles markup characters', () => {
  assert.equal(esc(`Tom & Jerry <"quoted"> it's`), 'Tom &amp; Jerry &lt;&quot;quoted&quot;&gt; it&apos;s');
  assert.equal(esc(null), '');
  assert.equal(esc(1999), '1999');
});

test('control characters that XML 1.0 forbids are removed, normal whitespace is kept', () => {
  assert.equal(esc('Bad\u0001Title\u0008!'), 'BadTitle!');
  assert.equal(esc('line one\nline two\ttabbed'), 'line one\nline two\ttabbed');
  assert.equal(esc('ends\u0000here'), 'endshere');
});

// The guide is built from /api/epg, so both have to agree on how far ahead the schedule exists: a
// guide that asks for more than the scheduler plans ends in a blank grid, which reads as a bug (#9).
test('the guide asks /api/epg for exactly the horizon the scheduler plans', async () => {
  const app = Fastify();
  let asked;
  app.get('/api/epg', async (req) => { asked = req.query; return { programmes: {} }; });
  // no channels, so the route needs no items and never resolves a logo file
  registerIptvOut(app, { prepare: () => ({ all: () => [] }) }, () => null);
  const before = Math.floor(Date.now() / 1000);
  const res = await app.inject({ url: '/iptv/epg.xml' });
  await app.close();
  assert.equal(res.statusCode, 200);
  const from = Number(asked.from), to = Number(asked.to);
  // an hour of history, then the horizon - both floored from the same now, so this is exact
  assert.equal(to - from - 3600, HORIZON_HOURS * 3600);
  // and anchored on the clock, not on a hardcoded timestamp
  assert.ok(to - before >= HORIZON_HOURS * 3600 && to - before <= HORIZON_HOURS * 3600 + 5, `guide reached ${to - before}s past now`);
});

// The tuner identity is what an IPTV player prints in its source list and what an XMLTV reader records
// as the guide's author: both travel to a third-party app, so both are pinned here (BRAND/B2).
test('the tuner introduces itself as Videodyne to the guide and to HDHomeRun discovery', async () => {
  const app = Fastify();
  app.get('/api/epg', async () => ({ programmes: {} }));
  const channels = [{ id: 1, kind: 'tv', name: 'One', number: 1 }];
  registerIptvOut(app, { prepare: () => ({ all: () => channels }) }, () => null);
  const epg = await app.inject({ url: '/iptv/epg.xml' });
  const disc = await app.inject({ url: '/discover.json' });
  const device = await app.inject({ url: '/device.xml' });
  await app.close();
  assert.match(epg.body, /<tv generator-info-name="Videodyne">/);
  assert.equal(disc.json().FriendlyName, 'Videodyne');
  assert.equal(disc.json().Manufacturer, 'Videodyne');
  assert.equal(disc.json().DeviceAuth, 'videodyne');
  assert.match(device.body, /<friendlyName>Videodyne<\/friendlyName>/);
  assert.match(device.body, /<modelName>HDHR-Videodyne<\/modelName>/);
});

// A client that was just told where the lineup is has to be able to open it: with a password set, the URL
// `/discover.json` advertises carries the key the gated `/lineup.json` wants, and with none it carries no
// query at all (#33). The address is generated from the request, so the assertions are on the path and query.
test('discovery advertises a lineup URL the gate will accept', async () => {
  const app = Fastify();
  const key = 'k'.repeat(24);
  let token = key;
  registerIptvOut(app, { prepare: () => ({ all: () => [{ id: 1, kind: 'tv', name: 'One', number: 1 }] }) }, () => null, () => token);
  const withKey = (await app.inject({ url: '/discover.json' })).json();
  token = '';
  const without = (await app.inject({ url: '/discover.json' })).json();
  await app.close();
  assert.match(withKey.LineupURL, /\/lineup\.json\?key=k{24}$/);
  assert.match(without.LineupURL, /\/lineup\.json$/);
  // the base a client joins every other path to is the plain address, never one carrying a query
  assert.equal(/[?]/.test(withKey.BaseURL), false);
});

// #293: the remux dials the address the server is actually bound to. A specific bind leaves nothing on
// loopback, so a hardcoded `127.0.0.1` there is a refused connection and the client that asked gets an
// empty stream; a wildcard bind is the one case where loopback is the right answer.
test('the tuner dials the bind it was started on, and loopback only for a wildcard', () => {
  assert.equal(selfOrigin('', 8420), 'http://127.0.0.1:8420', 'the default bind is loopback');
  assert.equal(selfOrigin('127.0.0.1', 8420), 'http://127.0.0.1:8420');
  assert.equal(selfOrigin('0.0.0.0', 8420), 'http://127.0.0.1:8420', 'a wildcard answers on loopback too');
  assert.equal(selfOrigin('::', 8420), 'http://127.0.0.1:8420', 'and so does the dual-stack wildcard');
  assert.equal(selfOrigin('192.168.1.50', 8420), 'http://192.168.1.50:8420', 'a specific bind has nothing on loopback');
  assert.equal(selfOrigin('fd00::5', 8420), 'http://[fd00::5]:8420', 'a v6 literal goes back in its brackets');
});

// A player matches a playlist entry to its programmes by the channel id, so the prefix has to be the
// same on both sides of the pair: renamed in one and not the other leaves every programme unattached,
// which reads as a guide that simply has nothing on (BRAND/B5).
test('the playlist and the guide agree on the tuner prefix', async () => {
  const app = Fastify();
  app.get('/api/epg', async () => ({ programmes: {} }));
  registerIptvOut(app, { prepare: () => ({ all: () => [{ id: 1, kind: 'tv', name: 'One', number: 1 }] }) }, () => null);
  const list = await app.inject({ url: '/iptv/playlist.m3u' });
  const epg = await app.inject({ url: '/iptv/epg.xml' });
  await app.close();
  assert.match(list.body, /#EXTINF:-1 tvg-id="videodyne\.1"/);
  assert.match(epg.body, /<channel id="videodyne\.1">/);
  assert.equal(/"wbtv\./.test(list.body + epg.body), false, 'no pre-rename channel id survives');
});

// A lineup that lists both a folder Horror and a Plex Horror shows only names, so the source travels with
// the channel in both the playlist entry and the guide's channel block (PLEX2/P4).
test('a channel built from a media server names its source to the tuner', async () => {
  const app = Fastify();
  app.get('/api/epg', async () => ({ programmes: {} }));
  const channels = [{ id: 4, kind: 'movie', name: 'Horror', number: 1000, source_name: 'Plex' }, { id: 5, kind: 'movie', name: 'Horror', number: 310 }];
  registerIptvOut(app, { prepare: () => ({ all: () => channels }) }, () => null);
  const list = await app.inject({ url: '/iptv/playlist.m3u' });
  const epg = await app.inject({ url: '/iptv/epg.xml' });
  await app.close();
  assert.match(list.body, /tvg-chno="1000" tvg-name="Horror \(Plex\)"/);
  assert.match(list.body, /tvg-chno="310" tvg-name="Horror"/);
  assert.match(epg.body, /<channel id="videodyne\.4"><display-name>Horror<\/display-name><display-name>Plex<\/display-name><display-name>1000<\/display-name>/);
  assert.match(epg.body, /<channel id="videodyne\.5"><display-name>Horror<\/display-name><display-name>310<\/display-name>/);
});

