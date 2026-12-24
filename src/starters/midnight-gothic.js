// Midnight Gothic (films, 1919-1968). Public-domain horror features the archive holds: White Zombie,
// Dementia 13, Night of the Living Dead, and twelve classics that fill the evening. The 1080p and
// colorized uploads are deliberately left out; these are the plain transfers.
import { row } from './row.js';

export default {
  id: 'midnight-gothic',
  name: 'Midnight Gothic',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-12-23',
  optIn: true,
  items: [
    row('White_Zombie_ACM', 'White_Zombie_512kb.mp4', 4006, 'White Zombie', 1932),
    row('dementia-13-1963_202312', 'Dementia 13 (1963).mp4', 4496, 'Dementia 13', 1963),
    row('night_of_the_living_dead_dvd', 'Night.mp4', 5732, 'Night of the Living Dead', 1968),
    row('Nosferatu_most_complete_version_93_mins.', 'Nosferatu_1922_Symphony_of_Horror_512kb.mp4', 5602, 'Nosferatu', 1922),
    row('DasKabinettdesDoktorCaligariTheCabinetofDrCaligari', 'The_Cabinet_of_Dr._Caligari_512kb.mp4', 3061, 'The Cabinet of Dr. Caligari', 1920),
    row('ThePhantomCarriage', 'PhantomCarriage_512kb.mp4', 6389, 'The Phantom Carriage', 1921),
    row('Haxan_tinted_and_subtitled', 'Haxan_512kb.mp4', 6293, 'Haxan', 1922),
    row('The_Hunchback_of_Notre_Dame', 'The_Hunchback_of_Notre_Dame_512kb.mp4', 6043, 'The Hunchback of Notre Dame', 1923),
    row('the.-black.-cat.-1934', 'The Black Cat (1934)/The.Black.Cat.1934.mp4', 3929, 'The Black Cat', 1934),
    row('the.-raven.-1935', 'The Raven (1935)/The.Raven.1935.mp4', 3681, 'The Raven', 1935),
    row('cat-people-1942_202510', 'Cat People 1942.mp4', 4366, 'Cat People', 1942),
    row('TheLastManOnEarth1964_201808', 'The Last Man on Earth (1964).mp4', 5204, 'The Last Man on Earth', 1964),
    row('TheBrainThatWouldntDie_165', 'TheBrainThatWouldNotDie1962.mp4', 4977, 'The Brain That Wouldn\'t Die', 1962),
    row('TheTerror', 'TheTerror.mp4', 4743, 'The Terror', 1963),
    row('the.-old.-dark.-house.-1932', 'The Old Dark House (1932)/The.Old.Dark.House.1932.mp4', 4322, 'The Old Dark House', 1932),
  ],
};
