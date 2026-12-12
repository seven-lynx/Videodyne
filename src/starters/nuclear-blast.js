// Nuclear Blast Records (DE, live). "METAL 24/7": the label's own stream of its catalogue, which is
// the closest a music channel gets to the video-pack idea - the label already holds every right in it.
//
// Music used to be the catalog's stated exclusion (a music pack needs a per-pack `track` decision,
// `docs/STARTER.md`). A live pack never asks: `kind='live'` goes to `openLive` (`src/broadcaster.js`)
// and never reaches the track picker, so there is no decision to make and nothing to guess.
export default {
  id: 'nuclear-blast',
  name: 'Nuclear Blast',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/@NuclearBlastRecords/live',
  verified: '2026-11-30',
  optIn: true,
  url: 'https://www.youtube.com/@NuclearBlastRecords/live',
  items: [],
};
