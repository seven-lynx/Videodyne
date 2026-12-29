import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNfo } from '../src/nfo.js';

// `parseNfo` answers one shape whatever the file carried: the fields that repeat are arrays, and a single
// entry does not arrive as a string where the scanner expects a list. `<thumb>` joined that set when a
// series started taking its art from the NFO, because a show's file can carry the season's picture and an
// actor's portrait in the same element.

test('a tvshow.nfo thumb is a list, whether the file carries one or several', () => {
  const one = parseNfo('<tvshow><title>Lanterns</title><thumb>poster.jpg</thumb></tvshow>');
  assert.deepEqual(one.thumbs, ['poster.jpg']);
  const two = parseNfo('<tvshow><thumb>poster.jpg</thumb><thumb>https://example.test/fanart.jpg</thumb></tvshow>');
  assert.deepEqual(two.thumbs, ['poster.jpg', 'https://example.test/fanart.jpg'], 'both keep their order');
  assert.deepEqual(parseNfo('<tvshow><title>No art</title></tvshow>').thumbs, [], 'no thumb is an empty list');
});

test('the fields a series page reads keep the shape the scanner stores', () => {
  const n = parseNfo(`<tvshow>
    <title>12 Monkeys</title><plot>Time travel.</plot><year>2015</year>
    <studio>Syfy</studio><genre>Sci-Fi</genre><genre>Drama</genre><mpaa>TV-14</mpaa>
    <thumb>https://artworks.thetvdb.com/banners/person/370945/65c5764624de4.jpg</thumb>
  </tvshow>`);
  assert.equal(n.kind, 'tvshow');
  assert.equal(n.title, '12 Monkeys');
  assert.equal(n.year, 2015, 'a parsed year is a number');
  assert.deepEqual(n.studios, ['Syfy']);
  assert.deepEqual(n.genres, ['Sci-Fi', 'Drama']);
  assert.equal(n.mpaa, 'TV-14');
});

test('an unparseable nfo answers null rather than throwing', () => {
  assert.equal(parseNfo('not xml at all'), null);
});
