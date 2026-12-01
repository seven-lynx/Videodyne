// Slapstick (silent comedy, 1915-1917). Charlie Chaplin's Mutual and Essanay shorts, from the
// public-domain transfers under `silent_films`. The Keaton and Chaplin films already in `silent-era`
// are not repeated here.
import { row } from './row.js';

export default {
  id: 'slapstick',
  name: 'Slapstick',
  type: 'clips',
  basis: 'pd-us',
  source: 'https://archive.org/details/silent_films',
  verified: '2026-12-01',
  optIn: true,
  items: [
    row('CC_1916_10_02_ThePawnshop', 'CC_1916_10_02_ThePawnshop_512kb.mp4', 1222, 'The Pawnshop', 1916),
    row('CC_1916_09_04_TheCount', 'CC_1916_09_04_TheCount_512kb.mp4', 1211, 'The Count', 1916),
    row('CC_1916_05_15_TheFloorwalker', 'CC_1916_05_15_TheFloorwalker_512kb.mp4', 1170, 'The Floorwalker', 1916),
    row('CC_1917_06_17_TheImmigrant', 'CC_1917_06_17_TheImmigrant_512kb.mp4', 1200, 'The Immigrant', 1917),
    row('CC_1916_12_04_TheRink', 'CC_1916_12_04_TheRink_512kb.mp4', 1170, 'The Rink', 1916),
    row('CC_1915_10_04_CharlieShanghaied', 'CC_1915_10_04_CharlieShanghaied_512kb.mp4', 1391, 'Shanghaied', 1915),
  ],
};
