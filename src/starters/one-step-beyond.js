// One Step Beyond (1959-1961). The series is widely described as public domain, but that is a claim
// about a collection, not about a file. So this pack sets `pdMark` and lists only episodes whose own
// archive.org item carries a public-domain mark; four survive that test today, and the validator
// refuses any fifth that does not.
import { row } from './row.js';

export default {
  id: 'one-step-beyond',
  name: 'One Step Beyond',
  type: 'tv',
  basis: 'pd-us',
  pdMark: true,
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'One Step Beyond', year: 1959, plot: 'An anthology of supposedly true tales of the uncanny, hosted by John Newland.', genres: ['supernatural', 'drama'] },
  items: [
    row('OSB-TheBridePossessed', 'The_Bride_Possessed.mp4', 1494, 'The Bride Possessed', 1959),
    row('OneStepBeyond-AnniversaryOfMurder', 'OneStepBeyond-AnniversaryOfMurder_512kb.mp4', 1327, 'Anniversary of Murder', 1960),
    row('OSB-77_The_Last_Round', 'OSB-77_The_Last_Round.mp4', 1497, 'The Last Round', 1960),
    row('OneStepBeyond_EstherandEmily', 'OneStepBeyond_EstherandEmily_512kb.mp4', 1491, 'Esther and Emily', 1960),
  ],
};
