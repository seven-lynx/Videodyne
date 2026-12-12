// A State of Trance (NL, live). Armin van Buuren's show runs a 24/7 channel of its own, so the entry here
// is the show's feed rather than an episode: a viewer joins mid-set, exactly as the radio it grew out of.
//
// `optIn` for the reason every live pack is (`src/starters/nasa.js`): yt-dlp and a network call stand
// between the URL and a picture, and a first boot is not allowed to depend on either.
export default {
  id: 'state-of-trance',
  name: 'A State of Trance',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/@astateoftrance/live',
  verified: '2026-11-30',
  optIn: true,
  url: 'https://www.youtube.com/@astateoftrance/live',
  items: [],
};
