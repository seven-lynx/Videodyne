import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/db.js';
import { emptyWhy } from '../src/channels.js';

// An empty channel used to draw a bare `0`, and four different faults all produced it: a stream the health
// pass found dead, a source the owner switched off, a source scanned but never probed, and a source with
// nothing scanned at all. Each has its own fix, so Setup has to say which one it is looking at. These cases
// drive `emptyWhy()` against a throwaway database - no port, no ffmpeg, no config - because the sentence is
// computed from rows the planner and the health pass already wrote.
const fresh = () => {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  return db;
};

const library = (db, { id = 1, enabled = 1, group = null } = {}) => {
  db.prepare('INSERT INTO libraries(id,name,path,type,enabled,channel_group) VALUES(?,?,?,?,?,?)')
    .run(id, `Lib ${id}`, `/media/${id}`, 'movies', enabled, group);
  return id;
};

const item = (db, { libraryId = 1, probed = 1, n = 1 }) => {
  for (let i = 0; i < n; i += 1) {
    db.prepare('INSERT INTO items(library_id,kind,path,probed) VALUES(?,?,?,?)')
      .run(libraryId, 'movie', `/media/${libraryId}/f${i}.mkv`, probed);
  }
};

const channel = (db, { id, key, kind = 'movie', items = 0 }) => {
  db.prepare('INSERT INTO channels(id,key,kind,auto_name,item_count) VALUES(?,?,?,?,?)')
    .run(id, key, kind, `Chan ${id}`, items);
  return id;
};

test('a live stream the health pass found dead says when it was last checked', () => {
  const db = fresh();
  library(db);
  const id = channel(db, { id: 1, key: 'live:7', kind: 'live' });
  // `checked` is `Date.now()` (`src/iptv.js:286`), not seconds - a wrong unit reads as 1970 in the cell
  db.prepare('INSERT INTO live_streams(library_id,url,alive,checked,channel_id) VALUES(?,?,?,?,?)')
    .run(1, 'https://example.invalid/live.m3u8', 0, Date.UTC(2026, 11, 16, 3, 55), id);
  assert.equal(emptyWhy(db).get(id), 'stream down since 2026-12-16 03:55 UTC');
});

test('a stream whose source is switched off blames the source, not the stream', () => {
  const db = fresh();
  library(db, { enabled: 0 });
  const id = channel(db, { id: 1, key: 'live:7', kind: 'live' });
  db.prepare('INSERT INTO live_streams(library_id,url,alive,checked,channel_id) VALUES(?,?,?,?,?)')
    .run(1, 'https://example.invalid/live.m3u8', 0, Date.now(), id);
  assert.equal(emptyWhy(db).get(id), 'library off');
});

test('a stream nothing has checked yet says so rather than reading dead', () => {
  const db = fresh();
  library(db);
  const id = channel(db, { id: 1, key: 'live:7', kind: 'live' });
  db.prepare('INSERT INTO live_streams(library_id,url,alive,checked,channel_id) VALUES(?,?,?,?,?)')
    .run(1, 'https://example.invalid/live.m3u8', null, null, id);
  assert.equal(emptyWhy(db).get(id), 'not checked yet');
});

test('a scheduled channel whose source library holds items that were never probed', () => {
  const db = fresh();
  library(db);
  item(db, { probed: 0, n: 4 });
  const id = channel(db, { id: 1, key: 'tv:genre:horror' });
  assert.equal(emptyWhy(db).get(id), 'every item unprobed');
});

test('a scheduled channel whose source has had nothing scanned into it', () => {
  const db = fresh();
  library(db);
  const id = channel(db, { id: 1, key: 'movie:genre:horror' });
  assert.equal(emptyWhy(db).get(id), 'nothing scanned in its genres');
});

test('a pick keeps its sources when it empties, so a switched-off one is named', () => {
  const db = fresh();
  library(db, { enabled: 0 });
  const id = channel(db, { id: 1, key: 'group:bond' });
  db.prepare('INSERT INTO custom_channels(key,name) VALUES(?,?)').run('group:bond', 'Bond');
  db.prepare('INSERT INTO custom_channel_sources(channel_key,library_id,path) VALUES(?,?,?)')
    .run('group:bond', 1, 'Films/Bond');
  assert.equal(emptyWhy(db).get(id), 'library off');
});

test('a channel whose library holds probed items says nothing matches it, and does not guess', () => {
  const db = fresh();
  library(db);
  item(db, { probed: 1, n: 3 });
  const id = channel(db, { id: 1, key: 'movie:genre:western' });
  assert.equal(emptyWhy(db).get(id), 'nothing in its library matches it now');
});

test('a channel with content carries no why, because there is nothing to explain', () => {
  const db = fresh();
  library(db);
  channel(db, { id: 1, key: 'movie:genre:western', items: 12 });
  assert.equal(emptyWhy(db).has(1), false);
});

test('the sentence rides the row under ?all=1, and both clients draw it', () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const src = read('src/server.js');
  assert.match(src, /why = all \? emptyWhy\(db\) : null/, 'the route never asks why a channel is empty');
  assert.match(src, /why\?\.has\(c\.id\) \? \{ why: why\.get\(c\.id\) \}/, 'the sentence is computed and then dropped');
  const web = read('public/app.js');
  assert.match(web, /\(c\.why \|\| 'dead'\)/, 'Setup > Channels still draws a bare "dead"');
  assert.match(web, /api\('\/api\/channels\?all=1'\)/, 'Diagnostics does not read the empty rows');
  assert.match(web, /row\('Empty channels'/, 'Diagnostics does not repeat the reason');
});
