# Environment

Deploy-time facts, read once at start-up (`src/config.js:84-103`) or in the one place that needs them
(`hw.js`, `imvdb.js`, `broadcaster.js`). A change here needs a restart; everything a user toggles is in
[SETTINGS.md](SETTINGS.md). `.env.example` at the root is the copy-paste template: every name below
with the default it falls back to, and no value.

## The variables

Twenty-four names are read by the server. `Where` is the line that reads it — the four outside
`config.js` are deliberate exceptions, and a fifth read anywhere else is a defect.

| Variable | Default | Where | What it does |
|---|---|---|---|
| `PORT` | `8080` | `config.js:85` | the only listening port |
| `VIDEODYNE_HOST` | `127.0.0.1` | `config.js:89` | the address to bind; `0.0.0.0` puts it on the LAN (see *Exposure*) |
| `VIDEODYNE_CONFIG` | `/config`, or `%APPDATA%\Videodyne` on Windows | `config.js:90` | database, covers, downloaded ads, logos, TTS cache, installed voices |
| `VIDEODYNE_TMP` | `/tmp/videodyne`, or `%LOCALAPPDATA%\Videodyne\tmp` | `config.js:91` | live HLS segments; wiped at boot (`server.js:539`) |
| `VIDEODYNE_BROWSE_ROOTS` | `/mnt,/media,~/Videos`, or `%USERPROFILE%\Videos` plus every drive root | `config.js:92` | comma-separated roots the folder browser and library paths are confined to |
| `VIDEODYNE_WIDTH` | `1280` | `config.js:93` | encoded width |
| `VIDEODYNE_HEIGHT` | `720` | `config.js:94` | encoded height, and the default for the `streamHeight` setting |
| `VIDEODYNE_CRF` | `23` | `config.js:95` | x264 quality; lower is better and bigger |
| `VIDEODYNE_PRESET` | `veryfast` | `config.js:96` | x264 preset |
| `FFMPEG_PATH` | `ffmpeg` | `config.js:101` | the encoder binary; the desktop app exports the pair it resolved (what you exported, else its downloaded copy, else `PATH`) |
| `FFPROBE_PATH` | `ffprobe` | `config.js:102` | the probe binary, resolved the same way beside the encoder |
| `YTDLP_PATH` | `yt-dlp` | `config.js:103` | downloads for ads and music videos, the `youtube` / `youtube_games` libraries, and a Twitch live source |
| `PIPER_BIN` | `/opt/piper/piper`, or `<config>\piper\piper.exe` | `config.js:100` | the speech engine |
| `PIPER_VOICES` | `/opt/piper/voices`, or `<config>\voices` | `config.js:101` | the built-in voices; extra ones install to `<config>/voices` |
| `VIDEODYNE_FONT` | DejaVuSans-Bold (Linux), `arialbd.ttf` (Windows) | `config.js:102` | the font `drawtext` and the subtitles use |
| `VIDEODYNE_SCAN_CONCURRENCY` | `24` | `config.js:103` | how many files are stat-ed/probed at once during a scan |
| `VIDEODYNE_TLS_CERT` | unset | `config.js:111` | the certificate the HTTPS listener serves, as a path; set it with the key or not at all |
| `VIDEODYNE_TLS_KEY` | unset | `config.js:112` | the private key for that certificate; a pair that does not match stops the boot with both paths |
| `VIDEODYNE_TLS_PORT` | `8443` | `config.js:113` | the HTTPS listener's port; `PORT` keeps answering plain http beside it (see *Exposure*) |
| `VIDEODYNE_ECHO_URL` | `https://api.ipify.org` | `config.js:117` | the one URL Setup > Network may ask what public address the internet sees, and only when the button is pressed; empty disables the call, and the panel then reports the LAN addresses alone |
| `VIDEODYNE_DEBUG` | off | `broadcaster.js:114,140` | logs every tune-in with its timing breakdown |
| `VIDEODYNE_HWACCEL` | unset | `hw.js:72` | **overrides** the `hwEncoder` setting for the process |
| `VIDEODYNE_VAAPI_DEVICE` | `/dev/dri/renderD128` | `hw.js:7` | the render node VAAPI uses |
| `IMVDB_BASE` | `https://imvdb.com/api/v1` | `imvdb.js:15` | the metadata host; set it only to point at a mirror |

Every `VIDEODYNE_*` name is also read under its pre-rename spelling — `WBTV_CONFIG`, `WBTV_TMP`,
`WBTV_BROWSE_ROOTS`, `WBTV_WIDTH`, `WBTV_HEIGHT`, `WBTV_CRF`, `WBTV_PRESET`, `WBTV_FONT`,
`WBTV_SCAN_CONCURRENCY`, `WBTV_DEBUG`, `WBTV_HWACCEL`, `WBTV_VAAPI_DEVICE` — behind the new one, so a
compose file or a script that still carries the old name behaves identically. The new name wins when
both are set. `PORT`, the three binaries and `IMVDB_BASE` never had the prefix and are unchanged.

`TZ` is not read by the code — it is the process timezone, and the guide, dayparting and closedown all
use local time. `NODE_ENV=production` is set in the image and changes nothing in `src/`.

Two of these are traps worth knowing:

- **`VIDEODYNE_HEIGHT` is not a live knob.** It seeds `streamHeight` (`db.js:142`), which is then fitted to
  `480 | 576 | 720 | 1080`. A value off that ladder (say `VIDEODYNE_HEIGHT=900`) silently becomes 720.
  1080p costs about twice the CPU of 720p, so it is a deliberate choice rather than a default.
- **`VIDEODYNE_HWACCEL` beats the setting.** `hw.js:72` reads it over the value `server.js:550` passes, so a
  container left with `VIDEODYNE_HWACCEL=none` will ignore a user who selects VAAPI in the UI.

Two facts about the defaults themselves:

- **They are per platform.** `platformDefaults` (`config.js:27-57`) answers Windows with its own profile
  and Linux with the container's paths, because a Windows box has no `/config` to write to and no DejaVu
  font to draw with. Setting the knob still wins on either platform.
- **The config dir must be local disk.** A `VIDEODYNE_CONFIG` on a UNC share (`\\NAS\media`) is refused
  at boot (`db.js:101-106`): SQLite corrupts under concurrent writes over SMB. A mapped drive looks
  local and cannot be caught.

## The container

| Fact | Value | Where |
|---|---|---|
| base image | `node:24-trixie-slim` | `Dockerfile:1` |
| system packages | `ffmpeg`, `ca-certificates`, `curl`, `fonts-dejavu-core`, `mesa-va-drivers`, `vainfo` (+ Intel drivers on amd64) | `Dockerfile:6-8` |
| downloaded at build | `yt-dlp` (arch-specific), Piper 2023.11.14-2, two British voices (`alan`, `jenny_dioco`) | `Dockerfile:9-22` |
| shipped code | `package.json`, `package-lock.json`, `src/`, `public/`, `tools/` | `Dockerfile:25-29` |
| runtime env | `NODE_ENV=production`, `PORT`, `VIDEODYNE_HOST=0.0.0.0`, `VIDEODYNE_CONFIG=/config`, `VIDEODYNE_TMP=/tmp/videodyne`, `VIDEODYNE_BROWSE_ROOTS=/mnt,/media,/data` | `Dockerfile:31-36` |
| volume | `/config` | `Dockerfile:38` |
| health | `GET /healthz` every 30 s, 5 s timeout, 60 s grace, 5 retries | `Dockerfile:40` |
| command | `node --disable-warning=ExperimentalWarning src/server.js` | `Dockerfile:41` |

The compose file publishes **8420 → 8080**, mounts `./config` and the media read-only, and gives
`/tmp/videodyne` a 2 GB tmpfs (`docker-compose.yml:7-23`). The tmpfs size is the pause/rewind ceiling, and
the encoder's rate is what spends it: 3000 kbps at 720p is 375 kB/s, so a 10-minute rewind window costs
225 MB per watched channel, and 450 MB at 1080p where the ladder doubles the rate. 2 GB therefore holds
nine channels at 720p and four at 1080p - so `/api/status` reports the count for the height and the pause
buffer this install is actually using, and the Diagnostics tab shows it, rather than leaving it to be
estimated.

## Hardware encoding

`detectHw` proves a candidate with a real two-second test encode and falls back to x264 (`hw.js:43-85`),
and `auto` asks `encodersFor()` what the platform has (`hw.js:17-18`): NVENC, QSV then AMF on Windows,
VAAPI then NVENC everywhere else. In a container, VAAPI needs the device passed through:

```yaml
devices:
  - /dev/dri:/dev/dri
```

NVENC needs the NVIDIA container runtime and `nvidia-smi` visible inside the container; the image
ships no NVIDIA driver. A Windows desktop needs neither, because the driver is on the machine — there
the test encode is the whole check. `GET /api/hw` reports which encoder is active and why, and the
Diagnostics tab shows the same note.

## Optional binaries, and what happens without them

| Missing | Consequence |
|---|---|
| `yt-dlp` | IMVDb downloads and non-archive ad downloads fail with a message in `ads.error` / `mv_jobs.error`; a `youtube` / `youtube_games` library's scan and playback, and a Twitch live source, need it too, and the scan says so; every other channel is unaffected |
| Piper or a voice | announcements are skipped, the programme plays |
| `ffmpeg` | nothing plays — the test card is also produced by ffmpeg, so this is fatal in practice |
| a GPU | x264 |
| a font file | captions, the channel bug's text fallback and the ident card lose their text |

The Windows desktop app installs three of these for you. Its setup offers **Full**, **Lite** or **Custom**
on a page of its own, between the folder chooser and the copy (`packaging/installer.nsh`), and **Setup ▸
Diagnostics** has an Install button on whichever row is missing. Every fetch is pinned to one immutable
release and the digest is checked before the binary is unpacked or run (`desktop/deps.js`); Full is the
encoder pair, `yt-dlp`, and Piper with the `en_GB-alan-medium` voice - the same stack the container
carries. A silent install fetches nothing, and a failed download never fails the install: the server
degrades as this table says and the Diagnostics tab can finish the job. What setup fetches lives in
`resources\bin` inside the install (shared by every user of that machine, removed by the uninstaller);
what the app fetches lives in the profile, which is where `config.js:45-46,100-104` already looks.

## Exposure

The server binds `VIDEODYNE_HOST` (`server.js:829`): `127.0.0.1` on a workstation, `0.0.0.0` in the
image (`Dockerfile:33`) so a published port still reaches it. That port is plain http, which is right for
the LAN: the TVs, the desktop window and the web UI dial it and never meet a certificate.

**A second listener is what the internet uses.** Set `VIDEODYNE_TLS_CERT` and `VIDEODYNE_TLS_KEY` and the
same server answers HTTPS on `VIDEODYNE_TLS_PORT` as well - two doors, one Fastify instance, so no route
exists on one and is missing from the other (`src/tls.js`). It never replaces the plain one: a certificate
covers the name or address the internet dials, and a LAN address is not that name. HTTPS sends
`Strict-Transport-Security`, so a browser that has seen this door is not talked back down to cleartext.
`GET /api/status` publishes whether TLS is on, the certificate's subject and the days it has left, and a
pair that is missing, unreadable or mismatched stops the boot with the path in the message rather than
leaving the server quietly on cleartext. Nothing is fetched or renewed here - the files are yours, put
there by whatever ACME client you run - and [REMOTE.md](REMOTE.md) is the page for getting one, for free.

The one cross-origin exception is `Access-Control-Allow-Origin: *` on `GET /api/*` and `GET /live/*`
(`server.js:57`), so a page served from another origin can read the guide and the streams. It is GET-only:
nothing that changes data is opened up.

## Running it on a workstation

`npm start` is enough on Windows and Linux: `platformDefaults` puts the config dir, the tmp dir, the
browse roots and the font on the machine the server is actually running on, so the container's paths
are only a default *inside* the container. Set `VIDEODYNE_BROWSE_ROOTS` when the media lives somewhere
unusual, and `VIDEODYNE_HOST=0.0.0.0` when a TV, phone or tuner on the LAN has to reach it — loopback
is the default, so a TV cannot see the server until you say so. `ffmpeg`/`ffprobe` must be on `PATH`:
`GET /api/status` names every binary it could not find, and the Diagnostics tab in Setup shows the same
list.
