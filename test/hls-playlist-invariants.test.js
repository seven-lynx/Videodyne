// The HLS playlist invariants a live channel is held to (src/hlscheck.js), and the two boundaries the owner
// reports as the picture jumping: a title starting, and the return to the title after Skip ads.
//
// The checker half is pure: a playlist in, the faults out. The window half drives the broadcaster's own
// sync()/playlist() with fixture playlists - no encoder, no port - because the rule "the media sequence
// advances by exactly what left the window" is decided there, not in the parse.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb } from '../src/db.js';
import { Broadcaster } from '../src/broadcaster.js';
import { parseMediaPlaylist, checkPlaylist, checkWindow, checkLive } from '../src/hlscheck.js';

const playlist = ({ mseq = 0, dseq = 0, target = 4, segs = [] } = {}) => [
  '#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${target}`,
  `#EXT-X-MEDIA-SEQUENCE:${mseq}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${dseq}`,
  ...segs.flatMap((s) => [
    ...(s.disc ? ['#EXT-X-DISCONTINUITY'] : []),
    `#EXTINF:${Number(s.dur ?? 4).toFixed(3)},`, s.uri,
  ]),
].join('\r\n') + '\r\n';

const segs = (n, from = 0, extra = {}) => Array.from({ length: n }, (_, i) => ({ uri: `s${from + i}.ts`, ...extra }));

test('a well-formed media playlist parses and passes', () => {
  const pl = parseMediaPlaylist(playlist({ mseq: 12, dseq: 2, segs: segs(6, 12) }));
  assert.equal(pl.mediaSequence, 12);
  assert.equal(pl.discontinuitySequence, 2);
  assert.equal(pl.target, 4);
  assert.equal(pl.segs.length, 6);
  assert.deepEqual(checkPlaylist(pl), []);
});

test('a master playlist is not a media playlist and carries none of these rules', () => {
  const master = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-STREAM-INF:BANDWIDTH=900000', 'v.m3u8'].join('\n');
  assert.equal(parseMediaPlaylist(master), null);
  assert.deepEqual(checkLive(null, master).faults, []);
  assert.equal(parseMediaPlaylist(''), null, 'an empty body is not a playlist');
});

test('an EXTINF past the target duration is a fault, and one at it is not', () => {
  assert.deepEqual(checkPlaylist(parseMediaPlaylist(playlist({ segs: [{ uri: 'a.ts', dur: 4 }, { uri: 'b.ts', dur: 4.5 }] }))),
    ['segment 1 (b.ts) runs 4.5s, past the target duration of 4s']);
  assert.deepEqual(checkPlaylist(parseMediaPlaylist(playlist({ target: 5, segs: [{ uri: 'a.ts', dur: 4.5 }] }))), []);
});

test('a segment listed twice in a row is a fault, and a tag on the last segment is only one when the playlist has ended', () => {
  const twice = playlist({ segs: [{ uri: 'a.ts' }, { uri: 'a.ts' }] });
  assert.deepEqual(checkPlaylist(parseMediaPlaylist(twice)), ['segment a.ts is listed twice in a row']);
  // live: the last segment's tag says the timestamps change after it, which is what a new run's first segment
  // means while the run has written one file - a player meeting it must not be told the playlist is broken
  const trailing = playlist({ segs: [{ uri: 'a.ts' }, { uri: 'b.ts', disc: true }] });
  assert.deepEqual(checkPlaylist(parseMediaPlaylist(trailing)), [], 'a live playlist trailing a tag is not a fault');
  const ended = trailing.replace('#EXTM3U', '#EXTM3U\n#EXT-X-ENDLIST');
  assert.deepEqual(checkPlaylist(parseMediaPlaylist(ended)), ['a discontinuity tag trails the last segment (b.ts)']);
});

// The two polls a client makes across a slide of the window. This is the shape the server must always
// produce, and it is the shape the drift guard, the pause buffer and a skip all depend on.
test('a window that slides passes: the sequence advances by exactly what left', () => {
  const prev = parseMediaPlaylist(playlist({ mseq: 100, segs: segs(6, 100) }));
  const next = parseMediaPlaylist(playlist({ mseq: 102, segs: segs(6, 102) }));
  assert.deepEqual(checkWindow(prev, next), []);
});

test('a window that grows at the end passes: a cold channel filling up keeps its sequence', () => {
  const prev = parseMediaPlaylist(playlist({ mseq: 5, segs: segs(2, 5) }));
  const next = parseMediaPlaylist(playlist({ mseq: 5, segs: segs(5, 5) }));
  assert.deepEqual(checkWindow(prev, next), []);
});

test('a media sequence that goes backward is caught: that is the picture jumping back', () => {
  const prev = parseMediaPlaylist(playlist({ mseq: 100, segs: segs(6, 100) }));
  const next = parseMediaPlaylist(playlist({ mseq: 40, segs: segs(6, 40) }));
  assert.match(checkWindow(prev, next).join(' | '), /EXT-X-MEDIA-SEQUENCE went backward, 100 -> 40/);
});

test('a media sequence that skips ahead of what left the window is caught', () => {
  const prev = parseMediaPlaylist(playlist({ mseq: 100, segs: segs(6, 100) }));
  const next = parseMediaPlaylist(playlist({ mseq: 106, segs: segs(6, 104) }));
  assert.match(checkWindow(prev, next).join(' | '),
    /EXT-X-MEDIA-SEQUENCE advanced 6 while 4 segment\(s\) left the window/);
});

test('a discontinuity sequence that goes backward is caught', () => {
  const prev = parseMediaPlaylist(playlist({ mseq: 100, dseq: 4, segs: segs(6, 100) }));
  const next = parseMediaPlaylist(playlist({ mseq: 102, dseq: 2, segs: segs(6, 102) }));
  assert.deepEqual(checkWindow(prev, next), ['EXT-X-DISCONTINUITY-SEQUENCE went backward, 4 -> 2']);
});

// ---- the two boundaries, driven through the broadcaster's own window -------------------------------

const live = (dir) => {
  const db = openDb(dir);
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  fs.mkdirSync(b.dir, { recursive: true });
  return { db, b };
};
const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;
const write = (dir, k, count) => {
  const list = Array.from({ length: count }, (_, i) => name(k, i));
  for (const f of list) fs.writeFileSync(path.join(dir, f), 'x');
  fs.writeFileSync(path.join(dir, `r${k}_v.m3u8`),
    ['#EXTM3U', ...list.flatMap((n) => ['#EXTINF:4.000,', n])].join('\n') + '\n');
};
const run = (dir, k, ended, from = 0) =>
  ({ no: k, renditions: [{ key: 'v', playlist: path.join(dir, `r${k}_v.m3u8`) }], count: 0, produced: 0, ended, from });

test('a title boundary passes the window rules, and the discontinuity is where the new title starts', () => {
  const dir = tempDir('vd-bnd-');
  const { db, b } = live(dir);
  try {
    write(b.dir, 1, 12);
    b.runs = [run(b.dir, 1, false)];
    b.sync();
    const before = parseMediaPlaylist(b.playlist('v'));
    assert.deepEqual(checkPlaylist(before), [], 'the first title is a clean playlist');

    b.runs[0].ended = true;
    b.sync(); // the close handler does this before it resolves
    write(b.dir, 2, 10);
    b.runs.push(run(b.dir, 2, false, 48));
    b.sync();
    const after = parseMediaPlaylist(b.playlist('v'));
    assert.deepEqual(checkLive(before, b.playlist('v')).faults, [],
      'the title starting takes nothing back from the window a client already holds');
    const first = after.segs.findIndex((s) => s.disc);
    assert.equal(after.segs[first].uri, name(2, 0), 'the boundary marks the new title\'s first segment');
    assert.equal(after.discontinuitySequence, 0, 'the first discontinuity in the channel is numbered zero');
  } finally {
    b.stopped = true; db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a skip cut passes the window rules, and the programme\'s offset is where the title was cut', () => {
  const dir = tempDir('vd-skip-');
  const { db, b } = live(dir);
  try {
    // The spot run before the press: five segments aired, and a client has read all of them.
    write(b.dir, 1, 5);
    b.runs = [run(b.dir, 1, false, 0)];
    b.sync();
    const before = parseMediaPlaylist(b.playlist('v'));
    // The press lands 6.5 s in. ffmpeg wrote a sixth, part-aired segment, and a seventh, before the signal
    // reached it - both are adverts the viewer asked to skip. It is the same run object the loop spawned: its
    // `count` is already 5, so what the cut keeps is decided over the segments it never read.
    write(b.dir, 1, 7);
    b.runs[0].ended = true;
    b.cutRun = { no: 1, at: 0, killAt: 6.5 };
    b.sync();
    write(b.dir, 2, 6);
    b.runs.push(run(b.dir, 2, false, 6.5));
    b.sync();
    assert.deepEqual(checkLive(before, b.playlist('v')).faults, [], 'the skip cut takes nothing back');
    const after = parseMediaPlaylist(b.playlist('v'));
    // the one spot that had finished airing stays in front, so a client's sync point lands on it rather than
    // on the adverts the press skipped; the programme follows it and that is where the discontinuity sits
    const skipIdx = after.segs.findIndex((s) => s.disc);
    for (const unread of [name(1, 5), name(1, 6)]) {
      assert.equal(after.segs.some((s) => s.uri === unread), false, `${unread} was written past the press and is still advertised`);
    }
    assert.equal(after.segs[skipIdx - 1].uri, name(1, 4), 'the last spot that finished airing is what the window keeps in front');
    assert.equal(after.segs[0].uri, name(1, 0), 'the aired spot leads the window');
    const first = after.segs.findIndex((s) => s.disc);
    assert.equal(after.segs[first].uri, name(2, 0), 'the programme starts at the discontinuity');
    assert.equal(after.discontinuitySequence, 0, 'the discontinuity is the channel\'s first');
  } finally {
    b.stopped = true; db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
