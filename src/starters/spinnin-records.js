// Spinnin' Records (NL, live). "24/7 Live Radio | Best Dance Music": the dance label's own continuous
// feed, so the channel named on screen is the one that owns the recordings.
//
// Same shape as every live pack - one URL, `items: []`, `optIn` - because a first boot must not wait on
// a request that can be refused. See `src/starters/nasa.js` for the reasoning and the degradation.
export default {
  id: 'spinnin-records',
  name: "Spinnin' Records",
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/@SpinninRecords/live',
  verified: '2026-11-30',
  optIn: true,
  url: 'https://www.youtube.com/@SpinninRecords/live',
  items: [],
};
