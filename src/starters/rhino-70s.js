// RHINO · The 70s Station (US, live). Rhino's own 24/7 loop: classic rock, disco and pop music videos,
// relayed as a continuous station rather than offered as a catalogue.
//
// It is a live pack like its neighbours, but its address is a themed station's, not a channel's: RHINO
// runs several stations and a station is a live video on the label's channel, so `/<handle>/live` -
// which resolves to one stream and follows only that one - cannot name this one. What the address holds
// is checked rather than assumed: on 2026-12-05 YouTube's oEmbed answer for it was `author_name: RHINO`,
// `author_url: youtube.com/@rhino`, so the stream is the rights holder's own and `basis: 'official'`
// says exactly what the table above says it says.
//
// The cost of the form is written down where the invariant lives (`test/starter.test.js`): a station
// whose loop is restarted mints a new id, and this row then has to move with it. `node tools/starter.mjs
// --live` is what catches that, and it reads `url`, so it needed no change to check this pack.
export default {
  id: 'rhino-70s',
  name: 'Rhino · The 70s Station',
  type: 'live',
  medium: 'music',
  basis: 'official',
  source: 'https://www.youtube.com/watch?v=lTBjUv3-fsM',
  verified: '2026-12-05',
  optIn: true,
  url: 'https://www.youtube.com/watch?v=lTBjUv3-fsM',
  items: [],
};
