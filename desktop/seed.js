// A build can hand over a window that already knows the server: `beta-seed.json` beside `main.js` is the
// profile a first run would have written, so the first start opens the library instead of asking for an
// address. The file is assembled at build time from the address a browser tab would be given, which is why
// it is never a tracked file and never a default - a build without one behaves exactly as it always has.
//
// This module requires no `electron`, so test/ drives it without a window - the seam desktop/wizard/rules.js
// and desktop/localbuild.js established.
const fs = require('node:fs');
const path = require('node:path');

const NAME = 'beta-seed.json';

/** Where the packed app holds it: beside `main.js`, which is the asar's root. */
const seedPath = (o = {}) => path.join(o.dir || __dirname, NAME);

/**
 * The profile a seed asks for, or null when there is none or it cannot be read as one. Only the three keys
 * a first run writes are taken, so a seed cannot set a preference the wizard never asks about; an unusable
 * seed leaves the profile a plain first run rather than a half-answered one.
 */
function readSeed(file, o = {}) {
  const readFile = o.readFile || ((p) => fs.readFileSync(p, 'utf8'));
  let raw;
  try { raw = JSON.parse(readFile(file)); } catch { return null; }
  const server = raw && typeof raw.server === 'string' ? raw.server.trim() : '';
  if (!server) return null;
  return { setup: true, embedded: false, server };
}

module.exports = { NAME, seedPath, readSeed };
