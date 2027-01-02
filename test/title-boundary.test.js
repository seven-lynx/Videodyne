// A live channel's title boundary, as the player sees it.
//
// The owner's report is a picture that jumps at the start of a title. Measured against the playlist this
// server produces (src/broadcaster.js sync()/playlist(), driven here with fixture playlists - no encoder), the
// window is spec-clean at the boundary: the media sequence never goes backward or skips, the discontinuity
// sequence agrees with the tag, and the new title's first segment carries the tag. What the boundary does do
// is put that tag in two places a player can meet it:
//
//   - a client that syncs behind the edge (3 target durations, SYNC_SEGS in public/app.js) lands on the last
//     segment of the OLD title for as long as the new run has written fewer than 3 segments - up to 12 s at
//     the 4 s segment this server cuts. It plays the tail of a title it was not told was ending, then crosses
//     a discontinuity whose tag it may already be past, and its clock is re-based mid-play.
//   - a client that keeps its place by media sequence sees the same segment number continue across the tag, so
//     nothing in the sequence tells it that the timeline under it changed.
//
// This file states that boundary as the spec it is measured against, so a change to the window that makes it
// worse is a failing test rather than a report.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb } from '../src/db.js';
import { Broadcaster } from '../src/broadcaster.js';
import { parseMediaPlaylist, checkPlaylist } from '../src/hlscheck.js';

const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;

function channel() {
  const dir = tempDir('vd-bound-');
  const db = openDb(dir);
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  fs.mkdirSync(b.dir, { recursive: true });
  const write = (k, n) => {
    const files = Array.from({ length: n }, (_, i) => name(k, i));
    for (const f of files) fs.writeFileSync(path.join(b.dir, f), 'x');
    fs.writeFileSync(path.join(b.dir, `r${k}_v.m3u8`),
      ['#EXTM3U', ...files.flatMap((x) => ['#EXTINF:4.000,', x])].join('\n') + '\n');
  };
  return { db, b, write, close: () => { b.stopped = true; db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

// The channel just after its first title ends and the second has written `have` segments. The first run is
// 24 segments; the second starts at the instant the first ended.
function boundary(have, { title1 = 24 } = {}) {
  const c = channel();
  c.write(1, title1);
  c.b.runs = [{ no: 1, renditions: [{ key: 'v', playlist: path.join(c.b.dir, 'r1_v.m3u8') }], count: 0, produced: 0, ended: false, from: 0 }];
  c.b.sync();
  c.b.runs[0].ended = true;
  c.b.sync();
  c.b.runs.push({ no: 2, renditions: [{ key: 'v', playlist: path.join(c.b.dir, 'r2_v.m3u8') }], count: 0, produced: 0, ended: false, from: title1 * 4 });
  c.write(2, have);
  c.b.sync();
  return { ...c, pl: parseMediaPlaylist(c.b.playlist('v')) };
}

test('the boundary is one discontinuity, at the new title\'s first segment, and the playlist is otherwise clean', () => {
  const c = boundary(4);
  try {
    assert.deepEqual(checkPlaylist(c.pl), [], 'the playlist at a title boundary breaks no rule of its own');
    const tags = c.pl.segs.map((s, i) => (s.disc ? i : -1)).filter((i) => i >= 0);
    assert.equal(tags.length, 1, `the window carries ${tags.length} discontinuity tags, not one`);
    assert.equal(c.pl.segs[tags[0]].uri, name(2, 0), 'the tag is not on the new title\'s first segment');
  } finally { c.close(); }
});

// The measurement the fix is about: with the new title only a segment or two in, the segment a player syncing
// SYNC_SEGS behind the edge lands on is the OLD title's. This is the picture that plays the end of one title
// and then hops across a discontinuity into the next.
test('a player syncing 3 behind the edge lands on the old title while the new one is short', () => {
  const SYNC_SEGS = 3;
  for (const have of [1, 2]) {
    const c = boundary(have);
    try {
      const sync = c.pl.segs[Math.max(0, c.pl.segs.length - SYNC_SEGS)];
      assert.match(sync.uri, /^r1_/,
        `with ${have} segment(s) of the new title, the sync point is ${sync.uri}: it should already be the new title`);
    } finally { c.close(); }
  }
});

test('once the new title has its own sync depth, the sync point is inside it', () => {
  const c = boundary(3);
  try {
    const sync = c.pl.segs[c.pl.segs.length - 3];
    assert.match(sync.uri, /^r2_/, `with 3 segments the sync point is still ${sync.uri}`);
  } finally { c.close(); }
});

