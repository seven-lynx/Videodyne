import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setSettings } from '../src/db.js';
import { ANTENNA_CHIP, CUSTOM_CHIP, SIGNATURE_CHIP, inferChannels, syncLiveChannels } from '../src/channels.js';
import { installAntenna } from '../src/iptv.js';

// Setup > Libraries installs a place rather than a list: the country, the broadcast area (a state or
// province) or the city the owner lives in. That install is one `iptv` library stamped
// `libraries.antenna`, and the stamp is what makes its channels different from any other playlist's - they
// wear the `Antenna` chip, and they are all switched on instead of the first 80 (`syncLiveChannels`).
// The playlist is read through an injected fetch, so nothing here needs the network.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-antenna-'));
const db = () => {
  const d = openDb(fs.mkdtempSync(path.join(dir, 'db-')));
  setSettings(d, { minChannelMinutes: 1 });
  return d;
};
const PLACE = {
  us: { code: 'us', name: 'United States', level: 'country', parent: null, flag: '🇺🇸' },
  ca: { code: 'us-ca', name: 'California', level: 'subdivision', parent: 'us', flag: null },
  lax: { code: 'uslax', name: 'Los Angeles', level: 'city', parent: 'us-ca', flag: null },
};
/** A channel list of `n` entries, as iptv-org publishes one. */
const playlistOf = (n, prefix = 'ch') => ['#EXTM3U',
  ...Array.from({ length: n }, (_, i) => `#EXTINF:-1,${prefix} ${i + 1}\nhttps://example.test/${prefix}${i + 1}.m3u8`)].join('\n');
const fetchOf = (text) => async () => ({ ok: true, status: 200, text: async () => text });
const live = (d) => d.prepare("SELECT auto_name, grp, enabled FROM channels WHERE kind='live' ORDER BY number").all();

test('installing a city mirrors its playlist into one Antenna source', async () => {
  const d = db();
  const lib = await installAntenna(d, PLACE.lax, { doFetch: fetchOf(playlistOf(2)) });
  assert.equal(lib.type, 'iptv');
  assert.equal(lib.antenna, 'uslax', 'the source does not remember the place it was installed for');
  assert.equal(lib.name, 'Antenna · Los Angeles');
  assert.equal(lib.path, 'https://iptv-org.github.io/iptv/cities/uslax.m3u');
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM live_streams WHERE library_id=?').get(lib.id).n, 2);
  syncLiveChannels(d);
  const channels = live(d);
  assert.deepEqual(channels.map((c) => c.grp), [ANTENNA_CHIP, ANTENNA_CHIP]);
  assert.deepEqual(channels.filter((c) => c.enabled === 0), [], 'an antenna channel did not start switched on');
});

test('pressing Install again refreshes that source instead of adding a second', async () => {
  const d = db();
  const first = await installAntenna(d, PLACE.lax, { doFetch: fetchOf(playlistOf(2)) });
  const again = await installAntenna(d, PLACE.lax, { doFetch: fetchOf(playlistOf(3)) });
  assert.equal(again.id, first.id);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM libraries WHERE type='iptv'").get().n, 1, 'a second source appeared');
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM live_streams').get().n, 3, 'the refresh did not follow the playlist');
});

test('a playlist already added by hand is adopted, and keeps the name the owner gave it', async () => {
  const d = db();
  const id = Number(d.prepare("INSERT INTO libraries(name,path,type) VALUES('My US list','https://iptv-org.github.io/iptv/countries/us.m3u','iptv')").run().lastInsertRowid);
  const lib = await installAntenna(d, PLACE.us, { doFetch: fetchOf(playlistOf(1)) });
  assert.equal(lib.id, id, 'the install added a source beside the one at that address');
  assert.equal(lib.name, 'My US list', 'the owner\'s name was overwritten');
  assert.equal(lib.antenna, 'us');
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 1);
});

test('a playlist that cannot be read leaves no source behind', async () => {
  const d = db();
  await assert.rejects(() => installAntenna(d, PLACE.ca, { doFetch: async () => ({ ok: false, status: 404, text: async () => '' }) }),
    /HTTP 404/);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM libraries').get().n, 0, 'a failed install left a source in Live TV');
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM live_streams').get().n, 0);
});


test('an antenna source is not capped at the first 80 working channels', async () => {
  const d = db();
  await installAntenna(d, PLACE.us, { doFetch: fetchOf(playlistOf(81)) });
  syncLiveChannels(d);
  assert.equal(live(d).filter((c) => c.enabled === 1).length, 81, 'the antenna source was capped');
  // the same size of list added as an ordinary playlist is capped, which is the rule the antenna is an exception to
  const plain = Number(d.prepare("INSERT INTO libraries(name,path,type) VALUES('Stations','http://example.test/plain.m3u','iptv')").run().lastInsertRowid);
  for (let i = 1; i <= 81; i++) {
    d.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'Station',?,'','hls')").run(plain, `https://example.test/p${i}.m3u8`);
  }
  syncLiveChannels(d);
  const plainOn = d.prepare("SELECT COUNT(*) AS n FROM channels c WHERE c.kind='live' AND c.enabled=1 AND c.auto_name='Station'").get().n;
  assert.equal(plainOn, 0, 'a plain 81-stream playlist started switched on');
  assert.equal(live(d).filter((c) => c.enabled === 1).length, 81, 'the plain playlist disturbed the antenna source');
});

test('the Antenna chip wins over Signature and Custom, and an ordinary playlist keeps neither', async () => {
  const d = db();
  const pack = Number(d.prepare("INSERT INTO libraries(name,path,type) VALUES('NASA TV','starter://nasa','starter')").run().lastInsertRowid);
  d.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'NASA TV','https://example.test/nasa.m3u8','','hls')").run(pack);
  const picked = Number(d.prepare("INSERT INTO libraries(name,path,type,live_pick) VALUES('City','http://example.test/city.m3u','iptv',?)").run(JSON.stringify(['https://example.test/fox.m3u8'])).lastInsertRowid);
  d.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'Fox','https://example.test/fox.m3u8','','hls')").run(picked);
  const plain = Number(d.prepare("INSERT INTO libraries(name,path,type) VALUES('Stations','http://example.test/stations.m3u','iptv')").run().lastInsertRowid);
  d.prepare("INSERT INTO live_streams(library_id,name,url,grp,src_kind) VALUES(?,'Some Station','https://example.test/s.m3u8','','hls')").run(plain);
  await installAntenna(d, PLACE.us, { doFetch: fetchOf(playlistOf(1)) });
  syncLiveChannels(d);
  const grp = (name) => d.prepare("SELECT grp FROM channels WHERE kind='live' AND auto_name=?").get(name)?.grp;
  assert.equal(grp('NASA TV'), SIGNATURE_CHIP, "a pack's own stream lost Signature");
  assert.equal(grp('Fox'), CUSTOM_CHIP, 'a stream picked out of a playlist lost Custom');
  assert.equal(grp('Some Station'), null, 'an ordinary playlist channel grew a chip');
  assert.equal(grp('ch 1'), ANTENNA_CHIP, 'the antenna source did not get its own chip');
});

test('a re-plan leaves the Antenna chip on a live channel', async () => {
  const d = db();
  await installAntenna(d, PLACE.us, { doFetch: fetchOf(playlistOf(1)) });
  inferChannels(d); // the sweep that clears a chip with nothing behind it skips live channels
  syncLiveChannels(d);
  assert.equal(live(d)[0].grp, ANTENNA_CHIP, 'a re-plan dropped the antenna chip');
});
