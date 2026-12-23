import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_PX, BAND_TICK, bandChannels, bandCells } from '../public/guideband.js';

// The band under the guide's grid is its own 24 px/min scale with 15-minute ticks; the pure
// arithmetic lives in public/guideband.js, so these cases need no DOM.

test('the band scale is 24 px per minute and its ticks are 15 minutes', () => {
  assert.equal(MUSIC_PX, 24);
  assert.equal(BAND_TICK, 900);
});

test('bandChannels picks music and radio by mediumOf and nothing else', () => {
  const channels = [
    { id: 1, kind: 'music' },
    { id: 2, kind: 'radio' },
    { id: 3, kind: 'live', medium: 'music' },
    { id: 4, kind: 'live', medium: 'radio' },
    { id: 5, kind: 'movie' },
    { id: 6, kind: 'tv' },
    { id: 7, kind: 'live' },
    { id: 8, kind: 'genre', medium: 'tv' },
  ];
  assert.deepEqual(bandChannels(channels).map((c) => c.id), [1, 2, 3, 4]);
  assert.deepEqual(bandChannels(null), []);
});

test('bandCells puts one box per track at 24 px per minute, with its programme and track keys', () => {
  const from = 1000, to = 1000 + 3 * 3600;
  const entry = {
    id: 77, start: 900, end: 2700, title: 'Half hour',
    trk: [
      [950, 1160, 'Artist A - Song A', 501],
      [1160, 1370, 'Artist B - Song B', 502],
      [1370, 1800, 'Artist C - Song C', 503],
    ],
  };
  const cells = bandCells(entry, from, to, MUSIC_PX);
  assert.equal(cells.length, 3);
  // the first track starts before the window, so its box is clipped at `from`
  assert.deepEqual(cells.map((c) => [c.p, c.t, c.title]), [
    [77, 950, 'Artist A - Song A'],
    [77, 1160, 'Artist B - Song B'],
    [77, 1370, 'Artist C - Song C'],
  ]);
  assert.equal(cells[0].start, from);
  assert.equal(cells[0].left, 0);
  assert.equal(cells[1].left, (1160 - from) / 60 * 24);
  assert.equal(cells[1].width, (1370 - 1160) / 60 * 24);
  // a 3.5-minute song is 84 px at MUSIC_PX
  const short = bandCells({ id: 78, start: 1000, end: 2000, title: 'x', trk: [[1000, 1210, 'A - B', 1]] }, from, to, MUSIC_PX);
  assert.equal(short[0].width, 3.5 * MUSIC_PX);
});

test('bandCells drops tracks outside the window and clips the ones that cross its end', () => {
  const from = 1000, to = 1300;
  const entry = {
    id: 9, start: 500, end: 2000, title: 'x',
    trk: [
      [500, 900, 'Before', 1],
      [1100, 1400, 'Across', 2],
      [1400, 1600, 'After', 3],
    ],
  };
  const cells = bandCells(entry, from, to);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].t, 1100);
  assert.equal(cells[0].end, to);
  assert.equal(cells[0].width, (to - 1100) / 60 * MUSIC_PX);
});

test('a programme with no track list in the window falls back to its half-hour box', () => {
  const from = 1000, to = 4000;
  const entry = { id: 12, start: 1600, end: 3400, title: 'Radio Show', subtitle: 'Talk' };
  const cells = bandCells(entry, from, to, MUSIC_PX);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].p, 12);
  assert.equal(cells[0].t, 1600);
  assert.equal(cells[0].title, 'Radio Show');
  assert.equal(cells[0].left, (1600 - from) / 60 * MUSIC_PX);
  assert.equal(cells[0].width, (3400 - 1600) / 60 * MUSIC_PX);
  assert.deepEqual(bandCells({ id: 13, start: 0, end: 500, title: 'Gone' }, from, to), []);
});
