// Old-Time Radio (US, 1946-1960). Spoken-word programmes from the Old-Time Radio Researchers'
// collection: mystery, detective, western and science fiction, none of it renewed, and each row a
// single episode rather than a series.
//
// A row pins one MP3 inside an item, so the pack plays one programme per row even where the item
// holds a whole run. The title and the broadcast year are read off the pinned file's own name
// (`XMinusOne56-03-28...` is 28 March 1956): the items are catalogued under their collection, so
// their metadata carries the upload year, not the air date. `tools\starter.mjs` re-resolves every
// file and runtime here; nothing in this list is a guess.
//
// This is a `talk_interviews` pack, so `inferChannels` makes it one shuffled station named after the
// pack rather than a channel per item - the same rule that gives a clips library one channel.
import { row } from './row.js';

export default {
  id: 'old-time-radio',
  name: 'Old-Time Radio',
  type: 'talk_interviews',
  basis: 'pd-us',
  source: 'https://archive.org/details/oldtimeradio',
  verified: '2026-11-29',
  items: [
    row('OTRR_X_Minus_One_Singles', 'XMinusOne56-03-28044APailOfAir.mp3', 1798, 'A Pail of Air', 1956),
    row('OTRR_Richard_Diamond_Private_Detective_Singles', 'Richard Diamond 50-07-12 (056) Ice Pick Murder.mp3', 1815, 'Ice Pick Murder', 1950),
    row('OTRR_YoursTrulyJohnnyDollar_Singles', 'YTJD 1950-08-10 061 The Hartford Alliance Matter.mp3', 1900, 'The Hartford Alliance Matter', 1950),
    row('OTRR_Philip_Marlowe_Singles', 'Philip_Marlowe_47-06-17_001_Red_Wind.mp3', 1852, 'Red Wind', 1947),
    row('OTRR_Dimension_X_Singles', 'Dimension_X_1951-09-22__49_Requiem.mp3', 1867, 'Requiem', 1951),
    row('OTRR_Whistler_Singles', 'Whistler_46-02-25_ep196_Murder_in_Haste.mp3', 1967, 'Murder in Haste', 1946),
    row('OTRR_The_Six_Shooter_Singles', '1954-04-29 Ep 31 Revenge At Harness Creek.mp3', 1811, 'Revenge at Harness Creek', 1954),
    row('OTRR_Let_George_Do_It_Singles', 'LGDI 51-01-29 (229) Christmas in January.mp3', 1861, 'Christmas in January', 1951),
    row('OTRR_Suspense_Singles', 'Suspense 480327 290 Night Must Fall (64-44) 28756 1 59m58s.mp3', 3639, 'Night Must Fall', 1948),
    row('TalesOfTheTexasRangers', 'Texas_Rangers_1952_06_22_83_Knockout.MP3', 1763, 'Knockout', 1952),
    row('OTRR_YoursTrulyJohnnyDollar_Singles_Bob_Bailey_2', 'YTJD 1960-09-25 705 The Five Down Matter.mp3', 1834, 'The Five Down Matter', 1960),
  ],
};
