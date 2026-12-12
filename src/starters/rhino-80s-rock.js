// RHINO · The 80s Rock Station (US, live). Rhino's own 24/7 loop: hard rock, hair metal and glam rock
// music videos, relayed as a continuous station rather than offered as a catalogue.
//
// A second loop off the same label and the same decade as `rhino-80s`, which is why it is its own pack
// rather than a row: two live streams are two channels. Ownership was checked rather than assumed - on
// 2026-12-05 YouTube's oEmbed answer for the address named RHINO as the author - which is what
// `basis: 'official'` claims. The cost is in `test/starter.test.js`: a restarted loop mints a new id,
// and this row has to move with it. `node tools/starter.mjs --live` reports it.
export default {
  id: 'rhino-80s-rock',
  name: 'Rhino · The 80s Rock Station',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/watch?v=uNKLI8f8rCA',
  verified: '2026-12-05',
  optIn: true,
  url: 'https://www.youtube.com/watch?v=uNKLI8f8rCA',
  items: [],
};
