// "Superman Cartoons" - the Fleischer studio's theatrical shorts of 1941-43, the cleanest
// public-domain Superman material: Paramount did not renew them, and the plain transfers are what
// the archive holds. The 4K remasters and the Famous Studios sequels are separate claims and are
// not listed here.
import { row } from './row.js';

export default {
  id: 'superman-cartoons',
  name: 'Superman Cartoons',
  type: 'clips',
  basis: 'pd-us',
  source: 'https://archive.org/details/animationandcartoons',
  verified: '2026-11-30',
  items: [
    row('superman_the_mad_scientist', 'Superman-01-The_Mad_Scientist_512kb.mp4', 613, 'The Mad Scientist', 1941),
    row('superman_eleventh_hour', 'superman_eleventh_hour_512kb.mp4', 479, 'Eleventh Hour', 1942),
    row('superman_the_mechanical_monsters', 'superman_the_mechanical_monsters_512kb.mp4', 615, 'The Mechanical Monsters', 1941),
    row('superman_electric_earthquake', 'superman_electric_earthquake_512kb.mp4', 523, 'Electric Earthquake', 1942),
    row('superman_terror_on_the_midway', 'Superman-09-Terror_on_the_Midway_512kb.mp4', 481, 'Terror on the Midway', 1942),
    row('superman_jungle_drums', 'Superman-15-Jungle_Drums_512kb.mp4', 467, 'Jungle Drums', 1943),
    row('superman_destruction_inc', 'Superman-13-Destruction_Inc_512kb.mp4', 499, 'Destruction Inc.', 1942),
    row('superman_arctic_giant', 'arctic_giant.mp4', 513, 'The Arctic Giant', 1942),
    row('superman_bulleteers', 'bulleteers.mp4', 477, 'The Bulleteers', 1942),
    row('superman_the_volcano', 'volcano.mp4', 470, 'The Volcano', 1942),
    row('superman_billion_dollar_limited', 'billion_dollar_limited.mp4', 505, 'Billion Dollar Limited', 1942),
    row('superman_the_man_of_steele', 'superman1.mp4', 614, 'Son of Krypton', 1941),
  ],
};
