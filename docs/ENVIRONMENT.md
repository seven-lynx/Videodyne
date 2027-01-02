# Environment

Deploy-time facts, read once at start-up (`src/config.js:116-157`) or in the one place that needs them
(`hw.js`, `broadcaster.js`). A change here needs a restart; everything a user toggles is in
[SETTINGS.md](SETTINGS.md). `.env.example` at the root is the copy-paste template: every name below
with the default it falls back to, and no value.

## The variables

Twenty-three names are read by the server. `Where` is the line that reads it — the three outside
`config.js` are deliberate exceptions, and a fourth read anywhere else is a defect.

| Variable | Default | Where | What it does |
|---|---|---|---|
| `PORT` | `8080` | `config.js:123` | the only listening port |
| `VIDEODYNE_HOST` | `127.0.0.1` | `config.js:127` | the address to bind; `0.0.0.0` puts it on the LAN (see *Exposure*) |
| `VIDEODYNE_CONFIG` | `/config`, or `%APPDATA%\Videodyne` on Windows | `config.js:121` | database, covers, downloaded ads, logos, TTS cache, installed voices |
| `VIDEODYNE_TMP` | `/tmp/videodyne`, or `%LOCALAPPDATA%\Videodyne\tmp` | `config.js:133` | live HLS segments; wiped at boot (`server.js:909`) |
| `VIDEODYNE_BROWSE_ROOTS` | `/mnt,/media,~/Videos`, or `%USERPROFILE%\Videos` plus every drive root | `config.js:134` | comma-separated roots the folder browser and library paths are confined to |
| `VIDEODYNE_WIDTH` | `1280` | `config.js:135` | encoded width |
| `VIDEODYNE_HEIGHT` | `720` | `config.js:136` | encoded height, and the default for the `streamHeight` setting (`db.js:316`) |
| `VIDEODYNE_CRF` | `23` | `config.js:137` | x264 quality; lower is better and bigger |
| `VIDEODYNE_PRESET` | `veryfast` | `config.js:138` | x264 preset |
| `FFMPEG_PATH` | `ffmpeg` | `config.js:139` | the encoder binary; the desktop app exports the pair it resolved (what you exported, else its downloaded copy, else `PATH`) |
| `FFPROBE_PATH` | `ffprobe` | `config.js:140` | the probe binary, resolved the same way beside the encoder |
| `YTDLP_PATH` | `yt-dlp` | `config.js:141` | downloads for ads and music videos, the `youtube` / `youtube_games` libraries, and a Twitch live source |
| `PIPER_BIN` | `/opt/piper/piper` where the image has it, else `<config>/piper/piper`; `<config>\piper\piper.exe` on Windows | `config.js:142` | the speech engine, and where an install from Setup > Diagnostics lands; `adopt()` re-points this at whichever copy resolves |
| `PIPER_VOICES` | `/opt/piper/voices`, or `<config>\voices` | `config.js:143` | the built-in voices; extra ones install to `<config>/voices` |
| `VIDEODYNE_FONT` | DejaVuSans-Bold (Linux), `arialbd.ttf` (Windows) | `config.js:144` | the font `drawtext` and the subtitles use |
| `VIDEODYNE_SCAN_CONCURRENCY` | `24` | `config.js:145` | how many files are stat-ed/probed at once during a scan |
| `VIDEODYNE_ENCODER_PRIORITY` | `1` | `config.js:149` | whether every encoder child and the server are raised to above-normal priority - a live encoder reads its source at real time, so a busy machine makes it fall behind for good and the channel stops moving; `0` leaves both at the priority they inherited (`priority.js`) |
| `VIDEODYNE_TLS_CERT` | unset | `config.js:149` | the certificate the HTTPS listener serves, as a path; set it with the key or not at all |
| `VIDEODYNE_TLS_KEY` | unset | `config.js:150` | the private key for that certificate; a pair that does not match stops the boot with both paths |
| `VIDEODYNE_TLS_PORT` | `8443` | `config.js:151` | the HTTPS listener's port; `PORT` keeps answering plain http beside it (see *Exposure*) |
| `VIDEODYNE_ECHO_URL` | `https://api.ipify.org` | `config.js:155` | the one URL Setup > Access may ask what public address the internet sees, and only when the button is pressed; empty disables the call, and the panel then reports the LAN addresses alone. The default reports a v4 address only, and `https://api64.ipify.org` reports whichever family the call reaches it on - which is the one a server answering on v6 needs, since an address with a colon is written as the name's `AAAA` record |
| `VIDEODYNE_DDNS_HOST` | unset | `config.js:159` | the DuckDNS name that follows the address - the hostname alone, without `.duckdns.org`; empty leaves the update off |
| `VIDEODYNE_DDNS_TOKEN` | unset | `config.js:160` | that name's update token, a secret: never logged, and empty leaves the update off the way an empty echo URL does |
| `VIDEODYNE_DEBUG` | off | `broadcaster.js:329,354` | logs every tune-in with its timing breakdown |
| `VIDEODYNE_HWACCEL` | unset | `hw.js:132` | **overrides** the `hwEncoder` setting for the process |
| `VIDEODYNE_VAAPI_DEVICE` | `/dev/dri/renderD128` | `hw.js:9` | the render node VAAPI uses |

Every `VIDEODYNE_*` name is also read under its pre-rename spelling — `WBTV_CONFIG`, `WBTV_TMP`,
`WBTV_BROWSE_ROOTS`, `WBTV_WIDTH`, `WBTV_HEIGHT`, `WBTV_CRF`, `WBTV_PRESET`, `WBTV_FONT`,
`WBTV_SCAN_CONCURRENCY`, `WBTV_ENCODER_PRIORITY`, `WBTV_DEBUG`, `WBTV_HWACCEL`, `WBTV_VAAPI_DEVICE` - behind the new one, so a
compose file or a script that still carries the old name behaves identically. The new name wins when
both are set. `PORT` and the three binaries never had the prefix and are unchanged.

`TZ` is not read by the code — it is the process timezone, and the guide, dayparting and closedown all
use local time. `NODE_ENV=production` is set in the image and changes nothing in `src/`.

Two of these are traps worth knowing:

- **`VIDEODYNE_HEIGHT` (`config.js:136`) is not a live knob.** It seeds `streamHeight` (`db.js:316`), which is then fitted to
  `480 | 576 | 720 | 1080`. A value off that ladder (say `VIDEODYNE_HEIGHT=900`) silently becomes 720.
  1080p costs about twice the CPU of 720p, so it is a deliberate choice rather than a default.
- **`VIDEODYNE_HWACCEL` beats the setting.** `hw.js:132` reads it over the value `server.js:989` passes, so a
  container left with `VIDEODYNE_HWACCEL=none` will ignore a user who selects VAAPI in the UI.

Two facts about the defaults themselves:

- **They are per platform.** `platformDefaults` (`config.js:40-76`) answers Windows with its own profile
  and Linux with the container's paths, because a Windows box has no `/config` to write to and no DejaVu
  font to draw with. Setting the knob still wins on either platform.
- **The config dir must be local disk.** A `VIDEODYNE_CONFIG` on a UNC share (`\\NAS\media`) is refused
  at boot (`db.js:190-191`): SQLite corrupts under concurrent writes over SMB. A mapped drive looks
  local and cannot be caught.

## The container

| Fact | Value | Where |
|---|---|---|
| base image | `node:24-trixie-slim` | `Dockerfile:1` |
| system packages | `ffmpeg`, `ca-certificates`, `curl`, `fonts-dejavu-core`, `mesa-va-drivers`, `vainfo` (+ Intel drivers on amd64) | `Dockerfile:11-13` |
| downloaded at build | `yt-dlp` at the tag `packaging/versions.json` names, checked against that row's `sha256` before it is installed; Piper 2023.11.14-2; two British voices (`alan`, `jenny_dioco`) | `Dockerfile:9-30` |
| shipped code | `package.json`, `package-lock.json`, `src/`, `public/`, `tools/` | `Dockerfile:34-38` |
| runtime env | `NODE_ENV=production`, `PORT`, `VIDEODYNE_HOST=0.0.0.0`, `VIDEODYNE_CONFIG=/config`, `VIDEODYNE_TMP=/tmp/videodyne`, `VIDEODYNE_BROWSE_ROOTS=/mnt,/media,/data` | `Dockerfile:40-45` |
| volume | `/config` | `Dockerfile:47` |
| health | `GET /healthz` every 30 s, 5 s timeout, 60 s grace, 5 retries | `Dockerfile:49` |
| command | `node --disable-warning=ExperimentalWarning src/server.js` | `Dockerfile:50` |

The compose file publishes **8420 → 8080**, mounts `./config` and the media read-only, and gives
`/tmp/videodyne` a 2 GB tmpfs (`docker-compose.yml:7-23`). The tmpfs size is the pause/rewind ceiling, and
the encoder's rate is what spends it: 3000 kbps at 720p is 375 kB/s, so a 10-minute rewind window costs
225 MB per watched channel, and 450 MB at 1080p where the ladder doubles the rate. 2 GB therefore holds
nine channels at 720p and four at 1080p - so `/api/status` reports the count for the height and the pause
buffer this install is actually using, and the Diagnostics tab shows it, rather than leaving it to be
estimated.

## Hardware encoding

`detectHw` proves a candidate with a real two-second test encode and falls back to x264 (`hw.js:131-146`),
and `auto` asks `encodersFor()` what the platform has (`hw.js:49-50`): NVENC, QSV then AMF on Windows,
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
| `yt-dlp` | non-archive ad downloads fail with a message in `ads.error`; a `youtube` / `youtube_games` library's scan and playback, and a Twitch live source, need it too, and the scan says so; every other channel is unaffected. A `youtube_music` channel is nothing but resolved links, so a missing or blocked one is named twice over: the scan reports `Could not scan: <library> — <why>` on **Setup ▸ Libraries**, and **Setup ▸ Diagnostics** counts the videos that would not resolve with the reason yt-dlp gave. A build older than the one the desktop app pins is used as it is — the `--js-runtimes` flag is dropped once when the binary does not know it, rather than failing every video over an argument. A channel page is asked for its **Videos** tab (`scanUrl`, `src/youtube.js`), because YouTube answers a bare `@handle` with three entries naming the page's own tabs, none of which is a playable video. A missing binary is installed from **Setup ▸ Diagnostics** first, or named with `YTDLP_PATH` |
| Piper, a voice, or a voice this engine cannot load | announcements are skipped and the program plays. **Setup ▸ Presentation** names a voice that cannot be used and leaves it out of the picker rather than installing it and saying nothing: the pinned Piper refuses a model whose `phoneme_id_map` names a phoneme with more than one codepoint, which is what the voice library's 2026-11-09 and 2026-12-01 retrains produced for every British voice but Cori, and what kept the announcer silent while the voice looked installed |
| `ffmpeg` | nothing plays — the test card is also produced by ffmpeg, so this is fatal in practice |
| a GPU | x264 |
| a font file | captions, the channel bug's text fallback and the ident card lose their text. The **Setup ▸ Diagnostics** Font row installs DejaVuSans-Bold into `<config>/fonts`; this is the rarest of the four, because the container ships `fonts-dejavu-core` and Windows has `arialbd` |

Four of these the server can fetch itself. **Setup ▸ Diagnostics** puts an **Install** button on a
missing `yt-dlp`, encoder, Piper or Font row, and **Setup ▸ Presentation** offers Piper beside the sentence that
says announcements are off; each button says the size before it is pressed. Every fetch is pinned to one
immutable release and the digest is checked before the archive is unpacked (`src/tools.js`), the build
lands in the config folder (`<config>/piper`, `<config>/bin`, `<config>/ffmpeg`, `<config>/fonts`), and the
server adopts it where it landed: the encoder pair and its filter list are re-probed, nothing is
restarted, a channel already on air keeps the binaries it started with, and a live stream is never
touched. The button exists for a machine the image does not cover - a host with no `ffmpeg` on `PATH`,
or a config folder that has not fetched one yet. `GET /api/tools` is the same answer as JSON and
`POST /api/tools/<id>/install` is the press, both in `docs/API.md`. A platform with no pinned build gets
no button and a sentence naming what to install instead.

The Windows desktop app installs three of these for you. Its setup offers **Full**, **Lite** or **Custom**
on the wizard's own components page, between the folder chooser and the copy (`packaging/installer.nsh`),
with a description box for each optional piece, and **Setup ▸
Diagnostics** has an Install button on whichever row is missing. Every fetch is pinned to one immutable
release and the digest is checked before the binary is unpacked or run (`desktop/deps.js`); a failed fetch is
retried and reports its reason, and nothing is placed until every piece of a component is downloaded and
verified. Full is the encoder pair, `yt-dlp`, and Piper with the `en_GB-alan-medium` voice - the same stack
the container carries. A silent install fetches nothing, and a failed download never fails the install: the server
degrades as this table says and the Diagnostics tab can finish the job. What setup fetches lives in
`resources\bin` inside the install (shared by every user of that machine, removed by the uninstaller);
what the app fetches lives in the profile, which is where `config.js:52-53,107-111` already looks.

## Exposure

The server binds `VIDEODYNE_HOST` (`config.js:127`) when it listens (`server.js:956`): `127.0.0.1` on a workstation, `0.0.0.0` in the
image (`Dockerfile:42`) so a published port still reaches it. That port is plain http, which is right for
the LAN: the TVs, the desktop window and the web UI dial it and never meet a certificate.

The desktop app's LAN answer is `::` rather than `0.0.0.0` (`desktop/embedded.js` `lanHost`): one
dual-stack socket answering both families, which is what lets the same profile serve a public IPv6
address - the only inbound door a carrier-grade NAT connection has. The app asks the stack first and keeps
`0.0.0.0` where IPv6 cannot be bound, so an IPv4-only machine is not left with a child that cannot listen.
`src/config.js:127` takes the value as given, so `VIDEODYNE_HOST=::` is all it takes by hand as well.

**A second listener is what the internet uses.** Set `VIDEODYNE_TLS_CERT` and `VIDEODYNE_TLS_KEY` and the
same server answers HTTPS on `VIDEODYNE_TLS_PORT` as well - two doors, one Fastify instance, so no route
exists on one and is missing from the other (`src/tls.js`). In the desktop window the same three are a
switch on **Setup ▸ Access**: it hands the pair to the server the app supervises and restarts it, and a
pair it cannot read leaves the switch off with the missing file named (`docs/CLIENTS.md`). It never
replaces the plain one: a certificate
covers the name or address the internet dials, and a LAN address is not that name. HTTPS sends
`Strict-Transport-Security` (`server.js:76`), so a browser that has seen this door is not talked back down
to cleartext. `GET /api/status` publishes whether TLS is on, the certificate's subject and the days it has
left, and a pair that is missing, unreadable or mismatched stops the boot with the path in the message
rather than leaving the server quietly on cleartext. The pair is also read again while the server runs: a
renewal that replaces the two files in place is served on the next connection, with no restart, and the days
left are counted from the certificate each time a screen asks for them rather than at the boot. A pair caught
half-written - which is a moment in every renewal - keeps the certificate already being served and says so
once in the log.

### Three free front doors

Nothing here is fetched or renewed - the two files are yours - so the decision left is where they come
from. All three below cost nothing, and they differ in what they expose and in what breaks:

| Door | How the name is proved | What it exposes | What it costs | What breaks |
|---|---|---|---|---|
| **A - a name, renewed over `dns-01`** | Let's Encrypt reads a `_acme-challenge` TXT record: no port 80, no inbound connection at all | a public hostname that resolves to your address, plus one forwarded port for the TLS listener | a free DDNS subdomain or a domain you already own, and a DNS API token on the machine so the client can write the record | a dynamic address needs the DDNS client running; a carrier-grade address still has no port to forward |
| **B - an IP certificate, no name at all** | Let's Encrypt connects back over `http-01` on port 80 or `tls-alpn-01` on 443 | the address itself | a **static** public address, and ports 80 or 443 open during each renewal | IP certificates are short-lived only - 160 hours, about six days, through the `shortlived` profile, and `dns-01` cannot be used for an IP - so the renewal must be scheduled, not remembered |
| **C - a tunnel** | the tunnel provider, at its own edge | a hostname at the provider, no forwarded port, and every byte through a third party | nothing to renew and no certificate of your own; the provider sees the traffic and may log it | a provider outage is your outage, and the hostname is public once anyone has it |

Door B is the one that needs nothing registered, and the one that needs the most discipline: a
certificate that lives six days means a renewal failing quietly takes the door down inside a week, which
is what `GET /api/status`'s `expiresInDays` is there to catch. Door A is the usual answer for a home
connection - one name, one renewal every 90 days (the CA's default lifetime, on its way to 45), and a
wildcard if the DNS host allows it.

**Setup > Access measures the connection, and that is what picks the door.** It reads
`GET /api/network` (`src/network.js`): every address the server answers on with its port, the public
address the internet sees - asked only when you press the button, as one configured echo URL,
`VIDEODYNE_ECHO_URL`, reports it - whether that address is carrier-grade NAT (`100.64.0.0/10`) or private,
whether it has changed since the last look, and the TLS state with its days left. A carrier-grade verdict
settles it on its own: there is no inbound port to validate over, so the door has to be one that dials
out - a tunnel, or a relay you rent in front of the certificate you already have ([REMOTE.md](REMOTE.md)
*Route E*).
[REMOTE.md](REMOTE.md) has the routes themselves, what a tunnel puts in front of the login, and the phone's
two fields.

**A free name can follow the address on its own.** Door A needs a name, and a name that stops pointing
at the house is the failure the certificate's 90 days hide until they lapse. Set `VIDEODYNE_DDNS_HOST`
and `VIDEODYNE_DDNS_TOKEN` and the server tells DuckDNS the new address once, when a look records that it
changed - not on a timer, and never for a look that found the same address. The line it logs names the
provider, the name and the outcome, and never the token or the URL that carried it. It is off until both
values are set, and an unset one is not an error. The update names the record its address belongs to - a v6
address as the name's `AAAA`, a v4 one as its `A` - so a door that answers on IPv6 alone still follows.

**What the door has to carry.** The certificate is the cheap half. One channel at 720p is up to 3000
kbit/s of upstream and 1080p doubles it (`src/hw.js:20-29`, the ladder `streamHeight` (`db.js:316`) picks from), so the
question is not whether a port can be forwarded but whether the upload holds a channel while the house
uses the internet. A 10 Mbit/s upstream carries two channels at 720p or one at 1080p; when that is not
enough, lower `streamHeight` before paying for more of it.

The one cross-origin exception is `Access-Control-Allow-Origin: *` on `GET /api/*` and `GET /live/*`
(`server.js:70`), so a page served from another origin can read the guide and the streams. It is GET-only:
nothing that changes data is opened up.

## Running it on a workstation

`npm start` is enough on Windows and Linux: `platformDefaults` puts the config dir, the tmp dir, the
browse roots and the font on the machine the server is actually running on, so the container's paths
are only a default *inside* the container. Set `VIDEODYNE_BROWSE_ROOTS` when the media lives somewhere
unusual, and `VIDEODYNE_HOST=0.0.0.0` (or `::` for one socket answering IPv4 and IPv6) when a TV, phone
or tuner on the LAN has to reach it — loopback
is the default, so a TV cannot see the server until you say so. `ffmpeg`/`ffprobe` must be on `PATH`:
`GET /api/status` names every binary it could not find, and the Diagnostics tab in Setup shows the same
list.

On a Raspberry Pi that comes from the package manager rather than from the app: the arm64 `.deb` declares
`Depends: ffmpeg`, so `apt` installs Raspberry Pi OS's own encoder and the app never downloads one.
`desktop/ffmpeg.js` prefers a `PATH` hit to its pinned pair in the first place, and there is no arm64
encoder pin to fall back to — which is the intended shape, not a gap. The pinned **yt-dlp**, **Piper** and
font builds do carry a `linux-arm64` row, so Diagnostics on a Pi installs the same ones a PC does.

The headless `videodyne-server` package puts the server itself in `/usr/lib/videodyne` — its own Node
included, since the account and the unit are the only things it needs from the system — and keeps the
database, the covers and the settings in `/var/lib/videodyne`. Both paths are the package's; the app's arm64
`.deb` uses the user's own data directory instead, which is why the two can sit on one machine without
sharing a database.
