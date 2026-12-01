// The update channel: what a newer release can do to this copy of the app, and where it looks for one.
// This file requires no `electron`, so test/ drives every rule here without a window - the seam
// desktop/embedded.js, desktop/session.js and desktop/wizard/rules.js established.
//
// The three answers are not a preference. electron-updater gives a Windows portable exe the NSIS
// updater, which would install a second copy beside it rather than replace it, and its .deb/.rpm
// updaters shell out to `dpkg -i` through sudo, which this window cannot do and must not try. Only the
// installer and the AppImage replace themselves (measured in electron-updater 6.8.11: NsisUpdater and
// AppImageUpdater are the two with a doInstall that writes the running program's own bytes).

const SELF = 'self'; // this copy replaces itself
const MANUAL = 'manual'; // tell the user, and send them to the download
const OFF = 'off'; // not an installed copy at all

/** The fork's release line - the same page `desktop/README.md` sends a reader to. */
const RELEASES = 'https://github.com/seven-lynx/Videodyne/releases';

/**
 * What a newer release may do to this copy. `env` is `process.env`: the markers an artefact sets for
 * itself are the only way to tell a portable exe from an installed one, or an AppImage from the .deb
 * the same electron-builder run produced - both are "the app" to everything else in the shell.
 */
function ability({ packaged = true, platform = process.platform, env = {} } = {}) {
  if (!packaged) return { mode: OFF, why: 'a checkout is not updated by the release line' };
  if (platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_DIR) return { mode: MANUAL, why: 'the portable exe has nothing to replace: download the newer one' };
    return { mode: SELF, why: 'the installer replaces this copy' };
  }
  if (platform === 'linux') {
    if (env.APPIMAGE) return { mode: SELF, why: 'the AppImage replaces its own file' };
    return { mode: MANUAL, why: 'a .deb or .rpm is updated by the package that installed it' };
  }
  return { mode: MANUAL, why: 'there is no updater for this platform' };
}

/**
 * The feed's own two settings, kept here rather than in main.js so the reason travels with them.
 * Every `desktop-v*` release is published as a prerelease and never as GitHub's "latest"
 * (.github/workflows/desktop.yml:61-62), so a check that does not allow prereleases finds nothing at
 * all and reports "up to date" forever - the one failure of this feature that looks like success.
 */
const feed = () => ({ allowPrerelease: true });

const manualUrl = () => RELEASES;

/** Version first: it is the number a user compares against the one in Server status. */
function versionNote(current, next) {
  return next ? `${next} is available (you have ${current})` : `you have ${current}`;
}

module.exports = { SELF, MANUAL, OFF, RELEASES, ability, feed, manualUrl, versionNote };
