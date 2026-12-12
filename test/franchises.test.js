import test from 'node:test';
import assert from 'node:assert/strict';
import { FRANCHISES, FRANCHISE_MIN_FILMS, isFranchiseKey, matchFranchise, orderOf } from '../src/franchises.js';

// A franchise is a rule over a library, not a genre: a title has to start with the brand's own word,
// because `avengers` is inside `Scavengers` and `blade` is inside `Sling Blade`. The order is the whole
// reason the channel exists - canon was ruled over release order on 2026-12-12 - so it is asserted as a
// sequence, never as a set.
const of = (id) => FRANCHISES.find((f) => f.id === id);
const film = (title, year = 2000, studios = []) => ({ kind: 'movie', title, year, studios });
const show = (title, year = 2000) => ({ kind: 'tv', title, year });

test('Marvel takes the films and shows the brand owns, and a word inside another title is not one', () => {
  const m = of('marvel');
  assert.equal(matchFranchise(m, film('Iron Man', 2008)), true);
  assert.equal(matchFranchise(m, film('The Avengers', 2012)), true);
  assert.equal(matchFranchise(m, film('Avengers - Age of Ultron', 2015)), true);
  assert.equal(matchFranchise(m, film('Blade', 1998)), true);
  assert.equal(matchFranchise(m, film('Sling Blade', 1996)), false);
  assert.equal(matchFranchise(m, film('Blade Runner', 1982)), false);
  assert.equal(matchFranchise(m, show("X-Men '97", 2024)), true);
  assert.equal(matchFranchise(m, show('Scavengers Reign', 2023)), false);
});

test('DC drops the two titles that only sound like one, and keeps the animated Batman', () => {
  const d = of('dc');
  assert.equal(matchFranchise(d, film('The Dark Knight', 2008)), true);
  assert.equal(matchFranchise(d, film('The LEGO Batman Movie', 2017)), true);
  assert.equal(matchFranchise(d, film('Judge Dredd', 1995)), false);
  assert.equal(matchFranchise(d, film('Dredd', 2012)), false);
  assert.equal(matchFranchise(d, film('Broken Arrow', 1996)), false);
  assert.equal(matchFranchise(d, show('Peacemaker', 2022)), true);
});

test('Star Wars takes the episodic films and the shows, and Bond drops the 1967 spoof', () => {
  const s = of('star-wars');
  assert.equal(matchFranchise(s, film('Star Wars Episode IV - A New Hope', 1977)), true);
  assert.equal(matchFranchise(s, film('Rogue One - A Star Wars Story', 2016)), true);
  assert.equal(matchFranchise(s, show('The Mandalorian', 2019)), true);
  const b = of('bond');
  assert.equal(matchFranchise(b, film('Dr. No', 1962)), true);
  assert.equal(matchFranchise(b, film('Casino Royale', 2006)), true);
  assert.equal(matchFranchise(b, film('Casino Royale', 1967)), false, 'the spoof shares the title and is not Bond');
});

test('a title the roster never names is claimed by no franchise', () => {
  for (const f of FRANCHISES) assert.equal(matchFranchise(f, film('A Perfect Getaway', 2009)), false, f.id);
  assert.ok(FRANCHISE_MIN_FILMS >= 2, 'one film is a shelf, not a channel');
});

test('Star Wars plays in episode order, with the anthology films where they belong', () => {
  const order = orderOf('franchise:star-wars:movie');
  const seq = [
    film('Star Wars Episode IV - A New Hope', 1977),
    film('Star Wars Episode I - The Phantom Menace', 1999),
    film('Rogue One - A Star Wars Story', 2016),
    film('Star Wars Episode III - Revenge of the Sith', 2005),
    film('Solo', 2018),
  ].sort(order).map((f) => f.title);
  assert.deepEqual(seq, [
    'Star Wars Episode I - The Phantom Menace',
    'Star Wars Episode III - Revenge of the Sith',
    'Solo',
    'Rogue One - A Star Wars Story',
    'Star Wars Episode IV - A New Hope',
  ]);
});

test('the MCU plays in story order, and a legacy title follows the saga by year', () => {
  const order = orderOf('franchise:marvel:movie');
  const seq = [
    film('The Avengers', 2012),
    film('Iron Man', 2008),
    film('Captain America - The First Avenger', 2011),
    film('X-Men First Class', 2011),
    film('Iron Man 2', 2010),
  ].sort(order).map((f) => f.title);
  assert.deepEqual(seq, [
    'Captain America - The First Avenger',
    'Iron Man',
    'Iron Man 2',
    'The Avengers',
    'X-Men First Class',
  ]);
});

test('a television channel plays the earlier show first and its episodes in order', () => {
  const order = orderOf('franchise:star-wars:tv');
  const seq = [
    { title: 'Ahsoka E1', show_title: 'Ahsoka', show_year: 2023, season: 1, episode: 1, path: '/a1' },
    { title: 'Mandalorian E2', show_title: 'The Mandalorian', show_year: 2019, season: 1, episode: 2, path: '/m2' },
    { title: 'Mandalorian E1', show_title: 'The Mandalorian', show_year: 2019, season: 1, episode: 1, path: '/m1' },
  ].sort(order).map((i) => i.title);
  assert.deepEqual(seq, ['Mandalorian E1', 'Mandalorian E2', 'Ahsoka E1']);
});

test('only a franchise key gets an order; every other channel keeps its rotation', () => {
  assert.equal(isFranchiseKey('franchise:marvel:movie'), true);
  assert.equal(isFranchiseKey('franchise:star-wars:tv'), true);
  assert.equal(isFranchiseKey('movie:genre:action'), false);
  assert.equal(isFranchiseKey('tv:studio:bbc one'), false);
  assert.equal(orderOf('movie:genre:action'), null);
});
