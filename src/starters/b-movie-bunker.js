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
  verified: '2026-11-30',
  items: [
    row('plan-9-from-outer-space', 'plan-9-from-outer-space.mp4', 4700, 'Plan 9 from Outer Space', 1959, { genres: ['science fiction'], plot: 'Aliens raise the dead in a California cemetery to stop humanity from building a doomsday weapon.' }),
    row('robot-monster-1953', 'Robot Monster (1953).mp4', 3756, 'Robot Monster', 1953, { genres: ['science fiction'], plot: 'A robot in a diving helmet wipes out humanity, leaving one family to fight back.' }),
    row('CarnivalofSouls', 'CarnivalOfSouls.mp4', 4980, 'Carnival of Souls', 1962, { genres: ['horror'], plot: 'A woman walks out of a river accident and is drawn to an abandoned pavilion.' }),
    row('The_Killer_Shrews', 'The_Killer_Shrews.mp4', 4134, 'The Killer Shrews', 1959, { genres: ['horror', 'science fiction'], plot: 'A storm traps a handful of people on an island with lab-grown shrews the size of dogs.' }),
    row('TheLittleShopOfHorrors1960', 'The-Little-Shop-of-Horrors_512kb.mp4', 4353, 'The Little Shop of Horrors', 1960, { genres: ['comedy', 'horror'], plot: 'A florist\'s assistant keeps a talking plant that develops a taste for people.' }),
    row('TeenagersFromOuterSpace', 'TeenagersFromOuterSpace.mp4', 5129, 'Teenagers from Outer Space', 1959, { genres: ['science fiction'], plot: 'An alien scout rebels when his people plan to turn Earth into a ranch for giant lobsters.' }),
    row('The_Wasp_Women', 'The_Wasp_Women.mp4', 4353, 'The Wasp Woman', 1960, { genres: ['horror'], plot: 'A cosmetics executive takes a serum derived from wasps and pays for it.' }),
    row('house_on_haunted_hill_ipod', 'house_on_haunted_hill_512kb.mp4', 4483, 'House on Haunted Hill', 1959, { genres: ['horror'], plot: 'A millionaire offers five strangers ten thousand dollars each to spend a night in a house where his wife died.' }),
    row('AttackOfTheGiantLeeches', 'AttackOfTheGiantLeeches.mp4', 3741, 'Attack of the Giant Leeches', 1959, { genres: ['horror', 'science fiction'], plot: 'Bloodsucking leeches in a Florida swamp drag their victims under.' }),
    row('TheScreamingSkull', 'TheScreamingSkull.mp4', 4041, 'The Screaming Skull', 1958, { genres: ['horror'], plot: 'A widow is haunted by a skull that may be her husband\'s.' }),
    row('The_Bat_Vincent_Price', 'The_Bat_24fps_512kb.mp4', 4896, 'The Bat', 1959, { genres: ['horror', 'crime'], plot: 'A mystery writer\'s mansion hides a killer called the Bat.' }),
    row('CreatureFromTheHauntedSea', 'CreatureFromTheHauntedSea.mp4', 4473, 'Creature from the Haunted Sea', 1961, { genres: ['horror', 'comedy'], plot: 'A crook\'s plan to fake a sea monster is complicated by a real one.' }),
    row('Indestructible_Man_movie', 'Indestructible_Man.mp4', 4232, 'Indestructible Man', 1956, { genres: ['science fiction', 'crime'], plot: 'An executed criminal survives and hunts the men who betrayed him.' }),
    row('giant_gila_monster', 'giant_gila_monster.mp4', 4423, 'The Giant Gila Monster', 1959, { genres: ['science fiction', 'horror'], plot: 'A small town\'s teenagers face a giant lizard in the desert.' }),
    row('NightTide1961_4', 'Night_Tide_1961.mp4', 5116, 'Night Tide', 1961, { genres: ['horror', 'thriller'], plot: 'A sailor falls for a woman who may be a sea creature.' }),
    row('AtomAgeVampire', 'AtomAgeVampire.mp4', 5173, 'Atom Age Vampire', 1960, { genres: ['horror', 'science fiction'], plot: 'A scientist goes to monstrous lengths to restore a dancer\'s face.' }),
  ],
};
