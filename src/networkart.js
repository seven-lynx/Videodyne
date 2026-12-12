// The brand mark a channel wears in the corner, shipped with the app rather than fetched: one PNG
// per brand in `public/networks/<stem>.png`, which the image already serves at `/networks/...`
// (Dockerfile copies `public/`, and `src/server.js` mounts it at the root). The stems come from the
// rosters in `src/channels.js`, so a brand added there without art answers `null` here and the
// channel keeps its name - never a mark borrowed from somewhere else.
//
// Nothing is written into the owner's config directory: an upload is what `src/logos.js` stores, and
// this module only answers the file to draw when there is no upload.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandArt, brandArtStems } from './channels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public', 'networks');

/** The stems that actually have a file, read once: shipped art does not appear while the server runs. */
const HAVE = (() => {
  try {
    return new Set(fs.readdirSync(DIR).filter((f) => /^[a-z0-9-]+\.png$/.test(f)).map((f) => f.slice(0, -4)));
  } catch {
    return new Set();
  }
})();

/** The file for one art stem, or null when this build ships no mark for it. */
export function networkArtFile(stem) {
  return stem && HAVE.has(stem) ? path.join(DIR, `${stem}.png`) : null;
}

/** The shipped mark for a channel row (`network`, `kind`), or null when its brand has none. */
export function markFor(channel) {
  return networkArtFile(brandArt(channel || {}));
}

/** Every stem the rosters name, whether or not this build carries the art for it. */
export function markStems() {
  return brandArtStems();
}
