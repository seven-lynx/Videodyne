# Videodyne HTTP API

Everything the web UI and the Android TV app do goes through this API, so you can script Videodyne or build your own client. All JSON unless noted. The base URL is your server, e.g. `http://192.168.1.110:8420`.

## Authentication

Off by default. When you set a password (Setup > Settings > Security) every endpoint below except `/healthz` and `/api/auth/*` needs one of:

- the session cookie from `POST /api/auth/login` — `videodyne_session` (browsers), or
- the **access key**, sent as `Authorization: Bearer <key>`, `x-videodyne-key: <key>`, or `?key=<key>` (apps, scripts, IPTV players).

The pre-rename spellings `wbtv_session` and `x-wbtv-key` are still accepted, so a browser or an app built
before the rename is not locked out; only the new names are issued.

A missing or wrong credential returns `401 {"error":"login required"}`. More than ten attempts in a
minute from one address return `429 {"error":"too many attempts"}` with `Retry-After` in seconds - a
wrong access key and a wrong password are counted the same way, and a session cookie that has simply run
out is not a guess and is never counted. The count is per address, so one scanner cannot lock the rest out.

## Good to know

- JSON answers over about 1.4 KB are gzipped for clients that send `Accept-Encoding: gzip` (the guide shrinks about 20 times). Browsers, Android and most HTTP libraries do this on their own.
- `GET` requests to `/api/*` and `/live/*` carry `Access-Control-Allow-Origin: *`, so a page served from another origin can read the guide and streams. Nothing that changes data is opened up.

| Method & path | Notes |
|---|---|
| `GET /healthz` | Always open. `{ok:true}` |
| `GET /api/auth/status` | `{enabled, authed}` |
| `POST /api/auth/login` | `{password}` sets the session cookie; `429` + `Retry-After` past ten attempts in a minute |
| `POST /api/auth/logout` | clears the cookie |
| `POST /api/auth/password` | `{password}` (4+ chars) turns the password on or changes it; returns `{key}` |
| `DELETE /api/auth` | turns the password off |
| `GET /api/auth/key` / `POST /api/auth/key` | read / regenerate the access key |

## Pairing a device

An app gets the access key without anybody copying 32 characters. On the server (Setup > Network) the owner
presses **Pair a device**: the panel shows eight characters and the address to type. The PIN is drawn from
`23456789ABCDEFGHJKMNPQRSTVWXYZ` - no `0`, `1`, `I`, `O`, `L` or `U`, so no glyph on the screen can be read
as another - is spent by the first app that types it, and dies after five minutes even if nobody does. It
lives in the server's memory, so a restart forgets it.

| Method & path | Notes |
|---|---|
| `POST /api/pair/start` | Arms a pairing and answers `{pin, expiresAt}` in Unix ms. `409` while no password is set, because the key is the thing being handed out |
| `GET /api/pair/status` | `{open, expiresAt}` - the arming state, and nothing else: no PIN, no address. **Open**, because a device that has not paired yet holds no cookie to send and a `401` is the same answer a wrong PIN gets, so it could not tell the two apart |
| `DELETE /api/pair` | Ends an armed PIN |
| `POST /api/pair` | `{pin}` → `{key}`. **Open** - the PIN is the credential it asks for. Lower case, spaces and the dash are read past; a glyph outside the alphabet answers `400` naming it; `401` when nothing is armed or the PIN is wrong, and a wrong one is counted like a wrong key (`429` + `Retry-After` past ten a minute) |

Every other route still needs the key that answer carries. A device that paired is indistinguishable from one
that was handed the key, which is the whole point: `POST /api/auth/key` issues a new key and un-pairs them all.

## Guide and channels

| Method & path | Notes |
|---|---|
| `GET /api/channels` | Enabled channels: `id, key, kind, name, number, enabled, item_count, grp, network, ads`. `kind` is `tv`, `movie`, `music`, `radio`, `clips` or `live`. `grp` is the guide chip the channel answers: a channel group's name when that group is a category (its genre channels exist beside it), the set label `Signature` (the channels that came with Videodyne), `Custom` (channels the owner made) or `Antenna` (the local channels of a place they installed from iptv-org), and `null` otherwise - a one-channel group is never a chip of its own. `network` is the roster brand the guide's Networks chip filters on (`nightshade` for `Nightshade` and `Nightshade Grindhouse`), and `null` for a studio, group, talk or live channel, which the roster does not name. A radio station carries its brand here too, so the Networks and Genres chips check `kind` and leave a station to its own chip. `?all=1` includes disabled ones |
| `PATCH /api/channels/:id` | `{name?, number?, enabled?, ads?}`. A `number` another channel already holds is refused with `409` and `{ error, channel }`, and the other channel keeps its number. `ads` is the channel's own advert-break switch: it is re-planned on its own, and a channel made with `POST /api/channels/custom` starts at `false` |
| `POST /api/channels/rebuild` | Re-infer channels and re-plan |
| `GET /api/epg?from=&to=` | Unix seconds. `{now, from, to, programmes: {channelId: [{id, item, start, end, title, subtitle, plot, season, episode, year, genres, ...}]}}`. A channel with media and nothing in the window has not been planned yet, so the guide starts a plan for it and answers from the table as it is: the next request carries the rows |
| `GET /api/channels/:id/now` | `{now, programme}`: `programme` is the object `/api/epg` lists for that channel at that instant (title, subtitle, plot, genres and the rest), or `null` when nothing is scheduled — a live channel has no programme row, so it answers `null` too |
| `POST /api/channels/:id/track` / `DELETE /api/channels/:id/track` | `{track:"jpn"}`: the audio language this channel should sound in, fitted the way every language is (`ja`, `jpn` and `Japanese` are one). Answers `{track, saved}`, where `saved` is `show` when the choice is stored on that programme's show — so its next episode starts on the same track — and `once` for a film, which has no show to remember it on and leaves it to that viewing. `409` with `{error, tracks}` when the airing file carries no such track, `404` when nothing with an audio choice is airing. `DELETE` forgets the show's choice and answers `{forgotten}` |
| `GET /api/items/:id` | Full metadata for a programme's item: `{id, title, artist, album, showTitle, plot, year, rating, mpaa, runtime, season, episode, aired, actors, genres, studios, showId, kind}`. `genres` and `studios` are the item's own tags merged with its show's; **`showId`** is the series the item belongs to (null for a film that belongs to none) and **`kind`** is `movie`, `episode` or whichever other kind the row carries - the pair is what lets a client holding a guide row offer *Go to Series*, because an EPG entry carries no show id of its own. Both are columns of the row this route already reads |
| `GET /api/art/:id` | Poster / cover image |
| `GET /api/ondemand?sort=&type=&genre=&year=&offset=&limit=` | The library read as a **catalogue** rather than a schedule: the films and the series the channels are built from, with no channel, start or end attached. `sort` is `title` (default), `year` (newest first), `genre` or `added` (the order the scan inserted the rows - see `/api/ondemand/rows`); `type` is `movie`, `series` or absent for both; `genre`, `year` and `decade` narrow the list. A **series** is one row, not its episodes - episodes collapse into the show they belong to, because that is what a person picks - and a film is one row. Answers `{items, total, sort, type, offset, limit, facets}`, where an item is `{key, kind, id, title, year, genres, runtime, episodes, posterId}`: `kind` is `movie` or `series`, a series counts its `episodes` and sums their runtimes, and `posterId` is an **item** id (`GET /api/art/:id` is item-keyed, so a series names an episode that carries art and never its own show id). `facets` is `{genre: [{name, n}], year: [{year, n}], type: {movie, series}}`, counted over the type-scoped shelf *before* the genre and year narrowing, so choosing a chip cannot empty the chip row. Untagged rows share the `Uncategorised` genre. Paged: `offset` (default 0) and `limit` (default 200, capped at 500 - a nonsense limit is the default page, never an empty one). Nothing scheduled is read or written, so asking this cannot disturb what is airing |
| `GET /api/ondemand/rows?screen=home\|movies\|tv&viewer=` | One screen of the library drawn as **rails** rather than a page: `{screen, now, year, rows, facets}`, where a rail is `{id, title, kind, scope, total, items}` and `scope` is the narrowing its **See all** should open - `{type, sort}`, `{type, genre}` or `{type, decade}`. `screen` is `home` (both mediums, and the **Movies** and **TV Shows** doorways), `movies` or `tv` (one medium, and a TV screen carries **series** rather than their episodes); a screen it does not know is `home`. Rails are **Recently added** (`items.id` descending: the row the scan inserted last leads, and a series ranks by its newest episode, so nothing has to stamp a timestamp - a file deleted and re-added climbs again), **Recently released** (every title whose `year` is the current year or later, newest first, and **uncapped** because the year is its bound - it follows the calendar on its own), one per genre (the item's first tag, the twelve biggest) and one per decade (the six biggest), plus **Continue watching** when `viewer` names a viewer with a place in a file this screen can play: films on `movies`, episodes on `tv`, both on `home`. A rail draws at most twenty tiles, and a genre or decade rail under four titles is not drawn at all - a row of one film has stopped being a shelf. `facets` is the same `{genre, year, type}` block `/api/ondemand` answers, so the grid behind a *See all* can draw its chips without a second request. Read-only: no schedule row is read or written |
| `POST /api/ondemand/progress` | `{viewer, item, position, duration}`: where a viewer stopped in a file. `viewer` is a short opaque string the client keeps for itself (64 characters at most) and `item` is an item id; `duration` is optional, and when it is there a `position` past it is clamped to it and 95% of it marks the file finished. The file's own mtime is stamped by the server rather than taken from the body, so the row records what was played and not what the client believed it was playing. Watching it again below the mark clears the flag on the same row rather than adding a second one. Answers `{ok, position, done}`. `400` with `{error}` for a missing or blank viewer, an item that is not an integer, or a negative or non-numeric position; `404` when no item carries that id. Nothing scheduled is read or written, so a resume cannot disturb what is airing |
| `GET /api/ondemand/continue?viewer=` | The last **eight** unfinished files for one viewer, newest first, as `{items, total}`, where `total` counts every unfinished file rather than the page. An item is `{id, kind, title, showTitle, season, episode, year, genres, runtime, posterId, position, duration, updated}`: `kind` is `movie` or `episode`, and a row is one **file**, so an episode is listed as itself with its series in `showTitle` — unlike the catalogue, which folds episodes into a series. Only films and episodes can appear, so a track or clip a client once played is never offered to resume. When the file's mtime no longer matches the one stamped on the row the place reads back as `0` and the row keeps its place in the list: the file changed, so it is something not started rather than something that vanished. `400` with `{error}` without a viewer |
| `GET /api/ondemand/progress?viewer=&item=` | One viewer's place in **one** file, for a detail page that opened the ninth item a continue list cannot recall: `{item, position, duration, done}`, or `0` / `null` / `false` when nothing was played. Same rules as the list below, one level down: a place belongs to a viewer and to a file, and a position stamped against an older `items.mtime` reads back as `0` because the file changed under the row. `400` with `{error}` for a missing viewer or an item that is not an integer |
| `GET /api/popups/status?sample=` | What the pop-up cache holds: `{enabled, counts: {hit, miss}, lastError}`, where `lastError` names the last track whose source did not answer - a 429 is retried within the hour rather than remembered for thirty days. `sample=artist|title|year` adds `sample: {key, status, ass}`: the cache row and the ASS text that track would burn, so a fact can be read before it airs rather than after. `400` with `{error}` when the sample is not `artist|title|year`. Behind the password like every `/api/` route, and nothing is fetched until `popupsEnabled` is on |
| `GET /api/shows/:id` | One series and its episodes, for the page behind "Go to Series": `{id, title, plot, year, rating, mpaa, genres, studios, episodes, posterId, seasons: [{season, episodes: [{id, title, plot, year, rating, mpaa, runtime, season, episode, aired}]}]}`, the seasons in number order and each season's episodes in number order. `posterId` is again an item id that carries art, `null` when the show has no episodes at all. `404` with `{error}` when there is no such show |

## Watching

| Method & path | Notes |
|---|---|
| `GET /live/:channelId/index.m3u8?v=<viewerId>` | The channel's live HLS stream. Pass a random `v` per viewer and `POST /live/:id/stop?v=` when done so the server can stop encoding. Includes the pause/rewind window |
| `GET /auto/v<number>` | The same channel as a plain MPEG-TS stream (no re-encode), used by the HDHomeRun emulation |
| `GET /live/:id/:seg` | One segment of the stream above (`r<session>_<n>.ts`), as `index.m3u8` lists them. Players fetch these directly; a name the channel does not have is a `404` |
| `GET /vod/:id/file` | One file from the library, served straight off the disk: the direct-play half of the on-demand ladder, with no encoder and no session to count. Answers the file itself — `200` with `content-length` and `accept-ranges: bytes`, `206` with `content-range` for a `Range` header (both ends, open-ended, or a suffix; an end past the file is clamped), and `416` with `content-range: bytes */<size>` for a range that cannot be served (two ranges in one request are refused rather than answered in parts). The item's path must resolve **inside its own library's root**, so a `yt:` or `ms://` item, a file outside the shelf and a file deleted since the scan are all `404`, and the caller cannot tell them apart. The content type follows the extension (`video/mp4`, `video/x-matroska`, ...). `/vod/` is one of the protected prefixes, so a password covers this the moment one exists; a client that logs in with `?key=` appends it to this URL itself, because unlike a playlist there is nothing here to rewrite |
| `GET /vod/:id/verdict` | Which rung of the ladder a file needs, asked **before** anything plays: `{id, mode, duration}`, where `mode` is `direct` (fetch `/vod/:id/file`), `remux` or `transcode` (fetch `/vod/:id/stream?pos=`). A client has to choose between the two routes before it sets a `src` and neither route can tell it, so this is the read that decides — answered from the same cached probe the pipe uses, which means it starts no encoder, counts nothing against `vodSessions`, and costs one ffprobe per file, again only when the file changes. `404` when no servable file carries that id, by `/file`'s own rule |
| `GET /vod/:id/stream?pos=` | The other half of the ladder: one forward-only fragmented-MP4 stream for one viewer, for the files a browser cannot play as they are. `pos` is seconds into the file, clamped to its length, and a value that is not a number starts at 0; it is applied before the input, so a resumed copy can come back a few seconds early. A file whose streams and container a browser plays is answered `409` with `file` naming `/vod/:id/file`, rather than spending an encoder on what needs none; a `remux` copies both streams and only rewraps them; anything else re-encodes at `streamHeight` with the audio track `streams.select` picks and the subtitles it burns in, because a stream has no subtitle menu. One pipe per viewer, capped by the `vodSessions` setting (2 by default) — a full cap is a `503` whose message names it. Closing the connection kills the encoder, and `/api/status` counts what is running. `?key=` as above |

## Libraries, scanning, live sources

| Method & path | Notes |
|---|---|
| `GET /api/libraries`, `POST /api/libraries`, `PATCH /api/libraries/:id`, `DELETE /api/libraries/:id` | `{path, type, name?}`; `PATCH` takes `{name?, path?, group?, groupMode?, perTitle?}` — rename or re-point a library (the next scan sorts out what moved), give it a channel group, or split a spoken-word library one channel per show / book (`perTitle`). Types: `tv`, `movies`, `music`, `clips`, `radio`, `talk_interviews`, `talk_podcasts`, `talk_audiobooks`, `iptv`, `ads`, `ads_tv`, `ads_movies`, `ads_idents`, `starter`, `youtube`, `youtube_games`. `iptv` takes a URL or a file, including a Twitch channel URL; `starter` is a catalog pack (`src/starters/index.js`) whose `path` is `starter://<id>`, and it is the one type no folder can create; `youtube` takes a channel URL (`https://www.youtube.com/@name`) and its items are `yt:<videoId>` addresses resolved when they air (`src/youtube.js`); `youtube_games` takes the same URL and keeps only uploads of 40 minutes or more, stored as films with their upload date and played newest first (a replay channel) |
| `GET /api/starters`, `POST /api/starters`, `DELETE /api/starters/:id` | The starter catalog behind the guide's **Signature** channels: `GET` answers `{packs: [{id, name, type, title, items, minutes, live, optIn, added, libraryId, enabled, channelId, channelName}]}`, where `channelId`/`channelName` are the channel the pack became and the name the guide shows (`null` until it is added), so the tab renames it in place - a rename is `PATCH /api/channels/:id` with `name` (`name_override`), never the pack's group, because the group is what the channel's key is built from, `POST` `{id}` adds one pack as a library (one channel, group = the pack's name) and starts its sync, `DELETE` removes that library, and the pack stays out until it is added again. A first boot seeds the core packs when the config dir has no library yet (`src/starter.js`), except an `optIn` pack: a `live` pack is one stream URL rather than a catalogue of rows, and an optional archive pack is a second shelf, so both are offered in the catalog and added only on request (`live: true` says which are streams) |
| `GET /api/music`, `POST /api/music/channels` | The music channels on offer (`src/music.js`): `GET` answers `{channels: [{id, name, genres, url, curator, note, verified, added, enabled}], mine: [{added, name, path, genres, enabled}], genres: [{tag, brand, videoOnly}]}` — one curator per genre, where `added` is the library holding it or `null`; `mine` is every `youtube_music` library no row accounts for, i.e. a channel or playlist the owner pasted, which the tab lists here because the generic library table keeps that type out; and `genres` is the roster's own tags, for the picker. `POST` takes `{id, name?}` — a catalog row, which decides the URL and the genre tags itself — or `{url, genre, name?}`, a YouTube channel page or playlist (`@handle` or `playlist?list=`; a single `watch?v=` upload is a `youtube` library's job), filed under one of those genres (`400` for an address or a genre it cannot place; `409` when that address is already a library, whatever its type). Either way the result is one `youtube_music` library whose videos are `yt:<videoId>` addresses read with `yt-dlp --flat-playlist`, stored as `musicvideo` with the artist taken from the upload title and the row's genres, and played by resolving each one as it airs — so a genre channel in the 5xx band fills with nothing downloaded. `youtube_music` is still deliberately not a type `POST /api/libraries` accepts: this route is the only door, which is what keeps every library that airs to a catalog row, or to an address the owner pasted under a genre the roster names |

| `GET /api/scan`, `POST /api/scan` | Status / start (`{libraryId?}`). The status carries the run's counters, `error` (one line, the libraries that could not be read) and **`failed: [{library, reason}]`** — the reason being what the scan threw, first line, with any media-server key redacted — because a music-video library that fails to scan otherwise reads as a channel that is simply missing. `failed` is emptied at the start of every run, so it never outlives the scan it describes |
| `GET /api/browse?path=` | Folder browser for the setup UI |
| `GET /api/live/presets`, `GET /api/live/summary`, `POST /api/live/recheck`, `POST /api/live/:lib/enable` | IPTV / YouTube-live sources |
| `GET /api/live/places` | The places a source can be installed for, out of iptv-org's playlist index (`src/places.js`): `{at, cached, stale, count, places: [{code, name, level, parent, flag}]}` where `level` is `country`, `subdivision` (an ISO 3166-2 broadcast area) or `city`, and `parent` is the code of the place it nests under — a city with no area of its own hangs under its country. Each entry is a playlist that exists, so nothing offered here can 404. The index is fetched once and kept in `config/iptv-places.json` for a month; `?refresh=1` asks for a new copy, and a failed fetch answers the copy on disk with `stale: true`, or `502` when there is none |
| `POST /api/live/antenna` | `{code}`: install that place's channels as one `iptv` library stamped `libraries.antenna`, and answer `{libraryId, name, code, level, place, streams}`. Its channels wear the `Antenna` guide chip and are all switched on, with no 80-channel cap (`syncLiveChannels`); the health check takes the dead ones off the guide. An address that is already a library is adopted rather than added twice, keeping the name the owner gave it; a playlist that cannot be read leaves no source behind (`400`). The catalogue answers the code, so nothing sent here reaches the path |
| `POST /api/live/preview` | `{url}`: read a playlist without adding it, so an entry can be picked. Answers `{kind, entries: [{name, group, logo, tvgId, url}], total}` — `kind` is `list` for a channel list (up to 500 entries, `total` is how many it holds) and `stream` for a media playlist, a YouTube live link or a Twitch page, where the one entry is the URL itself. An error never repeats the address, which can carry a key |
| `POST /api/channels/custom/live` | `{url, pick, name?, number?}` — add the picked entries of a playlist as live channels. The playlist is one `iptv` library and `libraries.live_pick` remembers the picks, so a rescan mirrors only those; `name` becomes the channel's name and `number` its guide number (`409` when another channel holds it). Answers `{channels, libraryId, streams}` |
| `GET /api/sources`, `POST /api/sources`, `POST /api/sources/discover`, `DELETE /api/sources/:id` | Jellyfin, Emby, Plex and Navidrome servers. `POST` `{url, token, userId}` (Jellyfin / Emby), `{kind:'plex', url, token}` (Plex — the token is the `X-Plex-Token` from any media URL) or `{kind:'navidrome', url, username, password}` connects and stores one; `/api/sources/discover` answers the same without storing it. Plex offers film and TV sections only, as `views` of type `movies` / `tv`. The list never includes a token, and `DELETE` takes that server's libraries with it |

## Managing channels

| Method & path | Notes |
|---|---|
| `GET /api/channels/:id/logo` | The channel's logo image; `404` when it has none |
| `PUT /api/channels/:id/logo` | Upload one: a PNG, JPEG or WebP body, max 2 MB |
| `DELETE /api/channels/:id/logo` | Drop the logo and go back to the generated card |
| `GET /api/channels/logos` | Progress of the station-logo download: `{running, phase, total, done, added, skipped, unmatched, failed, current, started, finished, error, candidates}`. `phase` is `idle`, `index`, `download`, `done`, `cancelled` or `error`; `candidates` is how many eligible channels still have no logo |
| `POST /api/channels/logos` | Start downloading US, Canada and UK logos from [tv-logo/tv-logos](https://github.com/tv-logo/tv-logos) for the owner's studio and group TV, movie and clips channels. Answers `{started, total}` at once and runs in the background. An existing logo is never replaced; IPTV, YouTube, starter, live, music, radio and roster channels are skipped |
| `POST /api/channels/logos/cancel` | Stop a running download; answers `{cancelled}`. Files already written stay |
| `DELETE /api/channels/:id` | Delete a channel — only an **empty** one, and never a live channel, which would be rebuilt by the next re-plan |
| `DELETE /api/channels` | Delete every empty channel; answers `{removed}` |
| `POST /api/channels/:id/logo-url` | `{url}`: fetch a PNG, JPEG or WebP once (max 2 MB) and keep it as this channel's logo, the same file an upload writes — nothing is hotlinked and no key ends up in a page. Answers `{ok:true}`; `400` when the address is not an image |
| `GET /api/channels/:id/sources` | The folders behind a channel: `{id, custom, group, libraries: [{id, name, path, type, group_mode, channel_group}], live: [{id, name, url}]}`. `custom` is true when a channel group built it (the key starts `group:`), `group` is that group's name, and `live` names the stream a live channel airs. A folder that has not been scanned yet is listed too, because it is already a source |
| `POST /api/channels/custom` | `{name, kind, libraryIds?, folders?, ads?}` — make one channel out of several folders. `kind` is `tv`, `movies` or `clips` and decides what a folder that is not yet a library is added as; `libraryIds` are existing libraries, `folders` are paths inside the browse roots; `ads` (default `false`) is the channel's own advert-break switch. Answers the channel; a name another group already uses, or a library another channel owns, is a `409` |
| `PATCH /api/channels/:id/sources` | `{libraryIds}` — re-point a group channel at those folders. An added library joins it, a dropped one goes back to its own inferred channels, and removing the last one empties the channel without deleting it: its name, number and logo return with the next folder. Only a `group:` channel has sources to edit |

## Settings and ads

| Method & path | Notes |
|---|---|
| `GET /api/settings`, `PUT /api/settings` | Partial update, e.g. `{adsEnabled:true}`. Credentials are never included |
| `GET /api/status` | What the server is doing now: version, uptime, memory, CPU load, the address and port it bound, the Node version it is running on, the database file, the font it found, each binary it looked for, whether `node:sqlite` works and whether this ffmpeg build has `drawtext`, running channels with viewer counts, voice-over queue, and what the pause/rewind buffer holds: `buffer: {bytes, height, kbps, minutes, channels, note}`, measured from the filesystem `/tmp/videodyne` sits on - `channels` is how many keep a full window at `height` and the pause-buffer length, `note` is the sentence to show when that is fewer than 720p would keep, and the whole field is `null` when there is nothing to measure yet; `vod: {cap, sessions: [{mode, pos, ageSeconds}]}` is the on-demand pipes this server is encoding right now against the cap the `vodSessions` setting gives — `mode` is `remux` or `transcode`, because a file a browser plays directly never opens one. `?channel=<id>` adds `audio: {track, saved}` for that channel — the language it is broadcasting in and whether the show pins it, as the track rows above describe — and `audio` is absent without it, because the rest of the answer is install-wide. Useful when something feels slow, `yt: {failed, reason, at}` counts the `yt:` videos YouTube would not serve this server since start-up and repeats the last reason it gave (a music channel resolves each video as it airs, so a refusal there is a block that airs the test card), and it is what the Diagnostics tab renders |
| `GET /api/hw` | Which video encoder is active (`software`, `vaapi`, `nvenc`) and why |
| `GET /api/ads`, `POST /api/ads`, `DELETE /api/ads/:id` | The ad pool. Every row carries `file` — the local path it plays from, or an `http(s)` URL it streams from — and `pack`: the name of the ad pack it came from (`src/adpacks/`), or `null` for one added by hand, so a pool of three hundred spots still says where each came from. `POST {urls, kind}` queues new ones |
| `GET /api/adpacks`, `POST /api/adpacks`, `DELETE /api/adpacks/:id` | Ad packs: commercials from archive.org, grouped by decade and **streamed rather than downloaded** — the rows arrive already `ready`, so adding a pack costs no network and writes nothing to `/config/ads`. `GET` answers `{packs: [{id, spots, added, seconds}]}` for the catalog in `src/adpacks/`, where `added` is how much of that pack the pool already holds; `POST {id}` writes the whole pack in one go and answers `{added}`, so re-adding a pack that was partly removed restores only what is missing; `DELETE` takes the pack's rows away, answers `{removed}`, and leaves a break the spot had been placed in with no ad (`ad_id` NULL) rather than deleting the airtime. Both writes re-plan when `adsEnabled`, and an unknown `id` is a `404` |
| `GET /api/promo/status`, `GET /api/promo/sample?voice=` | "Coming up next" voices. `status` answers `{available, voices: [{id, label, installed, usable, problem, installable, mb, installing, error}]}`: `installed` is the files being there, and `usable` is the speech engine being able to load that model's config — a voice can be both installed and unusable, which is what the 2026 voice-library retrains produced for every British voice but Cori, and what left announcements airing without a narrator. `problem` is the sentence to show beside such a voice. `sample` answers `audio/wav`, or a `503` whose `{error}` is the reason (`sample()` throws it) |
| `POST /api/promo/voices/:id/install` | Download an extra announcer voice into `/config/voices`; answers `{started}` and finishes in the background |
| `GET /api/channels/:id/promos` | What the announcer says next on a channel: up to eight `{start, end, segments: [{label, text}]}` |

## Network

| Method & path | Notes |
|---|---|
| `GET /api/network` | What this connection actually is, and nothing it cannot know: `lan: [{iface, address, url}]` for the non-loopback IPv4 addresses with the port they answer on, and `pair`, the one of those rows to hand a device - a private address before a carrier-grade or a public one, and an adapter named like a hypervisor switch or a VPN ranked behind every other row of its kind, because a phone on the house wifi cannot dial one - or `null` when the machine holds nothing to dial, while `lan` keeps listing every row either way; `bind`, the address the server was started on (`127.0.0.1` unless told otherwise, `0.0.0.0` when it answers on the network), which is what decides whether those rows are reachable at all; `tls`, the same block `GET /api/status` publishes, so the certificate's days left are read in one place; `echo: {url, enabled, default}` for the one configured echo URL; and `public`, the address the internet saw the last time it was asked - `{address, kind, seenAt, previous, changed, url, note}`, where `kind` is `public`, `private`, `cgnat` (`100.64.0.0/10`) or `link`, `changed` compares it with the look before it (`null` when there is nothing to compare), `previous` is that address, and `url` is `https://<address>:<tls port>` only while the TLS listener is up, because a public address over cleartext is what the phone refuses. It makes no network call: `public` is `null` until `POST /api/network/lookup` has been called |
| `POST /api/network/lookup` | Asks the configured echo URL (`VIDEODYNE_ECHO_URL`, default `https://api.ipify.org`) what public address the internet sees, records it, and answers the same shape as `GET /api/network`. The address is looked up only when this is called - never at boot, never by a panel load - so "static or dynamic" is answered by observation rather than by guess. An empty `VIDEODYNE_ECHO_URL` answers unchanged and makes no call; an echo URL that cannot be reached, answers a non-`200`, or answers something that is not an address gives `502` with `error`, and the record the server already had is left alone |

## Music videos (IMVDb)

Needs an IMVDb app key (Settings > Music videos) and a music-video library the server can write to.
`/api/imvdb/status` says which of the two is missing, and the rest answer `400` with that reason until
both are there.

| Method & path | Notes |
|---|---|
| `GET /api/imvdb/status` | `{keySet, authEnabled, library, ready, problems}` |
| `PUT /api/imvdb/key` | `{key}` — needs a password on the server first, because the key is a credential |
| `GET /api/imvdb/artists?q=` | Artists already in your library, filtered |
| `GET /api/imvdb/search?q=` | Search IMVDb for artists and videos to download |
| `GET /api/imvdb/entity/:id?artist=` | One entity's videos, each marked `have` (already in the library) and `job` (its download state) |
| `GET /api/imvdb/jobs`, `POST /api/imvdb/jobs`, `DELETE /api/imvdb/jobs` | The download queue, newest first, capped at 300 rows. `POST` `{artist, videos: [{id, title, year}]}` queues up to 300; `DELETE` clears what is done, failed or cancelled and answers `{removed}` |
| `POST /api/imvdb/jobs/:id/retry`, `POST /api/imvdb/jobs/:id/cancel` | `{force?}` re-queues a failed or cancelled download and keeps it even if it looked like a still image or a lyric upload; `cancel` drops a queued one |

## HDHomeRun XML

The paths under Tuner / IPTV output below cover what a client discovers; these two are the XML
spellings it may ask for.

| Method & path | Notes |
|---|---|
| `GET /lineup.xml` | The lineup as XML: `GuideNumber`, `GuideName`, `URL` |
| `POST /lineup.post` | The lineup's save call: answers `{ok:true}` and changes nothing |

## Tuner / IPTV output

| Path | Use |
|---|---|
| `/iptv/playlist.m3u` | M3U playlist for any IPTV player |
| `/iptv/epg.xml` | XMLTV guide — one hour of history plus exactly the horizon the scheduler plans (14 hours), so it never runs past the schedule |
| `/discover.json`, `/lineup.json`, `/lineup_status.json`, `/device.xml` | HDHomeRun emulation for Plex, Jellyfin, Emby and Channels |

When a password is set, URLs shown in Setup > Settings > Security already include `?key=`.

**A tuner and a password do not mix yet.** The four HDHomeRun paths above sit behind the access gate,
and a client has no way to present a key during discovery, so Plex, Jellyfin, Emby and Channels report
the device as offline while a password is set. Either turn the password off, or point the client at a
reachable URL and wait for the pairing fix (issue #33). The M3U and XMLTV paths do work with a password,
because their URLs can carry `?key=`.