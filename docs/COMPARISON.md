# How Videodyne compares

Videodyne is one of several projects that turn your media into live TV, and it is a fork of the one most like it, so the pair is worth reading side by side. They make different trade-offs, and which is best depends on what you want. This page tries to be fair, including where others are ahead.

*Last checked 8 Dec 2026, from each project's own README and documentation (nothing here was benchmarked). Spotted a mistake? Please open an issue and I'll fix it.*

## The short version

- **Pick Videodyne** if you want something that builds the channels itself from your tagged library (a studio becomes a channel, a genre becomes "The Spooky Channel"), looks like early-2000s TV, speaks "coming up next" between programs, and plays anything in the library on demand when you would rather not join something halfway through — and if you want it to keep working when you leave the house: a phone on mobile data watches the same guide as the one on the sofa, with TLS in the server, a PIN to pair the device and a written route for each kind of network ([REMOTE.md](REMOTE.md)). It has its own Android TV / Fire TV app, a phone app, a Roku channel and a desktop app. It is free, and it installs from one download on Windows or Linux, or runs as one container.
- **Pick [WBTV](https://github.com/WB2024/WBTV), the project this fork came from,** if you would rather have upstream than a fork of it: the same channel inference and the same look, MIT, one container, a music-video downloader inside Setup, and a Samsung (Tizen) TV app this fork dropped. It has no On Demand, no Roku channel and no phone app, and its answer to watching away from home is the paragraph in its README about putting a reverse proxy in front.
- **Pick [ErsatzTV](https://github.com/ErsatzTV/ErsatzTV) or [Tunarr](https://github.com/chrisbenincasa/tunarr)** if you want to hand-build channels and schedules, use Plex/Jellyfin/Emby as the source, watch through Plex/Jellyfin/TiviMate or any IPTV player, or need hardware transcoding today.
- **Pick [FieldStation42](https://fieldstation42.com)** if you want a cable-box simulator on a CRT or Raspberry Pi, with the deepest scheduling and sign-off/bumper authenticity.
- **Pick [MediaWave2000](https://github.com/Mamaweegee123/MediaWave2000)** if you want a point-and-click desktop app on one Mac or Windows PC.

## Feature comparison

✅ yes · 🟡 partial · ❌ no

| | **Videodyne** | [WBTV](https://github.com/WB2024/WBTV) | ErsatzTV | Tunarr | FieldStation42 | MediaWave2000 |
|---|---|---|---|---|---|---|
| Free and open source | ✅ MIT | ✅ MIT | ✅ | ✅ | ✅ | 🟡 free, license not stated |
| Reads local folders directly | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Uses Kodi/Jellyfin `.nfo` metadata | ✅ | ✅ | 🟡 | ✅ | 🟡 | ❌ |
| **Builds channels automatically from studio/genre tags** | ✅ | ✅ | ❌ | ❌ | ❌ | 🟡 folder = channel |
| Works with no configuration | ✅ | ✅ | ❌ | 🟡 | ❌ | ✅ |
| TV guide (EPG grid) in the browser | ✅ | ✅ | ✅ | ✅ | 🟡 on-screen only | ❌ |
| **Own native Android TV / Fire TV app** | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Own phone app beside the TV one | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Own desktop app (Windows, Linux)** | ✅ Windows portable and installer, Linux `.deb` | ✅ `.deb` | ❌ | ❌ | ❌ | ✅ |
| Samsung (Tizen) TV app | ❌ dropped by this fork, `tizen/` gone | 🟡 new, one model tried | ❌ | ❌ | ❌ | ❌ |
| Own Roku channel | ✅ side-loaded | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Watch from outside the home**, on mobile data and not only on the same wifi | ✅ four written routes, TLS in the server itself, PIN pairing, and the carrier-grade verdict in Setup ([REMOTE.md](REMOTE.md)) | 🟡 a password, an access key, and one README paragraph saying to use a reverse proxy | ❓ | ❓ | ❌ | ❌ |
| **Pair a device with a PIN** instead of pasting a key | ✅ eight characters, once, for five minutes | ❌ the key is pasted | ❌ | ❌ | ❌ | ❌ |
| **Spoken "coming up next" announcements** | ✅ | ✅ | ❌ | ❌ | 🟡 clips | ❌ |
| Ad breaks from YouTube/archive.org URLs | ✅ | ✅ | ❌ | ❌ | ❌ | 🟡 beta |
| Separate ad pools for TV and movie channels | ✅ | ✅ | ❌ | ❌ | 🟡 | 🟡 |
| **Ad packs already checked**, from archive.org | ✅ decade packs, 962 rows | ❌ you supply the URLs | ❌ | ❌ | ❌ | ❌ |
| **Signature channels on a first boot** (public-domain packs) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Skip Ads** during a break | ✅ web UI, desktop, Android TV and Roku | ❌ | ❌ | ❌ | ❌ | ❌ |
| Music-video channels | ✅ | ✅ | 🟡 | 🟡 | ✅ | ✅ |
| **A curator for every genre, and pop-up facts** on a music video | ✅ 28 channels, trivia burned into the picture | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Fetches music videos for you** | 🟡 `tools/mvdl.py` on the command line | ✅ inside Setup, through IMVDb | ❌ | ❌ | ❌ | ❌ |
| Radio channels from audio files | ✅ | ✅ | ❓ | ❓ | ✅ | ✅ |
| Live IPTV / M3U / YouTube live as channels | ✅ | ✅ | ❓ | ❓ | ✅ | 🟡 |
| **Local channels by broadcast area, and Twitch** | ✅ | ❌ | ❓ | ❓ | ✅ | 🟡 |
| Pause / rewind live TV | ✅ | ✅ | ❓ | ❓ | ❌ | 🟡 |
| **Play anything in the library on demand**, browsable, with resume | ✅ web UI, desktop, Android TV and Roku | ❌ | ❌ | ❌ | ❌ | ❓ |
| **A custom channel you name yourself** over folders you pick | ✅ | 🟡 channel groups | ✅ | ✅ | ✅ | ❓ |
| **Automatic dayparting from your metadata** (kids after school, horror late) | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Adverts matched to the era of the program** | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Themes (Freeview, Satellite, 90s, Aero, ...) | ✅ 9 | ✅ 9 | ❌ | ❌ | 🟡 | ✅ |
| One-container Docker install | ✅ | ✅ | ✅ | ✅ | ❌ | n/a |
| Plex / Jellyfin / Emby as a source | 🟡 Jellyfin, Emby, Plex and Navidrome (films and TV from all three; music from Navidrome) | 🟡 Jellyfin and Emby, Navidrome for music; Plex not yet | ✅ | ✅ | ❌ | ❌ |
| **M3U + XMLTV output / HDHomeRun emulation** | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Hardware transcoding | 🟡 VAAPI/NVENC, new | 🟡 VAAPI/NVENC, new | ✅ | ✅ | n/a | ❌ |
| Hand-built schedules, dayparting, drag-and-drop editor | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| Channel logos / on-screen bug | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Sign-off and station bumpers | ✅ closedown + generated or your own idents | ✅ | ❌ | ❌ | ✅ | ❌ |
| Subtitles / audio track choice | 🟡 burned-in text subs, preferred-language audio | 🟡 the same | ✅ | ✅ | ❓ | 🟡 |
| Login / API key | ✅ optional password | ✅ optional password and access key | ❓ | ❓ | 🟡 API key | n/a |
| ARM / Raspberry Pi | 🟡 arm64 package (no image yet), new | 🟡 arm64 image built, not yet run on hardware | ✅ | ✅ | ✅ | ❌ |
| Established community and docs site | ❌ new | ❌ new | ✅ | ✅ | ✅ | 🟡 |

## What is still missing

Hand-built schedules and a drag-and-drop channel editor, bitmap subtitles and per-channel language settings, On Demand and Skip Ads in the phone app (both are in the web UI, the desktop app, the Android TV app and the Roku channel), a music-video downloader inside Setup the way upstream has one, and an established community. Hardware encoding (VAAPI/NVENC) and the arm64 package are new and have had less real-world testing than the CPU/amd64 paths; the Pi installs the desktop app as a normal arm64 `.deb`, not as an image.

## Notes

- Paid products exist too (for example Curacast and NostalgiaTV); Videodyne will always be free.
- Videodyne is a fork of [WBTV](https://github.com/WB2024/WBTV), and both ship under the MIT license: [NOTICE](../NOTICE) carries the parent's copyright beside this one, and [UPSTREAM.md](UPSTREAM.md) is the ledger of what this fork changed, what it offered back and what was refused. No continuity with the earlier name is claimed, and nothing here is endorsed by or affiliated with its author.
- Videodyne is young and maintained by one person. If you need something battle-tested for a household today, ErsatzTV and Tunarr have years of mileage behind them.
