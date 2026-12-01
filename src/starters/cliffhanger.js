// Cliffhanger (serials, 1952). Radar Men from the Moon, chapter by chapter: the Saturday-matinee
// serial the archive holds under `serials`, not a modern restoration.
import { row } from './row.js';

export default {
  id: 'cliffhanger',
  name: 'Cliffhanger',
  type: 'clips',
  basis: 'pd-us',
  source: 'https://archive.org/details/serials',
  verified: '2026-12-01',
  optIn: true,
  items: [
    row('radarmen1', 'radar1_512kb.mp4', 1202, 'Radar Men from the Moon: Moon Rocket', 1952),
    row('radarmen2', 'radar2_512kb.mp4', 804, 'Radar Men from the Moon: Molten Terror', 1952),
    row('radarmen4', 'radar4_512kb.mp4', 801, 'Radar Men from the Moon: Flight to Destruction', 1952),
    row('radarmen5', 'radar5_512kb.mp4', 804, 'Radar Men from the Moon: Murder Car', 1952),
    row('radarmen6', 'radar6_512kb.mp4', 802, 'Radar Men from the Moon: Hills of Death', 1952),
    row('radarmen7', 'radar7_512kb.mp4', 801, 'Radar Men from the Moon: Camouflaged Destruction', 1952),
  ],
};
