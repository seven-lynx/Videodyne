// Flash Gordon (1954-1955). The television series is generally treated as public domain, but the
// archive also holds serial chapters and uploads of the same character in circulation. Every row
// here is a 1954-55 episode whose own item carries a public-domain mark, and the serial chapters are
// a separate pack if they are ever added.
import { row } from './row.js';

export default {
  id: 'flash-gordon',
  name: 'Flash Gordon',
  type: 'tv',
  basis: 'pd-us',
  pdMark: true,
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'Flash Gordon', year: 1954, plot: 'Flash Gordon, Dale Arden and Dr. Zarkov defend Earth from threats across space.', genres: ['science fiction', 'adventure'] },
  items: [
    row('FlashGordon-ThePlanetOfDeath-1954', 'FlashGordon101-ThePlanetOfDeath.mp4', 1543, 'The Planet of Death', 1954),
    row('FlashGordon-AkimTheTerrible-1954-Ep1x05', 'FlashGordon105-AkimTheTerrible.mp4', 1528, 'Akim the Terrible', 1954),
    row('FlashGordon-TheBreathOfDeath-1954-Ep1x08', 'FlashGordon108-TheBreathOfDeath.mp4', 1521, 'The Breath of Death', 1954),
    row('FlashGordon-TheRaceAgainstTime-1955', 'FlashGordon119-TheRaceAgainstTime.mp4', 1579, 'The Race Against Time', 1955),
    row('FlashGordon-TheBrainMachine-1955', 'FlashGordon121-TheBrainMachine.mp4', 1689, 'The Brain Machine', 1955),
    row('FlashGordon-TheForbiddenExperiment-1955-Ep1x25', 'FlashGordon125-TheForbiddenExperiment.mp4', 1474, 'The Forbidden Experiment', 1955),
    row('FlashGordon-DeadlineAtNoon-1955', 'FlashGordon136-DeadlineAtNoon.mp4', 1555, 'Deadline at Noon', 1955),
    row('flash-gordon-s-01-e-23-the-water-world-mennace', 'Flash Gordon - S01E23 - The Water World Mennace.mp4', 1587, 'The Water World Menace', 1955),
  ],
};
