// The starter catalog. One module per pack, assembled here, so a pack can be read, renamed or
// deleted as one file and `tools/starter.mjs` has a single list to validate.
//
// A pack is a `libraries` row of type `starter` (path `starter://<id>`). Its channel name is the
// pack's `name` - the existing `group_mode='single'` and `clips` inference in `src/channels.js`
// does the rest, which is why nothing here knows what a channel is.
import { row } from './row.js';
import bMovieBunker from './b-movie-bunker.js';
import dragnet from './dragnet.js';
import hillbillies from './hillbillies.js';
import nightCustomers from './night-customers.js';
import oldTimeRadio from './old-time-radio.js';
import openMovies from './open-movies.js';
import ozzie from './ozzie.js';
import prelingerReel from './prelinger-reel.js';

export { row };

/** @type {Array<object>} */
export const PACKS = [dragnet, hillbillies, ozzie, bMovieBunker, nightCustomers, prelingerReel, openMovies, oldTimeRadio];

