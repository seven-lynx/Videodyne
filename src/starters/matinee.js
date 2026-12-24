// Matinee (silent films, 1916-1928). Public-domain silent features from `silent_films`: The Mark of
// Zorro, The Thief of Bagdad, The Phantom of the Opera, and twelve more that fill the evening.
// Plain transfers, not the restored or re-scored uploads.
import { row } from './row.js';

export default {
  id: 'matinee',
  name: 'Matinee',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/silent_films',
  verified: '2026-12-23',
  optIn: true,
  items: [
    row('markofzorro-1920', 'markofzorro.mp4', 4458, 'The Mark of Zorro', 1920),
    row('TheThiefOfBagdad1924', 'TOB1924-512.mp4', 8422, 'The Thief of Bagdad', 1924),
    row('ThePhantomoftheOpera', 'Phantom_of_the_Opera_512kb.mp4', 6389, 'The Phantom of the Opera', 1925),
    row('Intolerance', 'Intolerance_512kb.mp4', 10587, 'Intolerance', 1916),
    row('BattleshipPotemkin_644', 'TheBattleshipPotemkinsergeiM.Eisenstein1925.mp4', 4392, 'Battleship Potemkin', 1925),
    row('brokenblossoms1919', 'Broken_Blossoms_512kb.mp4', 5329, 'Broken Blossoms', 1919),
    row('silent-ben-hur-a-tale-of-the-christ-1925', 'Ben Hur, A Tale Of The Christ (1925).mp4', 8467, 'Ben-Hur: A Tale of the Christ', 1925),
    row('OrphansoftheStorm', 'OrphansoftheStorm_512kb.mp4', 8636, 'Orphans of the Storm', 1921),
    row('MyMovie_201801', 'My Movie.mp4', 4449, 'Our Hospitality', 1923),
    row('the-navigator-1924', 'The Navigator (1924).mp4', 3583, 'The Navigator', 1924),
    row('silent-safety-last', 'Safety Last!.mp4', 4433, 'Safety Last!', 1923),
    row('silent-the-freshman', 'The Freshman.mp4', 4616, 'The Freshman', 1925),
    row('WayDownEast_201312', 'Way-Down-East-v2.mp4', 8875, 'Way Down East', 1920),
    row('metropolis-1927-english-titles', 'Metropolis-1927-EnglishTitles.ia.mp4', 8937, 'Metropolis', 1927),
    row('TheCrowd1928', 'The Crowd (1928).mp4', 5594, 'The Crowd', 1928),
  ],
};
