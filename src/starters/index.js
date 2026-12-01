// The starter catalog. One module per pack, assembled here, so a pack can be read, renamed or
// deleted as one file and `tools/starter.mjs` has a single list to validate.
//
// A pack is a `libraries` row of type `starter` (path `starter://<id>`). Its channel name is the
// pack's `name` - the existing `group_mode='single'` and `clips` inference in `src/channels.js`
// does the rest, which is why nothing here knows what a channel is.
import { row } from './row.js';
import annieOakley from './annie-oakley.js';
import bMovieBunker from './b-movie-bunker.js';
import ciscoKid from './cisco-kid.js';
import commercialBreak from './commercial-break.js';
import dragnet from './dragnet.js';
import flashGordon from './flash-gordon.js';
import hillbillies from './hillbillies.js';
import loneRanger from './lone-ranger.js';
import loneStarWesterns from './lone-star-westerns.js';
import nasa from './nasa.js';
import nightCustomers from './night-customers.js';
import oldTimeRadio from './old-time-radio.js';
import oneStepBeyond from './one-step-beyond.js';
import openMovies from './open-movies.js';
import ozzie from './ozzie.js';
import prelingerReel from './prelinger-reel.js';
import radioComedy from './radio-comedy.js';
import silentEra from './silent-era.js';
import supermanCartoons from './superman-cartoons.js';

export { row };

/**
 * The catalog, in the order the Libraries tab lists it. Every pack but `nasa` is a manifest of
 * pinned archive.org rows; `nasa` is a `live` pack - one stream URL and nothing to pin - and it is
 * `optIn`, so the first boot offers it without seeding it (`src/starter.js`). It stays last so the
 * live pack is the one entry the catalog cannot fold from a manifest.
 * @type {Array<object>}
 */
export const PACKS = [
  dragnet, hillbillies, ozzie, bMovieBunker, nightCustomers, prelingerReel, openMovies, oldTimeRadio,
  loneRanger, annieOakley, ciscoKid, silentEra, loneStarWesterns, supermanCartoons, radioComedy,
  oneStepBeyond, flashGordon, commercialBreak, nasa,
];

