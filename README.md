<p align="center">
  <img src="Images/Assets/1.png" alt="Videodyne - Always something on." width="640">
</p>

<h3 align="center">Your own media, broadcast as real live TV.<br>No setup, no schedules to build. Point it at your library and press play.</h3>

<p align="center">
  <a href="https://github.com/seven-lynx/Videodyne/releases"><img src="https://img.shields.io/github/v/release/seven-lynx/Videodyne?include_prereleases&style=flat-square&color=0a84ff&label=desktop" alt="Desktop release"></a>
  <a href="https://github.com/seven-lynx/Videodyne/actions/workflows/docker.yml"><img src="https://img.shields.io/github/actions/workflow/status/seven-lynx/Videodyne/docker.yml?style=flat-square&label=build" alt="Build"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/seven-lynx/Videodyne?style=flat-square" alt="MIT license"></a>
  <a href="https://github.com/seven-lynx/Videodyne/stargazers"><img src="https://img.shields.io/github/stars/seven-lynx/Videodyne?style=flat-square&color=ffd400" alt="Stars"></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/7lynx"><img src="https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support%20Videodyne-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee" height="48"></a>
</p>

<p align="center"><b>Videodyne is free, open source and always will be. If it brings you joy, a coffee keeps the updates coming. ☕</b></p>

<p align="center">
  <img src="Images/Screenshots/guide-browse.gif" alt="The guide in the satellite-hd theme: a Freeview-style grid built from your own library, stepping through the filter chips - every channel, then TV, Movies, Music Videos, Radio, Live, Networks and Genres, then each group of channels you made" width="900"><br>
  <sub>The guide, browsing and filtering a real library: every channel, then TV, Movies, Radio, Live, Networks and Genres, then the groups you made.</sub>
</p>

## Status

| What you run | Where it ships |
|---|---|
| Desktop app | ![desktop](docs/badges/desktop.svg) |
| Raspberry Pi | ![pi](docs/badges/pi.svg) |
| Server on its own | ![server](docs/badges/server.svg) |
| Container | ![container](docs/badges/container.svg) |
| Android TV and Fire TV | ![android-tv](docs/badges/android-tv.svg) |
| Android phone | ![android-phone](docs/badges/android-phone.svg) |
| Roku | ![roku](docs/badges/roku.svg) |

## Quick start: Windows or Linux

Download the installer from [releases](https://github.com/seven-lynx/Videodyne/releases): `Videodyne-Desktop-<version>-win-setup.exe` (per-user, so no admin prompt) or `-win-portable.exe` on Windows, the `.AppImage`, `.deb` or `.rpm` on Linux. That is the whole install — a window around the server, and no terminal at all.

The SignPath Foundation application was rejected on 2026-12-22, so the Windows installer is unsigned: no SignPath certificate or signing job is used. SmartScreen may ask you to click **More info**, **Run anyway**. See [docs/PRIVACY.md](docs/PRIVACY.md) for what the app stores locally and which outbound requests it can make.

The first run asks two questions instead of guessing: **run the server on this machine**, or **use one already on the network**, and then which folders hold your videos. Tick **Let the TVs and phones on my network watch too** and the Android TV app, the phones, this app on another PC and any IPTV player can reach it (allow it on private networks if Windows asks about the firewall).

The server it starts finds its own encoder: ffmpeg, yt-dlp and a Piper voice are fetched when it needs them, or later from **Setup > Diagnostics**, one row at a time. [desktop/README.md](desktop/README.md) covers the keys, the updates and the portable install.

## Quick start: the Raspberry Pi

64-bit **Raspberry Pi OS Trixie** on a Pi 4 or 5, and one of two packages from [releases](https://github.com/seven-lynx/Videodyne/releases) — they sit on the same page as the Windows and Linux installers:

| Download | What it gives you |
|---|---|
| `Videodyne-Desktop-<version>-linux-arm64.deb` | The app, on a Pi with a screen: a launcher under **Sound & Video**, the `videodyne` command, and the server it carries, serving the TVs and phones on your network |
| `videodyne-server_<version>_arm64.deb` | No window, on a Pi that is only the box behind the televisions: the server and the web UI under `/usr/lib/videodyne` with a Node runtime of its own, a `videodyne` account, and a unit that starts it at boot and restarts it if it stops |

```bash
sudo apt install ./Videodyne-Desktop-<version>-linux-arm64.deb   # a Pi with a screen
sudo apt install ./videodyne-server_<version>_arm64.deb          # a Pi with no screen
```

Install with `apt`, not `dpkg -i`: that is what pulls `ffmpeg` and the fonts the channel graphics need from the distribution. One package per Pi — each serves port 8420 — and upgrading is the same command with the newer file.

- **With the app:** closing the window hides it rather than ending it, because the server inside is still serving every TV and phone pointed at the box. **Quit** is the one action that stops the guide, and it stops it for everyone watching.
- **Headless:** the guide is at `http://<your-pi>:8420`, and `sudo systemctl status videodyne-server` says whether it is up. The database, the covers and the settings live in `/var/lib/videodyne`: `apt remove` keeps them, `apt purge` deletes them. Change a setting with `sudo systemctl edit videodyne-server` rather than editing a file an upgrade replaces.
- **Speed:** the Pi encodes on its CPU like any other machine, so the [one core per channel at 720p](#performance) rule is the one to plan against, and **Setup > Playback > Video encoding** is where the stream size drops to 576p or 480p if a second channel at once is too much for the board.
- The arm64 packages are new: CI builds them, and they have not run on real Pi hardware yet. [Please tell me how it goes](https://github.com/seven-lynx/Videodyne/issues/new/choose).

What each package does in full — upgrading, what closing the window does, and the unit — is in [docs/OPERATIONS.md](docs/OPERATIONS.md#the-raspberry-pi-package), with the headless half in its [own section](docs/OPERATIONS.md#the-headless-server-package).

## Quick start: the server on its own

For a headless box, or if you would rather run the server yourself. Node 22.13 or newer, with `ffmpeg` and `ffprobe` on `PATH`.

```bash
npm ci
# Linux / macOS
PORT=8420 VIDEODYNE_HOST=0.0.0.0 VIDEODYNE_CONFIG=~/.videodyne VIDEODYNE_TMP=/tmp/videodyne \
  VIDEODYNE_BROWSE_ROOTS=/srv/media npm start
```

```powershell
# Windows, in PowerShell
npm ci
$env:PORT=8420; $env:VIDEODYNE_HOST='0.0.0.0'; $env:VIDEODYNE_BROWSE_ROOTS='D:\media'; npm start
```

`VIDEODYNE_HOST=0.0.0.0` is what lets the TVs and phones connect; left alone, the server answers this machine only. On Linux the config, temp and browse paths default to the container's (`/config`, `/tmp/videodyne`, `/mnt,/media`), so point them somewhere yours, as above; on Windows they default to `%APPDATA%\Videodyne` and your Videos folder. `VIDEODYNE_FONT` names a font for the captions and the channel bug. Every name is in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

## Quick start: the container (optional)

```bash
docker run -d --name videodyne --restart unless-stopped -p 8420:8080 -e TZ=Europe/London \
  -v "$PWD/config:/config" -v /path/to/your/media:/media:ro --tmpfs /tmp/videodyne:size=2g \
  wb20244/wbtv:latest
```

Change `/path/to/your/media` to your media folder (it is mounted **read-only**, Videodyne never changes your files) and your timezone.

- Mount your media at `/media` (or `/mnt`, `/data`) so the folder browser can see it. Other places: set `VIDEODYNE_BROWSE_ROOTS`.
- Works on Unraid, Synology/QNAP (Container Manager), TrueNAS, Proxmox LXC and plain Linux. Images are published for **amd64**; an **arm64** build (Raspberry Pi 4/5, Apple silicon) is produced by CI, see [Status](#status). On 64-bit Raspberry Pi OS the two packages [above](#quick-start-the-raspberry-pi) are the shorter path.
- Media can be anywhere the container can read, including network shares.

<details>
<summary>Prefer Docker Compose?</summary>

```yaml
services:
  videodyne:
    image: wb20244/wbtv:latest
    container_name: videodyne
    restart: unless-stopped
    ports:
      - 8420:8080
    environment:
      - TZ=Europe/London              # your timezone, so the guide matches your clock
    volumes:
      - ./config:/config              # database, covers, voices, downloaded ads
      - /path/to/your/media:/media:ro # your media, read-only
    tmpfs:
      - /tmp/videodyne:size=2g        # live stream segments + the pause/rewind buffer (RAM)
```

```bash
docker compose up -d
```
</details>

**First run, whichever way you installed it**

1. Open **`http://<your-server>:8420`** and click **Setup**.
2. **Libraries > Add**: browse to your TV, movie, music, or audiobook folders and say what each one contains.
3. Wait a minute for the first scan. Channels and the guide appear. Pick one and press **Enter**.

That's it. Everything else (ad breaks, voice-overs, themes, idents, the Android TV app) is optional and one click away.

**Good to know**
- You need roughly **one CPU core per channel being watched** (every watched channel is encoded live, and all viewers of a channel share one encode). Details in [performance](#performance).
- Rescans are incremental and quick, wherever the media lives.

---

## What is it?

Remember flicking through the channels, landing on something halfway through, and just *watching it*? Videodyne brings that back using the
library you already own.

It scans your folders, reads your `.nfo` tags, and **builds the channels itself**: every studio becomes a channel (*BBC One*, *Channel 4*...),
every genre a themed one (*The Spooky Channel*, *1990s Cinema*, *Jazz FM*). Then it "broadcasts" them on a real, persistent schedule with
a proper TV guide, ad breaks, a voice telling you what's on next, and a native Android TV app. Switch on, tune in, and you join whatever is
on *right now*. The same way you did in 1998.

And for the nights you would rather not join something halfway through, there is **On Demand**: the same library as a Home screen of posters — Continue watching, Recently added, Recently released, then a rail per genre and per decade — with a page for every film, series and episode, and a resume that picks up where you stopped.

<table>
<tr>
<td width="33%" valign="top"><b>🧙 Zero setup</b><br>Add a folder. Channels, numbers, names and a 14-hour guide appear on their own. No schedule editor to learn.</td>
<td width="33%" valign="top"><b>📺 Feels like TV</b><br>A guide grid, channel surfing, programs that start on the dot, ad breaks, idents, a closedown test card and a voice saying "coming up next".</td>
<td width="33%" valign="top"><b>📱 Built for the sofa</b><br>A native Android TV / Fire TV app made for the remote, plus the web UI, plus Plex, Jellyfin, Emby and TiviMate through its tuner output.</td>
</tr>
</table>

## Why people switch to Videodyne

If you have tried ErsatzTV, Tunarr, FieldStation42 or similar, you know the drill: build every channel by hand, craft every schedule, then wire it up
to something else to watch it. Videodyne does it the other way round.

| | **Videodyne** | Typical "fake TV" tools |
|---|---|---|
| Channels | **Built automatically** from your studio and genre tags | You create each one |
| First run | **Signature channels already airing**; add a folder for your own | Channels, schedules, sources, players to configure |
| Watching | Own **web UI + native Android TV / Fire TV app**, or any IPTV/Plex/Jellyfin app | Needs a separate player or Plex/Jellyfin |
| Watch anything, any time | ✅ **On Demand**: the same library as a poster Home screen, with resume | Open a separate player |
| "Coming up next" voice-overs | ✅ local neural voices, one-click installs | ❌ |
| Time-of-day scheduling | ✅ cartoons after school, horror late, from *your* metadata | Hand-built |
| Adverts | ✅ YouTube / archive.org / local, **matched to the program's era** | ❌ or basic |
| Music videos, radio, **audiobooks, podcasts, interviews**, live IPTV and YouTube live | ✅ all in the same guide | Partial |
| Lyrics and cover art on radio | ✅ time-synced `.lrc` | ❌ |
| Looks | ✅ 9 themes, incl. Freeview and early-2000s satellite guides | Plain |
| Cost | **Free, MIT licensed** | Mostly free |

> Want the full, fair comparison, including where ErsatzTV, Tunarr and FieldStation42 are ahead? See **[docs/COMPARISON.md](docs/COMPARISON.md)**.

## How channels are built

You don't make channels. Videodyne works them out from the tags you already have:

| Your library | What Videodyne creates |
|---|---|
| TV shows tagged `<studio>BBC One</studio>` | A **BBC One** channel (a show can sit on several studio channels) |
| Shows with no big studio | Themed genre channels, e.g. **The Spooky Channel** for Horror |
| Movies | **Fright Night Cinema** (genre), **Warner Bros.** (studio), **1990s Cinema** (decade) |
| Music videos | **Pop Videos**, **Rock Box**, **1990s Music TV**, with an Artist - Title lower-third |
| Audio files | **Jazz FM**, **Rock FM**, **1990s Radio**, with cover art, lyrics and a live waveform |
| Interviews, podcasts, audiobooks (`.m4b` too) | A spoken-word station for each: podcasts rotate between shows, audiobooks play chapter by chapter |
| IPTV playlists, HLS links, YouTube live | One channel per stream; dead ones are hidden automatically |

Rename, renumber or switch off anything in **Setup**. Your edits survive rescans.

## Highlights

**The TV experience**
- 📺 **EPG guide grid** with posters, plots, cast and studio, filter chips (TV, Movies, Music Videos, Radio, Live, Networks, Genres) and 9 themes
- ⏯️ **Pause, rewind and skip live TV**, with a "N min left" progress banner and a one-key jump back to live
- 🕰️ **A real schedule**: planned ahead, saved, and always matching what's on screen. Scroll back through history
- 📡 **Always tunable**: even between programs, a channel is still on air
- 🎬 **On Demand**: one click on the guide's toolbar and the library becomes a Home screen — a hero poster of what you were last watching, then Continue watching, Recently added, Recently released and a rail per genre and decade, with **Movies** and **TV Shows** as tabs. Every film, series and episode has its own page, and the resume survives a reload. A file the browser can play is served straight off the disk with no encoder at all

**Authentic presentation**
- 🗣️ **"Coming up next" announcements**: a clip from the next program with a voice reading what's on next and after that, generated **locally and offline** (Piper), with natural pronunciation of years, episode codes and abbreviations. More voices install in one click
- 📼 **Classic ad breaks**: 960+ curated commercials from the 1950s to the 2000s in one click, or your own from YouTube, archive.org, direct links or local folders, **matched to each program's era**, with separate pools for TV and movie channels
- 🌙 **Station idents (generated, or your own clips), channel logos and an overnight closedown test card**
- 💬 **Audio language and subtitles**: the track in your language is used, and subtitles are burned in when a file has no audio in it (anime, foreign films), including forced subtitles for foreign dialogue
- 🧠 **Smart dayparting** from your genres and age ratings: cartoons on Saturday morning, mature and horror late

**Music and radio**
- 🎵 **Music-video channels** with lower-thirds, **radio stations** with cover art and a live waveform
- 🎤 **Lyrics**: drop a `.lrc` next to a track (or keep lyrics in the tags) and they play, time-synced, under the cover art
- 🎙️ **Spoken-word stations**: interviews, podcasts and **audiobooks (`.m4b` with chapters and embedded covers)**

**Works with everything**
- 🔌 **Tuner output**: HDHomeRun emulation, an **M3U playlist** and **XMLTV guide** for Plex, Jellyfin, Emby, TiviMate, VLC, Kodi and more
- 🗄️ **Jellyfin, Emby, Plex and Navidrome as a source**: connect with an API key or a Plex token (or a Navidrome login) and Videodyne builds channels from those libraries too. Folders still work and you can mix both: [which is better for you?](#folders-or-a-media-server)
- 🌐 **Live TV**: add any M3U/M3U8 playlist, HLS stream, or YouTube live link
- 📱 **Two Android apps** from one module (Kotlin, Compose, Media3): an **Android TV / Fire TV** one built for the remote, with a full on-TV settings screen, and a **phone** one built for a thumb — both installable side by side — plus a **[desktop client](desktop/README.md)** for Windows and Linux, and a **Roku** channel (`roku/`, sideloaded in developer mode)
- 🔒 **Optional password and access key**, and a documented [HTTP API](docs/API.md)
- ⚡ **Hardware encoding** (Intel/AMD VAAPI, NVIDIA NVENC) with an automatic self-test and CPU fallback

> The complete list of everything Videodyne does is in **[docs/FEATURES.md](docs/FEATURES.md)**.

<p align="center">
  <img src="Images/Screenshots/coming-up-next.gif" alt="A program with the channel name in the corner, then the UP NEXT announcement over a clip from the next program" width="640"><br>
  <sub>A program with its channel bug, then the <b>"coming up next"</b> slot: a clip from the next program under an UP NEXT caption, with a voice reading out what's on (generated locally, offline). The demo uses clips from the CC-licensed film <i>Big Buck Bunny</i> (&copy; Blender Foundation).</sub>
</p>

<table align="center">
<tr>
<td align="center"><img src="Images/Screenshots/pause-rewind.gif" alt="Pausing and rewinding live TV with the info banner" width="400"><br><sub><b>Pause and rewind live TV</b>, with a banner showing what's on, what's next and how far behind live you are</sub></td>
<td align="center"><img src="Images/Screenshots/music-video.gif" alt="A music video with an Artist - Title lower-third" width="400"><br><sub><b>Music-video channels</b> with an Artist - Title lower-third on every track</sub></td>
</tr>
</table>

<table align="center">
<tr>
<td align="center"><img src="Images/Screenshots/ident.gif" alt="A generated station ident: big channel number and name" width="330"><br><sub><b>Station idents</b>, generated for every channel</sub></td>
<td align="center"><img src="Images/Screenshots/closedown.gif" alt="The overnight closedown test card" width="330"><br><sub><b>Closedown</b> test card, overnight</sub></td>
</tr>
</table>

<p align="center">
  <img src="Images/Assets/11.png" alt="EPG style TV guide, your media your rules, classic ad breaks, self-hosted" width="700">
</p>

## Setup guide

For the complete walkthrough - installing, tuning and troubleshooting - see **[docs/user-guide.md](docs/user-guide.md)**.

<p align="center">
  <img src="Images/Screenshots/web-setup-libraries.jpg" alt="Libraries: point Videodyne at your folders" width="48%">
  <img src="Images/Screenshots/web-setup-channels.jpg" alt="Channels: everything that was built for you, ready to rename" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-setup-ads.jpg" alt="Ads: break timing, ad packs from archive.org added a whole pack at a time, folders and links" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-setup-presentation.jpg" alt="Presentation: the channel bug, idents, lyrics, subtitles, radio look and theme" width="48%">
  <img src="Images/Screenshots/web-setup-playback.jpg" alt="Playback: the pause and rewind buffer, smart scheduling, video encoding and channel sizes" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-setup-themes.jpg" alt="Presentation: the nine themes, and the announcer voices" width="48%">
</p>

1. **Channels**: everything that makes a channel of its own is added here - a Signature pack, a music-video curator, a live link (a playlist, one stream, a broadcast area), and a channel of your own out of folders and titles you pick inside a library - and here you check what was built (there is a search box), rename or renumber things, switch channels on and off, upload a logo, and re-point what a channel you made is made of.
2. **Libraries**: add a folder and say what's in it: *TV Shows*, *Movies*, *Music videos*, *Radio* (and the spoken-word types) feed channels; *Ads* folders feed ad breaks. Every live source is listed here too - a playlist, one stream, a broadcast area - with the streams it holds, its own switches and the re-test that clears the dead ones. How often the folders are read sits under the table of them, beside the button that scans now.
3. **Presentation**: how a channel looks and sounds - the channel bug, station idents, the overnight closedown, lyrics, pop-up facts, the radio look, language and subtitles, the announcer (voice, volume, how many programs it mentions), the theme, and whether selecting a program goes fullscreen.
4. **Playback**: the pause/rewind buffer, how many on-demand plays run at once, video encoding (stream size and hardware), smart scheduling, and the sizes that decide which channels get built.
5. **Ads** (optional): turn on ad breaks, set how long and how often, add a whole decade of commercials in one click, or your own ad folders and links.
6. **Access**: the password and the access key an app uses instead of it, pairing a device, the addresses this server answers on, whether other devices may connect, TLS, and what the internet sees.
7. **Diagnostics**: the server, the font and the encoder, the four binaries and a button to install one, the desktop app's own updates, and what is on air right now.

### Music, radio and live channels

| Add this | Library type | What you get |
|---|---|---|
| Music video folder | **Music videos** | Channels by genre/decade, numbered from 500, lower-third per track |
| Audio folder (mp3/flac/m4a...) | **Radio** | Stations by genre/decade, numbered from 800, cover art, lyrics and a live waveform |
| Interview recordings | **Radio: interviews** | One station named after the library, shuffled |
| Podcast folders (one folder per show) | **Radio: podcasts** | **One channel per show**, episodes oldest first, looping (or switch the library to one station that rotates between shows) |
| Audiobooks (`.m4b`, or a folder of chapter files per book) | **Radio: audiobooks** | One station: one book at a time, chapters in order, then the next book. Tick *one channel per show / book* in Setup > Libraries for a channel per book that always plays in order and loops |
| `.m3u` / `.m3u8` playlist, single stream, or YouTube live URL | **Channels** tab (*Live TV / IPTV*, listed on Libraries) | One channel per stream, numbered from 600; dead streams hidden |

**Lyrics:** put a `.lrc` (time-synced), `.srt` or `.txt` file next to a track with the same name (`01 - Song.flac` + `01 - Song.lrc`), or keep them in the file tags, and they appear under the cover art. Synced lyrics follow the song; plain text is paged across it as an estimate. Switch it off in **Setup > Presentation**.

<p align="center">
  <img src="Images/Screenshots/radio-lyrics.gif" alt="A radio station: cover art, now-playing text, time-synced lyrics and a live waveform" width="560"><br>
  <sub>A radio channel: cover art, now playing, time-synced lyrics (from a <code>.lrc</code> file) and a live waveform.</sub>
</p>

**Cover art** comes from a `cover.jpg` / `folder.jpg` in the album folder or from the picture embedded in the files (read once per album). Spoken-word stations read the tags in your files (title, show or book, author, date, track number, description) and fall back to folder names. Like a real broadcast, you join mid-episode.

Big playlists (more than 80 streams) start with the first 80 *working* channels switched on; use the **Channels** tab search box and *Enable shown* to switch on more, or *Enable all working* on the Libraries tab. The built-in suggestions point at public community lists of free streams (not run by Videodyne), so availability changes and some are region-locked. YouTube live links are resolved with yt-dlp each time you tune in.

<p align="center">
  <img src="Images/Screenshots/web-guide-filters.jpg" alt="Filter chips: Movies" width="80%">
</p>

**Web keys:** the arrows read like a set-top box's remote — in fullscreen Up/Down change channel and Left/Right rewind or fast-forward, with the guide up they browse it, and `-` and `+` are the volume — Enter to watch, 0-9 for a channel number, Space to pause, **S** to stop watching, L to go back to live, **C** to turn subtitles on or off, F for fullscreen, G for the guide, `,` and `.` to rewind or skip, `[` and `]` for the filter chips.

### Add music video channels (optional)

Setup > **Channels** offers one optional channel for every genre the guide already names, plus three playlist rotations - 31 of them, each naming the curator whose channel or playlist it reads (UKF, THE FIRST TAKE, Motown, Nuclear Blast, Blue Note, Night Out, Tripping, Chilling) - and a channel page or playlist you paste. Adding one files its videos under that genre, so they air on the genre's channel with an Artist - Title lower-third and the pop-up facts. Nothing is downloaded and no disk is used. See [docs/FEATURES.md](docs/FEATURES.md#music-videos).

### Tidy your music videos (optional)

Music videos from YouTube usually carry an upload date as their "year" and a messy file name, which gives you one or two dull channels. Videodyne ships a small tool that renames them to `Artist - Title`, writes proper `.nfo` files with the real release year and genre (taken from your own music library), and sets duplicate copies aside. It is a dry run until you say `--apply`, and everything can be undone. See [tools/README.md](tools/README.md).

## Folders or a media server?

Videodyne can read your library two ways, and you can mix them. **Folders are the default and the best-tested route.** Reading from a media server is an option for when folders aren't practical. Neither is "better" in general, so here is an honest comparison to help you choose.

| | **Folders (direct)** | **Media server (Jellyfin / Emby for TV, films, music videos and music; Plex for TV and films; Navidrome for music)** |
|---|---|---|
| **How it plays** | ffmpeg reads each file straight from disk | ffmpeg reads the original over HTTP from the server (no transcoding on the server's side) |
| **Start-up speed** | Fastest: seeking is local | A little slower, because every piece goes through the server. Not measured on every setup, so test with your own |
| **Network use** | None | Every watched channel pulls its full bitrate across your network (fine on gigabit) |
| **Scanning** | Reads files and `.nfo` tags, probes durations. Slower the first time, incremental after | Usually faster: one API call per 500 items, because the server already indexed everything. Pictures download a few hundred per scan |
| **Metadata** | As good as your `.nfo` tags and folder names | The server's metadata, often richer. Studios and genres can differ from your `.nfo` tags, so **channel names and numbers can change** |
| **Subtitles and lyrics beside the file** (`Movie.en.srt`, `Song.lrc`) | Found automatically | Not visible to Videodyne. Embedded subtitles work but are extracted by reading the whole file over HTTP. Navidrome supplies its own lyrics instead |
| **If the server is down** | Unaffected | Its channels can't play until it's back, and a revoked key stops them |
| **Needs the files mounted into Videodyne** | Yes | No, so Videodyne can run on a different machine from your media |
| **Moving parts** | One | Two (Videodyne plus the server), and a key or login to keep valid |
| **Switching later** | | Items get new IDs, so the schedule re-plans. Replace a library rather than adding the same content twice, or it will appear twice |

**Choose folders if** your media is already mounted where Videodyne runs, your `.nfo` tags give you good channels, or you want the fewest moving parts.
**Choose a media server if** Videodyne runs somewhere that can't see your files, your tags are sparse and you'd rather use the server's metadata, or you'd like one place to manage everything.

**Navidrome (music).** Add it under *Setup > Libraries > Or read libraries from a media server*: enter the address and your Navidrome login. Videodyne keeps a token, not your password. Each album's cover art and the songs' lyrics (time-synced where the server has them) come from Navidrome, which avoids guessing from file tags.

**Plex (TV and films, and music as radio).** Choose *Plex* in the same place and either press **Sign in to Plex** - a code is shown, you enter it at `app.plex.tv/auth`, and the server keeps the token - or paste a token yourself: any Plex media URL carries one as `X-Plex-Token`, and that is the only credential Videodyne needs. It is sent as a header, kept on the Videodyne server and redacted from logs, exactly like a Jellyfin key. Plex lists every address its server answers on - a LAN IP, a `name.plex.direct` host and a relay - so one server stays one source and a scan walks that list, local first, which is what lets a library added at home still be read from somewhere else. Film and TV sections are supported, and inside them a **collection or a playlist becomes a channel of its own**, a **music section becomes radio stations** the way a folder of albums does, and a film's **trailers and featurettes can air as adverts** without being downloaded. Setup lists each Plex source with whether it answers and over which link, whether the token still works, when its sections were last read and how many items they hold, and **Rescan** asks Plex to rescan those sections and reads them again. Audiobookshelf (audiobooks and podcasts) is not supported yet.

## Use Videodyne in Plex, Jellyfin, TiviMate and other players

Videodyne can act as a TV tuner, so every channel (with its ads and announcements) shows up in the apps you already use. This is the other direction from the paragraph above: reading a Plex library as a *source* and adding Videodyne to Plex as a *tuner* are two separate things, and either one works without the other.

| You want to use | Add this |
|---|---|
| **Plex / Jellyfin / Emby Live TV** | Add an *HDHomeRun* tuner at `http://<server>:8420`, then use the XMLTV guide below |
| **TiviMate, VLC, Kodi, Channels, any IPTV app** | Playlist: `http://<server>:8420/iptv/playlist.m3u` |
| **Guide data (XMLTV)** | `http://<server>:8420/iptv/epg.xml` (as far ahead as the schedule is planned, about 14 hours) |

The HDHomeRun emulation serves a normal MPEG-TS stream without re-encoding, so it costs almost no extra CPU on top of the shared channel stream.

Plex, Jellyfin and Emby probe the address for `/discover.json`, `/device.xml` and `/lineup.json` once it is added, and take the guide from `http://<server>:8420/iptv/epg.xml`, so the address is the whole configuration on that side: nothing else is typed in. The handshake answers without a key so a tuner can be added while a password is set, and the lineup URL it hands back carries the key the lineup itself asks for.

## Android TV app

<p align="center">
  <img src="Images/Assets/2-transparent.png" alt="Videodyne app icon" width="120">
</p>

A native Kotlin / Jetpack Compose / Media3 app. It opens on your last channel, like switching a TV on, and is built for the remote. Take the APK from the upstream project's
[latest release](https://github.com/WB2024/WBTV/releases/latest) — that is where a signed build is published — and install it (`adb install -r`, or use a "Downloader"-style app on Fire TV), or build it from `android/` in this repository with the commands below. On first launch it asks for your server address,
e.g. `192.168.1.110:8420`. Needs Android 7.1 or newer; measured on a Fire TV on Android 9 and on a Fire TV Stick 4K on Android 7.1.

<p align="center">
  <img src="Images/Screenshots/tv-guide.gif" alt="The Android TV app: opening the guide with the remote and moving through channels and programs" width="640"><br>
  <sub>Recorded on a Fire TV in the Sky-style Satellite theme: Right opens the guide, then flick through channels with the d-pad. The poster, plot and what's on update as you go.</sub>
</p>

<p align="center">
  <img src="Images/Screenshots/tv-guide-classic.png" alt="Guide, Classic theme" width="48%">
  <img src="Images/Screenshots/tv-guide-satellite-hd.png" alt="Guide, Satellite HD theme" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/tv-settings.png" alt="Settings" width="48%">
  <img src="Images/Screenshots/tv-guide-satellite.png" alt="Guide, Satellite (classic) theme" width="48%">
</p>

| Key | Watching | In the guide |
|---|---|---|
| Up / Down, CH+ / CH- | next / previous channel | move between channels; Up from the top row goes to the filter chips and **Settings**. **Rewind / Fast-forward** step through the filter chips from anywhere |
| Left / Right | back 30 s / forward 30 s; a held Right walks back to the live edge | previous / next program |
| OK / Guide | open the guide | tune the program |
| Replay / Last channel | the channel you were watching before | |
| Info | info banner (progress, minutes left) | |
| Play / Pause | pause or resume live TV | same |
| Rewind / Fast-forward | back 30 s / forward 30 s (past the live edge = back to live) | |
| 0-9 | jump to channel number | same |
| Menu | settings | settings |
| Back | press twice to exit | one press up to the filter chips; from the chips, back to the picture, or the twice-asking exit |

**Settings** (Menu, or Up from the top row of the guide then the Settings button): theme, fullscreen behavior, an access key, and the server's own switches (ad breaks, announcements, logos, idents, closedown, dayparting, era-matched ads, stream size, rescans), so you can change them without a laptop.

<details>
<summary>Build it yourself</summary>

Needs JDK 17+ and the Android SDK (e.g. from Android Studio):

```bash
cd android
./gradlew :app:assembleTvDebug :app:assemblePhoneDebug
# -> app/build/outputs/apk/tv/debug/app-tv-debug.apk        the TV / Fire TV app
# -> app/build/outputs/apk/phone/debug/app-phone-debug.apk  the phone app
adb connect <tv-ip>:5555
adb install -r app/build/outputs/apk/tv/debug/app-tv-debug.apk
```
</details>

## Themes

<p align="center">
  <img src="Images/Screenshots/themes.gif" alt="Videodyne cycling through its nine themes" width="800"><br>
  <sub>Nine themes, switchable any time, on the web and on Android TV.</sub>
</p>

<details>
<summary>See them all at once</summary>

<p align="center">
  <img src="Images/Screenshots/web-guide-vintage.jpg" alt="Vintage" width="48%">
  <img src="Images/Screenshots/web-guide-90s.jpg" alt="90s" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-guide-modern.jpg" alt="Modern" width="48%">
  <img src="Images/Screenshots/web-guide-aero.jpg" alt="Aero" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-guide-teletext.jpg" alt="Teletext" width="48%">
  <img src="Images/Screenshots/web-guide-synthwave.jpg" alt="Synthwave" width="48%">
</p>
<p align="center">
  <img src="Images/Screenshots/web-guide-satellite.jpg" alt="Satellite (classic)" width="48%">
  <img src="Images/Screenshots/web-guide-satellite-hd.jpg" alt="Satellite HD" width="48%">
</p>

</details>

## Performance

Every channel you watch is encoded live (ffmpeg, H.264), and everyone watching the same channel shares one encode. A channel stops about 50 seconds after its last viewer leaves.
Rough guide: **one CPU core per channel being watched at 720p**. If the machine also runs other apps, in **Setup > Playback > Video encoding**:

- **Stream size:** 1080p costs about **1.7× the CPU per channel of 720p** — measured on a 6-core i5-12400 with ffmpeg 2026-10-04 (libx264): 12.9 s against 7.7 s for the same 2-minute 1080p episode; 576p uses roughly 30% less CPU per channel than 720p; 480p is the lightest.
- **Hardware encoding:** see below, if the server has a GPU.
- **Announcement voices:** the high-quality voices sound best but need about three times the CPU to generate. The default voices are light.

Open `http://<server>:8420/api/status` to see what the server is doing right now (channels running, viewers, CPU load, memory, queued voice-overs).
Videodyne logs a line such as `tune-in 7.4s (slow): ...` whenever a channel takes more than 6 seconds to start, with a breakdown (`docker logs videodyne`); set `VIDEODYNE_DEBUG=1` to log every start.

### Hardware encoding (optional)

**Setup > Playback > Video encoding** is **Automatic** by default: Videodyne runs a real test encode and silently falls back to the CPU if the GPU is not usable, and the Playback screen tells you which one is in use.

- **Intel / AMD (VAAPI):** add `devices: ["/dev/dri:/dev/dri"]` to the compose service (on Proxmox LXC, pass `/dev/dri/renderD128` through to the container first).
- **NVIDIA (NVENC):** install the NVIDIA container toolkit and add `runtime: nvidia` with `NVIDIA_VISIBLE_DEVICES=all` and `NVIDIA_DRIVER_CAPABILITIES=video,compute,utility`.

Scaling and on-screen captions still run on the CPU; only the H.264 encode moves. *(New in 0.8 and so far tested only through its self-test and fallback path. If you have a GPU, [please tell me how it goes](https://github.com/seven-lynx/Videodyne/issues/new/choose).)*

## Configuration

| Environment variable | Default | |
|---|---|---|
| `TZ` | `UTC` | Your timezone, so the guide and day-parting match your clock |
| `VIDEODYNE_WIDTH` / `VIDEODYNE_HEIGHT` | `1280` / `720` | Stream resolution, 480 / 576 / 720 / 1080 (also in Setup > Playback > Stream size) |
| `VIDEODYNE_BROWSE_ROOTS` | `/mnt,/media,/data` | Folders the in-app folder browser may show |
| `VIDEODYNE_DEBUG` | off | Log every channel start-up with timings |

There are fourteen more: `PORT`, `VIDEODYNE_CONFIG`, `VIDEODYNE_TMP`, `VIDEODYNE_CRF`, `VIDEODYNE_PRESET`, `FFMPEG_PATH`, `FFPROBE_PATH`, `YTDLP_PATH`, `PIPER_BIN`, `PIPER_VOICES`, `VIDEODYNE_FONT`, `VIDEODYNE_SCAN_CONCURRENCY`, `VIDEODYNE_HWACCEL` and `VIDEODYNE_VAAPI_DEVICE`. [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) lists every one with its default and effect.

### Security

By default Videodyne has **no login**: it is built for a home network. If you open it up (or just want a lock on it), turn on a password in **Setup > Access**.
Browsers log in once; the Android TV app, IPTV players and Plex/Jellyfin use an **access key** shown on the same page. Don't expose any self-hosted app to the internet over plain http;
put it behind HTTPS with a reverse proxy such as Caddy or Nginx Proxy Manager. For a VPN, a tunnel or a proxy, and what each one exposes, see [docs/REMOTE.md](docs/REMOTE.md); for the numbered first-time walkthrough, [docs/CONNECT.md](docs/CONNECT.md). Your media is mounted read-only, and Videodyne never writes to it. The full API is documented in [docs/API.md](docs/API.md).

## Status

Videodyne is young, maintained by one person, and developed on real hardware (a Proxmox LXC, a Fire TV and a Roku). Here is exactly where it stands:

| Area | State |
|---|---|
| Web UI, scheduling, ads, announcements, music/radio/lyrics, live IPTV/YouTube, M3U/XMLTV/HDHomeRun | ✅ In daily use |
| Android TV / Fire TV app | ✅ Run on a Fire TV (Android 9) and a Fire TV Stick 4K (Android 7.1): the guide, the library, the program sheet and Skip Ads, with the remote in hand |
| Roku channel | ✅ The guide, live channels, the library, Skip Ads and a settings screen, side-loaded from `roku/roku.zip` as channel 0.2.12 build 24 and run on a Roku: the guide fills the screen, a channel's picture paints, and a film resumes where it was left |
| On Demand (poster Home screen, film/series pages, resume) | ✅ Web UI, the desktop app, the Android TV app and the phone app (as a Library tab), and the Roku channel. The poster Home screen is the web UI's; the phone reads the same rails as a Library tab |
| Desktop app (Windows, Linux) | ✅ The installer, its updater and the embedded server; published as `desktop-v*` releases |
| CPU (x264) encoding, amd64 | ✅ The tested path |
| Hardware encoding (VAAPI / NVENC) | 🟡 New. Self-test and fallback verified; not yet seen on a real GPU |
| arm64 (Raspberry Pi 4/5) | 🟡 Built by CI; not yet run on real hardware |
| Jellyfin / Emby as a *source* | ✅ Read TV and films through the server's API (Setup > Libraries), no shared folders needed. See [Folders or a media server?](#folders-or-a-media-server) |
| Navidrome as a *source* | ✅ Music for radio stations, with the server's cover art and lyrics. Tested against a mock server; not yet against a real Navidrome in daily use |
| Plex as a *source* | ✅ TV and films through the server's API, with a token. Tested against a mock server; not yet against a real Plex |
| Hand-built schedules / drag-and-drop channel editor | ❌ By design for now: channels are inferred. Overrides for names, numbers and on/off exist |
| Subtitles and audio-track choice | ✅ Preferred-language audio, and subtitles burned into the picture when needed (text subtitles, from a file beside the video or inside it). Bitmap subtitles (PGS/DVD) are not supported yet |

If something misbehaves, please [open an issue](https://github.com/seven-lynx/Videodyne/issues/new/choose) and include the output of `http://<server>:8420/api/status` and the end of the server log — `docker logs videodyne` for the container, `server.log` in the profile folder for the desktop app.

## FAQ

**Does it change or move my files?** No. Media is mounted read-only. Videodyne stores its own database, covers and downloaded ads in `/config`.

**Do I need Plex or Jellyfin?** No. Videodyne reads folders directly. It can also read a Jellyfin, Emby or Plex library through the server's API, and *feed* Plex, Jellyfin and Emby as a Live TV tuner.

**Do I have to tag everything with `.nfo` files?** No, but tags make the channels much better. Kodi/Jellyfin/Sonarr/Radarr-style `.nfo` files are read (studio, genre, plot, cast, rating). Without them Videodyne falls back to folder and file names.

**Does it need a GPU?** No. It runs on the CPU. A GPU lets you run more channels at once.

**Can several people watch at once?** Yes. Viewers on the same channel share one encode; each extra channel being watched costs about one core.

**Is it really free? What's the catch?** There is none. It's MIT licensed and will stay free. If you like it, you can [buy me a coffee](https://buymeacoffee.com/7lynx).

**Where do the ads come from?** From you: YouTube / archive.org / direct links (downloaded once with yt-dlp) or local folders. Videodyne ships with none.

**Does the voice use an AI service?** No. Announcements are generated offline on your own machine with [Piper](https://github.com/rhasspy/piper). Nothing leaves your network.

**Can I ask questions about the code instead of reading it?** Yes. [DeepWiki](https://deepwiki.com/seven-lynx/Videodyne) indexes this repository and answers questions such as how channels are inferred or where a configuration setting is read, with links back to the files it used.

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/seven-lynx/Videodyne)

## Troubleshooting

| Problem | Try |
|---|---|
| The guide is empty | Add a library in **Setup > Libraries** and wait for the first scan; check the folder is mounted under `/media` (or set `VIDEODYNE_BROWSE_ROOTS`) |
| Channels are slow to start | See [Performance](#performance): lower the stream size, use hardware encoding, and check `/api/status` for what else is running |
| Cover art is missing on some radio tracks | Art is read from `cover.jpg`/`folder.jpg` or from the file itself, and older libraries fill in gradually over the next scans |
| A live/YouTube channel shows as dead | Streams are health-checked and resolved with yt-dlp; check the source plays elsewhere, and that the container can reach the internet |
| Times in the guide are wrong | Set `TZ` on the container |

## Project layout

```
src/         Node.js server: scanner, channel inference, scheduler, live HLS broadcaster, API
public/      Web UI (vanilla JS)
android/     Android TV app (Kotlin, Compose, Media3); unit tests: ./gradlew :app:test
desktop/     Windows and Linux desktop client (Electron window around the web UI)
roku/        Roku channel (BrightScript + SceneGraph, sideloaded)
tools/       Command-line helpers, including mvdl.py, the music video downloader
docs/        API reference, full feature list, comparison with other tools
test/        Unit tests (npm test)
Dockerfile   Node 24 + ffmpeg + yt-dlp + Piper (speech); multi-arch (amd64, arm64)
```

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## ☕ Support Videodyne

Videodyne is **free, open source and will stay that way**. It is built and tested in spare time on real hardware. If you enjoy it, please consider supporting development. Every coffee goes straight into new features and keeping things working.

<p align="center">
  <a href="https://buymeacoffee.com/7lynx"><img src="https://img.shields.io/badge/Buy%20Me%20A%20Coffee-Support%20Videodyne-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee" height="56"></a>
</p>

Not able to donate? A star on the repo and telling a friend helps just as much. ⭐

## Credits

The demo clips in this README use *Big Buck Bunny* (&copy; 2008 Blender Foundation, [bigbuckbunny.org](https://peach.blender.org), licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). The Android TV and guide recordings were made on a real library.

## This project

Videodyne is a standalone project, forked from [WB2024's project](https://github.com/WB2024/WBTV) and MIT licensed like it. The name, the wordmark and the artwork are its own; there is no connection with any earlier company of the same name. [NOTICE](NOTICE) states the relationship in full, and [docs/UPSTREAM.md](docs/UPSTREAM.md) is the archive of what Videodyne changed against the upstream project and what it offered back before the upstream lane closed in December 2026.

## License

[MIT](LICENSE), with the fork's attribution in [NOTICE](NOTICE). Piper (speech) and ffmpeg and yt-dlp are separate projects with their own licenses; the container image bundles them.

Privacy: [docs/PRIVACY.md](docs/PRIVACY.md) - what Videodyne stores locally and which outbound requests it makes. Terms: [TERMS.md](TERMS.md) - what the software asks of you, which is nothing beyond the MIT license.

<p align="center">
  <img src="Images/Assets/3.png" alt="Videodyne" width="160">
</p>
