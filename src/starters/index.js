// The starter catalog. One module per pack, assembled here, so a pack can be read, renamed or
// deleted as one file and `tools/starter.mjs` has a single list to validate.
//
// A pack is a `libraries` row of type `starter` (path `starter://<id>`). Its channel name is the
// pack's `name` - the existing `group_mode='single'` and `clips` inference in `src/channels.js`
// does the rest, which is why nothing here knows what a channel is.
import { row } from './row.js';
import anjunadeep from './anjunadeep.js';
import bMovieBunker from './b-movie-bunker.js';
import bootlegBoy from './bootleg-boy.js';
import corgiRecords from './corgi-records.js';
import dragnet from './dragnet.js';
import filmRise from './filmrise.js';
import fixt from './fixt.js';
import hillbillies from './hillbillies.js';
import hospitalRecords from './hospital-records.js';
import lofiGirl from './lofi-girl.js';
import nasa from './nasa.js';
import nightCustomers from './night-customers.js';
import nightrideFm from './nightride-fm.js';
import ninjaTune from './ninja-tune.js';
import nuclearBlast from './nuclear-blast.js';
import oldTimeRadio from './old-time-radio.js';
import openMovies from './open-movies.js';
import ozzie from './ozzie.js';
import prelingerReel from './prelinger-reel.js';
import spinninRecords from './spinnin-records.js';
import stateOfTrance from './state-of-trance.js';
import theBill from './the-bill.js';

export { row };

/**
 * The catalog, in the order the Libraries tab lists it. The eight archive.org packs come first and are
 * manifests of pinned rows; the fourteen after them are `live` packs - one stream URL and nothing to
 * pin - and every one is `optIn`, so a first boot offers them without seeding them (`src/starter.js`).
 * @type {Array<object>}
 */
export const PACKS = [
  dragnet, hillbillies, ozzie, bMovieBunker, nightCustomers, prelingerReel, openMovies, oldTimeRadio,
  // `nasa` heads the live packs: it is the one the live-pack invariants read (`test/starter.test.js`).
  nasa, filmRise, theBill,
  nuclearBlast, spinninRecords, hospitalRecords, fixt, ninjaTune, stateOfTrance, anjunadeep,
  corgiRecords, nightrideFm, lofiGirl, bootlegBoy,
];

