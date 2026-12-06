import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDb, setSettings } from '../src/db.js';
import { scanYoutubeLibrary, libraryGenres } from '../src/youtube.js';
import { warmFacts, collectFacts } from '../src/popup-sources.js';
import { readFacts, factKey, popupSubtitle } from '../src/popups.js';

// The pop-up facts on a channel that streams from YouTube rather than a folder: the item has no year
// (`src/youtube.js` stores NULL, because an upload date is not a release date) and no `.nfo` beside it,
// so the whole fact set hangs off the artist split out of the upload title. This is the half a folder
// library cannot prove, and the one an owner notices: a curator channel that never says anything.
//
// Everything outside the process is injected - yt-dlp, the three services - so nothing here needs a
// network, a key or a day of waiting.

const CHANNEL = 'https://www.youtube.com/@SMTOWN';
const LISTING = { entries: [{ id: 'aaaaaaaaaaa', title: 'Aespa - Supernova (Official Video)', duration: 200 }] };

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-mvpop-'));
  const db = openDb(dir);
  return { db, dir, done: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** One recording that is an official video, pointing at a Wikidata entity with an English article. */
const RECORDINGS = {
  recordings: [{
    id: 'b1a2c3d4-0000-0000-0000-000000000001',
    'artist-credit': [{ name: 'Aespa' }],
    releases: [{ date: '2024-05-13', 'release-group': { 'secondary-types': ['Music Video'] } }],
    relations: [{ type: 'music video', url: { resource: 'https://www.wikidata.org/wiki/Q12345' } }],
  }],
};
const ENTITY = { entities: { Q12345: { claims: {}, sitelinks: { enwiki: { title: 'Supernova (Aespa song)' } } } } };
const PROSE = 'Supernova is a song recorded by the South Korean girl group Aespa, released on 13 May 2024 by SM Entertainment.';

const mockFetch = (calls) => async (url) => {
  calls.push(String(url));
  const body = String(url).includes('/ws/2/recording') ? RECORDINGS
    : String(url).includes('Special:EntityData') ? ENTITY
      : String(url).includes('prop=extracts') ? { query: { pages: { 1: { extract: PROSE } } } }
        : null;
  return body ? { ok: true, json: async () => body } : { ok: false, status: 404, json: async () => ({}) };
};

test('a video from a curator channel gets its facts, and the burn-in writes the .ass', async () => {
  const { db, dir, done } = fresh();
  try {
    setSettings(db, { popupsEnabled: true, minChannelMinutes: 1 });
    const lib = db.prepare("INSERT INTO libraries(name,path,type,genres) VALUES('Hallyu',?,'youtube_music',?)").run(CHANNEL, JSON.stringify(['k-pop']));
    const row = db.prepare('SELECT * FROM libraries WHERE id=?').get(Number(lib.lastInsertRowid));
    await scanYoutubeLibrary(db, row, {}, { exec: async () => ({ code: 0, out: JSON.stringify(LISTING), err: '' }), kind: 'musicvideo', genres: libraryGenres(row), splitArtist: true });

    const item = db.prepare("SELECT artist,title,year,path,runtime FROM items WHERE kind='musicvideo'").get();
    assert.equal(item.artist, 'Aespa', 'the artist came out of the upload title');
    assert.equal(item.year, null, 'a YouTube item has no release year, and that is the case that has to work');

    const calls = [];
    const meta = { artist: item.artist, title: item.title, year: item.year, stored: item.path, runtime: item.runtime };
    const written = await warmFacts(db, meta, {
      fetchImpl: mockFetch(calls), gapMs: 0,
      wikidataBase: 'https://www.wikidata.org', wikipediaBase: 'https://en.wikipedia.org',
    });
    assert.equal(written.status, 'hit', 'the sources answered with a fact');
    assert.deepEqual(calls.map((u) => new URL(u).host), ['musicbrainz.org', 'www.wikidata.org', 'en.wikipedia.org'],
      'MusicBrainz first, then the entity it named, then the article: never a title search');

    assert.equal(readFacts(db, factKey(meta)).status, 'hit', 'and it is cached for the next airing');

    const out = path.join(dir, 'popups');
    const file = popupSubtitle(db, meta, { enabled: true, dir: out, W: 1280, H: 720, font: 'DejaVu Sans', lead: 'Studio note: ' });
    assert.ok(file && fs.existsSync(file), 'a video with facts gets an .ass to burn');
    const ass = fs.readFileSync(file, 'utf8');
    assert.match(ass, /Dialogue: 0,/, 'the file carries at least one timed line');
    assert.match(ass, /Supernova is a song recorded/, 'and the fact the sources gave');
    assert.match(ass, /PlayResX: 1280/, 'laid out for the configured frame');
  } finally { done(); }
});

test('a track with nothing to say leaves the video exactly as it is', async () => {
  const { db, dir, done } = fresh();
  try {
    const meta = { artist: 'Nobody At All', title: 'Nothing To Say', year: null, stored: 'yt:bbbbbbbbbbb', runtime: 200 };
    const silent = await collectFacts(meta, {
      fetchImpl: async () => ({ ok: true, json: async () => ({ recordings: [] }) }), gapMs: 0,
    });
    assert.equal(silent.status, 'miss');
    assert.equal(popupSubtitle(db, meta, { enabled: true, dir: path.join(dir, 'p'), W: 1280, H: 720 }), null,
      'no cache row means no filter, and the video starts at once');
  } finally { done(); }
});

test('two official videos for one song is a miss, not a guess', async () => {
  const two = {
    recordings: RECORDINGS.recordings.concat([{
      ...RECORDINGS.recordings[0],
      id: 'b1a2c3d4-0000-0000-0000-000000000002',
    }]),
  };
  const picked = await collectFacts({ artist: 'Aespa', title: 'Supernova', year: null, stored: 'yt:aaaaaaaaaaa' }, {
    fetchImpl: async () => ({ ok: true, json: async () => two }), gapMs: 0,
  });
  assert.equal(picked.mbId, null, 'nothing separates them, so nothing is claimed');
  assert.equal(picked.status, 'miss');
});
