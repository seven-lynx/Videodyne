// "Silent Era" - Buster Keaton and Charlie Chaplin shorts and features from before 1929, when the
// American copyright term began to run from publication. Each row records its release year, because
// the archive's metadata often carries the upload year instead of the film's.
import { row } from './row.js';

export default {
  id: 'silent-era',
  name: 'Silent Era',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/silent_films',
  verified: '2026-11-30',
  items: [
    row('CopsbusterKeaton', 'cops_512kb.mp4', 1085, 'Cops', 1922, { genres: ['comedy', 'silent'], plot: 'A tramp tries to win a girl and ends up in a parade of police.' }),
    row('MyMovie_20190318', 'My Movie.mp4', 2648, 'Sherlock Jr.', 1924, { genres: ['comedy', 'silent'], plot: 'A projectionist dreams himself into the film he is showing.' }),
    row('TheGeneral_201312', 'The-General-v2.mp4', 4714, 'The General', 1926, { genres: ['comedy', 'silent'], plot: 'A railway engineer chases his stolen locomotive through the Civil War.' }),
    row('STEAMBOATBILLJR.1928BusterKeaton', 'STEAMBOAT BILL, JR. (1928) -- Buster Keaton.mp4', 4149, 'Steamboat Bill, Jr.', 1928, { genres: ['comedy', 'silent'], plot: "A college boy tries to save his father's paddle steamer." }),
    row('THEPALEFACE1922BusterKeaton', 'THE PALEFACE (1922) -- Buster Keaton.mp4', 1248, 'The Paleface', 1922, { genres: ['comedy', 'silent'], plot: 'A man flees into a Native American camp and is taken for a god.' }),
    row('THETRAMP1915CharlieChaplinEdnaPurviance', 'THE TRAMP (1915) -- Charlie Chaplin, Edna Purviance.mp4', 1600, 'The Tramp', 1915, { genres: ['comedy', 'silent'], plot: 'A wanderer rescues a farm girl from a gang of thieves.' }),
    row('THECHAMPION1915CharlieChaplinEdnaPurviance', 'THE CHAMPION (1915) -- Charlie Chaplin, Edna Purviance.mp4', 1318, 'The Champion', 1915, { genres: ['comedy', 'silent'], plot: 'A tramp trains as a boxer and wins the big fight.' }),
    row('PeliculasDeChaplin-1915', '1915-02-01HisNewJob_512kb.mp4', 1233, 'His New Job', 1915, { genres: ['comedy', 'silent'], plot: 'A tramp blunders through a film studio.' }),
  ],
};
