import test from 'node:test';
import assert from 'node:assert/strict';
import { liveInputs, liveArgs } from '../src/broadcaster.js';

// A live channel's sound was reported a second or two ahead of its picture on the music channels. Measured on
// four of them - @LofiGirl, @hospitalrecords and two of the Rhino stations - the video playlist and the audio
// playlist start within 2 ms of each other, and the 21-80 ms a produced segment shows is the AAC packet that
// straddles each segment cut (audio packets 21.333 ms apart, the video keyframe landing mid-packet), not an
// input that begins earlier. So nothing here aligns the two inputs: the arguments are pinned exactly as they
// stand, and a later change that moves them has to say why in this file. `-isync 0` was tried on the second
// input and answered byte-identical segments, which is what a source already on one clock looks like.

const VIDEO = 'https://example.test/video.m3u8';
const AUDIO = 'https://example.test/audio.m3u8';
const VF = 'yadif=0:-1:1,scale=1280:720,setsar=1,fps=25,format=yuv420p';
const CODEC = ['-c:v', 'libx264', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2'];
const LOOK = ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '15000000'];
const AF = 'aresample=48000:async=1,aformat=channel_layouts=stereo';

test('a split source is two inputs, each reconnected on its own, and no sync option between them', () => {
  const args = liveArgs({ urls: [VIDEO, AUDIO], info: { hasVideo: true, hasAudio: true }, vf: VF, codec: CODEC });
  assert.deepEqual(args, ['-hide_banner', '-loglevel', 'error', '-nostdin',
    ...LOOK, '-i', VIDEO,
    ...LOOK, '-i', AUDIO,
    '-map', '0:v:0', '-map', '1:a:0', '-vf', VF, '-af', AF, ...CODEC]);
  assert.equal(args.includes('-isync'), false, 'the picture input is the clock, and nothing overrides it');
  assert.equal(args.includes('-copyts'), false, 'the muxer keeps its own timeline offset across runs');
});

test('one URL is one clock, so its arguments are exactly what they were', () => {
  const args = liveArgs({ urls: [VIDEO], info: { hasVideo: true, hasAudio: true }, vf: VF, codec: CODEC });
  assert.deepEqual(args, ['-hide_banner', '-loglevel', 'error', '-nostdin',
    ...LOOK, '-i', VIDEO,
    '-map', '0:v:0', '-map', '0:a:0', '-vf', VF, '-af', AF, ...CODEC],
  'a channel with one input takes no second map and no sync option');
});

test('a video-only source gets silence to mux against, as it always has', () => {
  const args = liveArgs({ urls: [VIDEO], info: { hasVideo: true, hasAudio: false }, vf: VF, codec: CODEC });
  assert.deepEqual(args.slice(args.indexOf('-f'), args.indexOf('-f') + 5), ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-shortest']);
  assert.deepEqual(args.slice(args.indexOf('-map'), args.indexOf('-map') + 6), ['-map', '0:v:0', '-map', '1:a:0', '-vf', VF], 'the silence is the second input');
});

test('a live link is asked to reconnect, and a local file for nothing', () => {
  assert.deepEqual(liveInputs(['http://example.test/a.m3u8', 'C:\\media\\film.mkv']),
    ['-hide_banner', '-loglevel', 'error', '-nostdin', ...LOOK, '-i', 'http://example.test/a.m3u8', '-i', 'C:\\media\\film.mkv'],
    'a local file that drops is a broken file, not a live link to retry');
});

test('the builder is pure: no input is mutated and the same call answers the same line', () => {
  const urls = [VIDEO, AUDIO];
  const info = { hasVideo: true, hasAudio: true };
  const first = liveArgs({ urls, info, vf: VF, codec: CODEC });
  assert.deepEqual(liveArgs({ urls, info, vf: VF, codec: CODEC }), first);
  assert.deepEqual(urls, [VIDEO, AUDIO]);
  assert.deepEqual(info, { hasVideo: true, hasAudio: true });
  first.push('-x');
  assert.equal(liveArgs({ urls, info, vf: VF, codec: CODEC }).includes('-x'), false, 'a caller cannot poison the next line');
});
