// The starter catalog. One module per pack, assembled here, so a pack can be read, renamed or
// deleted as one file and `tools/starter.mjs` has a single list to validate.
//
// A pack that leaves the catalog leaves nothing behind: its module goes with its import and its row, and
// the installs that had added it are retired at boot (`retireMissingPacks`, src/starter.js). Five modules
// once stayed on disk after their rows were dropped, which made a retired pack look present to anyone
// reading this folder while every scan of its library failed.
//
// A pack is a `libraries` row of type `starter` (path `starter://<id>`). Its channel name is the
// pack's `name` - the existing `group_mode='single'` and `clips` inference in `src/channels.js`
// does the rest, which is why nothing here knows what a channel is.
import { row } from './row.js';
import anjunadeep from './anjunadeep.js';
import bMovieBunker from './b-movie-bunker.js';
import bootlegBoy from './bootleg-boy.js';
import cliffhanger from './cliffhanger.js';
import commercialBreak from './commercial-break.js';
import corgiRecords from './corgi-records.js';
import dragnet from './dragnet.js';
import filmRise from './filmrise.js';
import fixt from './fixt.js';
import flashGordon from './flash-gordon.js';
import hillbillies from './hillbillies.js';
import hospitalRecords from './hospital-records.js';
import lofiGirl from './lofi-girl.js';
import loneRanger from './lone-ranger.js';
import loneStarWesterns from './lone-star-westerns.js';
import matinee from './matinee.js';
import midnightGothic from './midnight-gothic.js';
import nasa from './nasa.js';
import nightCustomers from './night-customers.js';
import nightrideFm from './nightride-fm.js';
import ninjaTune from './ninja-tune.js';
import nuclearBlast from './nuclear-blast.js';
import oldTimeRadio from './old-time-radio.js';
import ozzie from './ozzie.js';
import prelingerReel from './prelinger-reel.js';
import radioComedy from './radio-comedy.js';
import rhino70s from './rhino-70s.js';
import rhino80s from './rhino-80s.js';
import rhino80sRock from './rhino-80s-rock.js';
import rhino90s from './rhino-90s.js';
import rhinoMetal from './rhino-metal.js';
import rhinoNewWave from './rhino-new-wave.js';
import rhinoSoftRock from './rhino-soft-rock.js';
import robinHood from './robin-hood.js';
import screwball from './screwball.js';
import sherlockHolmes from './sherlock-holmes.js';
import silentEra from './silent-era.js';
import slapstick from './slapstick.js';
import spinninRecords from './spinnin-records.js';
import stateOfTrance from './state-of-trance.js';
import supermanCartoons from './superman-cartoons.js';
import theBill from './the-bill.js';

export { row };

/**
 * The catalog, in the order the Libraries tab lists it. The archive.org packs come first and are
 * manifests of pinned rows; the live packs after them are one stream URL and nothing to pin, and
 * every one is `optIn`, so a first boot offers them without seeding them (`src/starter.js`). `nasa`
 * heads the live packs because it is the one the live-pack invariants read (`test/starter.test.js`).
 * @type {Array<object>}
 */
export const PACKS = [
  dragnet, hillbillies, ozzie, bMovieBunker, nightCustomers, prelingerReel, oldTimeRadio,
  loneRanger, silentEra, loneStarWesterns, supermanCartoons, radioComedy,
  flashGordon, commercialBreak,
  // Optional archive packs: offered in the catalog, never seeded, so a first boot stays at the
  // fourteen core channels and an existing install can add them without a migration.
  sherlockHolmes, robinHood, cliffhanger, slapstick, midnightGothic, screwball, matinee,
  // `nasa` heads the live packs: it is the one the live-pack invariants read (`test/starter.test.js`).
  nasa, filmRise, theBill,
  nuclearBlast, spinninRecords, hospitalRecords, fixt, ninjaTune, stateOfTrance, anjunadeep,
  corgiRecords, nightrideFm, lofiGirl, bootlegBoy,
  // Themed stations rather than whole channels: RHINO runs several 24/7 loops at once, so these carry
  // a station address where the rest carry a channel's `/live` feed. One pack per loop, in the order a
  // viewer would look for them - the decades first, then the themes.
  rhino70s, rhino80s, rhino80sRock, rhino90s, rhinoSoftRock, rhinoMetal, rhinoNewWave,
];

