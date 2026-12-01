// The Adventures of Robin Hood (TV, 1955). The ITV series, from the public-domain transfers the
// archive holds under `classic_tv`. Rows play in manifest order.
import { row } from './row.js';

export default {
  id: 'robin-hood',
  name: 'The Adventures of Robin Hood',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-12-01',
  optIn: true,
  show: { title: 'The Adventures of Robin Hood', year: 1955, plot: 'Robin of Loxley and his Merry Men hold Sherwood Forest against the Sheriff of Nottingham.', genres: ['adventure', 'drama'] },
  items: [
    row('Robin_Hood_04_Friar_Tuck', 'Robin_Hood_04_Friar_Tuck.mp4', 1504, 'Friar Tuck', 1955),
    row('Robin_Hood_12_The_Highlander', 'Robin_Hood_12_The_Highlander.mp4', 1564, 'The Highlander', 1955),
    row('Robin_Hood_03_Dead_Or_Alive', 'Robin_Hood_03_Dead_Or_Alive.mp4', 1560, 'Dead or Alive', 1955),
    row('Robin_Hood_14_The_Betrothal', 'Robin_Hood_14_The_Betrothal.mp4', 1479, 'The Betrothal', 1955),
  ],
};
