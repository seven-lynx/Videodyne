// RHINO · The Soft Rock Station (US, live). Rhino's own 24/7 loop: the ballads and smooth hits of the
// 70s, 80s and 90s, relayed as a continuous station rather than offered as a catalogue.
//
// A station address, like `rhino-70s`: RHINO runs several themed loops at once and `/<handle>/live`
// resolves to only one of them, so the pack carries this station's own live stream. Ownership was
// checked rather than assumed - on 2026-12-05 YouTube's oEmbed answer for the address named RHINO as
// the author - which is what `basis: 'official'` claims. The cost is in `test/starter.test.js`: a
// restarted loop mints a new id, and this row has to move with it. `node tools/starter.mjs --live`
// reports it.
export default {
  id: 'rhino-soft-rock',
  name: 'Rhino · The Soft Rock Station',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/watch?v=jsF53UkTeUg',
  verified: '2026-12-05',
  optIn: true,
  url: 'https://www.youtube.com/watch?v=jsF53UkTeUg',
  items: [],
};
