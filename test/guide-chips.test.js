import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The guide's chips are declared in two clients and neither can be imported: `public/app.js` is a classic
// script that reads the document, and the Android table is Kotlin. So they are read as text, the way
// `test/brand-text.test.js` reads the web surface - a chip that lists the wrong channels is a string that
// goes stale silently, and this is what notices.
//
// Radio is the case: a station carries its brand as `network` and its genre as `radio:genre:*` (the row is
// asserted in `test/channelnames.test.js`), so a Networks or Genres chip that does not check the channel's
// medium lists every station - a listener's channel answering two chips that are about video. The medium is
// `channels.medium` with the `kind` behind it (`mediumOf`, CHIP/C1): a live channel is one kind and either a
// music-video or a radio station, so every chip that decides a medium reads the medium and not `kind`.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const chipLine = (src, id) => src.split('\n').find((l) => l.trimStart().startsWith(`['${id}',`)) || '';

test('the Networks and Genres chips list video channels, not radio stations', () => {
  const web = read('public/app.js');
  for (const id of ['network', 'genre']) {
    const line = chipLine(web, id);
    assert.match(line, /mediumOf\(c\) !== 'radio'/, `the ${id} chip lists a radio station: ${line || '(chip not found)'}`);
  }
  assert.match(chipLine(web, 'radio'), /mediumOf\(c\) === 'radio'/, 'and Radio still lists them, so they are not lost');
  assert.match(web, /const mediumOf = \(c\) => c\.medium \|\| c\.kind/, 'and a channel with no medium answers as its kind, so a database from before the column is unchanged');
});

test('the Android guide filters the same way', () => {
  const kt = read('android/app/src/main/java/com/videodyne/Filters.kt');
  const genres = kt.split('\n').find((l) => l.includes('GENRES = ChannelFilter(')) || '';
  assert.match(genres, /kind != "radio"/, `the Android Genres chip lists a radio station: ${genres || '(chip not found)'}`);
});

test('the music chip is the music-video chip, in both clients and under one label', () => {
  // `kind='music'` is built only from `musicvideo` items (`src/channels.js:454`); an audio track is
  // `radio`. So the chip that names this medium lists exactly the music-video channels, and a second
  // chip beside it would list the same channels twice.
  const web = read('public/app.js');
  const line = chipLine(web, 'music');
  assert.match(line, /'Music Videos'/, `the web chip is not labelled for what it lists: ${line || '(chip not found)'}`);
  assert.match(line, /mediumOf\(c\) === 'music'/, 'and it still selects by the channel\'s medium, which is its kind until a pack declares one');
  assert.equal(chipLine(web, 'network').includes("'Music Videos'"), false, 'no second chip copies it');
  const kt = read('android/app/src/main/java/com/videodyne/Filters.kt');
  const music = kt.split('\n').find((l) => l.includes('MUSIC = ChannelFilter(')) || '';
  assert.match(music, /"Music Videos"/, `the Android chip is not labelled the same: ${music || '(chip not found)'}`);
  assert.match(music, /it\.kind == "music"/, 'and it selects the same channels');
  assert.match(music, /"music"/, 'the id stays `music`, so a saved filter survives the rename');
});
