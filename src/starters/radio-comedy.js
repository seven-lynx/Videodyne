// "Radio Comedy" - the comedy half of old-time radio, kept separate from the mystery and drama in
// `old-time-radio.js`: Jack Benny, Burns and Allen, Fibber McGee and Molly, and The Great
// Gildersleeve. Each row is one episode, and no identifier is shared with the other radio pack.
import { row } from './row.js';

export default {
  id: 'radio-comedy',
  name: 'Radio Comedy',
  type: 'talk_interviews',
  basis: 'pd-us',
  source: 'https://archive.org/details/oldtimeradio',
  verified: '2026-11-30',
  items: [
    row('OTRR_Jack_Benny_Singles_1941-1942', 'JB 1941-11-02 Halloween.mp3', 1800, 'Halloween', 1941),
    row('OTRR_Jack_Benny_Singles_1942-1943', 'JB 1943-01-31 Guest Virginia Bruce - broadcast from Quantico Marine Base, Virginia.mp3', 1800, 'Guest: Virginia Bruce', 1943),
    row('OTRR_Jack_Benny_Singles_1946-1947', 'JB 1947-01-26 Margie (more complete).mp3', 1847, 'Margie', 1947),
    row('OTRR_Jack_Benny_Singles_1947-1948', 'JB 1947-12-14 Jack has a sprained ankle.mp3', 1800, 'Jack Has a Sprained Ankle', 1947),
    row('OTRR_Jack_Benny_Singles_1949-1950', 'JB 1950-04-09 Jack gives 50 cents to a bum.mp3', 1937, 'Jack Gives 50 Cents to a Bum', 1950),
    row('BurnsAndAllen41031738SaintPatricksParade', 'Burns and Allen 41-03-17 (38) Saint Patricks Parade.ogg', 1764, "Saint Patrick's Parade", 1941),
    row('BurnsAndAllen43110210JackBennyInTheBeautyShop', 'Burns and Allen 43-11-02 (10) Jack Benny In The Beauty Shop.ogg', 1721, 'Jack Benny in the Beauty Shop', 1943),
    row('TheBurnsAllenShow', '471106_A_live_hog.ogg', 1841, 'A Live Hog', 1947),
    row('FibberMcGeeandMolly1941', '410325_Fibber_Changes_His_Name.mp3', 3525, 'Fibber Changes His Name', 1941),
    row('FibberMcGeeandMolly1942', '420310_The_Footstool.mp3', 3496, 'The Footstool', 1942),
    row('GreatGildersleeve410831001ArrivesAtSummerfield', 'Great Gildersleeve 41-08-31 (001) Arrives at Summerfield.mp3', 1789, 'Arrives at Summerfield', 1941),
    row('Otrr_The_Great_Gildersleeve_Singles', 'The Great Gildersleeve 51-12-26 (427) Opening Last Christmas Presents.mp3', 3596, 'Opening Last Christmas Presents', 1951),
  ],
};
