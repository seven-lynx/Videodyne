// The ad-pack catalog: one module per pack, assembled here, so a pack can be read, renamed or deleted
// as one file, `tools/adpacks.mjs` has a single list to validate, and the Ads tab has one endpoint.
//
// A pack is not a `libraries` row and never becomes one. It is a pinned list of archive.org spots that
// turn into `ads` rows when an owner adds it (`addAdPack` in `src/ads.js`), which is why membership is
// derived from each row's own `source` URL rather than stored: `ads.source` is UNIQUE, so "the rows
// this pack owns" is exact, and removing a pack needs no marker of its own and no migration.
import { archiveDetailsUrl } from '../archive.js';
import ads1950s from './ads-1950s.js';

/**
 * The catalog, oldest era first: the order the Ads tab lists it in. Every pack is opt-in - nothing
 * here is seeded, and nothing airs until an owner ticks it.
 * @type {Array<object>}
 */
export const AD_PACKS = [
  ads1950s,
];

/** One pack by id, or null when nothing in the catalog has it. */
export const packById = (id) => AD_PACKS.find((p) => p.id === id) || null;

/** The `ads.source` values a pack owns, one per row: what an add writes and a remove takes away. */
export const packSources = (pack) => pack.items.map((it) => archiveDetailsUrl(it.ia));
