// A pair answer from a fake yt-dlp is played, not refused, and it is played as two inputs.
//
// `resolveYt` refuses nothing at two URLs any more: it hands the broadcaster the video and the audio, which is
// the shape `runLive` already took for a YouTube live source. The broadcaster side is read as source because
// `runContent` builds a command line; what matters is that the picture comes from the first input and the sound
// from the second, with the offset and the read rate on both.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveYt } from '../src/youtube.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('two URLs are an answer, not a refusal', async () => {
  const exec = async () => ({ code: 0, out: 'https://x.invalid/v.mp4\nhttps://x.invalid/a.m4a\n', err: '' });
  const got = await resolveYt('yt:abc12345678', { exec, fresh: true });
  assert.deepEqual(got, ['https://x.invalid/v.mp4', 'https://x.invalid/a.m4a']);
});

test('one URL is still the one input it always was', async () => {
  const exec = async () => ({ code: 0, out: 'https://x.invalid/one.mp4\n', err: '' });
  assert.equal(await resolveYt('yt:abc12345679', { exec, fresh: true }), 'https://x.invalid/one.mp4');
});

test('three URLs are still a failure, and named', async () => {
  const exec = async () => ({ code: 0, out: 'https://x.invalid/1\nhttps://x.invalid/2\nhttps://x.invalid/3\n', err: '' });
  assert.equal(await resolveYt('yt:abc12345680', { exec, fresh: true }), null);
});

test('the command asks for the height it was given', async () => {
  let seen = '';
  const exec = async (bin, args) => { seen = args.join(' '); return { code: 0, out: '', err: '' }; };
  await resolveYt('yt:abc12345681', { exec, fresh: true, maxHeight: 1080 });
  assert.match(seen, /-f b\[height<=1080\]\/b\[height<=720\]\/bv\*\[height<=1080\]\+ba/);
});

test('the broadcaster plays the pair as two inputs, both seeked and paced', () => {
  const src = read('src/broadcaster.js');
  assert.match(src, /const pair = Array\.isArray\(file\) && file\.length === 2;/, 'runContent does not recognise a pair');
  assert.match(src, /if \(pair\) args\.push\(\.\.\.at, '-i', file\[1\]\);/, 'the audio is not a second input');
  assert.match(src, /args\.push\('-map', `1:a:\$\{i\}`\)/, 'the sound is not mapped from the second input');
});
