// Screwball (films, 1934-1942). Public-domain screwball comedies the archive holds: His Girl
// Friday, Meet John Doe, and thirteen more that fill the shelf for an evening. The 4k and 1080p
// derivatives are left out.
import { row } from './row.js';

export default {
  id: 'screwball',
  name: 'Screwball',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-12-23',
  optIn: true,
  items: [
    row('his_girl_friday', 'his_girl_friday.mp4', 5505, 'His Girl Friday', 1940),
    row('meet_john_doe', 'meet_john_doe.mp4', 7371, 'Meet John Doe', 1941),
    row('horse-ed', 'It Happened One Night 1934.mp4', 6317, 'It Happened One Night', 1934),
    row('twentieth-century-1934', 'Twentieth Century (1934).ia.mp4', 5475, 'Twentieth Century', 1934),
    row('the-awful-truth-1937-homervision', 'The Awful Truth (1937) HOMERVISION.ia.mp4', 5463, 'The Awful Truth', 1937),
    row('topper-1937_202505', 'Topper (1937).mp4', 5886, 'Topper', 1937),
    row('NothingSacred', 'NothingSacred.mp4', 4450, 'Nothing Sacred', 1937),
    row('bringing-up-baby-1938_202006', 'Bringing Up Baby (1938).mp4', 6153, 'Bringing Up Baby', 1938),
    row('holiday-1938_202406', 'Holiday-1938.mp4', 5521, 'Holiday', 1938),
    row('mr.-deeds-goes-to-town-1936', 'Mr. Deeds Goes to Town (1936).mp4', 6936, 'Mr. Deeds Goes to Town', 1936),
    row('el00955674', 'el00955674.mp4', 5274, 'Easy Living', 1937),
    row('MyManGodfrey1936', 'MyManGodfrey1936.mp4', 5687, 'My Man Godfrey', 1936),
    row('the-palm-beach-story-1942', 'The Palm Beach Story (1942).mp4', 5258, 'The Palm Beach Story', 1942),
    row('the-lady-eve-comedy-1941-barbara-stanwyck-henry-fonda-charles-coburn_202401', 'The Lady Eve  (Comedy 1941)  Barbara Stanwyck, Henry Fonda & Charles Coburn.ia.mp4', 5634, 'The Lady Eve', 1941),
    row('ball-of-fire-1941_202406', 'Ball of Fire (1941).mp4', 6772, 'Ball of Fire', 1941),
  ],
};
