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

// The second wave: each brand is a rule over a fixture, so the count is what proves the patterns
// both take the members and leave the lookalikes off. Every one of these plays in release order.
const MARATHONS = [
  {
    id: 'tradecraft', filmCount: 3, showCount: 1,
    films: [
      film('Mission: Impossible', 1996), film('Mission: Impossible - Fallout', 2018),
      film('Mission: Impossible - Dead Reckoning Part One', 2023), film('The Mission', 1986),
    ],
    shows: [show('Mission: Impossible', 1966), show('Impossible', 2024)],
  },
  {
    id: 'precinct', filmCount: 4, showCount: 1,
    films: [
      film('Lethal Weapon', 1987), film('Lethal Weapon 2', 1989), film('Lethal Weapon 3', 1992),
      film('Lethal Weapon 4', 1998), film('Weapon of Choice', 2001),
    ],
    shows: [show('Lethal Weapon', 2016), show('Weapon', 2020)],
  },
  {
    id: 'vault', filmCount: 4, showCount: 0,
    films: [
      film("Ocean's Eleven", 2001), film("Ocean's Twelve", 2004), film("Ocean's Thirteen", 2007),
      film("Ocean's Eight", 2018), film('The Vault', 2021),
    ],
    shows: [show('The Vault', 2022)],
  },
  {
    id: 'behemoth', filmCount: 6, showCount: 2,
    films: [
      film('Jurassic Park', 1993), film('The Lost World: Jurassic Park', 1997),
      film('Jurassic Park III', 2001), film('Jurassic World', 2015),
      film('Jurassic World: Fallen Kingdom', 2018), film('Jurassic World Dominion', 2022),
      film('The Lost World', 1925),
    ],
    shows: [
      show('Jurassic World: Camp Cretaceous', 2020), show('Jurassic World: Chaos Theory', 2024),
      show('Planet Earth', 2006),
    ],
  },
  {
    id: 'paradox', filmCount: 3, showCount: 1,
    films: [
      film('Back to the Future Part III', 1990), film('Back to the Future', 1985),
      film('Back to the Future Part II', 1989), film('Timecop', 1994),
    ],
    shows: [show('Back to the Future', 1991), show('Timecop', 1997)],
  },
  {
    id: 'apex', filmCount: 10, showCount: 1,
    films: [
      film('Planet of the Apes', 1968), film('Beneath the Planet of the Apes', 1970),
      film('Escape from the Planet of the Apes', 1971), film('Conquest of the Planet of the Apes', 1972),
      film('Battle for the Planet of the Apes', 1973), film('Planet of the Apes', 2001),
      film('Rise of the Planet of the Apes', 2011), film('Dawn of the Planet of the Apes', 2014),
      film('War for the Planet of the Apes', 2017), film('Kingdom of the Planet of the Apes', 2024),
      film('Apes', 2018),
    ],
    shows: [show('Planet of the Apes', 1974), show('Ape', 2020)],
  },
  {
    id: 'hive', filmCount: 5, showCount: 1,
    films: [
      film('Alien', 1979), film('Aliens', 1986), film('Prometheus', 2012),
      film('Alien: Covenant', 2017), film('Alien: Romulus', 2024), film('Alien Nation', 1988),
    ],
    shows: [show('Alien: Earth', 2025), show('Alien Nation', 1989)],
  },
  {
    id: 'castle-rock', filmCount: 5, showCount: 2,
    films: [
      film('Carrie', 1976), film('The Shining', 1980), film('Misery', 1990),
      film('The Shawshank Redemption', 1994), film('It', 2017), film('It Follows', 2014),
    ],
    shows: [show('Castle Rock', 2018), show('The Outsider', 2020), show('Friends', 1994)],
  },
  {
    id: 'treasure', filmCount: 5, showCount: 1,
    films: [
      film('Raiders of the Lost Ark', 1981), film('Indiana Jones and the Temple of Doom', 1984),
      film('Indiana Jones and the Last Crusade', 1989),
      film('Indiana Jones and the Kingdom of the Crystal Skull', 2008),
      film('Indiana Jones and the Dial of Destiny', 2023), film('National Treasure', 2004),
    ],
    shows: [show('The Young Indiana Jones Chronicles', 1992), show('National Treasure', 2022)],
  },
  {
    id: 'outbreak', filmCount: 4, showCount: 1,
    films: [
      film('Resident Evil', 2002), film('Resident Evil: Apocalypse', 2004),
      film('Resident Evil: Extinction', 2007), film('Resident Evil: The Final Chapter', 2016),
      film('Outbreak', 1995),
    ],
    shows: [show('Resident Evil', 2022), show('The Last of Us', 2023)],
  },
  {
    id: 'machine', filmCount: 4, showCount: 1,
    films: [
      film('The Terminator', 1984), film('Terminator 2: Judgment Day', 1991),
      film('Terminator 3: Rise of the Machines', 2003), film('Terminator Genisys', 2015),
      film('The Machine', 2013),
    ],
    shows: [show('Terminator: The Sarah Connor Chronicles', 2008), show('Westworld', 2016)],
  },
  {
    id: 'pixar', filmCount: 5, showCount: 2,
    films: [
      film('Toy Story', 1995), film('Up', 2009), film('Inside Out', 2015), film('Coco', 2017),
      film('A Studio Title', 2020, ['Pixar Animation Studios']), film('Up in the Air', 2009),
      film('Braveheart', 1995),
    ],
    shows: [
      show('Monsters at Work', 2021), show('Dug Days', 2021), show('Friends', 1994),
    ],
  },
];

test('each marathon brand matches its fixture and counts only its members', () => {
  for (const { id, films, shows, filmCount, showCount } of MARATHONS) {
    const f = of(id);
    assert.ok(f, `${id} is on the roster`);
    assert.equal(films.filter((x) => matchFranchise(f, x)).length, filmCount, `${id} films`);
    assert.equal(shows.filter((x) => matchFranchise(f, x)).length, showCount, `${id} shows`);
  }
});

test('the twelve marathon brands hold their reserved blocks beside the first four', () => {
  const blocks = {
    tradecraft: ['Tradecraft', 206, 409],
    precinct: ['Precinct', 209, 412],
    vault: ['Vault', 212, 415],
    behemoth: ['Behemoth', 215, 418],
    paradox: ['Paradox', 218, 421],
    apex: ['Apex', 221, 424],
    hive: ['Hive', 224, 427],
    'castle-rock': ['Castle Rock', 227, 430],
    treasure: ['Treasure', 230, 433],
    outbreak: ['Outbreak', 233, 436],
    machine: ['Machine', 236, 439],
    pixar: ['Pixar', 239, 442],
  };
  for (const [id, [brand, tv, film]] of Object.entries(blocks)) {
    const f = of(id);
    assert.ok(f, id);
    assert.equal(f.brand, brand, `${id} brand`);
    assert.equal(f.tv, tv, `${id} television number`);
    assert.equal(f.film, film, `${id} film number`);
    assert.equal(f.channels.find((c) => c.kind === 'tv').name, brand, `${id} television channel`);
    assert.ok(f.channels.find((c) => c.kind === 'movie').name.startsWith(`${brand} `), `${id} film channel`);
  }
  assert.deepEqual([of('marvel').tv, of('marvel').film], [197, 397]);
  assert.deepEqual([of('dc').tv, of('dc').film], [200, 400]);
  assert.deepEqual([of('star-wars').tv, of('star-wars').film], [203, 403]);
  assert.deepEqual([of('bond').tv, of('bond').film], [undefined, 406]);
});

test('each marathon brand plays its films in release order', () => {
  for (const { id, films } of MARATHONS) {
    const f = of(id);
    const matched = films.filter((x) => matchFranchise(f, x));
    const actual = matched.slice().sort(orderOf(`franchise:${id}:movie`)).map((x) => x.title);
    const expected = matched.slice()
      .sort((a, b) => (a.year - b.year) || a.title.localeCompare(b.title)).map((x) => x.title);
    assert.deepEqual(actual, expected, `${id} order`);
  }
});
