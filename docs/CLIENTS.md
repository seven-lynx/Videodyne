# Clients

Five ways to watch, one server. Everything a client needs comes from the HTTP API in
[API.md](API.md); no client talks to the database, the filesystem or ffmpeg.

| Client | Where | Language | Lines | Playback |
|---|---|---|---|---|
| Web UI | `public/` | vanilla JS, no framework and no bundler | 3231 (`app.js`) + 43.0 KB CSS | `hls.js` from `/vendor/`, or native HLS on Safari |
| Android TV / Fire TV | `android/`, the `tv` flavor | Kotlin, Jetpack Compose, Media3 | 1137 in `src/tv` + 3200 shared | ExoPlayer |
| Android (phone) | `android/`, the `phone` flavor | Kotlin, Jetpack Compose, Media3 | 1129 in `src/phone` + 3200 shared | ExoPlayer |
| Desktop | `desktop/`, packaged for Windows, Linux and Raspberry Pi OS | Electron shell + Node supervisor (`embedded.js`, `supervisor.js`) | 964 (818 `main.js`, 65 supervisor, 56 `preload.js`, 25 `connect.html`) | the web UI in a `BrowserWindow` |
| Roku | `roku/` | BrightScript + SceneGraph, no build step and no bundler | 4725 in `source/` (27 files) + 218 in `components/`, and a 12-line manifest | the device's own `Video` node, on the broadcaster's HLS and on the library's own files |

The Android figures are `(Get-ChildItem <dir> -Recurse -Filter *.kt | Get-Content | Measure-Object -Line).Lines`
over `src/tv`, `src/phone` and `src/main`, read on 2026-12-17; `src/test` is 1144 more and is not a client.
The Roku and web figures are the same expression over `roku/source`, `roku/components` and `public/`, read
on 2026-12-17, and the Roku's read again on 2026-12-26.

The web UI is also the setup screen: channels, libraries, presentation, playback, ads, access and
diagnostics all live in it. Every other client carries a settings screen for the server's switches - a phone,
a Fire TV box or a Roku can turn the adverts off without a browser. The Roku channel asks once for the
server address and then joins either with the access key or with the eight characters the server shows in
**Setup ▸ Access ▸ Pair a device**, and keeps both in its own registry (`roku/source/api.brs`); a channel
with no address opens on that screen, with the cursor on **Server address**, and the same list holds the
pairing row. A pairing hands the client a key of its own and leaves a row in **Setup ▸ Access ▸ Paired
devices**; when that row is
removed, the client's next request is a `401` and it pairs again - nothing else changes for it, because a
refused key has always meant exactly that. A client that knows its own model sends it as the pairing's
`name` (Android's `Build.MODEL`, Roku's `roDeviceInfo.GetModel()`), so the row reads the set's name
rather than its user-agent.

**The Android apps carry the free channels.** The starter packs (`docs/STARTER.md`) are also written to
`assets/catalog.json` and shipped inside both APKs, so a television or a phone with no server to reach
is not an empty guide: the guide is the twenty-one public-domain packs, drawn by the same channel page,
the same chips and the same now line it draws a server's channels with. Tapping a channel plays the row
the pinned schedule says is on air, straight from `https://archive.org/download/<id>/<file>` - no
playlist, no encoder and no ffmpeg, which is why the catalog holds no `live` pack. A row's end moves to
the next one. The address is still a deliberate act: the first start asks once (#448) and **Settings**
opens it afterwards, and a server that answers replaces the catalog with its own channels.

## What each client actually calls

Measured from the source, not from intent:

| Route | Web | Desktop | Android TV | Android phone | Roku |
|---|---|---|---|---|---|
| `GET /api/channels` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/epg` | ✓ | ✓ | ✓ (`slim=1`) | ✓ (`slim=1`) | ✓ (`slim=1`) |
| `GET /api/items/:id` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/art/:id` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/ondemand` | ✓ | ✓ | ✓ | - the tab draws rails, and the grid behind a rail's See all is the TV's | ✓ |
| `GET /api/ondemand/rows` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/ondemand/watchlist`, `POST /api/ondemand/watchlist`, `DELETE /api/ondemand/watchlist` | ✓ | ✓ | ✓ | ✓ | ✓ - the film page's button, on the household's list |
| `GET /api/shows/:id` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /api/ondemand/progress`, `GET /api/ondemand/progress` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/ondemand/continue` | ✓ | ✓ | - the Continue shelf is a rail of `/api/ondemand/rows` | - the Continue shelf is a rail of `/api/ondemand/rows` | - the Continue shelf is a rail of `/api/ondemand/rows`, so the one-file read is not asked for |
| `GET /vod/:id/file` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /vod/:id/verdict` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /vod/:id/stream?pos=` | ✓ | ✓ | ✓ | ✓ | - a Roku's player opens neither a response with no length nor a Range, so the channel plays `/vod/:id/file` for every rung |
| `GET /live/:id/index.m3u8` + segments | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /live/:id/stop` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/channels/:id/airing`, `POST /api/channels/:id/skip`, `POST /api/channels/:id/next` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/settings`, `PUT /api/settings` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/scan`, `POST /api/scan` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /api/libraries`, `/api/browse`, `/api/sources` | ✓ | ✓ | - setup | - setup | - setup |
| `GET /api/ads`, `POST /api/ads`, `DELETE /api/ads/:id` | ✓ | ✓ | - setup | - setup | - setup |
| `/api/auth/*` | ✓ | ✓ | ✓ | ✓ | - uses the key |
| `POST /api/pair`, `POST /api/pair/start`, `GET /api/pair/status` | ✓ | ✓ | ✓ | ✓ | - pairs with `POST /api/pair` only; the status answers before a device holds a key |
| `/api/promo/*`, `/api/hw`, `/api/live/*` | ✓ | ✓ | - setup | - setup | - setup |

One rectangle of `-` per client, and one reason each. **Desktop** answers every row the web UI answers,
because the window loads the same pages (`desktop/main.js:80`, in `go`) - a viewing difference between them
is a defect, not a divergence, and the shell's own surfaces (tray, updates, "Install a local build...") are
not client capabilities. **`setup`** is the web UI's job: libraries, sources, adverts and the music channels
are one settings screen on one surface, and a phone or TV copy would be a second screen to keep in step.
The phone's library dashes are the two reads a screen of rails does not need: `/api/ondemand`'s grid is the
TV's, because a phone holds a column of rows and not the grid behind a rail's **See all**, and **a shelf does
not open `/api/ondemand/continue`** - its Continue rail arrives inside `/api/ondemand/rows`, which is why
every client that draws a shelf leaves that read to the browser (`public/app.js:290`). The library itself is
on three clients - the phone's **Library** tab (`phone/ui/PhoneLibrary.kt`, plan `58-anod/a5`), the TV app in
the guide (`tv/ui/Library.kt`, `OdNav`) and the Roku channel (`roku/source/library.brs`).
A `-` without a reason
is the drift this table exists to catch, and `test/roku-client.test.js` fails a tick the channel's own source
does not back.

Both Android flavors carry the access key as a header (`Authorization: Bearer`, `Api.kt:42`) on every
request they make - the JSON API, the HLS playlist and its segments, and each poster - so no URL either
flavor opens contains the key. A typed cleartext `http://` address on the public internet is refused
rather than sent, and an address with no scheme is `http://` on the viewer's own network and `https://`
anywhere else (`Api.kt:201`). `?key=` (`src/auth.js:22`) stays supported, and is the form the Roku
channel uses on every request it makes, because neither a Roku's `Video` node nor its `Poster` can send a
header - the server copies the key onto each segment line for a player that arrives that way
(`src/server.js:855`).
The web UI logs in and holds a cookie, the desktop window carries the key as a header
(`desktop/main.js:75`), and the Roku concatenates it in one helper (`roku/source/api.brs`) and never
writes a URL to a log. The Roku's address row reads the scheme in any letter case and fills in the port a
typed scheme speaks when no port is typed (`roku/source/api.brs`) - the published `8420` for a plain
address, the TLS door `8443` (`src/config.js:151`) for a typed `https://` - so the server's IP alone is
enough, and a beta build can arrive holding the address and the key it was built with
(`roku/source/preset.brs`) - `roku/README.md` has the staging copy that fills it in, and
[CONNECT.md](CONNECT.md) the section a tester is handed.

A name typed with no port on Android or in the desktop window has no door to speak for it, because neither
guesses a port: the address is tried at the TLS door `8443` and then the plain `8420` (`Api.candidates`,
`desktop/address.js`), and the scheme's own default - `443`, which this server never holds - only after both,
for a server behind a proxy. A typed port is the only one tried. The key travels on every try.

Android asks for the guide with `slim=1` (`Api.kt`), which is the same payload with empty fields
removed — the difference between a comfortable and an uncomfortable response on a TV box.

## Keeping a film on each client

Every client that has a library page says what it does about keeping the film, and the answer differs
by platform rather than by intent:

| Client | What keeping a film means |
|---|---|
| Web | **Download** beside the play buttons saves `GET /vod/:id/file?download=1` with the browser's own save dialog (`public/ondemand.js:564`, `src/vod.js:684`). |
| Desktop | The same page in an Electron window, so the same browser save (`desktop/main.js`). |
| Android TV | **Download** in the sheet writes `/vod/:id/file` into the app's own storage, and the **On this device** rail plays it with the server off (`InfoActions.kt:7`, `DownloadStore.kt`). |
| Android phone | The same **Download** chip and the same store, surfaced as the **Downloads** tab (`phone/ui/PhoneDownloads.kt`, `DownloadStore.kt`). |
| Roku | Nothing: a Roku channel has nowhere to keep a film - no writable storage the platform offers a side-loaded channel - so its library page draws no download control (`roku/source/library.brs`). |

A film with no servable file - a starter-pack title, a stream address, a file gone since the scan - is
stamped `file: false` by the catalog, and every client draws the sentence instead of a play or a
download button (#198).

## What the guide does in every client

Every client implements the same shape, because they render the same `/api/epg` answer:

- a Freeview-style grid with a now/next column and poster, plot, cast, year, rating and genres;
- **filter chips**: All / TV / Movies / Music Videos / Radio / Live / Networks / Genres, plus one chip per
  channel group the owner set that owns a channel (a starter pack's group names its channel and adds
  none). Music Videos and Radio ask what the channel carries — the medium the server sends beside the
  kind, which is the kind until a pack declares one — and they are the only two chips a music or radio
  station answers: All, TV, Movies, Live, Networks, Genres, a group and a source reject it. Those two
  chips draw the station page on the band's own 24 px a minute with 15-minute ticks and one now line,
  never on a page with the channel grid; a short OK tunes the station under the cursor and a held OK opens
  the card for the track under the box, the guide grid's own short/hold split;
- **pause and rewind** inside the server's window, with a "return to live" action;
- a **preview** of the channel that is playing, in the guide's header while the guide is up - on the right
  for the two Satellite looks and on the left for the rest, the same window in all of them. OK on a row takes
  the picture full screen and the guide steps out of the way; Back on the guide while a channel plays comes
  back to it. A client that cannot draw the picture in that window shows the whole screen instead;
- an info banner with a progress bar, "N min left", what is next, and how far behind live the viewer is (in fullscreen the info key folds the poster, title and a two-line description of what is airing into that same banner); the state word is the picture's, not the element's — **Tuning…** until a channel's first frame, **Loading…** for a film, **Buffering…** when a picture that has played is waiting, **Paused** only for the viewer's own press (the web and both Android apps; the Roku's banner stays up through the same wait);
- **channel surfing**: number entry, channel up/down, last channel;
- nine themes (Classic, Vintage, 90s, Modern, Aero, Teletext, Synthwave, and two Satellite looks).

The web UI additionally opens a program's card from the guide: a click on a row (or Enter with nothing
playing) shows the channel, title, times, poster and a two-line description over the guide instead of
changing the channel, Enter inside the card watches that program, `Esc` closes it, and the arrows keep
browsing while it is open. It has keyboard control that reads like a set-top box's remote (in fullscreen
`↑`/`↓` change channel and `←`/`→` rewind or fast-forward; with the guide on screen all four arrows browse
it; `−`/`+` volume, `,`/`.` seek, Enter, 0–9, Space, `S` to stop watching, `C` for subtitles, `L`, `F`, `G`,
`[` `]`, `A` for the audio tracks a channel carries and `V` for this player's subtitle list) and an
optional fullscreen-on-select mode.

A live channel's audio is the picture's own list: `A` opens the renditions the master playlist advertises,
the chosen one is heard on the next segment, and the language is posted to `POST /api/channels/:id/track` so a
series starts its next episode on it - a film answers `once` and stores nothing. The answer appears beside the
picture with an **Undo** (`U` or a click), which puts the picture back and, on a series, the language the press
replaced; a press that wrote a series' first choice is undone by forgetting it. `V` opens the subtitles the player itself draws as a list: Off first, then every track the source carries,
the one in force marked, and a row taken switches the picture. The live master carries one `TYPE=SUBTITLES` rendition per text track of the
file airing - a sidecar beside it and every embedded text stream - each cut into WebVTT on the video's own
segment boundaries, so `V` lists a channel's tracks as it lists a film's, and a piece with no text track (an
ident, an advert) draws nothing. `C` stays the server's own subtitle mode, from the next program.

The Roku channel draws the same seven things from the same `/api/epg` answer, with one difference its
remote forces and one the platform adds. **No digit keys**: a Roku remote has `up down left right OK
back replay play rewind fast-forward options`, so a channel number is a dialog opened with **Play**, and
`channelup`/`channeldown` do not exist outside a `TimeGrid` node - which is why the guide is drawn by this
channel rather than handed to one. **The filters are one press away**: Back sends the cursor up to the
chips from any row - `TvNav.guideBack`'s rule on the TV app - and one more leaves the guide, for the
picture when a channel is playing and for the channel itself otherwise; Up from the first channel does
the same, and Rewind / Fast-forward step the filters from anywhere. A chip can never hide On demand and
Settings either: the chips take the width that is left of the two, and the bar scrolls to the chip under
the cursor instead of drawing under them. **A hold is timed**: `onKeyEvent` reports a press and a release and no
repeat count, so a held OK starts a 0.7 s timer, which is how the program sheet and the Skip Ads cut are
reached. Everything else is the shape above: the chips with their counts, the header with poster, `S/E`,
times, year, certificate, genres and cast, the banner with a progress bar and "N min left", number entry,
channel up and down, the previous channel on Replay, the next track of a rotation beside Skip Ads, and the
nine themes as a palette table mirroring
`Themes.kt`. Its library is the TV app's: Home, the two tabs, a rail's See all with its four orders and its
filters, a film's page offering Play from beginning or Resume at mm:ss, and a series with its episodes -
a file plays on the device's own `Video` node and reports its place every ten seconds, so a film watched
here resumes in the browser.

It is side-loaded rather than installed from a store, and it has been run on a Roku: the guide, a channel's
picture, the library and Skip Ads all drew at channel 0.2.12 build 24, with the remote in hand.

A Roku draws its Skip ads pill from the server's `canSkip` alone, outside the banner window, and a short OK
presses it (`roku/source/view_osd.brs`, `player.brs` `skipPillUp()`), so the control is up for the whole of
a break rather than for the five seconds a banner is. The channel prints one line on its console at each
change of that verdict - `[videodyne] skip true` when the server says a break on air may be cut, `false`
when the break ends or is cut - beside the picture's own `[videodyne] live` line, so a session's log says
whether the pill was drawn and when without anyone watching the television. What that log cannot answer is
where the pill landed on the glass: the last reading of it on a device was build 24, and the pill's own
geometry has not been watched since.

## Building and running each one

| Client | How |
|---|---|
| Web | nothing to build — `npm start` serves `public/` from `/` |
| Android | `cd android; ./gradlew :app:assembleTvDebug :app:assemblePhoneDebug` — two APKs, two application ids (`com.videodyne.tv` and `com.videodyne.app`), installable side by side; needs Android 7.1+ |
| Android beta | `cd android; ./gradlew :app:assembleTvBeta :app:assemblePhoneBeta` — the same two apps with the address and the key already inside, passed as `-PvideodyneServer=<url>` and `-PvideodyneKey=<key>`; only this build type carries them, and an address or key already stored on the device still wins. Add `-PvideodyneKeystore`, `-PvideodyneStorePassword`, `-PvideodyneKeyAlias` and `-PvideodyneKeyPassword` to sign it, or the APK comes out unsigned |
| Desktop | `cd desktop; npm install; npm start` — see `desktop/README.md` |
| Roku | side-load it: `node scripts\roku-pack.mjs` writes `roku/roku.zip` and reads it back (Roku wants `/` in the entry paths, so not `Compress-Archive`), then upload that zip at `http://<roku-ip>` with developer mode on - see `roku/README.md` |

## Installing the web UI on a phone

The web UI is also an installable PWA. `public/manifest.webmanifest` is served from
`/manifest.webmanifest` as `application/manifest+json`, declares `display: standalone`, and points at
the 192 px and 512 px icons beside the 180 px `apple-touch-icon` linked from `public/index.html`; the
theme color is `#0a1030`. On iOS Safari, Share > Add to Home Screen opens the guide in its own window
without browser chrome, with the Videodyne icon and title. The manifest and icons live in `public/`,
and the packaging payload stages the same folder for the installers.

## Safari on a phone

The web UI plays live channels natively on Safari (or any browser whose `canPlayType` accepts
`application/vnd.apple.mpegurl`) and builds hls.js only where the element cannot. A library file goes
straight to the element through `/vod/:id/file` or its remux/transcode pipe. The video element carries
`playsinline` and `x-webkit-airplay="allow"`; fullscreen (F) asks the player for element fullscreen and
falls back to `webkitEnterFullscreen()` on iPhone Safari, where the element fullscreen API does not
exist. AirPlay is exposed through the Remote Playback API (`video.remote`), with connect and disconnect
messages in the banner. The password gate uses the server's login form and a same-site cookie; the
eight-character pairing PIN is for the native clients and does not replace the browser login.

Verified here: `npm test` covers the manifest and icons, the standalone metas, the safe-area rules, the
native-HLS preference, the `webkitEnterFullscreen` fallback and the AirPlay attribute. Not verified on
hardware: a real iPhone Safari session playing a library item, entering fullscreen, and sending it to
an AirPlay display could not be run from this Windows machine and remains the phone check.

## Where the clients diverge, and why it matters

- **The API is readable across origins**: `GET /api/*` and `GET /live/*` carry
  `Access-Control-Allow-Origin: *` (`server.js:70`), so an IPTV or web player served from another
  host can read the guide and the streams. Nothing that changes data is opened up.
- **The TV's Skip ads pill is drawn, and has no focus ring of its own.** It stands over the picture for as long
  as a break airs, and a held OK cuts the break. Making it focusable would move the D-pad's Up and Down, which
  change channel, so the ring waits on a ruling instead of taking the arrows from every viewer who never wanted
  the pill. A Roku has no such question: no node in that channel is focusable, and a short OK presses the pill
  there.
- **The TV app starts on the last channel**, like a television, rather than on the guide. **The phone app starts on the list** and tunes only when a channel is tapped, because opening an app is not watching.
- **The TV app has the library, and the guide is what Back returns to.** The toolbar's **▤ On demand** entry
  switches the guide's own screen to the catalog as `/api/ondemand/rows` composes it: a Home screen of
  rails with the hero above them, **Movies** and **TV Shows** as tabs stepped with rewind and skip, a
  **See all** on the info key that opens the grid with its four orders and its filters, a film's own page
  with **Play from beginning** / **Resume at mm:ss** and **Go to Series**, and a series page of seasons and
  episodes. A file plays through `GET /vod/:id/file` or the pipe the verdict names, reports its place to
  `POST /api/ondemand/progress` every ten seconds and on leaving, and a channel that was playing is left
  with `/live/:id/stop` first - so a film watched on the television resumes in the browser. A rewind or a pause
  on a live channel stays where it was put - at 1x, not walked back to live - until the viewer returns to live.
  The cursor is a
  rail and a tile in it (`OdNav`), no digit is a channel number while the library is up, and **Back** goes
  from a title or a series to the list it was opened from and from either list to the guide - two presses,
  with a **Back to guide** chip on the page as well. A film's page carries **Add to Watchlist**, reading
  **Remove from Watchlist** on a saved title: either press writes the household's list through
  `POST` and `DELETE /api/ondemand/watchlist`, and the **Watchlist** rail it feeds is the server's own shelf,
  read back with the rest of the screen rather than kept on the box. The grid's chip row ends in **Search**,
  a pad of letters and digits the remote walks (`OdNav.padRows`); the term travels as the catalog's own `q`,
  and **Nothing matches** is what an empty answer says, with a **Clear** cell putting the shelf back.
- **The TV keeps films too, and the library opens on them.** The sheet offers **Download** as it does on a
  phone, and **On this device** stands above the server's own shelves: a kept film draws the poster saved
  beside it and plays off the disk with the server off, out of on-demand sessions or out of reach, its tile
  saying what it costs and how much of it has been watched (its place is written back to the index as it plays,
  so it resumes where it was left with the server off). A film still arriving is a tile too, its bar the
  bytes that have landed, so a download started on the television is never invisible while it runs. A held
  OK on a kept tile says what a second OK would delete, and the second OK deletes it (`KeptRail`), because
  a box with no phone beside it is still a device whose space fills up.
- **The phone carries the same library, as a fourth tab.** **Library** stacks a screen's rails - Continue
  watching, Recently added, Recently released, the film and series doorways, the genres - one row of posters
  each, from `GET /api/ondemand/rows`; a tile opens the sheet (`GET /api/items/:id`, `/vod/:id/verdict` and the
  viewer's stored place), a series opens its page of seasons and episodes (`GET /api/shows/:id`), and an
  episode opens the same sheet. **Back** walks the tab a page at a time and then leaves it (`PhoneNav`), a film
  started from a tile plays in the pane above with its place written every ten seconds, and leaving the tab
  hands the guide back - so no part of the library stays armed while a channel is on. The sheet of a film or
  an episode carries **Add to Watchlist**, and **Remove from Watchlist** on one already saved: either press
  writes the household's list through `POST` and `DELETE /api/ondemand/watchlist`, the same list the web
  library reads and writes, and the **Watchlist** rail the server folds above the shelves is read again, so
  the saved title stands in it on the way back. A field over the rails narrows the shelves to the titles it
  names as it is typed - a title, its show, its genres or its year, every word of the term landing in one of
  them - says **Nothing matches** when none does, and **Clear** puts every rail back; the field filters what
  the server sent rather than asking it again, because a phone holds a column of rails and no grid. The grid
  behind a rail's
  **See all** is the one library page a phone does not draw.
- **A fifth tab keeps films on the device.** **Downloads** is the one screen that asks the server for nothing:
  a film's sheet offers **Download** beside its play chips (drawn from the same `GET /vod/:id/verdict` answer
  the play chip rests on), and `GET /vod/:id/file` is written into this app's own storage with the poster
  saved beside it, so the film plays with the server off, out of on-demand sessions or out of reach, through
  the same pane and the same ten-second place as a fetched one, written back to the index row so it resumes
  where it was left. A row says what it costs and how much has
  arrived; a file bigger than the free space is refused before a byte is written, a transfer cut off by a
  kill asks for the rest of its part with a `Range` when the tab is opened again, and **Back** leaves the tab
  in one press (`PhoneNav`).
- **The browser keeps a film by saving it.** A film's page in the library carries **Download** beside its play
  buttons: a plain link to `GET /vod/:id/file?download=1`, which answers `content-disposition: attachment` with
  the name the library holds the file under, so the browser saves it rather than opening it. No key rides in
  the link - the page is same-origin and the session cookie is the credential - and the saved film plays with
  the server stopped. A row the catalog stamped `file: false` (a starter-pack item, a stream address, a file
  gone since the scan) draws no play and no download button, only the sentence saying where it can be watched,
  which is #198. The desktop app is this same page, so it keeps a film the same way.
- **A held OK opens the sheet over the guide**, and so does the info key: what the program is (poster,
  `S/E · subtitle`, times, year, certificate, genres, studios, plot, cast) and the actions the server has
  already agreed to, from an `InfoAction` list built out of `/api/items/:id`, `/vod/:id/verdict` and the
  viewer's stored place. A short OK still tunes, a live or closedown row still opens nothing (its `item` is
  the sentinel `0`), and a title with no servable file offers no play button and says so. **On the phone the
  same sheet is a long press** on a guide row or on an On now card, with the actions drawn as chips under the
  metadata; a tap there still tunes, so both apps ask the same question of the same state.
- **Skip Ads is a control over the picture while a break is on air.** The pill is drawn from `canSkip` and
  nothing else (`GET /api/channels/:id/airing`, polled every three seconds while a channel plays), so it can
  never appear over a program or over a channel whose advert switch is off; the press posts
  `/api/channels/:id/skip` and cuts the break for every viewer of that channel. A
  remote with a next key skips without holding anything. **The phone draws the same pill over the picture**,  outside its transport, and a tap cuts the break - the same answer, so a phone and a television cannot
  disagree about whether a break may be cut. On the phone it is a 48 dp button drawn after the transport
  so no panel covers it: in portrait inside the picture pane at its bottom-right corner - the guide is
  below the pane, so a pill against the window would sit over the guide, and the pane's own bounds move
  it with a short pane - and in landscape full screen at the bottom-right of the safe area above the
  navigation bar. **A
  question that fails does not take the pill down**: the last answer stands for one poll plus the request's
  own time and the failure is logged, so a slow or refused request cannot read as "no break". **The last
  seconds of a break stay on screen**: `canSkip` closes two seconds before the break ends on the schedule,
  and every viewer is seconds behind it, so while the picture is still inside the break the pill stays,
  dimmed, reading **Ad break ending**; a press there cannot cut anything and says so. **The web page draws
  it beside the transport as well as over
  the picture**: inside the player box only in the player's full screen, and at the bottom right of the page
  above the keys bar otherwise, so a phone whose browser will not grant element fullscreen still has the
  button. A music or radio rotation adds **Next song** beside it, drawn
  from the same answer's `canNext`, and a next key - or a held OK while no break is on air - cuts every
  viewer of that channel to the next track through `POST /api/channels/:id/next`.
- **The TV app carries no transport bar** - rewind, fast-forward, pause and skip are keys on the remote -
  and its settings screen carries the server's own switches beside the theme, the connection and the
  subtitle mode. A film's info key opens the file's own **Subtitles and audio** menu: **Off**, each
  subtitle the server can serve as WebVTT, and each audio stream the probe found, read from
  `GET /vod/:id/tracks`; choosing a stream re-asks the pipe at the place it left with `audio=` and
  `subs=off` (a direct file's audio is chosen through the player's own track override), and the choice a
  series was being watched with carries into its next episode by language and title rather than by index.
  A channel's info key opens the same two columns without asking the server to draw them: the rows are the
  audio and subtitle renditions the master playlist lists for what is airing, an audio row plays at once
  through the player's track override and posts its language to `POST /api/channels/:id/track`, and the
  banner offers the undo the answer allows - the old language put back when a series stored it, the first
  choice forgotten when nothing was stored. A subtitle row is the player's own text override and is never
  posted, Off clears it, and Back closes the menu with nothing taken.
  A film's rewind and fast-forward keys step its rate through 0.5x, 1x, 1.25x, 1.5x and 2x, the banner says
  the rate, and a pause or a seek keeps it; a live channel's rate is the catch-up band's and never this
  control's. An episode that ends draws a card naming the one after it, with **Play now** and **Cancel**:
  Play starts it with the same voices, subtitle and rate, Cancel keeps the stopped picture, and a film or a
  last episode draws nothing at all (`Episodes.after`). The music and radio channels in the filter stand
  under the grid on their own band - one box per track at the web's 24 px a minute, from the `trk` list the
  guide already answers - and Down past the last row puts the cursor on it, where OK opens the card for the
  half hour that holds the box. A station's picture is the server's own (cover art, now playing, waveform and
  the next lyric line are encoded into it), and the banner names the track and its art beside it.
  The phone's player draws a transport bar instead; a tap is the only thing that draws
  it, in the windowed pane and in fullscreen alike, and an up or down swipe in fullscreen steps to the
  next or previous channel the way the TV's up and down keys do. A film's or a channel's transport carries
  a **CC** chip that opens **Subtitles and audio**: **Off**, each subtitle the source carries and each audio
  stream it lists, from the same answer the television reads - `GET /vod/:id/tracks` for a film, the master's
  renditions for a channel - and a tap on a row takes it; a film re-asks the pipe at the place it left, and a
  channel switches the player's own track, posting only the audio language, with the same undo the television
  offers. The speed chip beside it says the rate in force and one
  press steps 0.5x, 1x, 1.25x, 1.5x and 2x, coming back round to 0.5x past the top; a pause, a seek and a
  source change keep it, and a live channel's rate is the catch-up band's and never the chip's. An episode
  that ends draws a card naming the one after it, with **Play now** and **Cancel**: Play starts it in the same
  pane with the same voices, subtitle and rate, Cancel keeps the stopped picture, and a film or a last episode
  draws nothing (`Episodes.after`, `UpNext.card`). A music or radio rotation adds **Next song** beside the
  break pill, drawn from the same answer's `canNext`, and a tap cuts every viewer of that channel to the next
  track through `POST /api/channels/:id/next`; a refusal says so and hops nothing. The music and radio channels
  stand on a band of their own under the last guide row - one box per track, tapped to tune the channel when it
  is on air and to open the sheet when it is not - and a station's pane names the track playing and the one after
  it (`MusicBand.current`/`next`) with the art the track's item carries; the waveform and the lyric line are
  drawn into the server's own encoded station. Its settings screen carries Setup's two Channel assignment
  rows as well - a title that fits several channels, and one found in two libraries - each writing its one key
  through `PUT /api/settings` and re-reading the guide because both move titles between channels. Setup itself - libraries, sources, adverts, channels and tools - stays the web UI's job,
  which is the one divergence this app keeps (`docs/notes/client-parity-2026-12.md`).
- **The Roku channel plays the file, never the pipe.** Its `Video` node opens a response that carries a
  length and a Range, and nothing else: the `remux`/`transcode` rungs describe the container a browser can
  open, not what a set-top box decodes. So `/vod/:id/file` is fetched for every rung, the verdict's
  `container` becomes the node's `streamFormat`, and the box's own decoder decides. A file it cannot decode
  costs one sentence naming the container and keeps the remote alive, and so does a start that never
  reaches a frame - 25 seconds, then the guide.
- **The Roku's picture carries no latency ceiling.** Its `Video` node has no playback rate to close a gap with, so a missed segment is recovered by re-opening the channel at live (the retry timer) rather than by speeding up; a slow link there reads a rebuffer, not the drift the web and Android players bound. The trade is deliberate: the alternative on a set-top box is a seek that lands on an encoder back at 1x.
- **The desktop app is a shell around the web UI**, not a fourth UI. It can point at another machine's
  server, or carry one itself: `src/server.js` runs as a child of the window (`desktop/embedded.js`),
  on port 8420 or the next free one, and is restarted with a backoff if it dies. Closing the window
  stops that window's own viewer and hides it, and the server keeps airing for the TVs; **Quit** stops it
  and every encoder it started. Leaving the stream is `/live/:id/stop` for this viewer alone, so a TV
  watching the same channel is untouched. Embedded mode is a flag
  in the profile (`"embedded": true`, or `VIDEODYNE_EMBEDDED=1`) until the first-run wizard offers it.
  It answers on every interface only when the wizard's LAN answer asked for one: that answer becomes
  `VIDEODYNE_HOST` (`desktop/embedded.js:31`), widened from the IPv4 wildcard to the dual-stack `::` where
  the machine has one (`desktop/main.js:573`), and the child is handed loopback until then (`src/config.js:127`).
  Fullscreen is always escapable: `Esc` leaves it whether the player asked for it or `F11` did, and the
  window comes back with its title bar and resize border (`desktop/session.js`, `escapeAction`).
  **The window also fits the screen it is on.** The guide, the toolbar and the footer are laid out for
  1920x1080, so a 4K panel would draw every one of them at half the size; the shell zooms the page to the
  1080p layout instead (`desktop/window.js`, `uiScale`), which keeps the type at the panel's own
  resolution because a zoom is a layout scale and not a stretched picture.
  **Videodyne ▸ Fit the screen (1080p)** is the row that turns it off, and `"fit": false` in the profile
  remembers the answer. The app does not change the display mode itself - that is the operating
  system's, and on a Raspberry Pi it is also the cheaper picture while the decoder is software.
  **TV mode** is that window on the whole screen with nothing around it, for a machine that drives one
  television: no title bar, no panel, and **Quit** where the close button would have been - in the guide's
  footer and in the corner of the picture, two presses, the second of which is the same `app.quit()` the
  menu's Quit makes. It is drawn only in TV mode, so a browser tab carries neither the control nor any
  other sign of it, and neither does a desktop window that was only filled to the screen: that one still
  has a title bar, a menu and `Esc`.
- **The desktop app updates itself, and says which copies cannot.** An installed copy reads
  `latest.yml` from the `desktop-v*` releases (`desktop/update.js`): the Windows installer and the Linux
  AppImage replace their own files, while a portable exe and a `.deb`/`.rpm` are told where to download,
  because a portable exe would get a second copy installed beside it and a system package needs root.
  The version it compares is `desktop/package.json`'s, not the server's - no route, no field and no
  database is involved. **Setup ▸ Diagnostics** is the same answer on a screen the guide
  already draws: the sentence, and the one button that follows from it (the four `update:*` channels of
  `desktop/preload.js`), and nothing at all in a browser tab. **Videodyne ▸ Install a local build…** does
  the same thing for a build that has not been tagged yet, which is how a change is reviewed in the
  installed app.
- **The Roku channel is the TV app's behavior on a different remote.** It opens on the guide, with the cursor
  on the channel watched last and nothing playing until one is chosen, and a chosen channel fills the screen
  with the guide one Back away. Up from the first channel puts the cursor in the filter strip -
  Left/Right walk it and Down comes back to the grid - which is how On demand and Settings are reached;
  a held OK opens the sheet over the guide. Two things the remote and the platform force: a Roku remote has
  no digit keys, so number entry is a dialog opened with **Play** (the one input divergence in this table),
  and `channelup`/`channeldown` exist only inside a `TimeGrid`, so the guide is drawn by the channel itself.
  Its library's film page carries **Add to Watchlist**, reading **Remove from Watchlist** on a saved title,
  and the **Watchlist** rail it feeds is the household's list read back from the server - the same button
  and the same rail the web page already had, in the library screen this channel already draws.
  Its library's strip carries a **Search** stop beside the three tabs, reached by Up from the first shelf,
  and the keyboard it opens narrows the grid through the catalog's own `q`; **Nothing matches** is what
  an empty answer says, and **Clear** (or an empty field) restores the shelf.
  Its settings screen carries the same nine themes, the same server switches - Setup's two Channel assignment
  rows included, so a Roku can send a title to one channel and assign one copy without a browser - and the
  same PIN pairing as the TV app's, because a television is a television. The one thing it does that the TV app does not have to is
  the preview: a channel already playing is moved into the guide's header window on the single `Video` node
  rather than a second one a Roku scene will not keep, and returned to the whole screen when the guide
  closes. A box that will not resize a playing node gets the full screen instead - the picture goes back
  there after eight seconds without a frame in the window, the preview stays off for the session, and the
  dev console prints `[videodyne] preview off: ...` with the reason. **Settings ▸ Guide preview** is the row
  that turns it off for good, on a device's own registry rather than the server's switches.
  **Options opens the picture's tracks as a list.** Off comes first, then every subtitle rendition and
  every audio stream the picture carries, the one in force marked `ON`; Up and Down move, OK takes the row
  and closes the list, and Back closes it without changing anything. A film's rows are the file's
  `GET /vod/:id/tracks` answer; a channel's are the renditions its master already names, read from the
  `Video` node's own list of what the player detected, so a switch is never offered for a track the
  player cannot take. A channel whose current piece has no text track lists no subtitle row.
- **A client feature is a server feature only if the API grows.** Adding a control to one client means
  a route in `docs/API.md` and a note in this table; anything else is presentation.
- **The desktop app installs what it is missing, at setup time or later.** The Windows installer asks
  **Full / Lite / Custom** on its own page, after the folder chooser and before it copies anything
  (`packaging/installer.nsh`, electron-builder's `customPageAfterChangeDir`): Full fetches the encoder
  pair, `yt-dlp` and Piper with one voice, each pinned to one immutable release and checked against its
  digest, and a failed download is a Retry/Cancel that finishes the install without that piece. A silent
  install (`/S`, which `desktop/localbuild.js` and electron-updater both run) fetches nothing. **Setup ▸
  Diagnostics** then installs any of the three one row at a time from the same table (`desktop/deps.js`,
  the `deps` bridge of `desktop/preload.js`), and the server restarts so `/api/status` sees it. A browser
  tab draws the same tab with the server's own button (`POST /api/tools/<id>/install`, `docs/API.md`): it
  fetches the same pinned, digest-checked build into the server's config folder, which is the machine that
  plays, and nothing restarts because the server adopts what landed. A desktop window pointed at another
  machine gets that button and never the shell's, because the shell would install beside a server that
  never sees it.
- **The desktop window can serve the HTTPS door itself.** The shell supervises its own server, so a
  household that wanted `VIDEODYNE_TLS_CERT`/`_KEY`/`_PORT` had to quit the app and run the server by
  hand, and the phone then met `https://<name>:8443` with nothing listening. **Setup ▸ Access** now
  carries the switch, the two paths (defaulting to the profile's own `tls` folder, picked with **Choose…**
  or revealed by **Open the tls folder**) and the port: the shell hands the pair to the child it supervises
  and restarts it only when the pair or port it would be handed changed, so the second listener is the
  app's own (`desktop/tls.js`). A pair it cannot read leaves the switch off and names the file instead of
  stopping the server, and a key that does not match its certificate stays the server's error at
  start-up, in its log - the shell does not parse certificates and does not claim to. A browser tab,
  a container and a headless server keep the three names in `.env` (`docs/ENVIRONMENT.md`).
