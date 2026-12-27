import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCues, sliceCues, segmentVtt, parseStamp, stamp } from '../src/webvtt.js';

// A live subtitle rendition is one WebVTT file per segment, cut on the video's own boundaries. The cutting is
// arithmetic over cue times, so it is here rather than in a spawned ffmpeg: a cue that starts a second early is
// still the line being spoken, and a cue that has already finished is not drawn again in the next segment.

const VTT = [
  'WEBVTT',
  '',
  'NOTE this comment is not a cue',
  '',
  '1',
  '00:00:10.000 --> 00:00:12.500',
  'First line',
  'over two lines',
  '',
  '00:00:12.400 --> 00:00:13.000 align:start position:10%',
  'Second',
  '',
].join('\n');

test('a stamp is seconds, and seconds are a stamp with the hours the format requires', () => {
  assert.equal(parseStamp('00:00:10.000'), 10);
  assert.equal(parseStamp('01:02:03.500'), 3723.5);
  assert.equal(parseStamp('00:01:02,250'), 62.25, 'SubRip writes a comma, and the parser reads both');
  assert.equal(parseStamp('nonsense'), null);
  assert.equal(stamp(0), '00:00:00.000');
  assert.equal(stamp(3723.5), '01:02:03.500');
  assert.equal(stamp(-3), '00:00:00.000', 'a negative time is the window start, never a broken stamp');
});

test('the cues are the timed blocks, with identifiers and settings dropped', () => {
  assert.deepEqual(parseCues(VTT), [
    { start: 10, end: 12.5, text: 'First line\nover two lines' },
    { start: 12.4, end: 13, text: 'Second' },
  ]);
  assert.deepEqual(parseCues('WEBVTT\n\n'), []);
  assert.deepEqual(parseCues(''), []);
});

test('a window keeps the cue that is on screen in it, and nothing that has finished', () => {
  const cues = parseCues(VTT);
  assert.deepEqual(sliceCues(cues, 10, 14).map((c) => [c.start, c.end]), [[0, 2.5], [2.4, 3]]);
  assert.deepEqual(sliceCues(cues, 11, 12), [{ start: 0, end: 1, text: 'First line\nover two lines' }],
    'a cue that began before the window is clamped to its first instant');
  assert.equal(sliceCues(cues, 0, 10), null, 'a cue that starts at the window end is not in it');
  assert.equal(sliceCues(cues, 13, 20), null);
  assert.equal(sliceCues([], 0, 4), null);
});

test('one segment is a valid WebVTT file, and a segment with no line is no file at all', () => {
  const text = segmentVtt(parseCues(VTT), 10, 14);
  assert.equal(text, [
    'WEBVTT', '',
    '00:00:00.000 --> 00:00:02.500', 'First line', 'over two lines', '',
    '00:00:02.400 --> 00:00:03.000', 'Second', '',
  ].join('\n'));
  assert.match(text, /^WEBVTT\n/, 'the header a player requires');
  assert.equal(segmentVtt(parseCues(VTT), 20, 24), null);
});

test('an empty document is the one a rendition with nothing to say serves', () => {
  assert.equal(segmentVtt([], 0, 4), null);
  assert.deepEqual(parseCues('WEBVTT\n\n'), []);
});
