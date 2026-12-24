// Slapstick (silent comedy, 1915-1923). Charlie Chaplin and Buster Keaton shorts from the
// public-domain transfers under `silent_films`. The Keaton and Chaplin films already in `silent-era`
// are not repeated here.
import { row } from './row.js';

export default {
  id: 'slapstick',
  name: 'Slapstick',
  type: 'clips',
  basis: 'pd-us',
  source: 'https://archive.org/details/silent_films',
  verified: '2026-12-23',
  optIn: true,
  items: [
    row('CC_1916_10_02_ThePawnshop', 'CC_1916_10_02_ThePawnshop_512kb.mp4', 1222, 'The Pawnshop', 1916),
    row('CC_1916_09_04_TheCount', 'CC_1916_09_04_TheCount_512kb.mp4', 1211, 'The Count', 1916),
    row('CC_1916_05_15_TheFloorwalker', 'CC_1916_05_15_TheFloorwalker_512kb.mp4', 1170, 'The Floorwalker', 1916),
    row('CC_1917_06_17_TheImmigrant', 'CC_1917_06_17_TheImmigrant_512kb.mp4', 1200, 'The Immigrant', 1917),
    row('CC_1916_12_04_TheRink', 'CC_1916_12_04_TheRink_512kb.mp4', 1170, 'The Rink', 1916),
    row('CC_1915_10_04_CharlieShanghaied', 'CC_1915_10_04_CharlieShanghaied_512kb.mp4', 1391, 'Shanghaied', 1915),
    row('silent-the-cure', 'The Cure.mp4', 1587, 'The Cure', 1917),
    row('silent-easy-street', 'Easy Street.mp4', 1621, 'Easy Street', 1917),
    row('CC_1916_08_07_One_A_M', 'CC_1916_08_07_One_A_M_512kb.mp4', 1009, 'One A.M.', 1916),
    row('silent-the-adventurer', 'The Adventurer.mp4', 1427, 'The Adventurer', 1917),
    row('silent-behind-the-screen', 'Behind the Screen.mp4', 1524, 'Behind the Screen', 1916),
    row('silent-the-fireman', 'The Fireman.mp4', 1464, 'The Fireman', 1916),
    row('silent-the-vagabond', 'The Vagabond.mp4', 1585, 'The Vagabond', 1916),
    row('silent-one-week', 'One Week.mp4', 1488, 'One Week', 1920),
    row('silent-the-goat', 'The Goat.mp4', 1408, 'The Goat', 1921),
    row('silent-neighbors', 'Neighbors.mp4', 1064, 'Neighbors', 1920),
    row('ThePlayhouse', 'The_Playhouse_512kb.mp4', 1208, 'The Playhouse', 1921),
    row('Convict13', 'Convict_13_512kb.mp4', 1219, 'Convict 13', 1920),
    row('silent-the-blacksmith', 'The Blacksmith.mp4', 1310, 'The Blacksmith', 1922),
    row('TheScarecrow1920', 'The-Scarecrow-v2.mp4', 1086, 'The Scarecrow', 1920),
    row('TheBoat', 'The_Boat_512kb.mp4', 1608, 'The Boat', 1921),
    row('silent-the-love-nest', 'The Love Nest.mp4', 1418, 'The Love Nest', 1923),
    row('silent-the-pilgrim', 'The Pilgrim.mp4', 2380, 'The Pilgrim', 1923),
  ],
};
