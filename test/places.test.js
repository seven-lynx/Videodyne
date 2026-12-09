import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CATALOGUE_FILE, PLAYLISTS_URL, loadPlaces, parsePlaces, placeByCode, playlistUrl } from '../src/places.js';

// Setup > Libraries installs a place's channels: a country, a broadcast area (an ISO 3166-2 subdivision, so a
// US state or a Spanish province) or a city. The catalogue is iptv-org's `PLAYLISTS.md`, whose "grouped by
// country" section is an indented list of links - so the indent is the tree, the URL says the level, and
// every line is a playlist that exists. These tests pin the parse, the address it builds from an entry, and
// the month-long cache that keeps the picker answering on a box that is offline.
const DOC = [
  '## Playlists',
  '### Grouped by category',
  '<tr><td>News</td><td align="right">1067</td><td nowrap><code>https://iptv-org.github.io/iptv/categories/news.m3u</code></td></tr>',
  '### Grouped by country',
  '- 🇧🇴 Bolivia <code>https://iptv-org.github.io/iptv/countries/bo.m3u</code>',
  '  - Cochabamba <code>https://iptv-org.github.io/iptv/subdivisions/bo-c.m3u</code>',
  '    - Cochabamba <code>https://iptv-org.github.io/iptv/cities/bocbb.m3u</code>',
  '  - La Paz <code>https://iptv-org.github.io/iptv/subdivisions/bo-l.m3u</code>',
  '    - El Alto <code>https://iptv-org.github.io/iptv/cities/boalt.m3u</code>',
  '- 🇸🇬 Singapore <code>https://iptv-org.github.io/iptv/countries/sg.m3u</code>',
  '  - Singapore <code>https://iptv-org.github.io/iptv/cities/sgsin.m3u</code>',
  '- 🇺🇸 United States <code>https://iptv-org.github.io/iptv/countries/us.m3u</code>',
  '  - California <code>https://iptv-org.github.io/iptv/subdivisions/us-ca.m3u</code>',
  '    - Los Angeles <code>https://iptv-org.github.io/iptv/cities/uslax.m3u</code>',
  '',
].join('\r\n'); // the real file is CRLF, and a stray \r must not end up in a name
const places = parsePlaces(DOC);
const codes = (level) => places.filter((p) => p.level === level).map((p) => p.code).sort();

test('the index answers countries, broadcast areas and cities, and nothing else in it', () => {
  assert.deepEqual(codes('country'), ['bo', 'sg', 'us']);
  assert.deepEqual(codes('subdivision'), ['bo-c', 'bo-l', 'us-ca']);
  assert.deepEqual(codes('city'), ['boalt', 'bocbb', 'sgsin', 'uslax']);
  assert.equal(places.length, 10, 'the fixture holds ten playlists');
  assert.equal(placeByCode(places, 'news'), null, 'a category row of the same document became a place');
  assert.equal(placeByCode(null, 'us'), null);
});

test('the indent is the tree: a city belongs to its area, or to its country when it has none', () => {
  assert.equal(placeByCode(places, 'us-ca').parent, 'us');
  assert.equal(placeByCode(places, 'uslax').parent, 'us-ca');
  assert.equal(placeByCode(places, 'sgsin').parent, 'sg', 'a city-state lost the country it hangs under');
  assert.equal(placeByCode(places, 'us').parent, null);
});

test("a country's flag is its own field, not part of the name the guide shows", () => {
  assert.equal(placeByCode(places, 'us').name, 'United States');
  assert.equal(placeByCode(places, 'us').flag, '🇺🇸');
  assert.equal(placeByCode(places, 'us-ca').flag, null);
test('an address is built from the entry, and a code that is not a place builds nothing', () => {
  assert.equal(playlistUrl(placeByCode(places, 'us')), 'https://iptv-org.github.io/iptv/countries/us.m3u');
  assert.equal(playlistUrl(placeByCode(places, 'us-ca')), 'https://iptv-org.github.io/iptv/subdivisions/us-ca.m3u');
  assert.equal(playlistUrl(placeByCode(places, 'uslax')), 'https://iptv-org.github.io/iptv/cities/uslax.m3u');
  for (const junk of [{ level: 'country', code: '../x' }, { level: 'country', code: 'US' }, { level: 'city', code: '' },
    { level: 'region', code: 'us' }, { code: 'us' }, null]) {
    assert.equal(playlistUrl(junk), null, `${JSON.stringify(junk)} became an address`);
  }
});

test("the catalogue is iptv-org's own index of the playlists that exist", () => {
  assert.equal(PLAYLISTS_URL, 'https://raw.githubusercontent.com/iptv-org/iptv/master/PLAYLISTS.md');
  assert.equal(CATALOGUE_FILE, 'iptv-places.json');
});

test('the catalogue is fetched once and read from the config dir after that', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-places-'));
  let hits = 0;
  const doFetch = async () => { hits++; return { ok: true, status: 200, text: async () => DOC }; };
  const first = await loadPlaces({ doFetch, dir });
  assert.equal(hits, 1);
  assert.equal(first.cached, false);
  assert.equal(first.entries.length, 10);
  assert.ok(fs.existsSync(path.join(dir, CATALOGUE_FILE)), 'the catalogue was not kept in the config dir');
  const second = await loadPlaces({ doFetch, dir });
  assert.equal(hits, 1, 'a copy under a month old was fetched again');
  assert.equal(second.cached, true);
  const forced = await loadPlaces({ doFetch, dir, refresh: true });
  assert.equal(hits, 2, 'refresh did not reach iptv-org');
  assert.equal(forced.cached, false);
});

test('a fetch that fails answers the copy on disk and says it is stale', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-places-stale-'));
  await loadPlaces({ doFetch: async () => ({ ok: true, status: 200, text: async () => DOC }), dir });
  const stale = await loadPlaces({ doFetch: async () => { throw new Error('offline'); }, dir, refresh: true });
  assert.equal(stale.stale, true);
  assert.equal(stale.entries.length, 10, 'the offline copy was thrown away');
});

test('with nothing on disk a failed fetch is an error that names what it read', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-places-none-'));
  await assert.rejects(() => loadPlaces({ doFetch: async () => ({ ok: false, status: 503, text: async () => '' }), dir }),
    /could not read the iptv-org playlist index \(HTTP 503\)/);
  assert.equal(fs.readdirSync(dir).length, 0, 'a failed fetch left a file behind');
});

  assert.equal(placeByCode(places, 'uslax').name, 'Los Angeles');
});
