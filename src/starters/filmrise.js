// FilmRise Television (US, live). FilmRise owns the films and reality formats it runs here - an episode
// of Hell's Kitchen or Kitchen Nightmares with the studio's own live overlay, not somebody's upload.
//
// The reasoning that makes a live pack safe at all is in `src/starters/nasa.js`. What is new is the
// basis: a 24/7 feed of licensed programmes is neither public domain nor a Creative Commons grant, it
// is the rights holder publishing its own channel. That is `official`, and it is claimed only for a
// feed the rights holder runs itself.
export default {
  id: 'filmrise',
  name: 'FilmRise Television',
  type: 'live',
  basis: 'official',
  source: 'https://www.youtube.com/@FilmRiseTelevision/live',
  verified: '2026-11-30',
  optIn: true,
  url: 'https://www.youtube.com/@FilmRiseTelevision/live',
  items: [],
};
