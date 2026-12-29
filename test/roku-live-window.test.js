// The Roku's give-up and what the server said before it.
//
// On 2026-12-29 channels 1739 and 1743 sat in `state=buffering` for the client's 25 ticks and were
// abandoned with `Could not start <name>. Press OK to try it again.` (roku/source/player.brs:928, build
// 41), while the server's own live route waits up to 25 000 ms for a first segment and then answers 503
// `stream not ready` (src/server.js:842-852). The two numbers were the same, so a cold channel read as a
// dead one and the console could not say which had happened. These cases hold the two halves of the fix:
// the wait is longer than the server's, and one console line carries the answer the server gave - a
// status, the body's size and the segment count, and never the url or the key on it.
//
// `playerProbeLine()`, `playerExtinfCount()` and `playerProbeFailed()` are run through the small
// BrightScript evaluator the tick's arithmetic uses (`test/roku-brs.mjs`), so the line is proved by its
// output rather than by a comment beside it.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadFunctions } from './roku-brs.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
const routine = (file, name) => {
  const found = code(read(file)).match(new RegExp(`^(sub|function) ${name}\\([\\s\\S]*?\\nend \\1`, 'm'));
  assert.ok(found, `${file} has no ${name}()`);
  return found[0];
};
const numText = (n) => String(n);

// An HLS media playlist, the shape the live route answers once it has a segment or two.
const LIVE = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:4',
  '#EXT-X-MEDIA-SEQUENCE:12',
  '#EXTINF:4.000,',
  'seg12.ts',
  '#EXTINF:2.000,',
  'seg13.ts',
  '',
].join('\n');

test('the give-up waits 35 ticks, past the server\'s 25 000 ms first-segment window', () => {
  const tick = /m\.bufferTicks > (\d+) then/.exec(code(read('roku/source/player.brs')));
  assert.ok(tick, 'onTick() no longer gives up on a buffered picture at any count');
  assert.equal(Number(tick[1]), 35, 'the give-up counts something other than 35 ticks');
  assert.ok(Number(tick[1]) * 1000 > 25000,
    'the client still gives up inside the server\'s 25 000 ms wait for a first segment (src/server.js:842)');

  // One give-up, so the constant cannot be read from a second branch that kept the old number.
  const counts = code(read('roku/source/player.brs')).match(/m\.bufferTicks > \d+/g) || [];
  assert.deepEqual(counts, ['m.bufferTicks > 35'], 'the give-up tick count is written more than once');
});

test('the probe line carries the status, the body size and the segment count, and nothing else', () => {
  const brs = loadFunctions(read('roku/source/player.brs'), ['playerProbeLine'], { numText });
  assert.equal(
    brs.playerProbeLine(503, 15, 0),
    '[videodyne] live-probe HTTP 503 bytes=15 segs=0',
    'a refused request does not read as its status, the body it carried and no segments',
  );
  assert.equal(
    brs.playerProbeLine(200, 428, 3),
    '[videodyne] live-probe HTTP 200 bytes=428 segs=3',
    'a playlist does not read as its length and the segments it listed',
  );
  assert.equal(
    brs.playerProbeLine(0, 0, 0),
    '[videodyne] live-probe HTTP - bytes=0 segs=0',
    'an answer that never arrived claims a status it never had',
  );
  for (const line of [brs.playerProbeLine(503, 15, 0), brs.playerProbeLine(200, 428, 3)]) {
    assert.doesNotMatch(line, /https?:\/\/|\?key=|&key=/, 'the probe line can carry a url or a key');
  }

  // The line is built from three numbers, so a url or a key cannot reach it by an argument.
  assert.match(code(read('roku/source/player.brs')),
    /^function playerProbeLine\(code as integer, bytes as integer, segs as integer\) as string$/m,
    'playerProbeLine() takes something other than the status, the size and the count');
});

test('#EXTINF is counted once per segment, and a master playlist lists none', () => {
  const brs = loadFunctions(read('roku/source/player.brs'), ['playerExtinfCount']);
  assert.equal(brs.playerExtinfCount(LIVE), 2, 'a two-segment playlist does not count two segments');
  assert.equal(brs.playerExtinfCount('#EXTM3U\n'), 0, 'an empty playlist lists a segment');
  assert.equal(brs.playerExtinfCount(''), 0, 'an empty body lists a segment');
  assert.equal(brs.playerExtinfCount('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nchunk.m3u8\n'), 0,
    'a master playlist\'s stream entry is counted as a segment');
});

test('the give-up sentence names a refused status and keeps its wording for a playlist', () => {
  const brs = loadFunctions(read('roku/source/player.brs'), ['playerProbeFailed']);
  assert.equal(brs.playerProbeFailed(503), true, 'a 503 is not a failure a sentence can name');
  assert.equal(brs.playerProbeFailed(404), true, 'a 404 is not a failure a sentence can name');
  assert.equal(brs.playerProbeFailed(200), false, 'a playlist is reported as a failure');
  assert.equal(brs.playerProbeFailed(204), false, 'a 2xx answer is reported as a failure');
  assert.equal(brs.playerProbeFailed(0), false, 'an answer that never arrived is given a status to name');

  const text = code(read('roku/source/player.brs'));
  const at = text.indexOf('m.bufferTicks > 35');
  assert.ok(at > 0, 'the give-up branch is gone');
  const give = text.slice(at, text.indexOf('render()', at));
  assert.ok(give.length > 0, 'the give-up branch has no end to read');
  assert.match(give, /if playerProbeFailed\(code\) then/,
    'the sentence does not ask whether the probe saw a refusal');
  assert.match(give, /m\.statusText = "Could not start " \+ name \+ " \(HTTP " \+ numText\(code\) \+ "\)\. Press OK to try it again\."/,
    'the refused sentence does not carry the status the server answered');
  assert.match(give, /m\.statusText = "Could not start " \+ name \+ "\. Press OK to try it again\."/,
    'the sentence for a playlist the node would not play was rewritten');
  assert.ok(give.indexOf('(HTTP ') < give.indexOf('"Could not start " + name + ". '),
    'the status variant is not the branch the refusal takes');
  // playerStop() clears the probe with the picture, so the code has to be read first.
  assert.ok(give.indexOf('code = m.probeCode') > 0 && give.indexOf('code = m.probeCode') < give.indexOf('playerStop()'),
    'the status is read after the probe was cleared with the picture');
});

test('the probe is started before the node asks, read on the tick and printed once', () => {
  const player = code(read('roku/source/player.brs'));
  const open = routine('roku/source/player.brs', 'playerOpen');
  const started = open.indexOf('playerProbeStart(url)');
  assert.ok(started > 0, 'playerOpen() never asks the server before the node does');
  assert.match(open, /if m\.playingVod = invalid then playerProbeStart\(url\)/,
    'a film is fetched in full by the probe, since a film\'s url is the film');
  assert.ok(started < open.indexOf('m.video.content = content'),
    'the probe runs after the node was handed the url, so it can only race it');

  const start = routine('roku/source/player.brs', 'playerProbeStart');
  assert.match(start, /playerProbeStop\(\)/,
    'a second tune keeps the previous channel\'s transfer on the message port');
  assert.match(start, /try[\s\S]*apiTransfer\(url\)[\s\S]*end try/,
    'the transfer is made where a throw would take the tune down instead of printing nothing');
  assert.match(start, /SetMinimumTransferRate\(1, 40\)/,
    'the rate floor gives the probe up before a cold channel\'s 25 000 ms answer');
  assert.match(start, /RetainBodyOnError\(true\)/, 'a refusal\'s body is thrown away, so its size cannot be said');
  assert.match(start, /AsyncGetToString\(\)/, 'the probe blocks the tick instead of answering off its event');

  const probe = routine('roku/source/player.brs', 'playerProbeTick');
  const line = probe.split('\n').find((l) => /print playerProbeLine\(code/.test(l));
  assert.ok(line, 'the tick never prints the probe line');
  assert.doesNotMatch(line, /url|key/i, 'the probe line is built from a url or a key');
  assert.match(line, /Len\(body\)/, 'the printed size is not the body the server sent');
  assert.match(line, /playerExtinfCount\(body\)/, 'the printed count is not the playlist\'s own segments');

  assert.match(routine('roku/source/player.brs', 'playerShut'), /playerProbeStop\(\)/,
    'leaving a picture leaves its probe transfer running');

  // Every live-probe print in the file: one line on each of the three exclusive paths - the answer, a
  // transfer that never answered, and a box that could not start one - and none of them carrying the url.
  const prints = player.split('\n').filter((l) => /print .*live-probe|print playerProbeLine/.test(l));
  assert.equal(prints.length, 3, `the console gets ${prints.length} probe lines instead of three paths`);
  for (const one of prints) assert.doesNotMatch(one, /url|\?key=|&key=/, 'a probe line carries the url or the key');

  const answered = probe.split('\n').filter((l) => /print playerProbeLine\(code/.test(l));
  assert.equal(answered.length, 1, 'the answered line has more than one print');
  // The pending flag is cleared before the print on both tick paths, so one tune cannot print again.
  const cleared = probe.indexOf('m.probePending = false');
  assert.ok(cleared > 0 && cleared < probe.indexOf('print playerProbeLine'),
    'the probe line can be printed again on a later tick of the same tune');

  const startSub = routine('roku/source/player.brs', 'playerProbeStart');
  assert.ok(startSub.indexOf('if reason <> ""') > 0 && startSub.indexOf('if reason <> ""') < startSub.indexOf('print "[videodyne] live-probe unavailable'),
    'the unavailable line is printed whether or not the probe started');
});
