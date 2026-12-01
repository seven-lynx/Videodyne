// The Roy Rogers Show (TV, 1951). Two public-domain episodes from the archive; the colourised upload
// is deliberately left out, because a modern colourisation is a derivative rather than the master.
import { row } from './row.js';

export default {
  id: 'roy-rogers',
  name: 'The Roy Rogers Show',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-12-01',
  optIn: true,
  show: { title: 'The Roy Rogers Show', year: 1951, plot: 'Roy Rogers, Dale Evans and Trigger keep the peace in the modern West.', genres: ['western'] },
  items: [
    row('theroyrogersshow', 'The Roy Rogers Show s01e01 Jailbreak.mp4', 1555, 'Jailbreak', 1951),
    row('TheRoyRogersShow-OutlawsGirl', 'The_Roy_Rogers_Show_-_Outlaws_Girl_512kb.mp4', 1548, "Outlaw's Girl", 1951),
  ],
};
