// The ad-pack catalog: one module per pack, assembled here, so a pack can be read, renamed or deleted
// as one file, `tools/adpacks.mjs` has a single list to validate, and the Ads tab has one endpoint.
//
// A pack is not a `libraries` row and never becomes one. It is a pinned list of archive.org spots that
// turn into `ads` rows when an owner adds it (`addAdPack` in `src/ads.js`), which is why membership is
// derived from each row's own `source` URL rather than stored: `ads.source` is UNIQUE, so "the rows
// this pack owns" is exact, and removing a pack needs no marker of its own and no migration.
import { archiveDetailsUrl } from '../archive.js';
import ads1950s from './ads-1950s.js';
import ads1960s from './ads-1960s.js';
import ads1970s from './ads-1970s.js';
import ads1980s from './ads-1980s.js';
import ads1990s from './ads-1990s.js';
import ads2000s from './ads-2000s.js';
import adsReels from './ads-reels.js';

/**
 * The catalog, oldest era first: the order the Ads tab lists it in, with the recorded breaks last
 * because they span every era. Every pack is opt-in - nothing here is seeded, and nothing airs until
 * an owner ticks it - and each one carries the basis it rests on, which the Ads tab shows.
 *
 * There is no 2010s pack on purpose. The archive's `year` on those uploads is the year the uploader
 * posted, not the year the advert aired: a sampled dozen were 1970s-to-2000s spots sitting in 2012-to-
 * 2019 items, so the pack would have dated them a generation late and the era matcher would have
 * avoided exactly the programmes they belong against.
 * @type {Array<object>}
 */
export const AD_PACKS = [
  ads1950s, ads1960s, ads1970s, ads1980s, ads1990s, ads2000s, adsReels,
];

/** One pack by id, or null when nothing in the catalog has it. */
export const packById = (id) => AD_PACKS.find((p) => p.id === id) || null;

/** The `ads.source` values a pack owns, one per row: what an add writes and a remove takes away. */
export const packSources = (pack) => pack.items.map((it) => archiveDetailsUrl(it.ia));
