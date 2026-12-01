// Annie Oakley (1954-1956). A syndicated Western whose episodes circulate as public-domain prints.
// The plain transfers are listed; the colorized uploads in the same collection are not.
import { row } from './row.js';

export default {
  id: 'annie-oakley',
  name: 'Annie Oakley',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'Annie Oakley', year: 1954, plot: 'Annie Oakley and her brother Tagg keep the peace in Diablo, Colorado.', genres: ['western'] },
  items: [
    row('AnnieOakley-AnnieFindsStrangeTreasure', 'AnnieOakley-AnnieFindsStrangeTreasure.mp4', 1496, 'Annie Finds Strange Treasure'),
    row('AnnieOakley-AnnieTrustsAConvict', 'AnnieOakley-AnnieTrustsAConvict.mp4', 1484, 'Annie Trusts a Convict'),
    row('AnnieOakley-TheDudeStagecoach', 'AnnieOakley-TheDudeStagecoach.mp4', 1494, 'The Dude Stagecoach'),
    row('AnnieOakley-Gunplay', 'AnnieOakley-Gunplay.mp4', 1486, 'Gunplay'),
    row('AnnieOakleySanta', 'annieoakleysanta.mp4', 1576, 'Santa Claus Wears a Gun', 1956),
  ],
};
