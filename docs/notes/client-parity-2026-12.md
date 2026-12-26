# Client parity audit, December 2026

Measured on 2026-12-25 from `dev` at `3a14211` (the 13-plex2 stack merged), Node 24.24.0. What was
read: `docs/FEATURES.md`, every `CHANGELOG.md` entry that names a client (73 entries, `[Unreleased]` back
to `0.1.5`), the divergence list in `docs/CLIENTS.md`, and the three client trees - `roku/source`,
`roku/components`, `android/app/src/tv`, `android/app/src/phone` and the shared `android/app/src/main`.

**What a cell means.** A cell names the file that implements that capability for that client today,
found by opening the file and following the route it calls or the node it draws - not from a commit
title. `-` means the client does not have it; every such cell has a line under `## Gaps` unless the row
says `stated` and quotes the reason `docs/CLIENTS.md` already gives. A reason that document does not
state is a gap, not a divergence.

Paths are shortened: `source/` is `roku/source/`, `components/` is `roku/components/`, `tv/`, `phone/`
and `main/` are the three `android/app/src/` source sets, and `../build.gradle.kts` is
`android/app/build.gradle.kts`.

**How the fix rows were built.** Each entry's own backticked paths, resolved against the tree and
checked to exist, fill the cells where the entry names any. Where it names none, the cell names the file
that holds that capability today, by the feature table above it. `no client file named` means the entry
names a client but no file, so no cell can be attributed to it; `no client change (web only)` means the
paths it names are under `public/`.

## Matrix

### Features

| Feature | Web (reference) | Roku | Android TV | Android phone |
|---|---|---|---|---|
| EPG grid: now, past, next, with poster, plot, cast, studio, year, rating, genres | `public/app.js` | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| Program card and sheet over the guide: held OK, info key, long press on the phone | `public/app.js` | `source/sheet.brs`, `source/view_sheet.brs` | `tv/ui/Sheet.kt` | `phone/ui/PhoneScreens.kt` |
| Filter chips with counts, one per channel group, Signature and Custom | `public/app.js` | `source/guide.brs` | `main/java/com/videodyne/Filters.kt`, `tv/ui/Screens.kt` | `main/java/com/videodyne/Filters.kt`, `phone/ui/PhoneScreens.kt` |
| Pause and rewind inside the server's window, return to live | `public/app.js` | `source/player.brs` | `main/java/com/videodyne/AppVm.kt` | `main/java/com/videodyne/AppVm.kt` |
| Info banner: progress, "N min left", what is next, how far behind live | `public/app.js` | `source/view_osd.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| Channel surfing: number entry, channel up and down, last channel | `public/app.js` | `source/keys.brs` - a dialog, stated: a Roku remote has no digit keys | `main/java/com/videodyne/AppVm.kt` | `phone/ui/PhoneScreens.kt` - a swipe in fullscreen, stated |
| Nine themes | `public/app.js` | `source/themes.brs` | `main/java/com/videodyne/Themes.kt` | `main/java/com/videodyne/Themes.kt` |
| Skip Ads pill drawn from the server's verdict, held OK or a tap | `public/app.js` | `source/keys.brs`, `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| Live playback over the server's HLS | `public/app.js` | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| On-demand playback: the file, or the remux and transcode rungs the verdict names | `public/app.js` | `source/vod.brs` - the file for every rung, stated | `main/java/com/videodyne/Vod.kt` | `main/java/com/videodyne/Vod.kt` |
| Library rails: Home, Continue watching, recently added and released, genres, decades | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| See all: a grid with four orders and one Filters control | `public/app.js` | `source/library.brs`, `source/lib_chips.brs` | `tv/ui/Library.kt` | - stated: the grid behind a rail's See all is the one library page a phone does not draw |
| A film's page: Play from beginning, Resume at mm:ss | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt`, `tv/ui/Sheet.kt` | `phone/ui/PhoneLibrary.kt` |
| A series' page: seasons, episodes, Go to Series | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| The on-demand grid behind a rail | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt` | - stated: `/api/ondemand`'s grid is the television's |
| Continue watching, read from `/api/ondemand/rows` | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| The place in a film written every ten seconds, so it resumes on another client | `public/app.js` | `source/library.brs` | `main/java/com/videodyne/AppVm.kt` | `main/java/com/videodyne/AppVm.kt` |
| A film kept on the device, played with the server off | `public/app.js` | - gap | `main/java/com/videodyne/DownloadStore.kt`, `main/java/com/videodyne/KeptRail.kt` | `phone/ui/PhoneDownloads.kt`, `main/java/com/videodyne/DownloadStore.kt` |
| A settings screen: theme, connection, subtitle mode, the server's own switches | `public/app.js` | `source/settings.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| Pairing: the eight-character PIN or the key, the set's own model as the name | `public/app.js` | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Pairing.kt` |
| Address entry: scheme in any case, 8443 for a typed `https://` | `public/app.js` | `source/api.brs` | `main/java/com/videodyne/Api.kt` | `main/java/com/videodyne/Api.kt` |
| A beta build that arrives holding the address and the key | not built | `source/preset.brs` | `../build.gradle.kts`, `main/java/com/videodyne/Defaults.kt` | `../build.gradle.kts`, `main/java/com/videodyne/Defaults.kt` |
| Tuning state and retries while a channel starts | `public/app.js` | `source/player.brs` | `main/java/com/videodyne/Retry.kt` | `main/java/com/videodyne/Retry.kt` |
| The access key as a header on every request (Android and web) and as `?key=` (Roku) | `public/app.js` | `source/api.brs` | `main/java/com/videodyne/Api.kt` | `main/java/com/videodyne/Api.kt` |
| The watchlist rail and its Add to Watchlist button | `public/app.js` | - gap | - gap | - gap |
| A search box over the library | `public/app.js` | - gap | - gap | - gap |
| The music band under the grid, on its own 24 px scale | `public/app.js` | - gap | - gap | - gap |
| The radio screen: cover art, now playing, live waveform, lyrics | `public/app.js` | - gap | - gap | - gap |
| Next song beside Skip Ads on a music or radio rotation | `public/app.js` | - gap | - gap | - gap |
| The subtitle and audio menu for the file being played | `public/app.js`, `GET /vod/:id/tracks` | - gap: the settings screen carries `subtitleMode`, not this file's tracks | - gap | - gap |
| Playback speed, 0.5x to 2x | `public/app.js` | - stated: a `Video` node has no playback rate (the latency-ceiling bullet) | - gap | - gap |
| Up next in 10s with Play now and Cancel at the end of an episode | `public/app.js` | - gap | - gap | - gap |
| The two channel-assignment switches, `channelOverlap` and `duplicateItems` | `public/app.js` (Setup) | - gap | - gap | - gap |
| Everything the server does before a frame arrives: scan, ad selection, idents, closedown, burned-in subtitles, HDHomeRun, XMLTV, status | `public/app.js` | server; `source/player.brs` plays the result | server; `tv/ui/Screens.kt` plays the result | server; `phone/ui/PhoneScreens.kt` plays the result |
| Setup: libraries, sources, adverts, channels, tools | `public/app.js` | - stated: setup is the web UI's job | - stated | - stated |

### Fixes

| Version | Fix | Roku | Android TV | Android phone |
|---|---|---|---|---|
| Unreleased | Plex channels sit in a block of their own. | no client file named | no client file named | no client file named |
| [0.7.0] 12-23 | The standalone phone layout clears the notch and home bar. | no client file named | no client file named | no client file named |
| [0.7.0] 12-23 | The Android apps build against and target Android 16 (API 36). | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.7.0] 12-23 | Paired devices are named by the client's own model. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.7.0] 12-23 | The Android lint tasks pass without a lint workflow. | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.7.0] 12-23 | The remaining Setup hints and comments name Access. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.7.0] 12-23 | The README's On Demand status row names the phone app. | no client file named | no client file named | no client file named |
| [0.6.4] 12-21 | The Setup screens answer a remote, and the Roku's labels sit in boxes that hold their... | `source/settings.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.6.4] 12-21 | The Android apps say a name lookup failed instead of calling the server unreachable,... | `source/api.brs`, `source/settings_conn.brs` | `tv/java/com/videodyne/ui/Screens.kt`, `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Pairing.kt` | `phone/java/com/videodyne/ui/PhoneScreens.kt`, `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.6.4] 12-21 | A rewound or paused Android channel stays where it was put, and a kept film remembers... | no client file named | `main/java/com/videodyne/DownloadStore.kt`, `tv/ui/Library.kt` | `phone/ui/PhoneDownloads.kt`, `main/java/com/videodyne/DownloadStore.kt` |
| [0.6.4] 12-21 | A phone that changes network no longer keeps the answer it got on the old one. | no client file named | no client file named | no client file named |
| [0.6.4] 12-21 | The client table and four glossary rows name what the tree holds. | no client file named | no client file named | no client file named |
| [0.6.4] 12-21 | The guide's filters are a Back press away on the Roku. | `source/keys.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | Franchise channels. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.5.0] 12-14 | Skip Ads is on the phone. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/java/com/videodyne/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | A skipped break ends on the picture on the TV and the phone, not on the spots. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | A skipped break ends on the picture on the Roku, not on the spots. | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.4.0] 12-12 | The Roku falls back to a preset, and a typed `https://` takes the TLS door. | `source/preset.brs`, `source/api.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.4.0] 12-12 | Skip Ads no longer plays out the rest of the break it just ended. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.3.0] 12-12 | The desktop app can serve the HTTPS door itself. | no client file named | no client file named | no client file named |
| [0.3.0] 12-12 | The television lists the films it keeps and plays them with the server off. | `source/library.brs` | `tv/java/com/videodyne/ui/Library.kt`, `main/java/com/videodyne/KeptRail.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Models.kt` | `main/java/com/videodyne/KeptRail.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Models.kt` |
| [0.3.0] 12-12 | A network's own mark in the corner, instead of its name. | no client file named | no client file named | no client file named |
| [0.3.0] 12-12 | The phone gets a Library tab. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.3.0] 12-12 | A long press on the phone opens the program's sheet. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.3.0] 12-12 | A music feed the catalog ships is listed by what it plays, not under Signature. | `source/guide.brs` | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku channel is a television client, not a channel list. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku channel has the library | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.2.0] 12-08 | A Roku joins with a PIN and carries the server's own switches | `source/settings.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | `roku.zip` is the side-load package - `manifest`, `source/`, `components/` and `image... | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | The Android TV app has the library | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | Skip Ads on the TV | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The desktop window fits the screen it is on. On a 4K television the guide was drawn a... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | TV mode | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The television's own remote drives the guide | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The guide's **Music Videos** chip, on the web and on Android. It lists every music-vi... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The **Android TV app installs on a Fire TV running Android 7.1**. The floor was `minS... | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | **The Roku info bar carried the box's own state and never went away, and On Demand re... | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku channel played a channel's audio over a black screen and then stopped answer... | `components/MainScene.xml` | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku guide's chips could not be reached with the remote. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku channel's picture node is inert now, and its start reports itself. | `components/MainScene.xml` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.2.0] 12-08 | The Roku channel froze with its audio still playing. | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | The Roku channel opened on a channel nobody picked, and the picture still was not on... | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku channel played a channel's audio and never its picture. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | Four strings a viewer reads on the Roku spelled program the British way | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku spun on a film and then sat there. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.2.0] 12-08 | A Roku refused to change channel during an advert break. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku guide still sat in the middle of the screen, with 96 pixels of nothing on ea... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku guide stopped two-thirds of the way down the screen and clipped every title... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | **A Roku listed no channels on a server that had them, and said only that the answer... | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | **A Roku that had just connected still said "No server yet", twice, and the top copy... | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku request that never answered left the screen silent for the rest of the session. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | **A Roku still could not save a server address: the probe asked the transfer for a st... | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku could not reach the server at all: every request was made on the render thread. | `source/net.brs` | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku could not save a server address at all: the first request threw before it was... | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | The OK that dismisses a Roku's keyboard no longer re-opens it. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku typed a server address with `http://` in it and the guide never loaded. | `source/api.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku's settings screen no longer freezes on the keyboard that set the server's addr... | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku whose server works no longer fails on its first tune. | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku that starts but cannot finish loading says which step failed, and where. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku that cannot paint says why instead of standing on its splash image. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku guide's On demand and Settings entries are stops on its strip, not painted l... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku with no server yet shows its settings screen instead of the splash screen. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Android TV app's On demand screen opens the library. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.1.8] 12-06 | A **headless server package** for the Raspberry Pi: `videodyne-server_<version>_arm64... | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A channel started on the phone can be stopped. Its player's transport gains a stop co... | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | The phone app plays a landscape window full screen. Its player pane asked for 16:9 of... | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A PIN that works now says so on both Android apps: the phone returns to its channel l... | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A fresh install of either Android app opens with an empty **Server address** field, and | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.1.7] 12-04 | The Android TV banner has a master, so the one image a client loads that nothing coul... | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.7] 12-04 | An Android guide no longer asks the server for an item that cannot exist: a live chan... | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.5] 12-03 | HTTPS beside the plain LAN port. Point the certificate and key settings at a pair and... | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.1.5] 12-03 | A fifth client: a Roku channel that lists the channels and plays one live (ROKU R1). | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.5] 12-03 | The Android client: the access key leaves a URL, cleartext stops reaching the interne... | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |

## Gaps

Every line names the missing client, the capability it lacks, and the file that holds the reference
implementation. None of these has a reason in `docs/CLIENTS.md`.

### Roku

- **Roku**: keeping a film on the device - the Download action, the On this device rail and the place written back as it plays. Reference `main/java/com/videodyne/DownloadStore.kt` and `phone/ui/PhoneDownloads.kt`.
- **Roku**: the watchlist - the Add to Watchlist button and the rail it feeds. Reference `public/app.js` (`/api/ondemand/watchlist`).
- **Roku**: a search box over the library. Reference `public/app.js`.
- **Roku**: the subtitle and audio menu for the file being played, from `GET /vod/:id/tracks`. Reference `public/app.js`.
- **Roku**: Up next in 10s, with Play now and Cancel, at the end of an episode. Reference `public/app.js`.
- **Roku**: Next song beside Skip Ads on a music or radio rotation. Reference `public/app.js` (`POST /api/channels/:id/next`).
- **Roku**: the music band under the grid and the radio screen's cover art, now-playing text, waveform and lyrics. Reference `public/app.js`.
- **Roku**: the `channelOverlap` and `duplicateItems` switches, so a Roku can send a title to one channel and assign one copy without a browser. Reference `tv/ui/Screens.kt`.

### Android TV

- **Android TV**: the watchlist - the Add to Watchlist button and its rail. Reference `public/app.js`.
- **Android TV**: a search box over the library. Reference `public/app.js`.
- **Android TV**: the subtitle and audio menu for the file being played, from `GET /vod/:id/tracks`. Reference `public/app.js`.
- **Android TV**: playback speed, 0.5x to 2x, kept through a pause. Reference `public/app.js`.
- **Android TV**: Up next in 10s, with Play now and Cancel, at the end of an episode. Reference `public/app.js`.
- **Android TV**: Next song beside Skip Ads on a music or radio rotation. Reference `public/app.js`.
- **Android TV**: the music band under the grid and the radio screen's cover art, now-playing text, waveform and lyrics. Reference `public/app.js`.
- **Android TV**: the `channelOverlap` and `duplicateItems` switches. Reference `public/app.js` (Setup, Channel assignment).

### Android phone

- **Android phone**: the watchlist - the Add to Watchlist button and its rail. Reference `public/app.js`.
- **Android phone**: a search box over the library. Reference `public/app.js`.
- **Android phone**: the subtitle and audio menu for the file being played, from `GET /vod/:id/tracks`. Reference `public/app.js`.
- **Android phone**: playback speed, 0.5x to 2x, kept through a pause. Reference `public/app.js`.
- **Android phone**: Up next in 10s, with Play now and Cancel, at the end of an episode. Reference `public/app.js`.
- **Android phone**: Next song beside Skip Ads on a music or radio rotation. Reference `public/app.js`.
- **Android phone**: the music band under the grid and the radio screen's cover art, now-playing text, waveform and lyrics. Reference `public/app.js`.
- **Android phone**: the `channelOverlap` and `duplicateItems` switches. Reference `public/app.js` (Setup, Channel assignment).

## Needs a ruling

Two of the cells above are absences no line can close with code alone, and one is a deliberate shape
whose reason is not written down where a client reads it:

- **Roku**: playback speed. `docs/CLIENTS.md` says a Roku's `Video` node has no playback rate, which is
  also why the channel carries no latency ceiling. If a speed control is wanted on the Roku it is a
  re-open of the channel at a new position, not a rate; that is the owner's call, not a fix step.
- **Roku**: re-asking the server's name when the device changes network. `docs/FEATURES.md` says it of
  both Android apps only, and `roku/source/settings_conn.brs` re-reads the address when a request fails
  rather than when the network changes. Whether that is the Roku's answer or a gap is not written down.
- **The phone's library grid** is stated in `docs/CLIENTS.md` as deliberate, so it is not a gap - it is
  listed here only because a reader of the matrix will ask.

## What the audit did not check

- No client was built or run: the Android gate needs the SDK and a device, and the Roku gate needs a
  television. `npm test` covers `test/roku-client.test.js` and `test/android-*.test.js`, which read the
  sources; nothing here was seen on a screen.
- `desktop/` was not audited as a client of its own, because `docs/CLIENTS.md` makes it the web UI in a
  window and every row above holds by construction (`desktop/main.js:79`).
- The five Android unit-test classes and the Roku's own cases were not extended: this step writes one
  note and changes no client code.
