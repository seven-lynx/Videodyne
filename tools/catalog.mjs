#!/usr/bin/env node
// The free catalog every install carries: the public-domain packs of `src/starters/`, slimmed to
// what a client needs to draw a guide and play a programme from archive.org with no server.
//
//   node tools/catalog.mjs            write assets/catalog.json
//   node tools/catalog.mjs --check    fail when the file on disk is not what this would write
//
// A `live` pack is one stream URL that needs yt-dlp, so it is not here: a client with no server has
// no ffmpeg to run one with. The file is data, not code - `PACKS` is the one list, and this is a
// reading of it, so the two cannot say different things.
//
// The output is deterministic: the same `PACKS` byte for byte, no date, no clock, no path. Two runs
// are compared in `test/catalog.test.js`.
//
// EPOCH is the instant the schedule counts from. Every client computes which item is on air at `t`
// as `(t - epoch)` walked through the pack's runtimes, so a fixed instant here is what makes two
// clients agree about what a channel is playing. It is data (written into the file) rather than a
// constant a client keeps, because a client that invented its own would draw a different programme.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKS } from '../src/starters/index.js';

/** The catalog's shape. Bump it when a field changes meaning, so a client can refuse a file it does not know. */
export const SCHEMA = 1;

/** 2026-01-01T00:00:00Z: a round instant in the past, so no timezone or DST rule can move it. */
export const EPOCH = 1767225600;

export const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'catalog.json');

/**
 * Which item of [pack] is on air at [at], and when its slot started.
 *
 * The pack loops: every item airs once, in manifest order, for its own `runtime`, and the run starts
 * again at the end. `at` is epoch seconds and `epoch` is where the run begins, so this is pure
 * arithmetic with no state and no clock in it - the same answer on a phone, a television and a Roku,
 * and the same answer for the same `at` a week apart (`t - epoch` lands on the same offset).
 *
 * A floor of the difference, so a fractional second cannot name two items at once, and a negative
 * `at` before the epoch wraps too (a device whose clock is behind still knows what is airing).
 *
 * @returns {{index: number, item: object, start: number, end: number}|null} null for a pack with
 *   no items or no positive runtime to walk
 */
export function airingAt(pack, at, epoch = EPOCH) {
  const items = pack?.items || [];
  const total = items.reduce((n, it) => n + (Number(it.runtime) || 0), 0);
  if (!items.length || total <= 0) return null;
  const t = Math.floor(at);
  const cycles = Math.floor((t - epoch) / total);
  let offset = t - epoch - cycles * total; // 0 <= offset < total, whichever side of the epoch t is on
  let start = epoch + cycles * total;
  for (let i = 0; i < items.length; i++) {
    const runtime = Number(items[i].runtime) || 0;
    if (offset < runtime) return { index: i, item: items[i], start, end: start + runtime };
    offset -= runtime;
    start += runtime;
  }
  return null;
}

/**
 * The slots of [pack] that overlap [from, to): the one already on air at `from` (so a guide can put
 * its left edge inside a cell), then each following item, until one begins at or after `to`.
 */
export function airingsIn(pack, from, to, epoch = EPOCH) {
  const first = airingAt(pack, from, epoch);
  if (!first) return [];
  const out = [];
  let at = first.start;
  for (let guard = 0; guard < 10000 && at < to; guard++) {
    const slot = airingAt(pack, at, epoch);
    if (!slot) break;
    out.push(slot);
    at = slot.end;
  }
  return out;
}

/**
 * One pack as the file carries it: the channel a client draws, and the rows it plays.
 *
 * `id` is the archive.org identifier and `file` the exact name inside it, because a client builds
 * `https://archive.org/download/<id>/<file>` from the two; `show` is the pack's series title when it
 * declares one, and null for a pack of films.
 */
export function slim(pack) {
  return {
    id: pack.id,
    name: pack.name,
    type: pack.type,
    basis: pack.basis,
    source: pack.source,
    show: pack.show?.title ?? null,
    items: pack.items.map((it) => ({ id: it.ia, file: it.file, runtime: it.runtime, title: it.title })),
  };
}

/** The whole file, as an object. `packs` is the count of packs and `items` of every item in them. */
export function catalogOf(packs = PACKS) {
  const kept = packs.filter((p) => p.type !== 'live');
  const channels = kept.map(slim);
  return {
    schema: SCHEMA,
    epoch: EPOCH,
    packs: channels.length,
    items: channels.reduce((n, p) => n + p.items.length, 0),
    channels,
  };
}

/** The file's bytes: one-space indent, LF, a trailing newline, and nothing that depends on the machine. */
export function render(catalog = catalogOf()) {
  return JSON.stringify(catalog, null, 1) + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = render();
  if (process.argv.includes('--check')) {
    const onDisk = readFileSync(OUT, 'utf8');
    if (onDisk !== text) {
      console.error('assets/catalog.json is not what src/starters/ says: run node tools/catalog.mjs');
      process.exitCode = 1;
    } else {
      console.log(`assets/catalog.json is current (${Buffer.byteLength(text)} bytes)`);
    }
  } else {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, text);
    const c = catalogOf();
    console.log(`wrote assets/catalog.json: ${c.packs} packs, ${c.items} items, ${Buffer.byteLength(text)} bytes`);
  }
}
