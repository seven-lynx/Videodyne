// "B-Movie Bunker" - 1950s science fiction and horror features that fell into the public domain
// because nobody renewed them. Plain transfers only: a "restored", "colorized" or "720p HD" upload
// is a recent derivative work, and those are both outside the licence claim and commonly infringing.
import { row } from './row.js';

export default {
  id: 'b-movie-bunker',
  name: 'B-Movie Bunker',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-11-29',
  items: [
    row('plan-9-from-outer-space', 'plan-9-from-outer-space.mp4', 4700, 'Plan 9 from Outer Space', 1959, { genres: ['science fiction'], plot: 'Aliens raise the dead in a California cemetery to stop humanity from building a doomsday weapon.' }),
    row('robot-monster-1953', 'Robot Monster (1953).mp4', 3756, 'Robot Monster', 1953, { genres: ['science fiction'], plot: 'A robot in a diving helmet wipes out humanity, leaving one family to fight back.' }),
    row('CarnivalofSouls', 'CarnivalOfSouls.mp4', 4980, 'Carnival of Souls', 1962, { genres: ['horror'], plot: 'A woman walks out of a river accident and is drawn to an abandoned pavilion.' }),
    row('The_Killer_Shrews', 'The_Killer_Shrews.mp4', 4134, 'The Killer Shrews', 1959, { genres: ['horror', 'science fiction'], plot: 'A storm traps a handful of people on an island with lab-grown shrews the size of dogs.' }),
    row('TheLittleShopOfHorrors1960', 'The-Little-Shop-of-Horrors_512kb.mp4', 4353, 'The Little Shop of Horrors', 1960, { genres: ['comedy', 'horror'], plot: 'A florist\'s assistant keeps a talking plant that develops a taste for people.' }),
    row('TeenagersFromOuterSpace', 'TeenagersFromOuterSpace.mp4', 5129, 'Teenagers from Outer Space', 1959, { genres: ['science fiction'], plot: 'An alien scout rebels when his people plan to turn Earth into a ranch for giant lobsters.' }),
    row('The_Wasp_Women', 'The_Wasp_Women.mp4', 4353, 'The Wasp Woman', 1960, { genres: ['horror'], plot: 'A cosmetics executive takes a serum derived from wasps and pays for it.' }),
  ],
};
