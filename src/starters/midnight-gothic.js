// Midnight Gothic (films, 1932-1968). Three public-domain horror features from `feature_films`:
// White Zombie, Dementia 13 and Night of the Living Dead. The 1080p and colourised uploads are
// deliberately left out; these are the plain transfers.
import { row } from './row.js';

export default {
  id: 'midnight-gothic',
  name: 'Midnight Gothic',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-12-01',
  optIn: true,
  items: [
    row('White_Zombie_ACM', 'White_Zombie_512kb.mp4', 4006, 'White Zombie', 1932),
    row('dementia-13-1963_202312', 'Dementia 13 (1963).mp4', 4496, 'Dementia 13', 1963),
    row('night_of_the_living_dead_dvd', 'Night.mp4', 5732, 'Night of the Living Dead', 1968),
  ],
};
