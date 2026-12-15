// The update channel: what a newer release can do to this copy of the app, and where it looks for one.
// This file requires no `electron`, so test/ drives every rule here without a window - the seam
// desktop/embedded.js, desktop/session.js and desktop/wizard/rules.js established.
//
// The four answers are not a preference. electron-updater gives a Windows portable exe the NSIS
// updater, which would install a second copy beside it rather than replace it, and its .deb/.rpm
// updaters shell out to `dpkg -i` through sudo, which this window cannot do and must not try. Only the
// installer and the AppImage replace themselves (measured in electron-updater 6.8.11: NsisUpdater and
// AppImageUpdater are the two with a doInstall that writes the running program's own bytes). A Microsoft
// Store copy is the fourth answer: an MSIX lives in `WindowsApps`, which neither updater may write, and
// the Store replaces it in place - so the updater is never loaded there at all.

const SELF = 'self'; // this copy replaces itself
const MANUAL = 'manual'; // tell the user, and send them to the download
const OFF = 'off'; // not an installed copy at all
const STORE = 'store'; // the Microsoft Store updates this copy

/** The fork's release line - the same page `desktop/README.md` sends a reader to. */
const RELEASES = 'https://github.com/seven-lynx/Videodyne/releases';

/**
 * Where a Store copy looks instead: the Store's own updates page. The product page needs the id the
 * Partner Center identity issues, and until that reservation exists there is no id to link to - while
 * this one is right for every copy of the package, including a sideload.
 */
const STORE_UPDATES = 'ms-windows-store://downloadsandupdates';

/**
 * What a newer release may do to this copy. `env` is `process.env`: the markers an artefact sets for
 * itself are the only way to tell a portable exe from an installed one, or an AppImage from the .deb
 * the same electron-builder run produced - both are "the app" to everything else in the shell.
 *
 * `windowsStore` is Electron's own `process.windowsStore`, which is true only when the app runs from an
 * MSIX - a sideloaded one included, so a dev copy tests the same path the Store's copy takes.
 */
function ability({ packaged = true, platform = process.platform, env = {}, windowsStore = false } = {}) {
  // first, because it outranks every other marker: a Store copy is packaged and is "the installer" to
  // everything below, while its files belong to the Store
  if (windowsStore) return { mode: STORE, why: 'the Store owns the files this copy runs from' };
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
 * Every `desktop-v*` release up to `v0.4.0` was published as a prerelease and never as GitHub's
 * "latest" (.github/workflows/desktop.yml:85,125), so a check that does not allow prereleases finds
 * nothing at all on a copy from that stretch and reports "up to date" forever - the one failure of
 * this feature that looks like success. From `v0.5.0` a plain tag publishes a full release and a `-rc`
 * tag a pre-release, and this stays `true` because a copy installed from either stretch has to find it.
 */
const feed = () => ({ allowPrerelease: true });

/** The page a copy that cannot update itself is sent to - the release line, or the Store's own page. */
const manualUrl = (mode) => (mode === STORE ? STORE_UPDATES : RELEASES);

/** Version first: it is the number a user compares against the one in Server status. */
function versionNote(current, next) {
  return next ? `${next} is available (you have ${current})` : `you have ${current}`;
}

/**
 * The one line Setup ▸ Settings shows, and the one button beside it.
 *
 * The window is the guide, which cannot read this file: `public/` is served without a bundler and never
 * sees `desktop/`. So `main.js` sends the answer of this function along with the state, and the page only
 * places two strings - which is also what keeps the wording in one place a test can reach. `action` is
 * what the button does: `check` asks the release line, `install` restarts into a build already
 * downloaded, `open` sends a copy that cannot replace itself to the page the build came from.
 *
 * The order matters. A downloaded update outranks an available one (same version, already on disk), and
 * `checking` outranks both, because that is the only state in which the button must not be pressed again.
 */
function panel({
  mode = OFF, why = '', version = '', available = null, downloaded = null,
  checked = false, checking = false, error = '',
} = {}) {
  const v = version ? `Videodyne ${version}` : 'This copy';
  const at = version || 'an unknown version';
  const ask = (line) => ({ line, action: 'check', label: 'Check for updates', busy: false });
  if (error) return { line: `Could not check for updates: ${error}`, action: 'check', label: 'Try again', busy: false };
  if (checking) return { line: 'Checking the release line…', action: 'check', label: 'Check for updates', busy: true };
  if (downloaded) return { line: `${downloaded} is downloaded: restart to install it.`, action: 'install', label: 'Restart and update', busy: false };
  if (mode === OFF) return { line: `${v} does not update itself: ${why}.`, action: 'open', label: 'Open the release page', busy: false };
  // before `available`, which a Store copy can never have: nothing here asks the release line anything
  if (mode === STORE) return { line: `${v} is updated by the Microsoft Store: ${why}.`, action: 'open', label: 'Open the Microsoft Store', busy: false };
  if (available && mode === SELF) return ask(`${versionNote(at, available)}, downloading in the background.`);
  if (available) return { line: `${versionNote(at, available)} - ${why}.`, action: 'open', label: 'Open the download page', busy: false };
  if (checked) return ask(`You have the newest release (${v}).`);
  return ask(`${v} - check the release line for a newer build.`);
}

module.exports = {
  SELF, MANUAL, OFF, STORE, RELEASES, STORE_UPDATES, ability, feed, manualUrl, versionNote, panel,
};

