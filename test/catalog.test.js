import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PACKS } from '../src/starters/index.js';
import { SCHEMA, EPOCH, OUT, airingAt, airingsIn, catalogOf, render, slim } from '../tools/catalog.mjs';

// The file every install carries: `assets/catalog.json`, generated from the one list of packs. These
// hold the three things a client depends on - that the file is what the packs say and nothing that
// needs the network, that writing it twice changes no byte, and that the airing arithmetic is one
// answer the Kotlin port reads the same way (`test/fixtures/catalog-airing.json`).

const file = () => fs.readFileSync(OUT, 'utf8');
const archive = PACKS.filter((p) => p.type !== 'live');

test('the committed file is what the packs say, to the byte', () => {
  assert.equal(file(), render(), 'assets/catalog.json has drifted: run node tools/catalog.mjs');
});

test('two runs write the same bytes', () => {
  assert.equal(render(catalogOf()), render(catalogOf()));
  // and the file on disk is one of them
  assert.equal(render(), file());
});

test('no live pack leaks in', () => {
  const live = PACKS.filter((p) => p.type === 'live').map((p) => p.id);
  assert.ok(live.length >= 1, 'the live packs are gone from src/starters: this test proves nothing');
  const ids = new Set(catalogOf().channels.map((p) => p.id));
  for (const id of live) assert.ok(!ids.has(id), `${id} is a live pack and needs yt-dlp, so it must not be in the file`);
  // ...and nothing carries the type either, in case a pack is renamed rather than retyped
  assert.ok(catalogOf().channels.every((p) => p.type !== 'live'));
  assert.ok(!/"type": "live"/.test(file()), 'the file names a live channel');
});

test('the file carries the schema, the epoch and the counts it wrote', () => {
  const c = JSON.parse(file());
  assert.equal(c.schema, SCHEMA);
  assert.equal(c.epoch, EPOCH);
  assert.equal(c.packs, c.channels.length);
  assert.equal(c.packs, archive.length);
  assert.equal(c.items, archive.reduce((n, p) => n + p.items.length, 0));
  // the epoch is a round instant in UTC, not a machine's midnight
  assert.equal(new Date(c.epoch * 1000).toISOString(), '2026-01-01T00:00:00.000Z');
});

test('a channel carries what a guide and a player need, and nothing that needs a server', () => {
  const c = JSON.parse(file());
  for (const p of c.channels) {
    for (const k of ['id', 'name', 'type', 'basis', 'source']) assert.ok(p[k], `${p.id}: no ${k}`);
    assert.match(p.source, /^https:\/\/archive\.org\//, `${p.id}: a source that is not the archive`);
    assert.ok(Array.isArray(p.items) && p.items.length > 0, `${p.id}: no items`);
    for (const it of p.items) {
      assert.ok(it.id && !it.id.includes('/'), `${p.id}: an item id is one path segment`);
      assert.ok(it.file && !it.file.startsWith('/'), `${p.id}: a file is a name inside the item`);
      assert.ok(Number.isInteger(it.runtime) && it.runtime > 0, `${p.id}/${it.id}: a runtime in whole seconds`);
      assert.ok(it.title, `${p.id}/${it.id}: a title`);
      assert.deepEqual(Object.keys(it).sort(), ['file', 'id', 'runtime', 'title'], `${p.id}/${it.id}: a client is being handed more than it plays`);
    }
    assert.deepEqual(Object.keys(p).sort(), ['basis', 'id', 'items', 'name', 'show', 'source', 'type'], `${p.id}: the pack carries a field no client reads`);
  }
  // a row with no runtime would divide the schedule by a slot of nothing
  assert.ok(c.channels.every((p) => p.items.every((it) => it.runtime > 0)));
});

test('the slimming keeps every pack and every row the packs hold', () => {
  const c = catalogOf();
  assert.equal(c.packs, archive.length);
  assert.deepEqual(c.channels.map((p) => p.id), archive.map((p) => p.id), 'the guide lists the packs in the order Libraries does');
  for (const p of archive) {
    const s = slim(p);
    assert.equal(s.items.length, p.items.length, `${p.id}: a row was dropped`);
    assert.equal(s.show, p.show?.title ?? null);
    assert.equal(s.items[0].id, p.items[0].ia);
  }
});

test('the airing rule is the shared fixture, case for case', () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/catalog-airing.json', import.meta.url), 'utf8'));
  const pack = { items: fx.runtimes.map((runtime, i) => ({ id: `i${i}`, file: 'f.mp4', runtime, title: `t${i}` })) };
  for (const c of fx.cases) {
    const a = airingAt(pack, c.at, fx.epoch);
    assert.ok(a, `nothing on air at ${c.at}`);
    assert.equal(a.index, c.index, `the wrong item is on air at ${c.at}`);
    assert.equal(a.start, c.start, `the slot at ${c.at} starts at the wrong second`);
    assert.equal(a.end, c.end, `the slot at ${c.at} ends at the wrong second`);
  }
});

test('a whole cycle tiles its run with no gap and no overlap', () => {
  const pack = { items: [100, 200, 300].map((runtime, i) => ({ id: `i${i}`, runtime })) };
  let at = 0;
  const seen = [];
  for (let n = 0; n < 3; n++) {
    const a = airingAt(pack, at, 0);
    seen.push(a.index);
    at = a.end;
  }
  assert.deepEqual(seen, [0, 1, 2]);
  assert.equal(at, 600, 'one cycle is the sum of its runtimes');
  assert.equal(airingAt(pack, 600, 0).start, 600, 'the run starts again where it ended');
});

test('a fractional second names one item, never two', () => {
  const pack = { items: [100, 200].map((runtime, i) => ({ id: `i${i}`, runtime })) };
  assert.equal(airingAt(pack, 99.999, 0).index, 0);
  assert.equal(airingAt(pack, 100.0, 0).index, 1);
  assert.equal(airingAt(pack, 100.001, 0).index, 1);
});

test('a window starts with the slot already on air, so a guide has no hole at its left edge', () => {
  const pack = { items: [600, 60].map((runtime, i) => ({ id: `i${i}`, runtime })) };
  const to = 1300 + 3600;
  const slots = airingsIn(pack, 1300, to, 0);
  assert.equal(slots[0].index, 1, 'the 60 s item is on air at 1300');
  assert.equal(slots[0].start, 1260, 'and it began at 1260, before the window');
  for (let i = 1; i < slots.length; i++) assert.equal(slots[i - 1].end, slots[i].start, 'the slots do not meet');
  assert.ok(slots.at(-1).start < to, 'the window has a slot on air at its right edge');
});

test('an empty pack answers nothing instead of dividing by zero', () => {
  assert.equal(airingAt({ items: [] }, 100, 0), null);
  assert.equal(airingAt({ items: [{ runtime: 0 }] }, 100, 0), null);
  assert.deepEqual(airingsIn({ items: [] }, 0, 100, 0), []);
});
