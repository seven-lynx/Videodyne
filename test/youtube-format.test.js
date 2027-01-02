// The YouTube ladder: a combined format where there is one, the video-and-audio pair where there is not.
//
// The owner reported a 720p ceiling on a server whose stream height is 1080. The ladder asked for
// `b[height<=720]/b`, which is the combined format capped at 720 and whatever `b` answers otherwise - and
// `b` is capped at 720 too, so a 1080p upload came back as 720 no matter what. Many uploads above 720 are
// separate tracks only, which is why the pair exists in `runLive` and not here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ytFormat, streamFrom } from '../src/yt-format.js';

test('the ladder asks for 1080 by default, keeps 720 combined, and has the pair behind it', () => {
  const f = ytFormat();
  assert.match(f, /^b\[height<=1080\]\/b\[height<=720\]\//, `the combined rungs lead and stay under 1080: ${f}`);
  assert.match(f, /bv\*\[height<=1080\]\+ba/, 'there is no 1080 pair rung');
  assert.match(f, /bv\*\[height<=720\]\+ba$/, 'the 720 pair is not the last resort');
  assert.doesNotMatch(f, /b\[height<=720\]\/b$/, 'the old ladder, which capped everything at 720, is back');
});

test('the setting moves the ceiling, and is held between 480 and 2160', () => {
  assert.match(ytFormat(480), /height<=480/);
  assert.match(ytFormat(2160), /height<=2160/);
  assert.match(ytFormat(100), /height<=480/, 'a height below the floor is clamped');
  assert.match(ytFormat(9999), /height<=2160/, 'a height above the ceiling is clamped');
  assert.match(ytFormat('nonsense'), /height<=1080/, 'an unusable value falls back to 1080');
});

test('one URL is a combined answer and two are the pair, not a failure', () => {
  assert.deepEqual(streamFrom(['https://x/a']), { url: 'https://x/a' });
  const two = streamFrom(['https://x/v', 'https://x/a']);
  assert.equal(two.url, null);
  assert.deepEqual(two.urls, ['https://x/v', 'https://x/a']);
  assert.equal(streamFrom([]).url, null);
});
