# Videodyne Desktop (Windows and Linux)

A window around your Videodyne server's web UI, for a PC. Enter the server address once (for example `192.168.1.110:8420`, or `192.168.1.110:8420?key=YOURKEY` if it has a password) and it opens straight to the guide next time.

- **F11** fullscreen, **Esc** out of it, **Ctrl+Shift+S** change server, **Ctrl+R** reload. Whichever put the
  window in fullscreen - a channel tuned with *fullscreen when I select a programme*, or F11 - Esc brings the
  title bar and the resize border back.
- Links to other sites open in your normal browser.
- Windows: `Videodyne-Desktop-<version>-win-portable.exe` (one file, run it from anywhere) or `Videodyne-Desktop-<version>-win-setup.exe` (the installer: per-user, no admin prompt). Linux: `Videodyne-Desktop-<version>-linux.AppImage` (`chmod +x` and run) or `Videodyne-Desktop-<version>-linux.deb`, which asks the distribution for `ffmpeg` instead of downloading its own. `Videodyne-Desktop-<version>-linux.rpm` is that same package for Fedora and RHEL, minus the `ffmpeg` dependency - a machine without it downloads its own on the first start.

Download from the [releases](https://github.com/seven-lynx/Videodyne/releases): one `desktop-v*` tag attaches all five files named above, plus `SHA256SUMS.txt` - download them into one directory and `sha256sum -c SHA256SUMS.txt` tells you the bytes arrived intact. `desktop-v` is this app's tag family - the plain `v*` tags on the same repository are the server's, and they build no installer. The Windows build is not code-signed, so SmartScreen may ask you to click "More info, Run anyway".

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
| `FFMPEG_PATH`, `FFPROBE_PATH` | what you exported, else the pair it downloaded into the profile, else the `ffmpeg` on your `PATH` |

The installer carries no encoder: at about the size of a film, it is the one thing it downloads. The first
run that finds neither `FFMPEG_PATH` nor `ffmpeg` on the `PATH` fetches a pinned, hash-checked
`ffmpeg`/`ffprobe` pair into the profile (`ffmpeg/` beside the database) and passes it to the server as
`FFMPEG_PATH`; every later run uses it without asking again. The `.deb` declares `ffmpeg` as a dependency,
so on Linux the distribution's copy is what `PATH` finds and nothing is downloaded. A download that fails
leaves the binaries missing, exactly as they are missing on a machine without ffmpeg: the channels degrade
and the Diagnostics tab says which binary it cannot find.

Each value can be overridden from the shell you launch it in. The server's output goes to `server.log` in the
profile directory; the tray's **Server status…** shows its tail, and **Restart server…** stops and starts
it - which ends every live stream for about ten seconds.

### First run

The first time it starts, the app asks two questions instead of guessing: **run the server here**, or
**use a server already on the network**, and then which folders hold your videos (with a native folder
picker, and one entry per share - `\\NAS\media` works). It is the only thing that writes
`"embedded": true`, so the section above is what a first run leaves behind.

Ticking **Let the TVs and phones on my network watch too** is the one thing that binds more than this
machine: the child then gets `VIDEODYNE_HOST=0.0.0.0`, Windows shows its firewall prompt the first time,
and you allow it on private networks or the TVs cannot reach the server. It is the same exposure as
running the container with `VIDEODYNE_HOST=0.0.0.0` - plain HTTP, no TLS, so put it behind a reverse proxy
if it is to leave the house (`docs/ENVIRONMENT.md`, *Exposure*). The wizard's answer is the authority for
a server this app started: it wins over a `VIDEODYNE_HOST` you export before launching.

Everything it decided is in `settings.json` in the profile directory (`setup`, `embedded`, `browseRoots`,
`lan`), so a reset is deleting that file. `Ctrl+Shift+S` points the window at another machine without
losing the folders you chose.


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
