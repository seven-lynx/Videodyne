// The Lone Ranger (1949-1957). The television series was never renewed, so the episodes are public
// domain in the United States. Only the plain black-and-white transfers are listed: the colorized
// uploads in the same collection are later derivative works, which the catalog does not stream.
import { row } from './row.js';

export default {
  id: 'lone-ranger',
  name: 'The Lone Ranger',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'The Lone Ranger', year: 1949, plot: 'A masked Texas Ranger and his Comanche partner bring justice to the Old West.', genres: ['western', 'adventure'] },
  items: [
    row('the-lone-ranger-1949-s-01-e-01-enter-the-lone-ranger', 'The Lone Ranger  1949 (S01 E01) Enter the Lone Ranger.ia.mp4', 1333, 'Enter the Lone Ranger', 1949),
    row('the-lone-ranger-1949-s-01-e-02-the-lone-ranger-fights-on', 'The Lone Ranger 1949 (S01E02) The Lone Ranger Fights on.mp4', 1455, 'The Lone Ranger Fights On', 1949),
    row('the-lone-ranger-1949-s-01-e-03-the-lone-rangers-triumph', "The Lone Ranger 1949 (S01E03) The Lone Ranger's Triumph.mp4", 1475, "The Lone Ranger's Triumph", 1949),
    row('the-lone-ranger-1949-s-01-e-04-legion-of-old-timers', 'The Lone Ranger 1949 (S01E04) Legion of old Timers.mp4', 1357, 'Legion of Old Timers', 1949),
    row('the-lone-ranger-1949-s-01-e-05-rustlers-hideout', 'The Lone Ranger 1949 (S01E05) Rustlers Hideout.mp4', 1367, "Rustler's Hideout", 1949),
    row('the-lone-ranger-1949-s-01-e-06-war-horse', 'The Lone Ranger 1949 (S01E06) War Horse.mp4', 1331, 'War Horse', 1949),
    row('OldJoeSister', 'OldJoeSister1949.mp4', 1336, "Old Joe's Sister", 1949),
    row('TheLoneRanger-CannonballMcKay', 'CannonballMcKay1949.mp4', 1351, 'Cannonball McKay', 1949),
    row('DVD-Lone_Ranger_The_Renegades', 'DVD-Lone_Ranger_The_Renegades.mp4', 1522, 'The Renegades'),
  ],
};
