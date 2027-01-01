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

A cell names a file and not a control's reach, which is a different claim: `Skip Ads` had a file in
all four columns on 2026-12-25 while the TV and the Roku drew the pill inside the info banner, gone five
seconds after a key. Where a control can be drawn and not pressed, `## Reach` carries the verdict and
this table keeps the file.

The last two rows were added 2026-12-26 with `07-atrk/07-a4`, after the owner put the audio switcher on
every client and asked for a subtitle list key: the web is the first implementation, and the three
client lines under `## Gaps` name the files each will touch. The rest of this page is the 2026-12-25 audit.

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
| The watchlist rail and its Add to Watchlist button | `public/app.js` | `source/library.brs` | `tv/ui/Library.kt`, `main/java/com/videodyne/Api.kt` | - gap |
| A search box over the library | `public/app.js` | `source/library.brs`, `source/lib_keys.brs` | `tv/ui/Library.kt`, `main/java/com/videodyne/OdNav.kt` | - gap |
| The music band under the grid, on its own 24 px scale | `public/app.js` | `source/view_guide.brs`, `source/guide.brs` - the band is the bottom of the channel list, since a 1080 grid has no room under it | `tv/ui/Screens.kt`, `main/java/com/videodyne/Models.kt` | - gap |
| The radio screen: cover art, now playing, live waveform, lyrics | `public/app.js` | `source/player.brs` - the server's own encoded picture, played like any channel | `tv/ui/Screens.kt` (the banner; the picture is the server's) | - gap |
| Next song beside Skip Ads on a music or radio rotation | `public/app.js` | `source/player.brs`, `source/view_osd.brs` | `tv/ui/Screens.kt`, `main/java/com/videodyne/Api.kt` | - gap |
| The subtitle and audio menu for the file being played | `public/app.js`, `GET /vod/:id/tracks` | `source/player.brs`, `source/view_osd.brs` - over `/vod/:id/hls/master.m3u8`, which now carries the choice | `tv/ui/Screens.kt`, `main/java/com/videodyne/Vod.kt` | - gap |
| A channel's audio tracks switched while it plays, the language stored on the series, and the undo | `public/app.js`, `public/player-tracks.js`, `POST /api/channels/:id/track` | - gap | - gap | - gap |
| A key that opens this player's own subtitle list: Off, each track, the one in force marked | `public/app.js`, `public/player-tracks.js`; live tracks come from the master's `TYPE=SUBTITLES` renditions (`src/broadcaster.js`, `src/streams.js`, `src/webvtt.js`) | - gap | - gap | - gap |
| Playback speed, 0.5x to 2x | `public/app.js` | - stated: a `Video` node has no playback rate (the latency-ceiling bullet) | `main/java/com/videodyne/LiveRules.kt`, `tv/ui/Screens.kt` | - gap |
| Up next in 10s with Play now and Cancel at the end of an episode | `public/app.js` | `source/player.brs`, `source/view_osd.brs`, `source/library.brs` - the card stands until it is answered, no countdown | `tv/ui/Screens.kt`, `main/java/com/videodyne/Models.kt` | - gap |
| The two channel-assignment switches, `channelOverlap` and `duplicateItems` | `public/app.js` (Setup) | `source/settings.brs`, `source/settings_act.brs` | `tv/ui/Screens.kt`, `main/java/com/videodyne/Models.kt` | - gap |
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
| [0.6.4] 12-21 | The Setup screens answer a remote, and the Roku's labels sit in boxes that hold. | `source/settings.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.6.4] 12-21 | The Android apps say a name lookup failed instead of calling the server. | `source/api.brs`, `source/settings_conn.brs` | `tv/java/com/videodyne/ui/Screens.kt`, `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Pairing.kt` | `phone/java/com/videodyne/ui/PhoneScreens.kt`, `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/AppVm.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.6.4] 12-21 | A rewound or paused Android channel stays where it was put, and a kept film. | no client file named | `main/java/com/videodyne/DownloadStore.kt`, `tv/ui/Library.kt` | `phone/ui/PhoneDownloads.kt`, `main/java/com/videodyne/DownloadStore.kt` |
| [0.6.4] 12-21 | A phone that changes network no longer keeps the answer it got on the old one. | no client file named | no client file named | no client file named |
| [0.6.4] 12-21 | The client table and four glossary rows name what the tree holds. | no client file named | no client file named | no client file named |
| [0.6.4] 12-21 | The guide's filters are a Back press away on the Roku. | `source/keys.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | Franchise channels. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.5.0] 12-14 | Skip Ads is on the phone. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/java/com/videodyne/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | A skipped break ends on the picture on the TV and the phone, not on the spots. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.5.0] 12-14 | A skipped break ends on the picture on the Roku, not on the spots. | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.4.0] 12-12 | The Roku falls back to a preset, and a typed https:// takes the TLS door. | `source/preset.brs`, `source/api.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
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
| [0.2.0] 12-08 | The side-load package is the manifest, source/, components/ and images/. | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | The Android TV app has the library | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | Skip Ads on the TV | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The desktop window fits the screen it is on. On a 4K television the guide was drawn. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | TV mode | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The television's own remote drives the guide | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The guide's **Music Videos** chip, on the web and on Android. It lists every. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The **Android TV app installs on a Fire TV running Android 7.1**. The floor was. | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | **The Roku info bar carried the box's own state and never went away, and On Demand. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku channel played a channel's audio over a black screen and then stopped. | `components/MainScene.xml` | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku guide's chips could not be reached with the remote. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku channel's picture node is inert now, and its start reports itself. | `components/MainScene.xml` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.2.0] 12-08 | The Roku channel froze with its audio still playing. | `manifest` | `../build.gradle.kts` | `../build.gradle.kts` |
| [0.2.0] 12-08 | The Roku channel opened on a channel nobody picked, and the picture still was not. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku channel played a channel's audio and never its picture. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | Four strings a viewer reads on the Roku spelled program the British way | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku spun on a film and then sat there. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.2.0] 12-08 | A Roku refused to change channel during an advert break. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku guide still sat in the middle of the screen, with 96 pixels of nothing on. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Roku guide stopped two-thirds of the way down the screen and clipped every. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | **A Roku listed no channels on a server that had them, and said only that the. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | **A Roku that had just connected still said "No server yet", twice, and the top. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku request that never answered left the screen silent for the rest of the session. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | **A Roku still could not save a server address: the probe asked the transfer for a. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku could not reach the server at all: every request was made on the render thread. | `source/net.brs` | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku could not save a server address at all: the first request threw before it. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | The OK that dismisses a Roku's keyboard no longer re-opens it. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku typed a server address with http:// in it and the guide never loaded. | `source/api.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku's settings screen no longer freezes on the keyboard that set the server's. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.2.0] 12-08 | A Roku whose server works no longer fails on its first tune. | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku that starts but cannot finish loading says which step failed, and where. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | A Roku that cannot paint says why instead of standing on its splash image. | no client file named | no client file named | no client file named |
| [0.2.0] 12-08 | The Roku guide's On demand and Settings entries are stops on its strip, not painted. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | A Roku with no server yet shows its settings screen instead of the splash screen. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.2.0] 12-08 | The Android TV app's On demand screen opens the library. | `source/library.brs` | `tv/ui/Library.kt` | `phone/ui/PhoneLibrary.kt` |
| [0.1.8] 12-06 | A **headless server package** for the Raspberry Pi:. | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A channel started on the phone can be stopped. Its player's transport gains a stop. | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | The phone app plays a landscape window full screen. Its player pane asked for 16:9. | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A PIN that works now says so on both Android apps: the phone returns to its channel. | no client file named | no client file named | no client file named |
| [0.1.8] 12-06 | A fresh install of either Android app opens with an empty **Server address** field, and | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.1.7] 12-04 | The Android TV banner has a master, so the one image a client loads that nothing. | `source/player.brs`, `source/keys.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.7] 12-04 | An Android guide no longer asks the server for an item that cannot exist: a live. | `source/guide.brs`, `source/view_guide.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.5] 12-03 | HTTPS beside the plain LAN port. Point the certificate and key settings at a pair. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |
| [0.1.5] 12-03 | A fifth client: a Roku channel that lists the channels and plays one live (ROKU R1). | `source/player.brs` | `tv/ui/Screens.kt` | `phone/ui/PhoneScreens.kt` |
| [0.1.5] 12-03 | The Android client: the access key leaves a URL, cleartext stops reaching the. | `source/api.brs`, `source/settings_conn.brs` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` | `main/java/com/videodyne/Api.kt`, `main/java/com/videodyne/Pairing.kt` |

## Reach

**A cell above answers "does a file name this"; this table answers "can a person press it".** The two
are not the same claim, and the December matrix treated them as one: `Skip Ads` had a file in every
column while the TV and the Roku drew the pill inside the info banner, so the control was on screen for
five seconds after a key and beyond reach for the rest of the break. A capability that exists and cannot
be reached is not parity, and an audit that only asks for a filename will keep saying it is.

Every cell opens with the verdict, then names the file: `reach:` is on screen and pressed without
opening another screen, `hidden:` is drawn but only while the surface the cell names is up, and
`absent:` is not drawn at all, with its reason under `## Gaps` or `## Needs a ruling`.

Measured 2026-12-28 from `main` at `b2b348a`.

| Control | Web | Roku | Android TV | Android phone |
|---|---|---|---|---|
| Skip Ads while a break airs | `reach:` `public/app.js` - a button over the picture for as long as the server says the break may be cut, and the same two buttons again at the bottom right of the page outside the player box, which is the copy a phone sees when its browser refuses element fullscreen (203/01) | `reach:` `source/view_osd.brs`, `source/keys.brs` - drawn top right outside the banner, pressed with OK or the held OK | `reach:` `tv/ui/Screens.kt` - over the picture from `SkipPill.visible`, pressed with the held OK; it has no focus ring of its own (`## Needs a ruling`) | `reach:` `phone/ui/PhoneScreens.kt` - a tappable pill outside the transport, already matching the web; asked at a tune and a resume as well as on the loop (203/02) |
| Next song while a rotation airs | `reach:` `public/app.js` | `hidden:` `source/view_osd.brs` - inside the banner, so five seconds after a key | `hidden:` `tv/ui/Screens.kt` - inside the banner, the same window | `reach:` `phone/ui/PhoneScreens.kt` - drawn beside Skip Ads, outside the transport |
| The info banner itself | `reach:` `public/app.js` | `reach:` `source/view_osd.brs` | `reach:` `tv/ui/Screens.kt` | `reach:` `phone/ui/PhoneScreens.kt` |

## Gaps

Every line names the missing client, the capability it lacks, and the file that holds the reference
implementation. None of these has a reason in `docs/CLIENTS.md`.

### Android TV

- **A channel's audio switch and the subtitle list.** `main/java/com/videodyne/AppVm.kt` holds `onKey` and the
player's state, `tv/ui/Screens.kt` draws the list over the picture and the banner's one line, and the language
is posted through the `Api` class the file already uses; a film's own menu in the same two files is the shape
to follow (`vodMenuCol`, `vodMenuAudio`). The reference is `public/player-tracks.js`.

Every Android TV line the audit found is closed in `139-tv-parity-fixes`; the one it keeps is stated in
`docs/CLIENTS.md`. The two rows this page gained on 2026-12-26 are not among them.

### Android phone

- **A channel's audio switch and the subtitle list.** `main/java/com/videodyne/AppVm.kt` for the state and the
post, `phone/ui/PhoneScreens.kt` for the pane's own list and label - the phone draws a transport bar rather
than keys, so the cycle is a chip there. The reference is `public/player-tracks.js`.

Every Android phone line the audit found is closed in `140-phone-parity-fixes`; the one it keeps - the grid
behind a rail's **See all** - is stated in `docs/CLIENTS.md`.

## Needs a ruling

Two of the cells above are absences no line can close with code alone, one is a deliberate shape whose
reason is not written down where a client reads it, and one has now been ruled on and stays absent:

- **Roku**: a film kept on the device - the Download action, the On this device rail and the place
  written back as it plays, which the reference holds in `main/java/com/videodyne/DownloadStore.kt` and
  `phone/ui/PhoneDownloads.kt`. **Ruled on 2026-12-25**: not built. A Roku's writable storage is a small
  volatile cache with no durable home for a film, so the gap is accepted rather than closed.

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
