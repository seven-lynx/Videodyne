// NASA TV (US, live). A pack whose source is a live stream rather than an archive.org manifest, and the
// reference for the thirteen that follow it (`src/starters/index.js`).
//
// It is here because NASA retired the HLS channel it used to publish (`ntv1`, `ntv2`, `ntv3` all
// stopped answering on 2026-11-29) for NASA+, and its own YouTube channel is the feed that still does.
// So nothing here is pinned the way a row is: a live URL has no identifier, no file inside it and no
// runtime, and no tool can prove it stays up - `tools/starter.mjs` skips it by name for that reason.
// What proves it is the first viewer, and the stream check marks the channel dead rather than airing
// a test card (`src/channels.js`, `syncLiveChannels`).
//
// `yt-dlp` is what turns the URL into something ffmpeg can open, so on a host without it the pack is
// listed and answers nothing - the same degradation a YouTube live link pasted into Setup has. That,
// and the network call it needs, is why it is `optIn`: the eight archive.org packs air offline from a
// manifest, and a first boot must not depend on a request that can be refused.
export default {
  id: 'nasa',
  name: 'NASA TV',
  type: 'live',
  basis: 'us-gov',
  source: 'https://www.youtube.com/@NASA/live',
  verified: '2026-11-29',
  optIn: true,
  url: 'https://www.youtube.com/@NASA/live',
  items: [],
};
