import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, row } from '../src/starters/index.js';
import { downloadUrl } from '../src/archive.js';

// The catalog is data, so its tests are invariants rather than behaviour: a row that cannot air, a
// duplicate identifier, or a licence claim nobody recorded is caught here rather than at 3am on a
// channel that has stopped. Nothing in this file touches the network - `tools/starter.mjs` is what
// asks archive.org, and it is a tool precisely because a test must not.

const BASES = new Set(['pd-us', 'cc-by', 'us-gov', 'artist-permitted']);
const TYPES = new Set(['tv', 'movies', 'clips', 'talk_interviews']);
// A spoken-word pack is a `talk` library: its items are MP3s, and the video ladder would refuse them.
const AUDIO_TYPES = new Set(['talk_interviews']);
const VIDEO = /\.(mp4|m4v|mkv|webm|ogv)$/i;
const AUDIO = /\.(mp3|ogg|oga)$/i;
// D7: a "restored", "colorized" or "HD" upload is a recent derivative work, not the public-domain
// film it claims to be. A CC BY row may name a resolution (the uploader is the rights holder).
const DERIVATIVE = /restored|colorized|remaster|upscal|4k|1080p|720p|blu-?ray|x265/i;
const all = PACKS.flatMap((p) => p.items.map((it) => ({ pack: p, it })));

test('every pack declares what a channel and a licence need', () => {
  assert.ok(PACKS.length >= 6, 'a first run should have a choice of channels');
  for (const p of PACKS) {
    assert.match(p.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${p.id} is not a kebab-case id`);
    assert.ok(p.name && p.name.length <= 60, `${p.id} needs a channel name`);
    assert.ok(TYPES.has(p.type), `${p.id}: unknown library type ${p.type}`);
    assert.ok(BASES.has(p.basis), `${p.id}: basis must be one of ${[...BASES].join(', ')}`);
    assert.match(p.source, /^https:\/\//, `${p.id} must name where it came from`);
    assert.match(p.verified, /^\d{4}-\d{2}-\d{2}$/, `${p.id} needs the date it was verified`);
  }
});

test('a pack id and an archive.org identifier are both unique', () => {
  const ids = PACKS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'two packs share an id');
  const seen = new Map();
  for (const { pack, it } of all) {
    if (seen.has(it.ia)) assert.fail(`${it.ia} is in both ${seen.get(it.ia)} and ${pack.id}`);
    seen.set(it.ia, pack.id);
  }
});

test('a row can air: a real identifier, a pinned file, and a runtime the scheduler can place', () => {
  for (const { pack, it } of all) {
    assert.match(it.ia, /^[A-Za-z0-9._-]+$/, `${pack.id}: "${it.ia}" is not an archive.org identifier`);
    assert.ok(it.file && (AUDIO_TYPES.has(pack.type) ? AUDIO : VIDEO).test(it.file), `${pack.id}/${it.ia}: no playable file pinned`);
    assert.ok(Number.isInteger(it.runtime) && it.runtime > 60, `${pack.id}/${it.ia}: runtime ${it.runtime}`);
    assert.ok(it.title && it.title.length <= 120, `${pack.id}/${it.ia}: needs a title`);
    assert.doesNotMatch(it.title, /\(\d{4}\)\s*$/, `${pack.id}/${it.ia}: the year belongs in its own field`);
    assert.ok(it.year == null || (it.year >= 1900 && it.year <= 2100), `${pack.id}/${it.ia}: year ${it.year}`);
    const url = downloadUrl(it.ia, it.file);
    assert.ok(url.startsWith(`https://archive.org/download/${it.ia}/`), `${pack.id}/${it.ia}: ${url}`);
  }
});

test('no public-domain row is a modern restoration, and no row is missing a basis', () => {
  for (const { pack, it } of all) {
    const basis = it.basis || pack.basis;
    assert.ok(BASES.has(basis), `${pack.id}/${it.ia}: basis "${basis}"`);
    if (basis === 'pd-us') {
      assert.doesNotMatch(`${it.ia} ${it.file} ${it.title}`, DERIVATIVE, `${pack.id}/${it.ia} looks like a derivative, not the PD master`);
    }
  }
});

test('a TV pack names its show and plays in an order; a film or clip pack does not need one', () => {
  for (const p of PACKS) {
    if (p.type === 'tv') assert.ok(p.show?.title, `${p.id}: a TV pack needs a show row`);
    else assert.equal(p.show, undefined, `${p.id}: only a TV pack carries a show`);
  }
});

test('every pack can run for a while before it repeats', () => {
  for (const p of PACKS) {
    const seconds = p.items.reduce((n, it) => n + it.runtime, 0);
    assert.ok(seconds >= 45 * 60, `${p.id} loops after ${Math.round(seconds / 60)} minutes`);
  }
});

test('row() keeps the manifest readable and lets a row override the pack basis', () => {
  const r = row('an-item', 'a-file.mp4', 600, 'A Title', 1954, { episode: 3, basis: 'cc-by' });
  assert.deepEqual(r, { ia: 'an-item', file: 'a-file.mp4', runtime: 600, title: 'A Title', year: 1954, episode: 3, basis: 'cc-by' });
  assert.equal(row('an-item', 'a-file.mp4', 600, 'A Title', null).year, null);
});
