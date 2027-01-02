import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { Broadcaster, masterPlaylist, SUB_STAMP } from '../src/broadcaster.js';
import { segmentVtt } from '../src/webvtt.js';

// A viewer who turns the captions on when the ident ends is looking at a channel that is on air: the cue
// files those captions come from already exist and are already listed in the master, and not one of them can
// be drawn. These cases hold the two halves of that: the file has to say where its zero sits on the stream's
// clock, and the master has to keep the rendition a channel that has one offers, whatever the piece on air is.
//
// The whole track is a separate timeline from the picture - the cue times are offsets into the file, the
// pictures are the encoder's own timestamps - so a segment's cue at 00:00:01.022 has no way to know that the
// instant it belongs to is 4.9 s into segment 14 unless the file names the pair. X-TIMESTAMP-MAP is that pair
// (HLS, RFC 8216 §3.5): an MPEG-TS time and the local WebVTT time it means.

const playlist = (names, dur = 4) => ['#EXTM3U', '#EXT-X-VERSION:3', ...names.flatMap((n) => [`#EXTINF:${dur.toFixed(3)},`, n])].join('\n') + '\n';

test('a cue file names the stream time its zero sits at', () => {
  const cues = [{ start: 11, end: 12.5, text: 'a line' }];
  const vtt = segmentVtt(cues, 10, 14, 1);
  assert.match(vtt, /^WEBVTT$/m);
  assert.match(vtt, /^X-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00\.000$/m, 'the map sits in the header, before the first cue');
  assert.equal(vtt.split('\n').indexOf('X-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000'), 1, 'on the line under WEBVTT');
  assert.match(vtt, /^00:00:01\.000 --> 00:00:02\.500$/m, 'the cue is still cut to its own window');
});

test('a file with no picture behind it has no stream time to name', () => {
  const vtt = segmentVtt([{ start: 1, end: 2, text: 'x' }], 0, 4);
  assert.doesNotMatch(vtt, /X-TIMESTAMP-MAP/);
  assert.equal(vtt, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nx\n');
});

test('every segment of one run is stamped where its own picture starts', () => {
  const dir = tempDir('wbtv-submap-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  const name = (k, key, i) => `r${k}_${key}_${String(i).padStart(5, '0')}.ts`;
  try {
    for (const key of ['v']) {
      const files = [0, 1, 2].map((i) => name(1, key, i));
      for (const f of files) fs.writeFileSync(path.join(live, f), 'x');
      fs.writeFileSync(path.join(live, `r1_${key}.m3u8`), playlist(files));
    }
    b.runs = [{
      no: 1, from: 10, base: 1000,
      renditions: [{ key: 'v', playlist: path.join(live, 'r1_v.m3u8') }],
      subs: [{ name: 'English', lang: 'eng', cues: [{ start: 11, end: 12.5, text: 'one' }, { start: 20, end: 21, text: 'two' }] }],
      count: 0, produced: 0, ended: true,
    }];
    b.sync();
    const first = fs.readFileSync(path.join(live, 'r1_s0_00000.vtt'), 'utf8');
    const third = fs.readFileSync(path.join(live, 'r1_s0_00002.vtt'), 'utf8');
    const at = (t) => Number((t.match(/X-TIMESTAMP-MAP=MPEGTS:(\d+)/) || [])[1]);
    assert.equal(at(first), 1000 * SUB_STAMP, 'segment 0 starts where the run starts on the stream clock');
    assert.equal(at(third), 1008 * SUB_STAMP, 'segment 2 starts 8 s later, and says so');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The channel has one master for as long as it is on air. A piece that carries no text of its own - the
// ident after the programme, a spot, the next title before its extraction finishes - used to take the
// SUBTITLES renditions off it, and a player that read the master on a refresh lost the group for the rest of
// the channel; hls.js keeps its media playlist and its track list, so the captions came on and drew nothing.
test('the master keeps the subtitle rendition through a piece with no text of its own', () => {
  const dir = tempDir('wbtv-submaster-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  b.windowSegs = 6;
  const name = (k, key, i) => `r${k}_${key}_${String(i).padStart(5, '0')}.ts`;
  const write = (k, keys, count) => {
    for (const key of keys) {
      const files = Array.from({ length: count }, (_, i) => name(k, key, i));
      for (const f of files) fs.writeFileSync(path.join(live, f), 'x');
      fs.writeFileSync(path.join(live, `r${k}_${key}.m3u8`), playlist(files));
    }
  };
  try {
    write(1, ['v'], 3);
    b.subTracks = [{ name: 'English', lang: 'eng' }];
    b.runs = [{
      no: 1, base: 0, renditions: [{ key: 'v', playlist: path.join(live, 'r1_v.m3u8') }],
      subs: [{ name: 'English', lang: 'eng', cues: [{ start: 1, end: 2, text: 'line' }] }],
      count: 0, produced: 0, ended: true,
    }];
    b.sync();
    assert.match(b.playlist(), /TYPE=SUBTITLES,GROUP-ID="subs",NAME="English"/, 'the programme named its track');
    // the ident: no text track at all, and a full window of its own segments
    write(2, ['v'], 6);
    b.runs.push({ no: 2, base: 12, renditions: [{ key: 'v', playlist: path.join(live, 'r2_v.m3u8') }], count: 0, produced: 0, ended: true });
    b.sync();
    const ident = b.playlist();
    assert.match(ident, /TYPE=SUBTITLES,GROUP-ID="subs",NAME="English"/, 'the group is still named for a piece with no text');
    assert.match(ident, /SUBTITLES="subs"/, 'and the variant still names it');
    assert.notEqual(b.playlist('s0'), null, 'and the rendition still answers, with the empty file, so a player is not left with a dead group');
    const tail = b.playlist('s0').split('#EXT-X-DISCONTINUITY').pop();
    assert.equal(tail.split('\n').filter((l) => l.endsWith('.vtt')).every((l) => l === 'r2_empty.vtt'), true);
    // and the master a player polls mid-piece is the same master
    assert.equal(b.playlist(), ident);
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a channel whose piece never carried a text track names no group at all', () => {
  const pl = masterPlaylist([{ name: 'Default', lang: '' }], { subs: [] });
  assert.equal(pl.includes('SUBTITLES'), false);
});

// The picture's clock is the first packet's, and `-output_ts_offset` is a seek point in the media: a run asked
// to start at 30 s whose encoder starts its picture at 31.52 s carries PTS 31.52. A file stamped 30 was drawn a
// second and a half before the words, which is the kind of almost-right a viewer reads as bad sync.
test('a cue file is stamped against the picture the encoder actually made', async () => {
  const dir = tempDir('wbtv-shift-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  b.ptsOf = async () => 31.52;
  const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;
  const at = (t) => Number((t.match(/X-TIMESTAMP-MAP=MPEGTS:(\d+)/) || [])[1]);
  try {
    const files = [0, 1].map((i) => name(1, i));
    for (const f of files) fs.writeFileSync(path.join(live, f), 'x');
    fs.writeFileSync(path.join(live, 'r1_v.m3u8'), playlist(files));
    b.runs = [{
      no: 1, base: 30, renditions: [{ key: 'v', playlist: path.join(live, 'r1_v.m3u8') }],
      subs: [{ name: 'English', cues: [{ start: 0.5, end: 2, text: 'one' }] }], count: 0, produced: 0, ended: true,    }];
    b.sync();
    assert.equal(at(fs.readFileSync(path.join(live, 'r1_s0_00000.vtt'), 'utf8')), 30 * SUB_STAMP, 'the first read has nothing to shift by yet');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(b.mediaShift, 1.5, 'the shift is what the first packet added to the instant asked for');
    b.segs = []; // the segments are rewritten once the measurement is in
    b.runs[0].count = 0;
    // the cue files of the first read are the ones this read rewrites: it has to be able to replace them
    fs.rmSync(path.join(live, 'r1_s0_00000.vtt'), { force: true });
    b.sync();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(at(fs.readFileSync(path.join(live, 'r1_s0_00000.vtt'), 'utf8')), Math.round(31.5 * SUB_STAMP), 'stamped where its picture starts, not where the media was asked to start');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});




