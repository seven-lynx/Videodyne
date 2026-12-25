import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { SCHEMA } from '../src/db.js';
import { buildLookup, createLogoDownload, eligibleChannels, matchLogo, normalizeName, registerLogodl } from '../src/logodl.js';

// The station-logo download is a background job with a network edge, so every edge is injected: the
// index listing, the PNG bytes, the clock and the logo store. Nothing here binds a port, reaches
// GitHub or writes to the owner's config directory, and `whenIdle()` is the seam that lets a test
// wait for the job the route deliberately does not wait for.
//
// The fixture has one channel of each shape the rule cares about: a user's TV library, a YouTube
// library, an IPTV library, a starter pack, a live channel, a radio station, a roster channel with a
// `network`, and an existing logo. Only the first kind may be touched.

const FIXED = 1_700_000_000_000;
const GH = 'https://api.github.com/repos/tv-logo/tv-logos/contents/';
const RAW = 'https://raw.githubusercontent.com/tv-logo/tv-logos/main/';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
// The four listings the job reads, with the names the catalogue really carries: a country file ends in
// its country, and `misc/media` is the streaming services, which carry no suffix at all. The country
// folders live under `countries/` in the repository (the root lists `countries`, `misc` and
// `utilities`), which is why the mock serves `contents/countries/<slug>` and 404s the bare slug.
// The catalog duplicates several streaming services between `misc/media` and a country folder
// (`disney-plus.png` beside `disney-plus-us.png` and `disney-plus-uk.png`), and duplicates other
// networks only across country folders (`paramount-network-us.png` / `paramount-network-uk.png`);
// these are the twelve ambiguous bases measured against the owner library. `usa-network` is here on
// purpose as the name that does NOT exist - `usa-us.png` is what a strip of the word finds.
const LISTING = {
  'united-states': ['abc-us.png', 'abc-news-us.png', 'abc-news-hz-us.png', 'a-and-e-us.png', 'disney-plus-us.png',
    'national-geographic-us.png', 'the-cw-us.png', 'adult-swim-us.png', 'discovery-channel-us.png',
    'history-channel-us.png', 'hallmark-channel-us.png', 'sundance-tv-us.png', 'paramount-network-us.png',
    'usa-us.png', 'cbs-logo-white-us.png', 'tnt-us.png', 'hbo-max-us.png', 'paramount-plus-us.png',
    'amc-us.png', 'comedy-central-us.png', 'disney-channel-us.png', 'fox-us.png', 'starz-us.png',
    'syfy-us.png', 'tru-tv-us.png'],
  'united-kingdom': ['bbc-one-uk.png', 'channel-4-uk.png', 'itv-1-uk.png', 'sky-one-uk.png', 'itv-uk.png',
    'sky-atlantic-uk.png', 'disney-plus-uk.png', 'amc-uk.png', 'comedy-central-uk.png',
    'disney-channel-uk.png', 'fox-uk.png', 'paramount-network-uk.png', 'starz-uk.png', 'syfy-uk.png',
    'tru-tv-uk.png'],
  canada: ['cbc-ca.png', 'city-tv-ca.png', 'ctv-ca.png', 'history-channel-ca.png', 'adult-swim-ca.png',
    'disney-channel-ca.png'],
  'misc/media': ['apple-tv-plus.png', 'amazon-prime-video.png', 'amazon.png', 'hulu.png', 'max.png', 'hbo-max.png', 'netflix.png',
    'paramount-plus.png', 'peacock.png', 'disney-plus.png'],
};
// The repository path each listing is served from, and the cache group it fills.
const PATHS = {
  'countries/united-states': 'united-states',
  'countries/united-kingdom': 'united-kingdom',
  'countries/canada': 'canada',
  'misc/media': 'misc/media',
};
const slugOf = (path) => PATHS[path] || null;
const realRaw = (rel) => /^countries\/(?:united-states|united-kingdom|canada)\/[^/]+\.png$/.test(rel)
  || /^misc\/media\/[^/]+\.png$/.test(rel);

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const lib = db.prepare('INSERT INTO libraries (id,name,path,type) VALUES (?,?,?,?)');
  lib.run(1, 'TV', '/media/tv', 'tv');
  lib.run(2, 'YouTube', '/media/yt', 'youtube');
  lib.run(3, 'IPTV', '/media/iptv', 'iptv');
  lib.run(4, 'Starter', 'starter://pack', 'starter');
  const item = db.prepare('INSERT INTO items (id,library_id,kind,path,title,runtime) VALUES (?,?,?,?,?,?)');
  item.run(101, 1, 'episode', '/media/tv/a.mkv', 'A', 1200);
  item.run(102, 1, 'movie', '/media/tv/b.mkv', 'B', 5400);
  item.run(201, 2, 'clip', '/media/yt/c.mp4', 'C', 60);
  item.run(301, 3, 'episode', '/media/iptv/d.mkv', 'D', 1200);
  item.run(401, 4, 'movie', '/media/starter/e.mkv', 'E', 5400);
  const ch = db.prepare('INSERT INTO channels (id,key,kind,auto_name,enabled,item_count) VALUES (?,?,?,?,1,1)');
  ch.run(1, 'tv:studio:abc', 'tv', 'ABC');
  ch.run(2, 'tv:studio:netflix', 'tv', 'Netflix');
  ch.run(3, 'group:bbc', 'tv', 'BBC One');
  ch.run(4, 'tv:studio:disney', 'tv', 'Disney+');
  ch.run(5, 'live:1', 'live', 'BBC One Live');
  ch.run(6, 'group:youtube', 'clips', 'YouTube Stuff');
  ch.run(7, 'group:starter', 'movie', 'Starter Stuff');
  ch.run(8, 'radio:genre:jazz', 'radio', 'Cadence 103.2');
  ch.run(9, 'movie:genre:mystery', 'movie', 'Herringbone');
  db.prepare("INSERT INTO channels (id,key,kind,auto_name,enabled,item_count,network) VALUES (10,'tv:genre:horror','tv','Nightshade',1,1,'nightshade')").run();
  const link = db.prepare('INSERT INTO channel_items (channel_id,item_id) VALUES (?,?)');
  link.run(1, 101); link.run(2, 101); link.run(3, 101); link.run(4, 101);
  link.run(5, 301); link.run(6, 201); link.run(7, 401); link.run(8, 101); link.run(9, 102); link.run(10, 102);
  return db;
}

const tempCache = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-logos-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'tv-logos.json');
};

const writeIndex = (cacheFile, listing = LISTING, fetchedAt = FIXED) => {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify({ v: 3, fetchedAt, groups: listing }));
};

function fetcher(o = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push(url);
    if (url.startsWith(GH)) {
      if (o.indexError) throw new Error(o.indexError);
      const path = url.slice(GH.length).split('?')[0];
      const slug = slugOf(path);
      if (!slug) return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
      return { ok: true, status: 200, json: async () => (o.listing || LISTING)[slug].map((name) => ({ name, type: 'file' })) };
    }
    if (url.startsWith(RAW)) {
      if (!realRaw(url.slice(RAW.length))) return { ok: false, status: 404 };
      if (o.failOne && url.endsWith(`/${o.failOne}`)) return { ok: false, status: 500 };
      if (o.init) o.init(init);
      return { ok: true, status: 200, arrayBuffer: async () => PNG };
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fn, calls };
}

function makeDownloader(o = {}) {
  const saved = [];
  const written = o.written || new Set();
  const dl = createLogoDownload({
    now: () => FIXED,
    log: { warn() {} },
    ...o,
    hasLogo: o.hasLogo || ((id) => written.has(id)),
    save: o.save || ((id, buf, type) => { written.add(id); saved.push({ id, buf, type }); return true; }),
  });
  return { dl, saved, written };
}

test('names match the catalogue the way television names are written', () => {
  const lookup = buildLookup(LISTING);
  assert.equal(normalizeName('Disney+'), 'disney-plus');
  assert.equal(normalizeName('A&E'), 'a-and-e');
  assert.equal(normalizeName('ITV1'), 'itv1');
  assert.equal(matchLogo('ABC', lookup).file, 'abc-us.png');
  assert.equal(matchLogo('BBC One', lookup).file, 'bbc-one-uk.png');
  assert.equal(matchLogo('ITV1', lookup).file, 'itv-1-uk.png', 'compact matching is what finds itv-1');
  assert.equal(matchLogo('Channel 4', lookup).file, 'channel-4-uk.png');
  assert.equal(matchLogo('The CW', lookup).file, 'the-cw-us.png');
  assert.equal(matchLogo('CW', lookup).file, 'the-cw-us.png', 'the short name is an alias for the long one');
  assert.equal(matchLogo('Nat Geo', lookup).file, 'national-geographic-us.png');
  assert.equal(matchLogo('National Geographic', lookup).file, 'national-geographic-us.png');
  assert.equal(matchLogo('A&E', lookup).file, 'a-and-e-us.png');
  assert.equal(matchLogo('Disney+', lookup).file, 'disney-plus.png', 'the suffix-less misc/media copy wins over its country copies');
  assert.equal(matchLogo('City TV', lookup).file, 'city-tv-ca.png');
  assert.equal(matchLogo('Citytv', lookup).file, 'city-tv-ca.png');
  assert.equal(matchLogo('Netflix', lookup).file, 'netflix.png', 'a streaming service matches from misc/media');
  // A horizontal variant is a different key, never the canonical file.
  assert.equal(matchLogo('ABC News', lookup).file, 'abc-news-us.png');
});

test('every real network in the catalogue matches, the streaming services included', () => {
  const lookup = buildLookup(LISTING);
  const found = (name) => matchLogo(name, lookup)?.file ?? null;
  // The services live in `misc/media` and carry no country suffix, which is why a library full of them
  // matched nothing before: the index never asked for that folder, and the suffix rule refused it.
  assert.equal(found('Apple TV+'), 'apple-tv-plus.png');
  assert.equal(found('AppleTV'), 'apple-tv-plus.png', 'a studio tag writes it as one word');
  assert.equal(found('Netflix'), 'netflix.png');
  assert.equal(found('Hulu'), 'hulu.png');
  assert.equal(found('Max'), 'max.png');
  assert.equal(found('HBO Max'), 'hbo-max.png', 'the misc/media copy wins over hbo-max-us.png');
  assert.equal(found('Prime Video'), 'amazon-prime-video.png', 'the tag says the service, the file says the store');
  assert.equal(found('Amazon Prime Video'), 'amazon-prime-video.png');
  assert.equal(found('Disney+'), 'disney-plus.png', 'the misc/media copy wins over its US and UK copies');
  assert.equal(found('Paramount+'), 'paramount-plus.png', 'the misc/media copy wins over paramount-plus-us.png');
  assert.equal(found('Peacock'), 'peacock.png');
  // The catalogue spells these with a word a tag drops, or without one a tag keeps.
  assert.equal(found('Discovery'), 'discovery-channel-us.png');
  assert.equal(found('History Canada'), 'history-channel-ca.png');
  assert.equal(found('History'), null, 'history-channel is in US and CA, and the name says neither');
  assert.equal(found('Hallmark'), 'hallmark-channel-us.png');
  assert.equal(found('Sundance'), 'sundance-tv-us.png');
  assert.equal(found('Adult Swim'), null, 'adult-swim is in US and CA, and the name says neither');
  assert.equal(found('Paramount Network'), null, 'paramount-network is in US and UK, and the name says neither');
  assert.equal(found('USA Network'), 'usa-us.png', 'usa-network-us.png does not exist, so the strip finds usa');
  assert.equal(found('USA'), 'usa-us.png');
  // A name that is nowhere is still nowhere, and nothing is guessed.
  assert.equal(found('A Studio Nobody Televises'), null);
});

test('a base in two countries is skipped unless the name says which one', () => {
  const both = buildLookup({ 'united-states': ['cbc-us.png'], canada: ['cbc-ca.png'] });
  assert.equal(matchLogo('Foo', buildLookup({ 'united-states': ['foo-us.png'], canada: ['foo-ca.png'] })), null);
  assert.equal(matchLogo('CBC', both).file, 'cbc-ca.png');
  assert.equal(matchLogo('CBC', buildLookup({ 'united-states': ['cbc-us.png'] })).file, 'cbc-us.png');
});

test('the streaming-service copy wins over a country duplicate, while a base only in two countries stays unmatched', () => {
  const lookup = buildLookup(LISTING);
  // The twelve ambiguous bases from the measured owner library: three are in misc/media as well as a
  // country listing, nine are only in two or more country listings.
  for (const [name, file] of [['Disney+', 'disney-plus.png'], ['HBO Max', 'hbo-max.png'], ['Paramount+', 'paramount-plus.png']]) {
    const hit = matchLogo(name, lookup);
    assert.equal(hit.file, file, `${name} takes the suffix-less copy`);
    assert.equal(hit.slug, 'misc/media');
    assert.equal(hit.dir, 'misc/media');
    assert.equal(hit.cc, '');
  }
  for (const name of ['Adult Swim', 'AMC', 'Comedy Central', 'Disney Channel', 'FOX', 'Paramount Network', 'STARZ', 'SYFY', 'truTV']) {
    assert.equal(matchLogo(name, lookup), null, `${name} exists only in country folders and the name says none`);
  }
});

test('a sub-brand gets its parent mark, a direct match carries no via, an unlisted name stays null', () => {
  const lookup = buildLookup(LISTING);
  const parent = matchLogo('CBS All Access', lookup);
  assert.equal(parent.file, 'cbs-logo-white-us.png');
  assert.equal(parent.via, 'parent');
  assert.equal(matchLogo('ABC', lookup).file, 'abc-us.png');
  assert.equal(matchLogo('ABC', lookup).via, undefined, 'a direct match never carries via');
  // The measured (a) spellings: the catalog carries the file under another base.
  assert.equal(matchLogo('ABC (US)', lookup).file, 'abc-us.png');
  assert.equal(matchLogo('CBS', lookup).file, 'cbs-logo-white-us.png');
  assert.equal(matchLogo('History Canada', lookup).file, 'history-channel-ca.png', 'the name says Canada, so the hint picks the CA file');
  assert.equal(matchLogo('Sky Atlantic (UK)', lookup).file, 'sky-atlantic-uk.png');
  assert.equal(matchLogo('TNT (US)', lookup).file, 'tnt-us.png');
  // The measured (b) parents.
  assert.equal(matchLogo('Amazon Freevee', lookup).file, 'amazon.png');
  assert.equal(matchLogo('Amazon Freevee', lookup).via, 'parent');
  assert.equal(matchLogo('ITVX', lookup).file, 'itv-uk.png');
  assert.equal(matchLogo('ITVX', lookup).via, 'parent');
  assert.equal(matchLogo('Space', lookup).file, 'ctv-ca.png');
  assert.equal(matchLogo('Space', lookup).via, 'parent');
  // No table row, no match: nothing is guessed.
  assert.equal(matchLogo('CBS All Access Plus', lookup), null);
});

test('only the owner’s own library channels are eligible', () => {
  const db = fixture();
  const rows = eligibleChannels(db);
  assert.deepEqual(rows.map((c) => c.id), [1, 2, 3, 4, 9]);
  assert.deepEqual(rows.map((c) => c.name), ['ABC', 'Netflix', 'BBC One', 'Disney+', 'Herringbone']);
  assert.equal(rows.some((c) => c.id === 10), false, 'a roster brand keeps its own art');
});

test('a run downloads the matches, keeps an existing logo and skips optional channels', async (t) => {
  const cacheFile = tempCache(t);
  const db = fixture();
  const { fn, calls } = fetcher();
  const written = new Set();
  const { dl, saved } = makeDownloader({ cacheFile, written, fetch: fn, hasLogo: (id) => id === 4 || written.has(id) });
  assert.equal(dl.status(db).candidates, 4, 'Disney+ already has a logo');
  const started = dl.start(db);
  assert.deepEqual({ started: started.started, total: started.total }, { started: true, total: 4 });
  await dl.whenIdle();
  const s = dl.status(db);
  assert.equal(s.phase, 'done');
  assert.equal(s.added, 3);
  assert.equal(s.parent, 0, 'no channel here used a parent brand');
  assert.equal(s.unmatched, 1);
  assert.equal(s.failed, 0);
  assert.equal(s.done, 4);
  assert.deepEqual(saved.map((x) => x.id).sort(), [1, 2, 3]);
  assert.equal(saved[0].type, 'image/png');
  assert.equal(calls.filter((u) => u.startsWith(GH)).length, 4, 'a listing per group, the services included');
  assert.equal(calls.filter((u) => u.startsWith(RAW)).length, 3);
  assert.deepEqual(calls.filter((u) => u.startsWith(GH)).sort(), [
    `${GH}countries/canada?ref=main`,
    `${GH}countries/united-kingdom?ref=main`,
    `${GH}countries/united-states?ref=main`,
    `${GH}misc/media?ref=main`,
  ], 'the country listings are under countries/, the services under misc/media');
  assert.deepEqual(calls.filter((u) => u.startsWith(RAW)).sort(), [
    `${RAW}countries/united-kingdom/bbc-one-uk.png`,
    `${RAW}countries/united-states/abc-us.png`,
    `${RAW}misc/media/netflix.png`,
  ], 'a raw file is fetched from the same repository path as its listing');
  assert.equal(s.candidates, 1, 'Herringbone is still missing');
  assert.ok(fs.existsSync(cacheFile), 'the index is cached for the next run');
});

test('a parent match is counted in the job status', async (t) => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO libraries (id,name,path,type) VALUES (?,?,?,?)').run(1, 'TV', '/media/tv', 'tv');
  db.prepare('INSERT INTO items (id,library_id,kind,path,title,runtime) VALUES (?,?,?,?,?,?)').run(101, 1, 'episode', '/media/tv/a.mkv', 'A', 1200);
  db.prepare('INSERT INTO channels (id,key,kind,auto_name,enabled,item_count) VALUES (?,?,?,?,1,1)').run(1, 'tv:studio:cbs all access', 'tv', 'CBS All Access');
  db.prepare('INSERT INTO channel_items (channel_id,item_id) VALUES (?,?)').run(1, 101);
  const cacheFile = tempCache(t);
  const { fn } = fetcher();
  const { dl } = makeDownloader({ cacheFile, fetch: fn, hasLogo: () => false });
  assert.equal(dl.status(db).parent, 0, 'the idle status carries the parent count');
  dl.start(db);
  await dl.whenIdle();
  const s = dl.status(db);
  assert.equal(s.phase, 'done');
  assert.equal(s.added, 1);
  assert.equal(s.parent, 1, 'the one logo came from the parent table');
  assert.equal(s.unmatched, 0);
});

test('one failed download does not stop the others', async (t) => {
  const cacheFile = tempCache(t);
  const { fn } = fetcher({ failOne: 'bbc-one-uk.png' });
  const { dl, saved } = makeDownloader({ cacheFile, fetch: fn, hasLogo: (id) => id === 4 });
  dl.start(fixture());
  await dl.whenIdle();
  const s = dl.status();
  assert.equal(s.phase, 'done');
  assert.equal(s.added, 2);
  assert.equal(s.failed, 1);
  assert.equal(s.unmatched, 1);
  assert.deepEqual(saved.map((x) => x.id), [1, 2]);
});

test('a channel with no match is named, not only counted', async (t) => {
  const cacheFile = tempCache(t);
  const { fn } = fetcher();
  const { dl } = makeDownloader({ cacheFile, fetch: fn, hasLogo: (id) => id === 4 });
  dl.start(fixture());
  await dl.whenIdle();
  const s = dl.status();
  assert.equal(s.unmatched, 1);
  assert.deepEqual(s.unmatchedNames, ['Herringbone'], 'the panel can say which channel needs a logo by hand');
});

test('no cache and no network is an error the UI can show', async (t) => {
  const cacheFile = tempCache(t);
  const { fn } = fetcher({ indexError: 'offline' });
  const { dl } = makeDownloader({ cacheFile, fetch: fn, hasLogo: () => false });
  dl.start(fixture());
  await dl.whenIdle();
  const s = dl.status();
  assert.equal(s.phase, 'error');
  assert.match(s.error, /could not reach tv-logos/);
  assert.equal(s.added, 0);
});

test('a stale cache is still usable when GitHub is unreachable', async (t) => {
  const cacheFile = tempCache(t);
  writeIndex(cacheFile, LISTING, FIXED - 8 * 24 * 60 * 60 * 1000);
  const { fn } = fetcher({ indexError: 'offline' });
  const { dl, saved } = makeDownloader({ cacheFile, fetch: fn, hasLogo: (id) => id === 4 });
  dl.start(fixture());
  await dl.whenIdle();
  assert.equal(dl.status().phase, 'done');
  assert.equal(saved.length, 3);
});

test('a fresh cache means no listing request at all', async (t) => {
  const cacheFile = tempCache(t);
  writeIndex(cacheFile, LISTING, FIXED);
  const { fn, calls } = fetcher({ indexError: 'must not be called' });
  const { dl } = makeDownloader({ cacheFile, fetch: fn, hasLogo: (id) => id === 4 });
  dl.start(fixture());
  await dl.whenIdle();
  assert.equal(dl.status().phase, 'done');
  assert.equal(calls.filter((u) => u.startsWith(GH)).length, 0);
});

test('cancel stops a job in flight and reports it as cancelled', async (t) => {
  const cacheFile = tempCache(t);
  const slow = async (url, init = {}) => {
    if (url.startsWith(GH)) {
      const slug = slugOf(url.slice(GH.length).split('?')[0]);
      if (!slug) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => LISTING[slug].map((name) => ({ name, type: 'file' })) };
    }
    return new Promise((resolve, reject) => {
      const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      if (init.signal?.aborted) abort();
      else init.signal?.addEventListener('abort', abort, { once: true });
    });
  };
  const { dl } = makeDownloader({ cacheFile, fetch: slow, hasLogo: () => false });
  dl.start(fixture());
  for (let i = 0; i < 40 && dl.status().phase !== 'download'; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(dl.status().phase, 'download');
  assert.equal(dl.cancel().cancelled, true);
  await dl.whenIdle();
  assert.equal(dl.status().phase, 'cancelled');
  assert.equal(dl.cancel().cancelled, false);
});

test('the three routes start, report and cancel the same job', async (t) => {
  const cacheFile = tempCache(t);
  const { fn } = fetcher();
  const written = new Set();
  const { dl } = makeDownloader({ cacheFile, written, fetch: fn, hasLogo: (id) => id === 4 || written.has(id) });
  const app = Fastify();
  registerLogodl(app, fixture(), { downloader: dl });
  t.after(() => app.close());
  const idle = await app.inject({ method: 'GET', url: '/api/channels/logos' });
  assert.equal(idle.statusCode, 200);
  assert.equal(idle.json().phase, 'idle');
  assert.equal(idle.json().parent, 0);
  assert.equal(idle.json().candidates, 4);
  const started = await app.inject({ method: 'POST', url: '/api/channels/logos' });
  assert.deepEqual(started.json(), { started: true, total: 4 });
  await dl.whenIdle();
  const done = await app.inject({ method: 'GET', url: '/api/channels/logos' });
  assert.equal(done.json().phase, 'done');
  assert.equal(done.json().added, 3);
  assert.equal(done.json().candidates, 1);
  const cancel = await app.inject({ method: 'POST', url: '/api/channels/logos/cancel' });
  assert.deepEqual(cancel.json(), { cancelled: false });
});


