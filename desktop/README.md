# Videodyne Desktop (Windows and Linux)

A window around your Videodyne server's web UI, for a PC. Enter the server address once (for example `192.168.1.110:8420`, or `192.168.1.110:8420?key=YOURKEY` if it has a password) and it opens straight to the guide next time.

- **F11** fullscreen, **Esc** out of it, **Ctrl+Shift+S** change server, **Ctrl+R** reload. Whichever put the
  window in fullscreen - a channel tuned with *fullscreen when I select a program*, or F11 - Esc brings the
  title bar and the resize border back.
- The window fits the screen it is on. On a 4K television the guide would otherwise be drawn at half the
  size it is designed at, so the page is zoomed to the 1080p layout - and the type is still drawn at the
  panel's own resolution, because this is a layout scale rather than a stretched picture. **Videodyne ▸ Fit
  the screen (1080p)** turns it off; a 1080p screen is the same either way.
- The window has two more modes, and both are in the right-click menu of its own title bar (Windows), in
  the tray menu, and in **Videodyne**:
  - **Always on top** (**Ctrl+Shift+T**) keeps the window over other windows. Off until it is turned on, and
    remembered - a window told otherwise from somewhere else, by Alt+Space or the taskbar's own menu, writes
    what it was told back to the profile.
  - **Minimal mode** (**Ctrl+Shift+M**) is the small window a desktop media player offers: the native frame
    stays, so it drags and closes like any window, and the guide and the app's own bars go - the picture and
    its playback bar are what is left. It opens at 720x405, the window is locked to the channel's 16:9 shape
    so a drag cannot letterbox it, a size you drag it to is the size it opens at next time, and leaving it
    puts the normal window back at the size it had.
- **TV mode** fills the screen with nothing around it, for a machine that only ever drives one television:
  **Videodyne ▸ TV mode (full screen)**, or `"kiosk": true` in the profile. A screen with no title bar has
  no close button, so the page carries one - **Quit** in the guide's footer and in the corner of the
  picture, in two presses, the second of which quits and therefore stops any server this window carries.
  Accepting F11 draws none of that: a filled window still has its title bar, its menu and `Esc`. `Esc` is
  still an ordinary window, and nothing new appears in a browser tab.
- **A television's remote works** where the machine has HDMI-CEC, which a Raspberry Pi does: the app starts
  `cec-client` itself and turns each press into the key the page already answers - the arrows browse and
  step channels, OK tunes, Exit goes back, and the power button takes the same two-press way out as the
  on-screen **Quit**. `sudo apt install cec-utils` is the whole setup on a Pi, and `docs/OPERATIONS.md` has
  the rest; the volume keys belong to the television, and the Setup screens still want a keyboard.
- Links to other sites open in your normal browser.
- Windows: `Videodyne-Desktop-<version>-win-portable.exe` (one file, run it from anywhere) or `Videodyne-Desktop-<version>-win-setup.exe` (the installer: per-user, no admin prompt). Linux: `Videodyne-Desktop-<version>-linux.AppImage` (`chmod +x` and run) or `Videodyne-Desktop-<version>-linux.deb`, which asks the distribution for `ffmpeg` instead of downloading its own. `Videodyne-Desktop-<version>-linux.rpm` is that same package for Fedora and RHEL, minus the `ffmpeg` dependency - a machine without it downloads its own on the first start.

Download from the [releases](https://github.com/seven-lynx/Videodyne/releases): one `desktop-v*` tag attaches all five files named above, plus `SHA256SUMS.txt` - whose lines cover the five artifacts **and** the `latest.yml` / `latest-linux.yml` the app's updater reads - and `sha256sum -c SHA256SUMS.txt` tells you the bytes arrived intact. `desktop-v` is this app's tag family - the plain `v*` tags on the same repository are the server's, and they build no installer. The SignPath Foundation application was rejected on 2026-12-22, so the Windows installer is unsigned: no SignPath certificate or signing job is used. SmartScreen may ask you to click "More info, Run anyway".

This is a separate application from the pre-rename `WBTV` desktop client: installing it does not upgrade that one, which stays where it is until you remove it. Your remembered server address is carried over on the first start, from the old profile directory.

## Running the server from the app

The same window can carry Videodyne instead of reaching for it. In that mode it starts
`src/server.js` as a child process, waits for `GET /healthz` to answer, and then opens the guide on it.
Closing the window stops what it was watching, then hides it: the server keeps airing for the TVs, and
**Quit** stops the server and the ffmpeg processes it started. (Only this window's viewer leaves - a TV on
the same channel is untouched. The `S` key or the player's **Stop watching** button does the same thing
without closing the window.)

It is off by default. Turn it on with `"embedded": true` in the app's `settings.json`, or with
`VIDEODYNE_EMBEDDED=1`, then run `npm start` as below. The child is a plain Node runtime -
`resources/payload/bin/node` in a packaged build, the `node` on your `PATH` in a checkout (override with
`VIDEODYNE_NODE`) - and **never** Electron's own Node, which is built without `node:sqlite`.

Because `src/config.js` points at the container's paths (`/config`, `/mnt`, `/media`), the shell sets
these for the child instead:

| Variable | Value |
|---|---|
| `PORT` | 8420, then the next free port |
| `VIDEODYNE_CONFIG` | the app's profile directory (database, covers, ads, voices) |
| `VIDEODYNE_TMP` | `videodyne` under the system temp directory |
| `VIDEODYNE_BROWSE_ROOTS` | `browseRoots` from `settings.json`, else your Videos folder |
| `VIDEODYNE_FONT` | the bundled DejaVu, or Arial Bold from the system fonts |
| `FFMPEG_PATH`, `FFPROBE_PATH` | what you exported, else the pair the installer placed in `resources\bin`, else the pair it downloaded into the profile, else the `ffmpeg` on your `PATH` |
| `YTDLP_PATH`, `PIPER_BIN`, `PIPER_VOICES` | an absolute path where the installer or a Diagnostics install put one, else the server's own defaults (`<config>\piper`, `<config>\voices`) |

The installer ships no encoder - it is the one thing it downloads, and downloading is a choice it offers.
Between the folder chooser and the copy the standard components page asks **Full**, **Lite** or **Custom**
(`packaging/installer.nsh`), with a description box for each optional piece:
Full fetches the pinned `ffmpeg`/`ffprobe` pair, `yt-dlp` and Piper with one voice (about 300 MB); Lite
fetches nothing and the server degrades exactly as it does on a machine without these binaries, with the
Diagnostics tab naming each one; Custom ticks the three by hand. Every fetch is pinned to one immutable
release and checked against its digest before it is unpacked or run; a failed download is retried once with
real connect and receive timeouts, then asks Retry or Cancel - Cancel skips the piece and installs anyway
(Setup > Diagnostics can finish it later), because a missing binary costs one feature and never the app. What
setup fetches lands in `resources\bin` inside the install, so the update to a newer version leaves it in
place, and a silent install (`/S`) fetches nothing at all.

**Setup ▸ Diagnostics** installs any of the three later, one row at a time: the same pins, into the
profile this time (`<config>\piper`, `<config>\voices`, the pair in `ffmpeg/`), and the server restarts to
pick it up. The first run on a machine with neither `FFMPEG_PATH` nor `ffmpeg` on the `PATH` does the
pair's download on its own, so a portable exe behaves as it always has. The `.deb` declares `ffmpeg` as a
dependency, so on Linux the distribution's copy is what `PATH` finds and nothing is downloaded. A download
that fails leaves the binary missing: the channels degrade and the Diagnostics tab says which one.

Each value can be overridden from the shell you launch it in. The server's output goes to `server.log` in the
profile directory; the tray's **Server status…** shows its tail, and **Restart server…** stops and starts
it - which ends every live stream for about ten seconds.

### First run

The first time it starts, the app asks two questions instead of guessing: **run the server here**, or
**use a server already on the network**, and then which folders hold your videos (with a native folder
picker, and one entry per share - `\\NAS\media` works). It is the only thing that writes
`"embedded": true`, so the section above is what a first run leaves behind.

Choosing **use a server already on the network** asks for its address once, on the next start. A profile
that was asked and still has none opens on the server this app carries - the included channels - instead
of the address box, and **Videodyne > Change server...** opens the box whenever it is wanted. The address
is therefore a first-run question and a menu row, never a launch screen.

Ticking **Let the TVs and phones on my network watch too** is the one thing that binds more than this
machine: the child then gets `VIDEODYNE_HOST=::`, one dual-stack socket that answers IPv4 and IPv6, because
this is also the profile that can leave the house and a public IPv6 address is the only door a
carrier-grade NAT connection has. A machine with no IPv6 stack at all keeps `0.0.0.0`, so an IPv4-only
network is still served. Windows shows its firewall prompt the first time, and you allow it on private
networks or the TVs cannot reach the server. It is the same exposure as running the container with
`VIDEODYNE_HOST=0.0.0.0` - plain HTTP, no TLS, so put it behind a reverse proxy if it is to leave the house
(`docs/ENVIRONMENT.md`, *Exposure*). The wizard's answer is the authority for a server this app started: it
wins over a `VIDEODYNE_HOST` you export before launching.

Everything it decided is in `settings.json` in the profile directory (`setup`, `embedded`, `browseRoots`,
`lan`), so a reset is deleting that file. `Ctrl+Shift+S` points the window at another machine without
losing the folders you chose.

## Updates

An installed copy keeps itself current from the [releases](https://github.com/seven-lynx/Videodyne/releases)
page: it checks about fifteen seconds after it starts, and **Videodyne ▸ Check for updates…** asks at
any time. **Setup ▸ Diagnostics** shows what the last check found as one sentence with one
button beside it - *Check for updates*, *Restart and update* once a build has finished downloading, or
*Open the download page* for a copy that cannot replace itself. A browser tab has no shell to update, so
the block is not drawn there at all.

- **Windows installer, Linux AppImage** - the update downloads in the background and a dialog offers
  **Restart and update**. Every channel stops for about ten seconds first, because the new version
  replaces the `resources/payload` this one is running from.
- **Windows portable exe, `.deb`, `.rpm`** - these do not replace themselves, and the app says so: a
  portable exe would get a second copy installed beside it, and a `.deb`/`.rpm` belongs to the package
  that installed it, which needs root. A check tells you the newer version exists and opens the page.
- **Microsoft Store copy** - updated by the Store and never by this app. The package lives in
  `WindowsApps`, which no installer here may write, so the Settings line offers **Open the Microsoft
  Store** instead of a check, and the menu does not offer **Install a local build…** either - an MSIX
  has no installer of its own to hand over to. This is the one channel that installs without the
  SmartScreen prompt described below, because Microsoft signs the package at certification.

The check is one HTTPS request to `api.github.com` for the release list; nothing about your library,
your channels or your settings leaves the machine. **`VIDEODYNE_NO_UPDATE_CHECK=1`** turns it off
entirely, and `server.log` in the profile (whose tail **Server status…** shows) records what the last
check found.

The check asks for prereleases as well as releases (`desktop/update.js`), because every build up to
`v0.1.8` was published as one: a plain "latest" lookup would have found none of them, and a copy that far
behind would report itself up to date forever. The version compared is `desktop/package.json`'s, not the
server's.

A tag with `-rc` in it - `desktop-v0.6.0-rc1` - publishes a pre-release: a build to try without taking the
Latest slot from the last whole version, where a plain `desktop-vX.Y.Z` still publishes a full release and
takes it. An installed copy finds either, so **Videodyne ▸ Check for updates…** offers an rc exactly as it
offers a release.

The Windows build is unsigned: the SignPath Foundation application was rejected on 2026-12-22, and
no SignPath certificate or signing job is used. SmartScreen may ask you to click "More info, Run anyway".
electron-updater only compares a publisher name when the package carries one - so the update's integrity
rests on the SHA-512 in `latest.yml` (over HTTPS from GitHub) and on `SHA256SUMS.txt` beside it, not on
the installer's author. A copy installed before this feature existed has no updater in it: install the
first build that carries one by hand, once.

The Store package is the warning-free route and not a certificate bought: `npm run dist:store` runs
electron-builder over the `appx:` block in `packaging/electron-builder.yml`, which declares an
identity, an identity name and the two capabilities the app needs, and a submitted package is then
signed by Microsoft at certification. The identity and the publisher in that block are placeholders
until a Partner Center reservation exists, so a package built today is only good for a sideload - and
the five files on a release page are unchanged by any of it.

Every file on a `desktop-v*` release also carries a build attestation, because it is the one check that
does not depend on the release page being honest. `gh attestation verify Videodyne-Desktop-<version>-win-setup.exe --repo seven-lynx/Videodyne` proves the bytes came out of this repository's own workflow run and are the bytes that were published; it covers the five artifacts, the two `latest*.yml` files and `SHA256SUMS.txt`. It is provenance and not Authenticode - it gives the installer no publisher name, so the SmartScreen sentence above still stands.

### Reviewing a build you just made

An update only ever moves forward to a *published* version, so an untagged change arrives through
**Videodyne ▸ Install a local build…**: run `npm run dist:win` (or `dist:linux`), pick
`dist/Videodyne-Desktop-<version>-win-setup.exe` in that dialog, and the app stops its server, hands over
to the installer and closes. On Windows the installer runs silently into the folder this copy is
installed in, so it replaces it instead of landing beside it; on Linux the artifact goes to the desktop
(an AppImage is run, a `.deb` belongs to the package manager) and the window closes. The menu item is
there only in an installed copy - `npm start` in a checkout already *is* the code being edited.


## Build it yourself

```sh
cd desktop
npm install
npm start               # run it
npm run dist:win        # on Windows
npm run dist:linux      # on Linux
```

The build configuration is `packaging/electron-builder.yml`, not a `build` block in this directory's
`package.json` (which belongs to upstream). Before it packs anything, `packaging/prepare.cjs` stages what
the installer cannot inherit: plain Node (`payload/bin/node`), the server tree the window can carry
(`src/`, `public/`, `tools/`, `node_modules/`), and a DejaVu font when the machine building it has one. Run
it on its own with `node packaging/prepare.cjs --check` to see the plan without copying anything - it needs
`npm ci` at the repository root first, since that is where `node_modules/` comes from.

A build can also arrive already knowing the server. Put `beta-seed.json` in this directory, holding
`{"server": "HOST:PORT?key=KEY"}`, before `npm run dist:win` (or `dist:linux`): the packed app copies that
into an empty profile on its first start, so the window opens the library instead of asking for the
address. The file is git-ignored, and `packaging/electron-builder.yml` packs it only when it is there, so a
release checkout builds exactly the app it always built. It names the address a browser tab would be given,
so a build carrying one carries that key: hand it to a named person, keep it off a public link, and rotate
the server key once the round is back. A viewer who wants another server, or none, deletes `settings.json`
from the profile directory (`%APPDATA%\Videodyne` on Windows) and the next start asks the first-run
questions again.

## Check an installer update

An update over an installed copy has to keep `resources\bin`, the folder setup fetched ffmpeg, ffprobe,
yt-dlp, Piper and its voices into. A built installer proves it here, on this machine, against a copy of
the app that is not the one installed:

```sh
npm --prefix desktop run dist:check     # about five minutes, into desktop\dist-check
node scripts\installer-bin-check.mjs    # install, update, compare, uninstall
```

`--dry-run` prints every command the check would run and touches nothing. `--installer <setup.exe>`
points it at a build made earlier, and only a `VideodyneCheck-` setup is accepted. A full run installs
twice, so give it about ten minutes.

The app it installs is not this one. `packaging/electron-builder.check.yml` extends the release config and
changes the identity: appId `com.videodyne.desktop.installercheck`, executable `videodyne-check.exe`,
product name `VideodyneCheck`, and no Start Menu or desktop shortcut. Windows derives an uninstall key
from that appId, so the test copy registers under its own key in a temporary folder and cannot see,
close or replace the copy installed under `%LOCALAPPDATA%\Programs\Videodyne`. Nothing in the run
exports, deletes or restores a registry entry or a shortcut; it uninstalls the test copy with that copy's
own uninstaller when it is done. The check refuses to start when its target directory is the installed
copy's folder or inside it, when the check build carries the real appId, or while a Videodyne process is
running from the installed copy - close the app first.

`test\installer-bin.test.js` is what a commit runs and what the segment gate holds: it reads
`packaging\installer.nsh` and fails if the preserve hooks are gone. This check is the opt-in one, for a
machine with a setup built and ten minutes to spare.
