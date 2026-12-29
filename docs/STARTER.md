# Signature channels

A first run should have something to watch before a library is added. The starter catalog is that
content: a curated allowlist of public-domain and Creative Commons programs on archive.org, plus the
24/7 channels their own owners run, held as data in `src/starters/` and validated by a tool. The guide
calls the set **Signature** - the channels Videodyne signs its name to - while the code and this page
keep the older word: a pack is `libraries.type='starter'`, its path is `starter://<id>`, and each one
lives in `src/starters/`. Nothing is downloaded - a starter item's `path` is the archive.org URL
itself, and a live pack is a stream URL, both of which the broadcaster already knows how to read
(`docs/BROADCAST.md`).

The catalog is data, not a search. archive.org is a host, not a rights clearing house: a collection
holds whatever its uploaders put there, including restorations of films that are public domain in
their original form and copyrighted in the transfer. An allowlist with a recorded basis per row is
the only version of this that can be defended.

**A pack is a channel, not a shelf.** The On Demand catalogue leaves `starter` libraries out: its rows
are archive.org URLs, and `/vod/` serves a path inside a library root, so a pack row would be a card
with no plot, no verdict and no Play. A pack's films and episodes are watched on the channel they air
on, or in the app that carries its own catalog (`The catalog a client carries`, below) - never as an
on-demand title the server cannot hand over a byte of.

## The packs

| Pack | Channel | Type | Rows | Basis | Source |
|---|---|---|---|---|---|
| `dragnet` | Dragnet | tv | 20 | `pd-us` | `classic_tv` |
| `hillbillies` | The Beverly Hillbillies | tv | 19 | `pd-us` | `classic_tv` |
| `ozzie` | Ozzie and Harriet | tv | 23 | `pd-us` | `classic_tv` |
| `b-movie-bunker` | B-Movie Bunker | movies | 16 | `pd-us` | `feature_films` |
| `night-customers` | Night Customers | movies | 15 | `pd-us` | `feature_films` |
| `prelinger-reel` | Prelinger Reel | clips | 25 | `pd-us` | `prelinger` |
| `old-time-radio` | Old-Time Radio | talk_interviews | 22 | `pd-us` | `oldtimeradio` |
| `lone-ranger` | The Lone Ranger | tv | 9 | `pd-us` | `classic_tv` |
| `silent-era` | Silent Era | movies | 8 | `pd-us` | `silent_films` |
| `lone-star-westerns` | Lone Star Westerns | movies | 15 | `pd-us` | `feature_films` |
| `superman-cartoons` | Superman Cartoons | clips | 12 | `pd-us` | `animationandcartoons` |
| `radio-comedy` | Radio Comedy | talk_interviews | 12 | `pd-us` | `oldtimeradio` |
| `flash-gordon` | Flash Gordon | tv | 8 | `pd-us` + `pdMark` | `classic_tv` |
| `commercial-break` | Commercial Break | clips | 33 | `pd-us` + `pdMark` | `classic_tv_commercials` |
| `sherlock-holmes` | Sherlock Holmes | tv | 22 | `pd-us` | `classic_tv` |
| `robin-hood` | The Adventures of Robin Hood | tv | 20 | `pd-us` | `classic_tv` |
| `cliffhanger` | Cliffhanger | clips | 36 | `pd-us` | `serials` |
| `slapstick` | Slapstick | clips | 23 | `pd-us` | `silent_films` |
| `midnight-gothic` | Midnight Gothic | movies | 15 | `pd-us` | `feature_films` |
| `screwball` | Screwball | movies | 15 | `pd-us` | `feature_films` |
| `matinee` | Matinee | movies | 15 | `pd-us` | `silent_films` |
| `nasa` | NASA TV | live | - | `us-gov` | `youtube.com/@NASA/live` |
| `filmrise` | FilmRise Television | live | - | `official` | `youtube.com/@FilmRiseTelevision/live` |
| `the-bill` | The Bill | live | - | `official` | `youtube.com/@TheBillOfficial/live` |
| `nuclear-blast` | Nuclear Blast | live | - | `official` | `youtube.com/@NuclearBlastRecords/live` |
| `spinnin-records` | Spinnin' Records | live | - | `official` | `youtube.com/@SpinninRecords/live` |
| `hospital-records` | Hospital Records | live | - | `official` | `youtube.com/@hospitalrecords/live` |
| `fixt` | FiXT | live | - | `official` | `youtube.com/@FiXT/live` |
| `ninja-tune` | Ninja Tune | live | - | `official` | `youtube.com/@NinjaTune/live` |
| `state-of-trance` | A State of Trance | live | - | `official` | `youtube.com/@astateoftrance/live` |
| `anjunadeep` | Anjunadeep | live | - | `official` | `youtube.com/@anjunadeep/live` |
| `corgi-records` | Corgi Records | live | - | `official` | `youtube.com/@CorgiRecords/live` |
| `nightride-fm` | Nightride FM | live | - | `official` | `youtube.com/@NightrideFM/live` |
| `lofi-girl` | Lofi Girl | live | - | `official` | `youtube.com/@LofiGirl/live` |
| `bootleg-boy` | The Bootleg Boy | live | - | `official` | `youtube.com/@thebootlegboy/live` |

A `tv` pack is one show, played in manifest order; a `movies` or `clips` pack is a pool, shuffled.
Both become exactly one channel, because a pack is a library whose channel is its own group - the
existing inference in `src/channels.js` does that work, and `docs/CHANNELS.md` explains why these
channels sit outside the roster. Concretely, adding a pack writes a `libraries` row whose
`channel_group` is the pack's name and whose `group_mode` is `single`; the scan then only folds the
manifest into items (`src/starter.js`), so nothing in the catalog has to know what a channel is. Each
item's `runtime` is the manifest's own, so a first boot schedules without asking archive.org anything.

The seven packs after `commercial-break` are `optIn` for a reason of their own: they are a second
shelf, not a first-run necessity, so a first boot seeds the fourteen core packs and only offers these.
That keeps an upgrade from growing a library nobody asked for while still making the classics one
click away on the Libraries tab.

That group names the channel and is not a chip of its own: the guide's chips are categories, and a chip
per pack would be a row of tabs holding one channel each, beside the TV or Movies chip that already
lists it. Every pack is under one chip for the whole set instead - **Signature**, the channels that came
with Videodyne - so a guide with packs can filter to them without a tab each (`docs/CHANNELS.md`).

A `talk_interviews` pack is the same idea with spoken-word rows: one shuffled station named after the
pack, playing one episode at a time. Its rows are MP3s rather than MP4s, which is where an audio pack
differs - `src/archive.js` picks the playable audio copy (the longest derivative, never a lossless
`.flac`) instead of the video one.

When ad breaks are switched on, these channels take them like any other: a `tv` or `movies` pack breaks
mid-program, a `clips` pack after each half-hour rotation, and a `talk_interviews` pack between two
episodes. Nothing airs until the owner switches ad breaks on and adds a pack, a folder or a link, so a
first boot is still advert-free (`docs/ADPACKS.md`).

Twenty-one packs have no catalog inside them: a **live** pack is a single stream URL with nothing
pinned. Its sync writes one `live_streams` row - the row a pasted YouTube link writes - so
`syncLiveChannels` makes the channel, `/api/epg` gives it a rolling two-hour entry, and the stream check
marks it dead rather than airing a test card. `yt-dlp` is what turns the URL into something ffmpeg
opens, so on a host without it the channel is listed and plays nothing. All twenty-one are `optIn`: a
first boot seeds the core archive packs and only offers these, because nothing about a live feed can
be proved offline. The seven optional archive packs above are `optIn` for a different reason - a second
shelf, not a first-run necessity - and are offered on the same table.

`nasa` is the oldest of them and the reference for the rest: a relay of NASA's own channel, kept because
the agency retired the HLS feeds it used to publish (`ntv1`, `ntv2` and `ntv3` all stopped answering on
2026-11-29). The twenty beside it are the same act on feeds verified live - two film and television
feeds (**FilmRise Television**, **The Bill**) and eighteen music feeds run by the labels, stations and
curators themselves (**Nuclear Blast**, **Spinnin' Records**, **Hospital Records**, **FiXT**, **Ninja
Tune**, **A State of Trance**, **Anjunadeep**, **Corgi Records**, **Nightride FM**, **Lofi Girl**, **The
Bootleg Boy**, and Rhino's seven themed stations, **The 70s Station** through **The Soft Rock
Station**). Each is one channel under its own name, and the name says whose feed it is before a
viewer adds it. A live pack names a channel rather than a program: the stream it holds is whatever
the owner is running when you tune in, and its `verified` date says when the feed last answered, not
what it was airing.

Fourteen of the twenty-one carry the channel's own `/<handle>/live`, which follows that channel through
every broadcast. The seven Rhino station packs are the ones that cannot: RHINO runs several themed stations
at once and `/live` resolves to only one of them, so each carries that station's own live stream instead
- verified on 2026-12-05, when every one of those addresses answered as RHINO's own. The cost is
asymmetry: a channel feed outlives anything it airs, while a station's stream is an id that a restarted
loop replaces, so that row has to move with it. `node tools/starter.mjs --live` is what reports the
difference, and it reads the station form exactly as it reads a feed.

Eighteen of the twenty-one name what they carry: `medium: 'music'` on the music feeds above, which is what
tells the guide to list the channel under **Music Videos** instead of **Signature** (`docs/CHANNELS.md`).
The field is the pack's, not a guess from the name: a channel's medium decides which chip lists it, and a
feed called *Lofi Girl* could as easily be talk. NASA TV and the two film and television feeds declare
nothing, because a television feed's medium is its kind and **Live** already lists it, and neither does a
stream the owner pastes - so a link added by hand keeps the shelf it always had.

## What a basis means

| Basis | What it claims | What it requires |
|---|---|---|
| `pd-us` | the work is in the public domain in the United States (usually never renewed, or published without notice) | a plain transfer: never a "restored", "colorized", "HD" or "4K" upload, which is a new derivative work |
| `cc-by` | the rights holder released it under Creative Commons Attribution | the credit travels with the work, so the row's description carries it |
| `us-gov` | a work of the US federal government | nothing beyond keeping the source named |
| `artist-permitted` | the performer or label permits the recording to be shared | the permission's terms, which the row's description states |
| `official` | the pack relays a 24/7 live feed that the channel's own owner publishes - a studio, label, station, show or curator | that it is that owner's own stream: nothing is extracted, nothing is re-published, and the channel is answerable for the rights in what it airs |

A pack whose rights rest on the item rather than on a series-wide claim sets `pdMark: true`. The
validator then requires every row's item to carry a public-domain mark or CC0 in its own
`licenseurl`, and a row without one fails instead of shipping - because "it is in a public-domain
collection" is not evidence. The two gated packs on the shelf (`flash-gordon` and `commercial-break`)
are held that way.

The claim is per row, and `test/starter.test.js` refuses a row with no basis, a public-domain row
whose name or file looks like a restoration, any pack under three quarters of an hour of material,
and a second row for a work another pack already airs - whichever address that row came from. A
`live` pack has no rows to add up, so that last rule has nothing to say about it - what
it has instead is a URL that must be one, an `optIn` mark that keeps it off a first boot, a `medium` when
the feed is a music station, and `node tools/starter.mjs --live` to ask whether the feed is airing right now.

## What is deliberately not here

- **Family Guy and The Simpsons.** Neither is public domain and neither has an official free feed.
  Disney+ runs a 24/7 *Simpsons* stream and Family Guy lives on Hulu and Disney+; a marathon of
  either is a marathon of copies the user already owns, through a folder or a media server.
- **Official uploads.** Bob Ross and Mystery Science Theater 3000 both publish full episodes, but
  reading them means extracting the video - a `watch?v=` address, pulled down and re-served - which is
  outside YouTube's terms. So a channel of uploads is a `youtube` library the viewer adds by hand,
  never a pack (see below). What a pack *can* be is a channel's own live feed: a URL, relayed while the
  rights holder airs it, never a copy. That is what the twenty-one `live` packs are, and what they carry is
  a feed's address rather than a video's: a channel's own `/<handle>/live`, or - where a channel runs
  several 24/7 stations and `/live` names only one - that station's own live stream. Each is added only if
  the owner asks for it (`optIn`) - the same act as pasting a YouTube live link, and a `watch?v=` address
  here is a stream that happens to be one, never an upload. A `youtube_games` library is the replay
  version of that choice:
  the same official channel, filtered to uploads of 40 minutes or more, stored as films.
- **Live NFL games as a pack.** There is no free, legal, DRM-free feed of every game. The NFL's own
  free channels carry shows, replays and highlights, not live games; the games are over-the-air or
  paid and DRM-protected. A legally free Twitch channel can be added as a Live TV source, and an
  official YouTube channel of full games can be added as a `youtube_games` library - both are the
  owner's choice, not a pack. A pack that relayed a game would be an unlicensed re-stream.
- **Any DRM service.** No subscription, no player-only feed, no token.
- **Restored or colorized transfers**, for the reason in the table above.
- **Scheduled music.** A music *manifest* needs a `track` decision this catalog cannot make for the
  viewer, and a music library the user already has does that better; the archive's audio items are used
  here for spoken-word programs only. A **live** music channel has no such decision to make:
  `kind='live'` goes to `openLive` (`src/broadcaster.js:193`) and never reaches the track picker, so
  eighteen of the live packs are music.
- **A music-video pack.** The MTV-shaped channels - one video per song, a presenter between them - are
  not the rights holders' own YouTube feeds: they run as free FAST channels, and a pack pinning one
  broadcaster's HLS endpoint would rot the week it changed. Those belong through the Channels tab's
  *Music channels (iptv-org)* suggestion (`LIVE_PRESETS` in `src/server.js`), which is health-checked
  like any other community list. A live music pack is the label's own stream, which is a different
  thing and does not pretend otherwise - and the label's own *themed station* is that same thing again:
  Rhino runs 24/7 loops over its own catalog, so its seven themed stations - `Rhino · The 70s Station`
  through `Rhino · The New Wave Station` - are live packs and not the FAST endpoint this paragraph
  refuses. A music-video *channel* is a third thing, and the section below
  is it: a curator's own channel offered for the owner to add, read at runtime, never pinned here - and a
  **playlist** the owner pastes is that same thing in the shape such a rotation usually travels in, added
  the same way and pinned no more than a channel is.

## A YouTube channel, opt-in

A pack is a file in this repository; a channel is read at runtime, so it is not a pack and never arrives
on a first boot. On the Libraries tab, paste a channel URL (`https://www.youtube.com/@name`) and add it
as a **YouTube channel**: `POST /api/libraries {type: 'youtube', path: <url>}`. The scan asks
`yt-dlp --flat-playlist` what the channel holds and stores each upload as `yt:<videoId>` - an address,
not a copy - and when one airs its link is resolved with yt-dlp and cached for as long as the link lasts
(`src/youtube.js`). The stream plays from YouTube; nothing is downloaded to disk.

Tick **Full-length videos only** and the library is `youtube_games` instead: the same listing, but
uploads shorter than 40 minutes are dropped and the rest are stored as films with their upload date,
newest first. That is what turns an official channel of full games into a replay channel rather than a
shuffle of highlights. The minimum is a scanner option (`src/youtube.js`), not a setting: a channel that
posts no long video is left as it was, with the scan saying why.

Filing that same paste under one of the guide's own music genres makes it a **music video channel**
instead. On the Channels tab, `POST /api/music/channels {url, genre}`
takes a channel page **or a playlist** and adds it as a `youtube_music` library (`src/music.js`). A
playlist is the shape a 24/7-style rotation usually travels in - a curator's queue kept on YouTube - so
this is how one is rebuilt here without relaying anybody's stream: it is still an address read at scan
time and never a copy, and its videos land on that genre's channel with the Artist - Title lower-third,
and with the pop-up facts (POP) a music video already gets. The genre has to be one `MUSIC_FAMILIES`
names, or the videos fall to the catch-all and the owner is offered a channel that never fills.

A listing that comes back empty, a channel yt-dlp cannot read and a missing yt-dlp all leave the
library as it was and say so in the scan, because "every video was deleted" and "a sign-in wall" look
identical from here.

What that means for the license: an upload is not public domain by being on YouTube. The table above is
what this catalog vouches for. An official channel of a program you already own, or an uploader who
publishes under Creative Commons, is the viewer's own call, and it has to be theirs because nothing here
can check it. Reading a channel means yt-dlp and YouTube's terms, and the library is off until somebody
adds one - that is the whole of the opt-in.

## Music video channels, opt-in

The Channels tab offers one music-video channel for every genre the roster names (`src/music.js`),
each naming the curator it reads: UKF for drum & bass, NewRetroWave for synthwave, Motown
for R&B, Blue Note for jazz, and so on.
Press Add and the row becomes a `youtube_music` library - the same listing as a YouTube channel, stored as
`musicvideo` items under the genres the row carries, with the artist taken out of the upload title.
Playback is the same resolve-as-it-airs path, so nothing is downloaded and no disk is used, and
`src/channels.js` files the videos on that genre's brand in the 5xx band by itself (Hallyu, Sublevel,
Shinkansen...). Three of the 31 rows are a **playlist** rather than a channel page - Night Out, Tripping
and Chilling - because a rotation that only exists as somebody's queue on YouTube has no handle of its own
to read. Each one still names the genre a family's tags carry, so it adds no brand and no dial, and each
airs as a **channel of its own** (Night Out, Tripping, Chilling) rather than as more videos on Strobe,
Sublevel and Haze: the row's `channel` is claimed by `addMusicChannel` (`createCustomChannel`), which is
also why the three are added once on the upgrade that brings them and a removed one stays removed.

That is why the offer is not a pack. A pack pins addresses and the app vouches for them; a music-video
channel is a curator's own feed read at runtime, which is what the *Add a YouTube channel* form already
does by hand. The offer only saves the viewer from finding the address, and it names whose channel or
playlist it is before they add it. Nothing else is seeded, nothing else is on by default, and no row can
file a video under a genre the roster never named: the route takes an id, not a URL (`docs/API.md`). The
seed writes rows and fetches nothing, so a first boot still never waits on a request (`src/music.js`,
`seedPlaylistChannels`).

Two things it does not claim. There is no "highest rated playlist" - YouTube publishes no rating for one -
and a playlist id is not a handle a person can read: a row points at one only where the rotation has no
channel of its own, its `verified` date is the day that page last answered, and `node tools/music.mjs`
re-reads the listing, so a playlist that 404s or goes private is replaced or dropped rather than shipped,
and a scan that comes back empty leaves the library exactly as it was instead of going dark. And no era
channel comes out of it: an upload date is not a release year, so `VHS` and `Loop` stay the local-library
feature they were.

`node tools/music.mjs` is what keeps the offer honest: it reads each listing with the scanner's own parser
and prints how many videos, how many minutes and how many titles come apart as `Artist - Title`, then
`OK`, `SHORT` or `DEAD`. A `SHORT` row cannot fill a channel (`minChannelMinutes`), a `DEAD` one has moved
or gone private, and both are replaced or dropped rather than shipped; each row's `verified` date is when
the check last ran.

## Validating and growing the catalog

```powershell
node tools/starter.mjs                      # every row, against archive.org
node tools/starter.mjs --pack dragnet       # one pack
node tools/starter.mjs --where "duck and cover"   # is that work already a channel?
node tools/starter.mjs --discover "title:(the big combo) AND mediatype:movies" --limit 10
node tools/starter.mjs --discover "collection:oldtimeradio AND mediatype:audio" --audio --limit 20
node tools/starter.mjs --discover "collection:classic_tv_commercials AND licenseurl:*publicdomain* AND year:[1950 TO 1963]" --pd-mark --limit 30
node tools/starter.mjs --live               # every live feed, against the feed itself
```

`--audio` reads the hits with the spoken-word resolver, so an MP3 item emits a row; without it a
discover search only understands video. `--pd-mark` drops any hit whose item carries no public-domain
mark or CC0, which is how a gated pack is generated.

`--live` is the only check a live pack can have: it asks `yt-dlp` for the feed's `live_status` and
prints `LIVE`, `WAIT` or `DEAD` per pack, so a channel that has gone dark or moved is caught by a
maintainer rather than by a viewer. It needs `yt-dlp` and a network and is not part of the suite; the
`verified` date in each pack is when it last ran, and `--pack` narrows it to one feed.

`--discover` prints rows in the exact shape `src/starters/row.js` takes, so growing a pack is: search,
paste, then run the validator. It fails on an item that has gone dark, a file that moved, or a
duration that drifted by more than 45 seconds - the three ways a channel would otherwise start
showing the test card for a reason nobody can see.

Retiring a pack is the same edit in three places and no fourth: its module, its import, and its row in
`src/starters/index.js`. Nothing else is needed, because a boot retires the libraries of packs the
catalog no longer carries (`retireMissingPacks`, `src/starter.js`) - the library, its rows and its
channel go together, and the log line at boot names what went. A module left behind instead is a
retired pack that still looks present to anyone reading the folder, while every scan of its library
fails with "no pack in the catalog has" and the rows from its last sync stay frozen on the guide.

`--where` is the question a new pack asks first, and it reads the catalog rather than the archive, so it
answers while the pack is still half written. It matches part of a title or an exact identifier, and it
always reads every pack. That matters because an identifier is one address for a work, not the work:
**Duck and Cover** sits on the archive more than once and the Library of Congress serves its own copy of
it, so a pack written from the second address would put one film on two channels whose names a viewer has
to tell apart. The suite holds the same line, refusing two rows with one title for the same reason it
refuses two rows with one identifier.

Every row pins the exact file inside its item, so a first boot seeds the catalog without a network call
(playing a row does reach the archive), and a pack cannot silently start airing a different cut.

## The catalog a client carries

A server turns a pack into a channel with `src/starter.js` and the scheduler. A client with no server
cannot: it needs the rows, not a database, and it has no ffmpeg to run them through. So the same packs
are written into one file, `assets/catalog.json`, and the Android apps carry it inside the APK.

```powershell
node tools/catalog.mjs            # write assets/catalog.json from src/starters/index.js
node tools/catalog.mjs --check    # fail when the file on disk is not what that would write
```

The file holds each pack's `id`, `name`, `type`, `basis`, `source` and `show`, and every row's `id` (the
archive.org identifier), `file`, `runtime` and `title` - 21 packs and 383 rows, because the `live` packs
are left out: one of those is a stream URL that needs `yt-dlp`, and a client with no server has none.
A one-space indent keeps a row on a line, so a change to a pack reads as a change to a line. The same
packs written twice are byte-identical, which is one of its tests.

Each client computes what a channel is playing, rather than trusting a clock of its own: `(t - epoch)`
in whole seconds, walked through a pack's runtimes in manifest order, loops the pack and names the row
and the second its slot began. `epoch` is in the file - 2026-01-01T00:00:00Z - so a phone, a television
and a Roku count from the same instant. The rule is one rule, pinned by one fixture:
`test/fixtures/catalog-airing.json` holds the cases, the generator's test and the Kotlin test both read
it, and a port that drifts is a red test rather than a channel playing a different row. The server's own
schedule is generated and persisted (`src/scheduler.js`) - history a client with no server cannot have,
and the one thing about a schedule two clients must not answer twice.

A row plays from `https://archive.org/download/<id>/<file>`, encoded exactly as
`src/archive.js:downloadUrl` encodes it. No server, no playlist, no encoder: the app's own player opens
the file.

## Where this lives

| Thing | Where |
|---|---|
| the packs, one module each | `src/starters/<pack>.js`, assembled in `src/starters/index.js` |
| the row helper | `src/starters/row.js` |
| the validator and the discovery aid | `tools/starter.mjs` |
| the file a client without a server draws, and the rule over it | `assets/catalog.json`, written by `tools/catalog.mjs`; read by `android/app/src/main/java/com/videodyne/Catalog.kt` |
| turning a pack into items, once and again | `src/starter.js` (`syncStarterLibrary`, called from `src/scanner.js`) |
| making a pack a library, and seeding them all on a first boot | `src/starter.js` (`addStarterPack`, `removeStarterPack`, `ensureStarterPacks`, and the `starter_seeded` marker that stops a settled install gaining them) |
| the catalog the Libraries tab lists, and the routes behind it | `starterCatalog` in `src/starter.js`; `GET`/`POST /api/starters` and `DELETE /api/starters/:id` in `src/server.js` |
| the invariants | `test/starter.test.js` |
| reading an archive.org item into a URL and a duration | `src/archive.js` |
| a YouTube channel as a library (`type: 'youtube'`), its `yt:` items and their links | `src/youtube.js` (`scanYoutubeLibrary`, `resolveYt`, `playableFor`) |
| a YouTube channel read as music videos: the artist split, and the genres its source carries | `src/youtube.js` (`artistAndTitle`, `libraryGenres`); `libraries.genres` (`src/db.js`); the `youtube_music` branch of `src/scanner.js` |
| the music channels offered, one curator per genre and a playlist where a rotation has no handle of its own | `src/music.js` (`MUSIC_CHANNELS`, `musicCatalog`, `addMusicChannel`), `GET /api/music` + `POST /api/music/channels` in `src/server.js` |
| the check that keeps that offer honest | `tools/music.mjs` |
| the link a `yt:` item plays through, warmed before it airs | `src/broadcaster.js` (`warmStreams`, and the plan the loop builds) |
| the invariants of all of it | `test/youtube.test.js` |
