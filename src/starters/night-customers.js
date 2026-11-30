// "Night Customers" - film noir and crime pictures in the public domain. Same rule as the bunker:
// the plain circulating transfer, never a Blu-ray rip or a "remastered edition", because the
// restoration is somebody's new copyright even when the film is nobody's.
import { row } from './row.js';

export default {
  id: 'night-customers',
  name: 'Night Customers',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/feature_films',
  verified: '2026-11-29',
  items: [
    row('Detour', 'Detour.mp4', 4058, 'Detour', 1945, { genres: ['film noir'], plot: 'A hitchhiker takes a dead man\'s car and his identity, and the road turns on him.' }),
    row('BBOTheStranger1946', 'BBO The Stranger 1946.mp4', 5473, 'The Stranger', 1946, { genres: ['film noir'], plot: 'A war-crimes investigator tracks a fugitive to a small New England town.' }),
    row('He_Walked_by_Night_1948', 'He_Walked_by_Night.mp4', 4734, 'He Walked by Night', 1948, { genres: ['film noir', 'crime'], plot: 'A police procedural shot in the storm drains under Los Angeles, chasing a methodical burglar.' }),
    row('Lbines-TooLateForTears1949AKAKillerBait1955923', 'Lbines-TooLateForTears1949AKAKillerBait1955923_512kb.mp4', 5628, 'Too Late for Tears', 1949, { genres: ['film noir'], plot: 'A bag of money lands in a car and a marriage, and neither survives it.' }),
    row('impact', 'impact.mp4', 6578, 'Impact', 1949, { genres: ['film noir'], plot: 'A businessman survives his wife\'s murder plot and starts again as a mechanic.' }),
    row('Quicksand_clear', 'Quicksand.mp4', 4742, 'Quicksand', 1950, { genres: ['film noir'], plot: 'A garage mechanic borrows twenty dollars from the till and cannot stop falling.' }),
    row('Kansas_City_Confidential_1952', 'Kansas_City_Confidential.mp4', 5956, 'Kansas City Confidential', 1952, { genres: ['film noir', 'crime'], plot: 'An armoured-car heist is pinned on an innocent driver, who hunts the crew himself.' }),
    row('Hitch_Hiker', 'Hitch-Hiker.mp4', 4248, 'The Hitch-Hiker', 1953, { genres: ['film noir', 'thriller'], plot: 'Two friends on a fishing trip pick up a killer and drive at gunpoint into Mexico.' }),
    row('Big_Combo_1955', 'Big_Combo_1955.mp4', 5012, 'The Big Combo', 1955, { genres: ['film noir', 'crime'], plot: 'A detective leans on a syndicate boss with a hearing aid and no patience.' }),
  ],
};
