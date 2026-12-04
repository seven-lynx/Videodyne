import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { entriesFrom } from '../src/youtube.js';

// `node tools/music.mjs` is the check a music-channel offer can have (`docs/FEATURES.md`), and the number it
// prints is how many of a curator's titles come apart as "Artist - Title" - the share that decides whether the
// guide reads like a music channel or like a feed of shouts. It spawns yt-dlp as it loads, so it cannot be
// imported here: it is read as text, and the count it advertises is proven on the parser it uses.
const tool = fs.readFileSync(new URL('../tools/music.mjs', import.meta.url), 'utf8');

test('the checker asks the parser to split, the way the scanner does', () => {
  assert.match(tool, /entriesFrom\(json, \{ splitArtist: true \}\)/, 'the checker parses without splitting, so it reports 0 artist titles for every row');
  assert.match(tool, /items\.filter\(\(i\) => i\.artist\)\.length/, 'the number it prints is not the artist count');
});

test('a listing of "Artist - Song" really does count as parsed', () => {
  const listing = {
    entries: [
      { id: 'aaaaaaaaaaa', title: 'Chase & Status - Alive (Official Video)', duration: 240 },
      { id: 'bbbbbbbbbbb', title: 'Sub Focus - Solar System (Official Music Video)', duration: 210 },
      { id: 'ccccccccccc', title: 'UKF', duration: 90 },
    ],
  };
  assert.equal(entriesFrom(listing).filter((i) => i.artist).length, 0, 'without the option nothing is an artist - the 0 the tool used to print');
  const split = entriesFrom(listing, { splitArtist: true });
  assert.equal(split.filter((i) => i.artist).length, 2, 'the split count is not the count the tool reports');
  assert.deepEqual([split[0].artist, split[0].title], ['Chase & Status', 'Alive'], 'the artist is taken out of the upload title');
  assert.equal(split[2].artist, '', 'a title with no delimiter must stay one title, never a guess at who made it');
});
