// Sherlock Holmes (TV, 1954). The Ronald Howard series was never renewed, and these episodes are the
// public-domain transfers the archive holds under `classic_tv`. Rows play in manifest order.
import { row } from './row.js';

export default {
  id: 'sherlock-holmes',
  name: 'Sherlock Holmes',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-12-01',
  optIn: true,
  show: { title: 'Sherlock Holmes', year: 1954, plot: 'Ronald Howard is Holmes and Howard Marion-Crawford is Watson in the 1954 television cases.', genres: ['mystery', 'crime'] },
  items: [
    row('SherlockHolmes1954', 'Sherlock Holmes 01 The Case of the Cunningham Heritage.mp4', 1629, 'The Case of the Cunningham Heritage', 1954),
    row('SherlockHolmes-TheCaseofLadyBeryl', 'TheCaseofLadyBeryl.mp4', 1618, 'The Case of Lady Beryl', 1954),
    row('SherlockHolmes-TheCaseoftheShyBallerina', 'TheCaseoftheShyBallerina.mp4', 1564, 'The Case of the Shy Ballerina', 1954),
    row('SherlockHolmes-TheCaseoftheTexasCowgirl', 'TheCaseoftheTexasCowgirl.mp4', 1626, 'The Case of the Texas Cowgirl', 1954),
    row('SherlockHolmes-TheCaseoftheBelligerentGhost', 'TheCaseoftheBelligerentGhost.mp4', 1605, 'The Case of the Belligerent Ghost', 1954),
    row('SherlockHolmes-TheCaseofthePennsylvaniaGun', 'TheCaseofthePennsylvaniaGun.mp4', 1598, 'The Case of the Pennsylvania Gun', 1954),
  ],
};
