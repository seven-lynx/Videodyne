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
  verified: '2026-11-30',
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
    row('SUSPENSE', '44-04-13_The_Marvelous_Barastro.mp3', 1910, 'The Marvelous Barastro', 1944),
    row('The_Whistler_508_Episodes', 'The_Whistler_420613_005_30m16s_Shrunken_Head_Curse_.mp3', 3651, 'The Shrunken Head Curse', 1942),
    row('OTRR_Boston_Blackie_Singles', 'BostonBlackie49-02-0921350000DollarsInBondsToBeDivided.mp3', 3618, '$1,350,000 in Bonds', 1949),
    row('Our_Miss_Brooks_190_Episodes', '49-01-09_Our_Miss_Brooks_Lack_of_Coal_at_Madison_High.mp3', 3122, 'Lack of Coal at Madison High', 1949),
    row('OTRR_Escape_Singles', 'Escape_49-07-14_-070-_The_Drums_of_the_Fore_and_Aft_-Ben_Wright--.mp3', 1816, 'The Drums of the Fore and Aft', 1949),
    row('OTRR_Broadway_Is_My_Beat_Singles', 'BIMB 49-11-19 (010) The Eugene Bullock Murder Case.mp3', 1860, 'The Eugene Bullock Murder Case', 1949),
    row('OTRR_New_Adventures_of_Nero_Wolfe_Singles', 'nanw_50-12-01_ep07_The_Brave_Rabbit.mp3', 1789, 'The Brave Rabbit', 1950),
    row('OTRR_Ranger_Bill_Singles', 'Ranger_Bill_xx-xx-xx_ep203_One_Million_Years_Ago.mp3', 1834, 'One Million Years Ago'),
    row('OTRR_Dragnet_Singles', 'Dragnet_50-01-19_034_The_Big_Man_Part_2_Narcotics.mp3', 3535, 'The Big Man, Part 2', 1950),
    row('Dragnet_OTR', 'Dragnet_52-05-29_ep155_Big_Fourth.mp3', 3525, 'The Big Fourth', 1952),
    row('OTRR_Lux_Radio_Theater_Singles', 'Lux_Radio_Theatre_52-01-21_774_Captain_Horatio_Hornblower.mp3', 7172, 'Captain Horatio Hornblower', 1952),
  ],
};
