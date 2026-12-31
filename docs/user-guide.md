# Videodyne user guide

Videodyne turns a personal media library into a fake live-TV service on your own
network. This guide is for a human who wants to install it, tune it, and keep it
running. It is written for one repository,
https://github.com/seven-lynx/Videodyne, and every claim traces to a source
line or a command run in that checkout (see the proof appendix at the end).

## Table of contents

1. [What this tool is](#1-what-this-tool-is)
2. [Install and requirements](#2-install-and-requirements)
3. [Quick start](#3-quick-start)
4. [Concepts and data model](#4-concepts-and-data-model)
5. [Command reference](#5-command-reference)
6. [Configuration and environment](#6-configuration-and-environment)
7. [Input and output formats](#7-input-and-output-formats)
8. [Typical workflows and recipes](#8-typical-workflows-and-recipes)
9. [Errors and troubleshooting](#9-errors-and-troubleshooting)
10. [Limits, guarantees and caveats](#10-limits-guarantees-and-caveats)
11. [For skill authors](#11-for-skill-authors)
12. [Proof appendix](#12-proof-appendix)

---

## 1. What this tool is

Videodyne is a self-hosted server that scans your media folders (or a
Jellyfin, Emby, Plex, or Navidrome server), infers TV channels from studio and
genre tags, and broadcasts them on a real 14-hour schedule with a guide grid,
ad breaks, local voice-overs, and a native Android TV app.

- **The problem it solves.** You want the "tune in to whatever is on right now"
  TV experience from media you already own, on your own network, instead of
  scrolling a folder list. Source: package.json:1-6 ("Self-hosted EPG /
  fake-live-TV for your own media library") and README.md "What is it?".
- **Who it is for.** People who self-host media and want scheduled, channel-like
  playback without hand-curating a schedule.
- **What it is not.** There is no hand-built channel or schedule editor. The
  README "Status" section says: "Hand-built schedules / drag-and-drop channel
  editor - By design for now: channels are inferred." Videodyne does not
  re-encode your files on disk and never modifies source media; media is mounted
  read-only (README.md FAQ).
- **License.** MIT (LICENSE:1-4, "MIT License, Copyright (c) 2026 WB2024, (c)
  2026 seven-lynx"). Bundled binaries (ffmpeg, yt-dlp, Piper) are separate
  projects with their own licenses (README.md "License").
- **Repository.** https://github.com/seven-lynx/Videodyne. It is a fork of
  WB2024/WBTV (README.md "This fork", NOTICE).
- **Current version.** There is no single unambiguous version string. package.json
  declares "version": "0.9.3", which is the upstream server version this fork
  starts from; the fork publishes its own desktop-v* release line (CHANGELOG.md
  header). In this checkout, `git describe --tags --always` reports
  `desktop-v0.5.0-50-gde12c25` (50 commits after the desktop-v0.5.0 tag), last
  commit `de12c25` dated 2026-12-21 15:29:44 -0500, and `git tag --list` shows
  both `desktop-v0.6.3-rc1` and upstream `v0.9.3`. Cite the desktop-v* tag for
  the fork and 0.9.3 only as the upstream base. See the proof appendix.

## 2. Install and requirements

**Runtime prerequisites.**

- Node.js >= 22.13 (package.json:15-17, "engines": {"node": ">=22.13"}). CI and
  the container use Node 24. Measured in this checkout: node v24.24.0, npm 12.0.2.
- ffmpeg and ffprobe on PATH (DEVELOPMENT.md:1). Without ffmpeg nothing plays,
  including the test card (ENVIRONMENT.md "Optional binaries").
- No build step. src/ and public/ are served as written (DEVELOPMENT.md:1).

**Install and run (from source).**

```bash
npm ci        # install dependencies (fastify, fast-xml-parser, hls.js only)
npm start     # == node src/server.js
```

**Packaged alternatives** (README.md "Quick start"): a Windows installer
`Videodyne-Desktop-<version>-win-setup.exe` (per-user) or `-win-portable.exe`;
Linux `.AppImage`, `.deb`, or `.rpm`; Raspberry Pi arm64 `.deb` packages; and a
container image `wb20244/wbtv:latest` (docker-compose.yml:4) or `docker run`.

**Check the install works.** First `node --version` (must be >= 22.13). Then,
once the server is up, `curl -s localhost:8420/healthz` and expect `{"ok":true}`
(OPERATIONS.md "the headless server package"; Dockerfile:49). The health
endpoint is shallow and always open, even when auth is on (OPERATIONS.md:1).
Note the port: the headless package and docker-compose expose 8420, while a bare
`npm start` listens on PORT, which defaults to 8080 (config.js:123). No server
was started during this research run, so `{"ok":true}` is documented, not
measured here.

## 3. Quick start

The smallest end-to-end path, from README.md and DEVELOPMENT.md:

```bash
npm ci
# Linux / macOS
PORT=8420 VIDEODYNE_HOST=0.0.0.0 VIDEODYNE_CONFIG=~/.videodyne VIDEODYNE_TMP=/tmp/videodyne \
  VIDEODYNE_BROWSE_ROOTS=/srv/media npm start
# Windows PowerShell
$env:PORT=8420; $env:VIDEODYNE_HOST='0.0.0.0'; $env:VIDEODYNE_BROWSE_ROOTS='D:\media'; npm start
```

Then open `http://<your-server>:8420`, click Setup, add a Libraries entry, wait
about a minute for the first scan, and pick a channel (README.md "First run").
The three path variables (VIDEODYNE_CONFIG, VIDEODYNE_TMP, VIDEODYNE_BROWSE_ROOTS)
must be set outside a container because their defaults are container paths
(DEVELOPMENT.md:1).

A quick-start command actually run in this checkout, with its real output:

```
<repository>> node tools/mvtool.mjs
usage:
  node tools/mvtool.mjs audit <folder> [--db /config/videodyne.db] [--csv report.csv]   (read-only)
  node tools/mvtool.mjs fix <folder> --db /config/videodyne.db [--apply]            (dry run unless --apply)
  node tools/mvtool.mjs undo <undo.json>
exit=1
```

mvtool prints its usage and exits 1 when given no command (tools/mvtool.mjs
usage()). This is the only command run against the checkout, along with --help
and --version probes.

## 4. Concepts and data model

Terms, one line each (docs/GLOSSARY.md; the file that decides each):

- **library** - a scan root: a folder, an IPTV playlist, or one media-server
  view; 13 types (server.js:218, scanner.js:179-188).
- **item** - one playable file; kind in episode, movie, track, musicvideo, clip,
  talk (db.js:35-45).
- **show** - a series as its tvshow.nfo describes it (db.js:29-34).
- **channel** - a station (tv, movie, music, radio, clips, live, talk), inferred
  never hand-made (channels.js:inferChannels).
- **program** - one guide entry with a start, an end, and an item
  (db.js:113-116).
- **block** - one playable piece inside a program (db.js:120-126).
- **segment** - a 4-second HLS file ffmpeg writes (broadcaster.js:30,
  SEG_SECONDS = 4).
- **run** - one ffmpeg process, one block; output named r<n>_<seg>.ts
  (broadcaster.js).
- **promo** - the "coming up next" voice announcement (promo.js, tts.js).
- **horizon** - how far ahead the schedule exists = 14 hours (scheduler.js:17).
- **dayparting** - leaning the schedule to the hour by genre and age rating
  (daypart.js).
- **tuner** - the server pretending to be an HDHomeRun for Plex/Jellyfin/Emby
  (iptvout.js).

**Where state lives on disk.**

- **Authored** (source of truth): src/ (Node server), public/ (vanilla-JS web
  UI), android/, desktop/, roku/, tools/, docs/.
- **Derived at runtime**, in VIDEODYNE_CONFIG (default /config, or
  %APPDATA%\Videodyne on Windows; config.js:48): one SQLite file videodyne.db
  (WAL, foreign_keys=ON), plus covers/, ads/, logos/, voices/, tts/
  (OPERATIONS.md "Backup and restore"). Live HLS segments live in VIDEODYNE_TMP
  and are wiped at boot (server.js:905, ENVIRONMENT.md).
- **Database**: 19 tables, each owned by one module; settings are one row per
  key; times are Unix seconds (UTC); JSON lives in TEXT columns
  (DATA-MODEL.md:1-2).
- **Reset/clean**: delete the config directory (or `apt purge videodyne-server`),
  then restart; SCHEMA + migrate() rebuild or upgrade on open (OPERATIONS.md:4-5).
  Tools like mvtool open the database read-only (tools/mvtool.mjs, DatabaseSync
  readOnly:true).

Data flow at a glance:

```mermaid
flowchart LR
    A[Media folders or Jellyfin/Emby/Plex/Navidrome] --> B[Scan]
    B --> C[(videodyne.db)]
    C --> D[Scheduler 14 h plan]
    D --> E[Broadcaster ffmpeg 4 s segments]
    E --> F[/live/:id/index.m3u8]
    F --> G[Player or Plex/Jellyfin/Emby via HDHomeRun]
```

## 5. Command reference

The server has one entry point and no subcommands: `npm start` =
`node src/server.js` (package.json:8). It is configured entirely by environment
variables (section 6) and the HTTP API. There are no CLI flags on the server
itself. So the "verbs" are the HTTP API plus the CLI tools.

### 5.1 HTTP API

The server's verbs are HTTP routes (docs/API.md; registered in src/server.js and
per-domain modules). Grouped by job:

- **Auth and access**: GET /api/auth/status, POST /api/auth/login {password},
  POST /api/auth/logout, POST /api/auth/password {password}, DELETE /api/auth,
  GET/POST /api/auth/key, GET /api/devices, PATCH/DELETE /api/devices/:id.
- **Pairing**: POST /api/pair/start, GET /api/pair/status, DELETE /api/pair,
  POST /api/pair {pin, name?}.
- **Guide and channels**: GET /api/channels (?all=1), PATCH /api/channels/:id,
  POST /api/channels/rebuild, GET /api/epg?from=&to=,
  GET /api/channels/:id/now, GET/POST/DELETE /api/channels/:id/track,
  GET /api/items/:id, GET /api/art/:id, GET /api/ondemand,
  GET /api/ondemand/rows, POST /api/ondemand/progress.
- **Watching**: GET /live/:id/index.m3u8?v=, GET /auto/v<n>, GET /live/:id/:seg,
  GET /vod/:id/file, GET /vod/:id/verdict, GET /vod/:id/stream?pos=,
  GET/POST /api/channels/:id/airing and /skip.
- **Libraries, scan, live**: GET/POST/PATCH/DELETE /api/libraries, GET /api/scan
  and POST /api/scan, GET /api/browse, GET /api/libraries/:id/units,
  GET /api/live/presets|summary|places, POST /api/live/recheck,
  POST /api/live/preview, POST /api/live/antenna,
  POST /api/channels/custom/live, GET/POST/DELETE /api/sources,
  POST /api/sources/discover.
- **Channel management**: GET/PUT/DELETE /api/channels/:id/logo,
  GET /api/channels/logos, POST /api/channels/logos/cancel,
  DELETE /api/channels/:id and /api/channels, POST /api/channels/:id/logo-url,
  GET /api/channels/:id/sources, POST /api/channels/custom,
  PATCH /api/channels/:id/sources.
- **Settings, ads, promo**: GET/PUT /api/settings, GET /api/status, GET /api/hw,
  GET/POST /api/ads, DELETE /api/ads/:id, POST /api/ads/:id/gain,
  GET /api/ad-actions, GET/POST/DELETE /api/adpacks, GET /api/promo/status,
  GET /api/promo/sample, POST /api/promo/voices/:id/install,
  GET /api/tools, POST /api/tools/:id/install.
- **Network**: GET /api/network, POST /api/network/lookup.
- **Tuner / IPTV output**: /iptv/playlist.m3u, /iptv/epg.xml, /discover.json,
  /lineup.json, /lineup_status.json, /device.xml, /lineup.xml.

**Auth model.** Auth is off by default. When on, everything except /healthz and
/api/auth/* needs a session cookie (videodyne_session) or an access key
(Authorization: Bearer, x-videodyne-key, or ?key=) (docs/API.md
"Authentication").

**Exit codes are HTTP**: 401 login required, 403 paired-device refusal, 404
missing, 409 conflict, 429 + Retry-After past ten attempts/minute, 501 no pinned
build, 503 vod cap.

**stdout vs stderr.** The server logs to stdout/stderr; Fastify logs at level
warn (server.js:57); module prefixes are [chN], [scan], [libraries], [plan]
(OPERATIONS.md "Logs").

### 5.2 tools/mvtool.mjs (music-video housekeeping)

| Verb | Positional | Flags | Behavior |
|---|---|---|---|
| audit | <folder> | --db <db>, --csv <file>, --json <file> | read-only report; writes nothing except --csv |
| fix | <folder> | --db <db>, --apply | dry run unless --apply; --apply renames/moves, writes NFO, parks duplicates in .duplicates |
| undo | <undo.json> | none | replays the undo log fix --apply wrote |

Exit codes: usage() calls process.exit(1) when there is no command or no folder.
audit/fix/undo print JSON (audit/undo) or a summary (fix) to stdout and exit 0
on success. Dry-run is the default for fix: it prints "(dry run: nothing was
changed. Add --apply to do it.)". Undo restores from
<folder>/.mvtool/<date>/undo.json (tools/README.md).

### 5.3 tools/mvdl.py (standalone music-video downloader)

| Verb | Args | Flags | Notes |
|---|---|---|---|
| setup | - | - | saves Navidrome login + folder to ~/.mvdl.json |
| artists | [filter] | - | Navidrome artists + video counts |
| list | <artist> | - | MusicBrainz videos, have/MISSING |
| get | [artist] | -n, --all-artists, --limit N (default 50) | -n dry run; needs artist or --all-artists |
| top | [count=20] | -n, --limit N, --lists DIR | top artists by song count |
| batch | <path> | --artist, -n | download links in a list file or folder |
| url | <url> | --artist, --title, --force | one video; --force skips checks |

Requires Python 3.9+ (help text; measured here Python 3.14.5), yt-dlp and
ffmpeg. No other packages. No command given prints help and returns 0. `get`
without an artist and without --all-artists calls argparse p.error() and exits 2.

### 5.4 tools/jfplan.mjs (Jellyfin mirror plan, read-only)

```
JF_KEY=<key> node tools/jfplan.mjs --jf <url> --wbtv <url> --map /JfPrefix=/WbtvPrefix
```

--wbtv defaults to http://localhost:8420. Missing JF_KEY, or a --map that is not
exactly two parts, prints usage to stderr and calls process.exit(1). Prints a
JSON plan to stdout from the `plan` object it builds and changes nothing.


### 5.5 tools/starter.mjs and tools/music.mjs (catalog checkers)

- starter.mjs validates starter catalog rows against archive.org. Flags: --live
  (ask each live pack whether it is still airing), --pack <name>, --limit N,
  --audio, --pd-mark (tools/starter.mjs:10, :9, :24, :170). It sets process.exitCode
  (0 or 1) and never calls process.exit (`discover`, tools/starter.mjs:170).
- music.mjs reads each offered music channel with yt-dlp and prints OK/SHORT/DEAD
  with minutes; YTDLP_PATH picks the binary (TOOLS.md). `exitCode` 1 on bad rows
  (tools/music.mjs:60, :73).

## 6. Configuration and environment

Deploy-time settings are environment variables, read once at start-up
(`readConfig`, `src/config.js:116`). There are twenty-three names (docs/ENVIRONMENT.md).
Defaults from config.js:

| Variable | Default | What it does |
|---|---|---|
| PORT | 8080 | the only listening port (config.js:123) |
| VIDEODYNE_HOST | 127.0.0.1 | bind address; 0.0.0.0 = LAN (config.js:127) |
| VIDEODYNE_CONFIG | /config (Win: %APPDATA%\Videodyne) | db, covers, ads, logos, voices, tts (config.js:48) |
| VIDEODYNE_TMP | /tmp/videodyne | live HLS segments; wiped at boot |
| VIDEODYNE_BROWSE_ROOTS | /mnt,/media,~/Videos | folder-browser roots, comma-separated |
| VIDEODYNE_WIDTH / HEIGHT | 1280 / 720 | encode size; HEIGHT seeds streamHeight (fitted to 480/576/720/1080) |
| VIDEODYNE_CRF / PRESET | 23 / veryfast | x264 quality / preset |
| FFMPEG_PATH / FFPROBE_PATH | ffmpeg / ffprobe | binaries |
| YTDLP_PATH | yt-dlp | ad + music-video + youtube downloads |
| PIPER_BIN / PIPER_VOICES | /opt/piper/piper, /opt/piper/voices | speech engine + voices |
| VIDEODYNE_FONT | DejaVuSans-Bold (Win: arialbd.ttf) | captions/bug font |
| VIDEODYNE_SCAN_CONCURRENCY | 24 | files probed at once |
| VIDEODYNE_TLS_CERT/KEY/PORT | unset / unset / 8443 | optional second HTTPS listener |
| VIDEODYNE_ECHO_URL | https://api.ipify.org | public-address echo for Setup > Access |
| VIDEODYNE_DDNS_HOST/TOKEN | unset | DuckDNS name + token |
| VIDEODYNE_DEBUG | off | log every tune-in timing |
| VIDEODYNE_HWACCEL | unset | overrides hwEncoder (auto/none/vaapi/nvenc/qsv/amf) |
| VIDEODYNE_VAAPI_DEVICE | /dev/dri/renderD128 | VAAPI render node |
| TZ | (process) | timezone; guide/dayparting use local time |

**Config file.** The server reads no config file itself; .env.example is a
template. Use `node --env-file=.env src/server.js` or `env_file: [.env]` under
compose (.env.example header). .env is gitignored.

**Precedence.** Every VIDEODYNE_* name is also read under its pre-rename WBTV_*
spelling; the new name wins when both are set (ENVIRONMENT.md).

**Project vs machine scope.** Env vars are process scope. The container bakes
defaults in Dockerfile:40-45 (PORT=8080, HOST=0.0.0.0, CONFIG=/config,
TMP=/tmp/videodyne, BROWSE_ROOTS=/mnt,/media,/data). Runtime UI toggles live in
the settings table (35 keys), not env vars (docs/SETTINGS.md).

## 7. Input and output formats

**Inputs.**

- Media files (.mp4, .mkv, .avi, and others) with optional Kodi/Jellyfin/Sonarr/
  Radarr-style .nfo sidecars (studio, genre, plot, cast, rating); .lrc/.srt/.txt
  lyrics beside a track (README.md "Lyrics").
- Target music-video layout: <Music Videos>/<Artist>/<Artist> - <Title>.mp4 with
  <Artist> - <Title>.nfo and -poster.jpg (tools/README.md).
- IPTV: .m3u/.m3u8 playlist, a single stream URL, or a YouTube live/channel URL.
- Media-server sources: Jellyfin/Emby (url + token + userId), Plex (token),
  Navidrome (username + password) (docs/API.md "Libraries").

**Outputs** (docs/API.md; all JSON unless noted):

- Guide: GET /api/epg -> {now, from, to, programmes: {channelId: [...]}}. The field name is <!-- rw5-allow: programmes is the GET /api/epg wire key, kept by PLAN LANG D3/D4 -->
  the wire key the server has always returned; clients read it, so a rename is an API change,
  not a spelling fix, and this one keeps its name.
- Status: GET /api/status -> {version, uptimeSeconds, memoryMB, load, cpus,
  streamHeight, encoder, host, port, node, font, binaries, sqlite, dbPath,
  drawtext, scanning, speechQueue, broadcasters[], buffer, vod}.
- Tuner: /iptv/playlist.m3u (M3U), /iptv/epg.xml (XMLTV, 1 h history + 14 h
  horizon), /discover.json + /device.xml + /lineup.json (HDHomeRun emulation).
- Streaming: HLS at /live/:id/index.m3u8 (4 s segments), MPEG-TS at /auto/v<n>.

**Database schema.** One SQLite file, 19 tables (DATA-MODEL.md:2). For example,
items rows carry title, year, season, episode, runtime, probed, studios/genres
(JSON), poster, mtime.

## 8. Typical workflows and recipes

- **First use.** Run the server (section 3), open Setup, add Libraries, wait for
  the first scan, tune a channel (README.md "First run").
- **Daily loop.** Open the guide, surf channels, or switch to On Demand (poster
  Home screen with resume). Optional: add ad packs, enable announcements, and
  pair the Android TV app with Setup > Access > Pair a device (8-character PIN,
  5-minute expiry).
- **Connect a player.** Add an HDHomeRun tuner at http://<server>:8420 to
  Plex/Jellyfin/Emby, or point TiviMate/VLC/Kodi at /iptv/playlist.m3u
  (README.md "Use Videodyne in Plex...").
- **Switch the sound or the subtitles while watching (web).** With a channel on, `A` lists the audio
tracks its file carries and the row you take is heard on the next segment; on a series the language is
stored and its next episode starts on it, a film's choice lasts for that viewing, and `U` (or Undo on the
message) puts the last switch back. `V` opens this player's subtitles as a list - Off first, then each track the file carries, the one in force
marked - and a row taken switches the picture; a channel that carries no subtitle rendition says
so, and `C` is the server's own subtitle mode, from the next program.
- **Tidy music videos.** mvtool audit -> fix --apply -> undo (tools/README.md).
- **Recovery.** Copy videodyne.db with its -wal/-shm files to back up; restore by
  dropping the config dir and restarting (OPERATIONS.md "Backup and restore").
- **Automation.** The container health check polls /healthz every 30 s
  (Dockerfile:49); scans re-run on a schedule; the Pi headless package runs as a
  systemd unit (sudo systemctl edit/status videodyne-server).

## 9. Errors and troubleshooting

Common failures -> cause -> fix (README.md "Troubleshooting", OPERATIONS.md):

- **Empty guide** -> no library added or nothing probed -> add a library, wait
  for the scan; confirm the folder is under VIDEODYNE_BROWSE_ROOTS.
- **Channels slow to start** -> CPU-bound live encode -> lower stream size
  (576p/480p), use hardware encoding, read /api/status.
- **A channel 404s on a segment** -> the last viewer left and the encoder stopped
  -> check broadcasters[] in /api/status.
- **Bars and tone (slate)** -> nothing playable for that block -> check /api/epg.
- **Announcements silent** -> no Piper/voice, or a voice the engine cannot load
  -> GET /api/promo/status; install from Setup > Presentation.
- **A live/YouTube channel shows dead** -> stream health check or yt-dlp
  resolution failed -> confirm the source plays and the container can reach the
  internet.
- **"cannot listen on <host>:<port>"** -> another process holds the port -> read
  port/dbPath from /api/status of the process that IS answering.
- **Wrong times** -> TZ not set -> set TZ on the container.

**Where the evidence lives.** /api/status (live state), /api/scan (scan counters
plus the failed list), [chN]/[scan]/[plan] log lines on stdout/stderr,
server.log in the desktop profile, and `docker logs videodyne` (OPERATIONS.md
"Logs"; README FAQ). VIDEODYNE_DEBUG=1 logs every tune-in with a timing
breakdown.

## 10. Limits, guarantees and caveats

- **Deterministic vs side effects.** Reads (guide, epg, ondemand) are read-only.
  A scan and a schedule plan mutate the SQLite DB. Every watched channel is
  encoded live (ffmpeg x264); all viewers of a channel share one encode, and the
  encode stops about 50 s after the last viewer leaves (README.md "Performance").
- **Side effects on media: none.** Media is mounted read-only; Videodyne never
  writes to it (README FAQ; docker-compose.yml "read-only").
- **Known limits.** Roughly one CPU core per channel watched at 720p (1080p
  about 1.7x); bitmap subtitles (PGS/DVD) not supported; arm64 Pi packages are
  built by CI but not yet run on real hardware; hardware encoding is new and
  self-test-only so far (README "Status"). A VIDEODYNE_CONFIG on a UNC share is
  refused at boot because SQLite over SMB corrupts (ENVIRONMENT.md "traps").
- **Uninstall/cleanup.** `apt remove videodyne-server` keeps
  /var/lib/videodyne; `apt purge` deletes it (OPERATIONS.md "headless server
  package"). The desktop uninstaller removes resources\bin (ENVIRONMENT.md
  "Optional binaries").
- **Offline behavior.** Announcements are generated locally with Piper and never
  leave the network (README FAQ). Ad/media downloads (yt-dlp) need network, and
  failures degrade only that feature.
- **Version caveat.** package.json still reads 0.9.3 (upstream); the fork's own
  line is desktop-v*. Do not cite a single "current version" without naming this
  split (CHANGELOG.md header).

## 11. For skill authors

- **Verbs an agent calls**: `npm ci`, `npm start`, `npm test` (=
  `node --test "test/**/*.test.js"`), `node src/server.js` with env vars, and
  the tools: `node tools/mvtool.mjs audit|fix|undo`, `python tools/mvdl.py ...`,
  `node tools/jfplan.mjs`, `node tools/starter.mjs`, `node tools/music.mjs`.
- **Never do** (DEVELOPMENT.md "Style", "Before you commit"): there is no build
  step; never reformat a file you did not otherwise change; public/ stays
  dependency-free vanilla JS (no framework or bundler); do not run the doc
  contract tests without updating docs/API.md, docs/SETTINGS.md, and
  docs/ENVIRONMENT.md in the same commit. A wire format is frozen
  (x-videodyne-key, videodyne_session, tvg-id="videodyne.", WBTV_*).
- **Gates**: `npm test` green before commit; docs/API.md vs registered routes are
  enforced both ways by test/api-docs.test.js; add-a-setting requires DEFAULTS
  in src/db.js plus docs/SETTINGS.md; CHANGELOG.md gains a line for every
  behavior change.
- **Source of truth**: src/ (server logic), docs/ (API.md, ENVIRONMENT.md,
  SETTINGS.md, FEATURES.md, GLOSSARY.md, DATA-MODEL.md, OPERATIONS.md),
  package.json (scripts/version). docs/UPSTREAM.md and CHANGELOG.md record what
  diverged from upstream.

## 12. Proof appendix

| Assertion | Evidence |
|---|---|
| Purpose: "Self-hosted EPG / fake-live-TV" | package.json:4 description |
| Node >= 22.13 | package.json:15-17 "engines" |
| start = node src/server.js; test = node --test | package.json:8-9 scripts |
| version 0.9.3 (upstream base) | package.json:3 |
| MIT license, (c) WB2024 + seven-lynx | LICENSE:1-4 |
| PORT default 8080 | src/config.js:123 "Number(env.PORT \|\| 8080)" |
| host default 127.0.0.1 | src/config.js:127 "env.VIDEODYNE_HOST \|\| '127.0.0.1'" |
| horizon = 14 hours | src/scheduler.js:17 "HORIZON_HOURS = 14" |
| HLS segment = 4 s | src/broadcaster.js:30 "SEG_SECONDS = 4" |
| ident = 5 s | src/scheduler.js:289 "IDENT_SECONDS = 5" |
| Fastify logs at warn | src/server.js:57 logger level warn |
| container base node:24-trixie-slim | Dockerfile:1 |
| container env HOST=0.0.0.0, CONFIG=/config, PORT=8080 | Dockerfile:40-45 |
| healthcheck /healthz every 30 s, 5 retries | Dockerfile:49 |
| compose maps 8420:8080, image wb20244/wbtv:latest | docker-compose.yml:4-8 |
| mvtool verbs audit/fix/undo; fix dry-run default | tools/mvtool.mjs usage(); run output quoted |
| mvtool no-args exit code 1 | run: node tools/mvtool.mjs; exit=1 |
| mvdl.py verbs + flags | tools/mvdl.py:342-353; run: python tools/mvdl.py --help |
| mvdl.py needs Python 3.9+ | mvdl.py --help text; measured Python 3.14.5 |
| jfplan flags --jf/--wbtv/--map, JF_KEY env, exit 1 on bad args | tools/jfplan.mjs:6-9 |
| starter sets exitCode not exit | tools/starter.mjs:168 |
| git describe / last commit | run: git describe --tags --always -> desktop-v0.5.0-50-gde12c25; git log -> de12c25 2026-12-21 15:29:44 -0500 |
| latest tags desktop-v0.6.3-rc1 and v0.9.3 | run: git tag --list |
| node/npm on this machine | run: node --version v24.24.0; npm --version 12.0.2 |
| no build step; served as written | DEVELOPMENT.md:1 |

**Unverified or ambiguous items, marked for re-check:**

- **Current version** (section 1): ambiguous. package.json says 0.9.3 (upstream
  base); the fork publishes desktop-v* tags. No single version string covers
  both. Re-check with `git describe --tags --always` and `git tag --list` in the
  checkout.
- **Health response** (section 2): `{"ok":true}` from /healthz is documented in
  OPERATIONS.md and Dockerfile:49, not measured here (no server was started in
  this run). Re-prove by starting the server and running
  `curl -s localhost:8420/healthz`.
- **HTTP status codes and API behaviors** (section 5.1): taken from docs/API.md
  and source, not exercised by a live request here. Re-prove each against a
  running server.

---

## Sources

- README.md, package.json, CHANGELOG.md, LICENSE, Dockerfile, docker-compose.yml,
  .env.example, NOTICE (repo root).
- docs/: ENVIRONMENT.md, API.md, OPERATIONS.md, DEVELOPMENT.md, DATA-MODEL.md,
  SETTINGS.md, GLOSSARY.md, TOOLS.md.
- src/config.js, src/server.js, src/scheduler.js, src/broadcaster.js.
- tools/: mvtool.mjs, mvdl.py, jfplan.mjs, starter.mjs, music.mjs, README.md.
