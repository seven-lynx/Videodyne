// Screwball (films, 1940-1941). Two public-domain newspaper comedies from `feature_films`: His Girl
// Friday and Meet John Doe. The 4k and 1080p derivatives are left out.
import { row } from './row.js';

export default {
  id: 'screwball',
  name: 'Screwball',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-12-01',
  optIn: true,
  items: [
    row('his_girl_friday', 'his_girl_friday.mp4', 5505, 'His Girl Friday', 1940),
    row('meet_john_doe', 'meet_john_doe.mp4', 7371, 'Meet John Doe', 1941),
  ],
};
