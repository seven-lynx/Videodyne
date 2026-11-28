# Videodyne Desktop (Windows and Linux)

A window around your Videodyne server's web UI, for a PC. Enter the server address once (for example `192.168.1.110:8420`, or `192.168.1.110:8420?key=YOURKEY` if it has a password) and it opens straight to the guide next time.

- **F11** fullscreen, **Ctrl+Shift+S** change server, **Ctrl+R** reload.
- Links to other sites open in your normal browser.
- Windows: `Videodyne-Desktop-<version>-win.exe` (portable) or the installer. Linux: the AppImage (`chmod +x` and run) or the `.deb`.

Download from the [releases](https://github.com/seven-lynx/Videodyne/releases) (tags starting `desktop-v`). The Windows build is not code-signed, so SmartScreen may ask you to click "More info, Run anyway".

This is a separate application from the pre-rename `WBTV` desktop client: installing it does not upgrade that one, which stays where it is until you remove it. Your remembered server address is carried over on the first start, from the old profile directory.

## Running the server from the app

The same window can carry Videodyne instead of reaching for it. In that mode it starts
`src/server.js` as a child process, waits for `GET /healthz` to answer, and then opens the guide on it.
Closing the window hides it and the server keeps airing for the TVs; **Quit** stops the server and the
ffmpeg processes it started.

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
| `FFMPEG_PATH`, `FFPROBE_PATH` | passed through from the environment when set |

Each value can be overridden from the shell you launch it in. The server's output goes to `server.log` in the
profile directory; the tray's **Server status…** shows its tail, and **Restart server…** stops and starts
it - which ends every live stream for about ten seconds.

## Build it yourself

```sh
cd desktop
npm install
npm start               # run it
npm run dist:win        # on Windows
npm run dist:linux      # on Linux
```
