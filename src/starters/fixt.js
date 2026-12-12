// FiXT (US, live). The label's own "FiXT: LIVE 24/7" feed - electronic rock, synth and metal, run by the
// company that owns the masters.
//
// A second `official` feed in the same genre as Nuclear Blast is not a duplicate: each is a different
// catalog from a different rights holder, and two live packs are two channels because each pack is its
// own library (`src/channels.js`, `syncLiveChannels`).
export default {
  id: 'fixt',
  name: 'FiXT',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/@FiXT/live',
  verified: '2026-11-30',
  optIn: true,
  url: 'https://www.youtube.com/@FiXT/live',
  items: [],
};
