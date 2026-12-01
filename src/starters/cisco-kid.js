// The Cisco Kid (1950-1956). The television series is public domain, but archive.org holds only a
// handful of individual episodes; the two feature films of the same name are a different work and
// are not in this pack. The channel is short, and it can grow as more episodes surface.
import { row } from './row.js';

export default {
  id: 'cisco-kid',
  name: 'The Cisco Kid',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'The Cisco Kid', year: 1950, plot: 'The Cisco Kid and his partner Pancho ride the border, righting wrongs with a smile.', genres: ['western', 'adventure'] },
  items: [
    row('cisco-kid-s-01-e-08-convict-story', 'Cisco Kid_S01E01_Bates Story.ia.mp4', 1589, 'The Bates Story', 1950),
    row('CiscoKidSpanishDagger512kb', 'CiscoKid SpanishDagger 512kb.mp4', 1575, 'Spanish Dagger', 1950),
    row('TheCiscoKidpublicdomain', 'The_Cisco_Kid_s01e01.mp4', 1463, 'The Cisco Kid', 1950),
  ],
};
