// "Lone Star Westerns" - the John Wayne programmers made for Lone Star Productions in 1933-37, plus
// neighbouring poverty-row Westerns of the same years. All fell into the public domain; the
// colorized and 4K uploads of the same films are later derivatives and are deliberately not listed.
import { row } from './row.js';

export default {
  id: 'lone-star-westerns',
  name: 'Lone Star Westerns',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-12-23',
  items: [
    row('TheRangeFeud1931-BuckJonesAndJohnWayne', 'TheRangeFeud1931-buckJonesAndJohnWayne.mp4', 3440, 'The Range Feud', 1931, { genres: ['western'], plot: 'A sheriff and a rancher\'s son hunt the man who killed a cattleman.' }),
    row('TwoFistedLawWithTimMccoyAndJohnWayne1932', 'TimMccoyAndJohnWayne-Two-fistedLaw-1932.mp4', 3413, 'Two-Fisted Law', 1932, { genres: ['western'], plot: 'A rancher fights a crooked banker for his land and his name.' }),
    row('TheLawlessFrontier1934', 'TheLawlessFrontier1934.mp4', 2988, 'The Lawless Frontier', 1934, { genres: ['western'], plot: 'A drifter avenges the murder of a prospector and his wife.' }),
    row('RandyRidesAlone', 'RandyRideAlone.mp4', 3140, 'Randy Rides Alone', 1934, { genres: ['western'], plot: 'A cowboy infiltrates a gang to clear his name of murder.' }),
    row('TheLuckyTexan', 'TheLuckyTexan.mp4', 3267, 'The Lucky Texan', 1934, { genres: ['western'], plot: 'Two partners strike gold and are cheated out of their claim.' }),
    row('TheManFromUtah', 'TheManFromUtah.mp4', 3090, 'The Man from Utah', 1934, { genres: ['western'], plot: 'A drifter enters a rodeo to expose the men fixing its races.' }),
    row('johnwaynewesterns', 'Blue-Steel-1934-JohnWayne.mp4', 3247, 'Blue Steel', 1934, { genres: ['western'], plot: 'A marshal hunts the outlaws who robbed a town and killed its sheriff.' }),
    row('TheDawnRider', 'TheDawnRider.mp4', 3321, 'The Dawn Rider', 1935),
    row('Hell_Town', 'Hell_Town.mp4', 3325, 'Hell Town', 1937),
    row('Winds_of_the_Wasteland', 'Winds_of_the_Wasteland.mp4', 3342, 'Winds of the Wasteland', 1936),
    row('born-to-the-west-1937', 'Born to the West (1937).mp4', 3325, 'Born to the West', 1937),
    row('ParadiseCanyon', 'ParadiseCanyon.mp4', 3187, 'Paradise Canyon', 1935),
    row('TheTrailBeyond', 'TheTrailBeyond.mp4', 3288, 'The Trail Beyond', 1934),
    row('TheDesertTrail', 'TheDesertTrail.mp4', 3262, 'The Desert Trail', 1935),
    row('NeaththeArizonaSkys', 'NeaththeArizonaSkys.mp4', 3242, 'Neath the Arizona Skies', 1934),
  ],
};
