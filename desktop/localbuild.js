// Installing a build that was made a minute ago, from the copy already installed. An update only ever
// moves forward to a published version, so the release channel cannot show a change that has not been
// tagged yet - which is the whole of what a developer needs while working on one. This file requires
// no `electron`, so test/ drives it without a window.
//
// Windows: the NSIS installer runs silently into the folder this copy is installed in, with the same
// `/D=` electron-updater passes, so the new build replaces this one instead of landing beside it.
// Linux: the artefact goes to the desktop - an AppImage is run, a .deb belongs to the package manager -
// and the app says that, rather than pretending it installed something.
const fs = require('node:fs');
const path = require('node:path');

/** The three artefacts `npm run dist:win` and `npm run dist:linux` write. */
const ARTEFACTS = ['.exe', '.AppImage', '.deb'];

/**
 * Is this a build, and is it still there? `exists` is injected, so no test needs a real installer -
 * the seam packaging/prepare.cjs offers its own plan.
 */
function checkBuild(file, o = {}) {
  const exists = o.exists || fs.existsSync;
  const p = String(file || '').trim();
  if (!p) return { error: 'Choose the build to install.' };
  if (!path.isAbsolute(p)) return { error: `Not a full path: ${p}.` };
  if (!ARTEFACTS.some((ext) => p.endsWith(ext))) {
    return { error: `${path.basename(p)} is not one of the builds this can install (${ARTEFACTS.join(', ')}).` };
  }
  if (!exists(p)) return { error: `${p} is not there - build it first (npm run dist:win, or dist:linux).` };
  return { file: p };
}

/**
 * What to do with a build that passed `checkBuild`. `/S` is silent and `--updated` is what makes the
 * NSIS installer treat this as an update of an installed copy; `/D=` is last because NSIS takes
 * everything after it literally, spaces included - which is the normal case under C:\Users.
 */
function installPlan({ file, platform = process.platform, execPath = process.execPath } = {}) {
  const p = String(file || '').trim();
  if (!p) return { error: 'Choose the build to install.' };
  if (platform !== 'win32') return { action: 'open' };
  return { action: 'run', command: p, args: ['--updated', '/S', `/D=${path.dirname(String(execPath || ''))}`] };
}

module.exports = { ARTEFACTS, checkBuild, installPlan };
