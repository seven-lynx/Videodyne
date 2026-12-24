# Operations

How to find out what the server is doing, and what to do when a channel misbehaves.

## 1. Three ways to ask "is it alive"

| Route | Answers |
|---|---|
| `GET /healthz` | `{ok:true}` — always open, and deliberately shallow: it does not touch the database, so it proves the process is listening, nothing more. The container health check uses it (`Dockerfile:49`). |
| `GET /api/status` | the real answer (below) |
| `GET /api/scan` | `phase`, `library`, `dirs`, `files`, `changed`, `removed`, `probe`, `started`, `finished`, `error`, `autoScan`, `nextAuto` |

`/api/status` (`server.js:668-707`) returns:

| Field | Means |
|---|---|
| `version` | `package.json` version |
| `uptimeSeconds`, `memoryMB` | RSS, not heap — what the container limit sees |
| `load`, `cpus` | OS load average; on Windows `load` is always `[0,0,0]` |
| `streamHeight`, `encoder` | the height in use and which encoder was proven active |
| `host` | the address it bound: `127.0.0.1` unless `VIDEODYNE_HOST` opened it to the LAN |
| `port` | the port it bound — with `host`, the address to type into a player or a bug report |
| `node` | `process.versions.node`: the runtime the server is actually running on, beside `version` |
| `font` | `{file, exists}` — a missing font costs idents and captions their text |
| `binaries` | `ffmpeg`, `ffprobe`, `ytdlp`, `piper`: resolved once at boot by stat-ing PATH (`binFound`) |
| `sqlite` | whether `node:sqlite` can open a database at all; boot exits 1 when it cannot |
| `dbPath` | the database file in full — the thing to copy when a library looks wrong |
| `drawtext` | `true` / `false` / `null`: whether this ffmpeg build can draw text (idents, captions); `null` for the first moment of a boot, because the `-filters` probe runs after `listen` |
| `scanning` | the current scan phase, or null |
| `speechQueue` | pending announcement jobs (`tts.js` limiter) |
| `broadcasters[]` | `channel`, `name`, `viewers`, `segments`, `ageSeconds` per running encoder |

A channel that is **not** in `broadcasters` is not being encoded: nobody is watching it. That is the
single most useful distinction when someone reports "the channel is broken but the guide is fine".

## 2. Logs

Everything is on stdout/stderr; Fastify itself logs at `warn` (`server.js:57`), so the useful lines are
the module's own:

| Prefix | From |
|---|---|
| `[chN] …` | the broadcaster for channel N — ffmpeg stderr, tune-in timing, holes |
| `[scan] …` | a scan, including the "is the share offline?" warning |
| `[libraries] …` | adding, re-pointing and removing a library |
| `[plan] channel N could not be planned` | one channel's scheduling failed; the rest continue |
| `scan of "X" failed` | a whole library was unreadable |

`WBTV_DEBUG=1` adds a tune-in timing line for every channel, and a line per ffmpeg run.

Nothing redacts itself: `hideKeys` (`broadcaster.js:67`) must be applied to anything derived from a
source URL, and the modules that log a path already do.

## 3. Symptom → cause → action

| The viewer sees | Most likely cause | Where to look |
|---|---|---|
| a channel 404s on a segment | the encoder stopped between the playlist and the fetch — usually the last viewer left | `broadcasters` in `/api/status`; `[chN] ffmpeg:` lines |
| a still frame, no movement | the source file is an image with audio, or the filtergraph dropped it | `[chN] ffmpeg:` stderr |
| bars and a tone | the slate: nothing playable for that block, or the schedule ran out with no advert to fill it | `schedule hole of Ns filled with ad`, `/api/epg` for that hour |
| an empty guide | no channel has `item_count > 0`, or nothing has a runtime yet | `GET /api/channels?all=1`, then `GET /api/scan` for a stuck probe |
| the guide stops a few hours out | the schedule could not advance | `[plan] channel N could not be planned` |
| a tuner or Plex says the device is offline | auth is on and discovery is behind the gate | issue #33; `docs/API.md` §Tuner |
| a channel vanished from an IPTV playlist | its number was taken by another channel | issue #32; `GET /api/channels?all=1` |
| every library looks empty after a mount blip | `safeRemovals` is holding the removal back — this is the guard working | `[scan] "X": N of M known files look gone` |
| a library scans to zero files | the folder is not under `WBTV_BROWSE_ROOTS` | `GET /api/libraries`; the scan's `dirs` count |
| playback is fine, announcements are not | no Piper, no voice, or the voice is not installed | `GET /api/promo/status`; **Setup ▸ Presentation** installs the engine, and `GET /api/tools` says what a press would fetch |
| the window opens and never answers, and `server.log` says `cannot listen on <host>:<port>` | another process already holds that port: the bind is exclusive, so Windows no longer lets a specific address share a socket a wildcard bind owns | `server.log`; the port and `dbPath` `/api/status` reports on whatever *is* answering |

The last row hides the worst shape: a copy holding `0.0.0.0` answers `/healthz` and the guide for the
window that could not bind, so the window looks alive while it is talking to somebody else. The `port`
and `dbPath` in `/api/status` are what tell the two apart.

## 4. Backup and restore

Everything that matters is in the config volume: `videodyne.db`, `covers/`, `ads/`, `logos/`, `voices/`,
`tts/`. Copy the directory with the container stopped, or copy `videodyne.db` **with** its `-wal` and
`-shm` files while it runs — a lone `.db` taken during a write can be a database missing its last
transaction.

Restoring is dropping the directory back and starting the server: `SCHEMA` and `migrate()` run on
open, so an older database is upgraded in place.

## 5. Upgrading

Pull the image and restart. There is no migration step to run by hand, and
`node --disable-warning=ExperimentalWarning` hides the `node:sqlite` experimental notice rather than
disabling anything.

An install from before the rename keeps its database as `wbtv.db`: the first boot under the new name
moves that file — with its `-wal` and `-shm` — to `videodyne.db` and logs `[db] renamed wbtv.db to
videodyne.db`. Nothing else on disk moves, and a backup taken before the upgrade restores under either
name. A tool that opens the file directly (`tools/mvtool.mjs --db`) has to respect the order: boot the
server once, then point `--db` at `videodyne.db`.

### The Raspberry Pi package

`Videodyne-Desktop-<version>-linux-arm64.deb` is the desktop app itself, built for Raspberry Pi OS
**Trixie 64-bit** — the release whose `ffmpeg` is 7.1, the same lineage the container runs. It is not a
kiosk and not a service: it installs a launcher under **Sound & Video**, the `videodyne` command, and the
copy of the server it carries, which starts with the app and serves the channels to everything on the LAN.

```bash
sudo apt install ./Videodyne-Desktop-<version>-linux-arm64.deb   # apt, not `dpkg -i`: this pulls ffmpeg
videodyne                                                    # what the launcher runs
```

Upgrading is the same command with the newer file. `apt` replaces the package and leaves your settings and
the database alone — they live in the app's user-data folder, not inside the package. There is no
self-update on Linux: **Check for updates…** opens the release page.

Two things about the window. Closing it hides it rather than ending it, because the server inside is still
serving every TV and phone pointed at the box; clicking the launcher again re-shows that window instead of
starting a second copy. **Quit** is the one action that stops the guide, and it stops it for everyone
watching.

The window fits whatever screen it is on: on a 4K television the guide, the toolbar and the footer are
drawn at the 1080p layout they are designed for rather than at half that size, and **Videodyne ▸ Fit the
screen (1080p)** turns that off. It does not change the Pi's display mode - that is **Display** in
`raspi-config` - and leaving the Pi at 1920x1080 is worth doing anyway, because Chromium decodes in
software here and a 4K window costs frames the board does not have.

**Videodyne ▸ TV mode (full screen)** is for the Pi that never leaves the television: the window is the
whole screen, with no title bar and no panel, and `"kiosk": true` in its profile starts it that way. It
brings the way out with it, because a screen with nothing around it has no close button: **Quit** sits in
the guide's footer and in the corner of the picture, and it takes two presses - the second stops the guide
for every television pointed at this box, which is what the menu's **Quit** does. `Esc` returns an
ordinary window without stopping anything. Filling the window with F11 is not TV mode and draws no **Quit**
of its own: that window keeps its title bar, its menu and `Esc`.

To have it come up with the Pi, add the launcher to the session - `~/.config/autostart/videodyne.desktop`,
a `[Desktop Entry]` with `Type=Application` and `Exec=videodyne`. There is no service and no kiosk session
to build: the package is a launcher, and a window that carries the server is all a television needs.

### The television's remote (HDMI-CEC)

A Pi's HDMI port carries CEC, so the television's own remote can drive the app - no USB dongle and no
second keyboard. What the Pi needs:

```bash
sudo apt install cec-utils                    # cec-client, which the app starts on its own
sudo usermod -aG video "$USER"                # /dev/cec0 belongs to video: log out and back in
cec-ctl -d0 --monitor-all --ignore=all,poll   # press a key: the bus should say so
```

The app runs `cec-client -t p -d 1`, and `-t p` is the part that matters: it claims a playback device's
logical address, so the television sends its buttons to Videodyne while Videodyne is the input on screen,
and to whatever else is playing when it is not. Every press becomes the key it stands for - the arrows
browse the guide and step channels, **OK** tunes, **Exit** leaves a card and then TV mode, play, pause,
stop, the chapter keys, **Info** and **Menu** - so a couch can do everything a keyboard can do on the
guide and in the player. The power button takes the same two-press way out as the on-screen **Quit**.

Two things it cannot do. The volume keys belong to the television's own amplifier and never reach the Pi.
And the Setup screens still want a keyboard, because the arrows are the guide's and the player's and no
D-pad walk moves focus around a form yet.

`cec-client` holds the bus while it runs, so it and Kodi cannot both own one remote on the same machine.
Without `cec-utils` installed the app writes one line to `server.log` and changes nothing else.

### The headless server package

`videodyne-server_<version>_arm64.deb` is the same server with no window, for a Pi that is only the box
behind the televisions. It installs `/usr/lib/videodyne` — the server, the web UI, `tools/` and a Node
runtime of its own, because the Node in the distribution is older than `node:sqlite` needs — plus a
`videodyne` system account and a unit that starts it at boot and restarts it if it stops.

```bash
sudo apt install ./videodyne-server_<version>_arm64.deb   # apt, not `dpkg -i`: this pulls ffmpeg and the fonts
sudo systemctl status videodyne-server
journalctl -u videodyne-server -f                     # one [chN] line per channel start-up
curl -s localhost:8420/healthz                        # {"ok":true} once it is listening
```

The database, the covers, the announcements and the settings live in `/var/lib/videodyne`, owned by that
account. Change a knob by overriding the unit rather than editing a file an upgrade replaces:

```bash
sudo systemctl edit videodyne-server     # [Service]  Environment=VIDEODYNE_CRF=21
sudo systemctl restart videodyne-server
```

`apt remove videodyne-server` stops the unit and keeps `/var/lib/videodyne`, so a reinstall finds the
library and the schedule again; `apt purge` deletes that directory as well. Neither touches `/media`, and
upgrading is `apt install` with the newer file over the top. The unit runs as the `videodyne` account with
`/media` mounted read-only to it, serves port 8420 to the LAN, and needs no password beyond what you set in
Setup — the same rules the container has.

### Rolling back and withdrawing

Every `desktop-v*` release stays on the release page with its own files, so a rollback is installing the
previous build the same way the newer one was installed. Settings and the database live in the profile or
config directory, not inside the program files, and none of the steps below removes them.

- **Windows setup**: run the older `Videodyne-Desktop-<version>-win-setup.exe` over the installed copy;
  the installer replaces it in place.
- **Windows portable**: download the older `Videodyne-Desktop-<version>-win-portable.exe` and run that
  file in place of the newer one.
- **AppImage**: download the older `Videodyne-Desktop-<version>-linux-<arch>.AppImage`, make it
  executable and replace the file the launcher runs.
- **deb and rpm**: install the older file with the same command the upgrade used. `sudo apt install
  ./Videodyne-Desktop-<version>-linux-<arch>.deb` downgrades the package; on an rpm system use `sudo rpm
  -U --oldpackage Videodyne-Desktop-<version>-linux-<arch>.rpm`. The profile directory is outside the
  package and stays. The headless server rolls back the same way: `sudo apt install
  ./videodyne-server_<version>_arm64.deb`.
- **Container**: run the previous image tag or digest again with the same `/config` volume and `/media`
  mount.
- **Microsoft Store**: the Store owns a Store copy's files, so its update and its rollback both come from
  the Store; an installer run by hand does not change that copy.

The database itself moves forward only. `SCHEMA` and `migrate()` add columns when a newer release opens
the file (section 4), and an older release keeps working on it as long as the tables it reads kept their
columns. When a rollback would cross a database change, restore the backup taken before the upgrade
(section 4) instead of opening the newer database under the older build.

**Withdrawing a release** is a release-page action rather than a code change: delete the GitHub release
and its `desktop-v*` tag so the update feed (`latest.yml` and `latest-linux.yml` on the newest full
release) falls back to the previous build, and tell anyone already on the withdrawn build to roll back
as above. The tag is not reused; a fix ships as a new patch version.

**Removing an install** is the last step of the same path. On the desktop app, the uninstaller the setup
registers removes the program and its `resources\bin`; delete the profile directory (`%APPDATA%\Videodyne`
on Windows) as well when the library, the settings and the downloads should go too. On Linux, `apt
remove` keeps `/var/lib/videodyne` and a desktop copy's profile directory, `apt purge` deletes the
server's data, and deleting the desktop app's profile directory removes the rest. For the container,
remove the container and delete the `/config` volume. None of these touches `/media`.

## 6. The three things that use disk

| Path | Size is driven by | Trimmed by |
|---|---|---|
| `/tmp/videodyne` (tmpfs) | live segments, the ladder's rate per watched channel: 225 MB for the 10-minute rewind at 720p, 450 MB at 1080p | the broadcaster, 25 s after the last viewer |
| `<config>/covers` | one image per poster/album | nothing — 300 downloads per scan is the ingest cap |
| `<config>/tts` | one audio file per announcement | `pruneCache`, older than 3 days, every 6 h |

## 7. What to put in a bug report

`/api/status`, the `[chN]` lines around the time it happened, the channel number, whether it is one
channel or all of them, and whether `WBTV_DEBUG=1` was set. A screenshot of the picture is worth more
than a description of it.
