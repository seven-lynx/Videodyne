// Matinee (silent films, 1920-1925). Three public-domain silent features from `silent_films`:
// The Mark of Zorro, The Thief of Bagdad and The Phantom of the Opera. Plain transfers, not the
// restored or re-scored uploads.
import { row } from './row.js';

export default {
  id: 'matinee',
  name: 'Matinee',
  type: 'movies',
  basis: 'pd-us',
  source: 'https://archive.org/details/silent_films',
  verified: '2026-12-01',
  optIn: true,
  items: [
    row('markofzorro-1920', 'markofzorro.mp4', 4458, 'The Mark of Zorro', 1920),
    row('TheThiefOfBagdad1924', 'TOB1924-512.mp4', 8422, 'The Thief of Bagdad', 1924),
    row('ThePhantomoftheOpera', 'Phantom_of_the_Opera_512kb.mp4', 6389, 'The Phantom of the Opera', 1925),
  ],
};
