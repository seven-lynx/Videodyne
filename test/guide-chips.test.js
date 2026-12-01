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
// asserted in `test/channelnames.test.js`), so a Networks or Genres chip that does not check `kind` lists
// every station - a listener's channel answering two chips that are about video.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const chipLine = (src, id) => src.split('\n').find((l) => l.trimStart().startsWith(`['${id}',`)) || '';

test('the Networks and Genres chips list video channels, not radio stations', () => {
  const web = read('public/app.js');
  for (const id of ['network', 'genre']) {
    const line = chipLine(web, id);
    assert.match(line, /kind !== 'radio'/, `the ${id} chip lists a radio station: ${line || '(chip not found)'}`);
  }
  assert.match(chipLine(web, 'radio'), /c\.kind === 'radio'/, 'and Radio still lists them, so they are not lost');
});

test('the Android guide filters the same way', () => {
  const kt = read('android/app/src/main/java/com/videodyne/Filters.kt');
  const genres = kt.split('\n').find((l) => l.includes('GENRES = ChannelFilter(')) || '';
  assert.match(genres, /kind != "radio"/, `the Android Genres chip lists a radio station: ${genres || '(chip not found)'}`);
});
