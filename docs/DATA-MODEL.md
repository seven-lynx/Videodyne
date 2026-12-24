# Data model

One SQLite file, `<config>/videodyne.db`, opened by `src/db.js:187-210` with `journal_mode=WAL`,
`synchronous=NORMAL`, `foreign_keys=ON` and `busy_timeout=5000`. `node:sqlite`'s `DatabaseSync` is
synchronous, so every write is a blocking call on the event loop — which is why transactions are kept
  short and never contain an `await` (`db.js:298-302`).

## 1. Rules that outlive any one table

- **A new column is two edits.** `SCHEMA` (`db.js:14-166`) is the first: a fresh database gets it
  there. The second is a `migrate()` block (`db.js:213-296`), which is what an installed database
  takes. Adding only one half is the defect that produced issue #2.
- **JSON lives in TEXT.** `studios`, `genres`, `actors` on `shows`/`items` and `segments` on
  `promos` are `JSON.stringify`d arrays. Readers parse them directly (`guide.js:30`), so a writer that
  stores a bare string breaks the guide for that row.
- **Times are Unix seconds**, stored as `REAL`, always UTC. XMLTV formats them back
  (`iptvout.js:13-16`). The ones compared against `Date.now()` are milliseconds instead —
  `libraries.last_scan` and `devices.created`/`last_seen` — and each says so on its own description.
- **A path is either a filesystem path or `ms://<sourceId>/<ref>`.** The `ms://` form is how a
  Jellyfin, Emby, Plex or Navidrome item is stored: the reference is resolved to a real URL with the
  credential only at play time (`mediaserver.js`, `plex.js`, `navidrome.js`), so no token is ever in
  a row, a path or a log line.
- **Validity before value.** `runtime = 0` means "unknown", not "zero seconds". `probed` is
  `0` never, `1` known (measured or supplied by an NFO), `2` failed — and a failure is retried on the
  ladder (`RETRY`, `media.js:117`: `0`, 1 h, 6 h, 24 h) by `probePending` with four workers, giving up after
  the fourth attempt with one log line. A failed probe never zeroes a duration the NFO supplied
  (`media.js:133-135`).
- **The dead column is gone.** `items.channel_id` and `idx_items_channel` were written by nothing —
  membership is `channel_items` — so #34 removed both: `SCHEMA` no longer creates them and `migrate()`
  drops them from a database that still has one (the index first, because SQLite refuses an indexed
  column). A column nobody writes is dead weight on the largest table, and keeping it "documented"
  only made the next reader wonder what wrote it.

## 2. The tables

Nineteen tables, each owned by one surface. "Writer" is the module that may change rows; anything
else reading them is a consumer.

| Table | Holds | Writer | Cascades |
|---|---|---|---|
| `settings` | one row per setting, plus two unfitted rows: `auth` and `talk_per_title_<libId>` | `db.setSettings`, `auth.js`, `server.js:320` | — |
| `libraries` | each scan root: `type` (13 values), `path`, `channel_group`, `group_mode` | `server.js` | deleting one cascades to `shows`, `items`, `live_streams`, `ads` |
| `sources` | Jellyfin/Emby/Plex/Navidrome servers: `kind`, `url`, `token`, `salt` | `server.js:197-199` | **none** — the link to `libraries` is the `ms://<id>/` path prefix, so a source delete does it by hand (`server.js:208-209`) |
| `shows` | a series as its NFO describes it: studio, genre, poster | `scanner.js`, `tracks.js` (`audio_pref`) | `items.show_id` cascades from it |
| `items` | one playable file: `kind` ∈ `episode`, `movie`, `track`, `musicvideo`, `clip`, `talk`, `live` | `scanner.js` | cascades from `libraries` and `shows`; deleting one cascades to `channel_items`, `programmes`, `blocks` |
| `live_streams` | one IPTV/HLS/YouTube source: `src_kind` ∈ `hls`, `youtube`, playlist entry, with `alive` and `checked`, and the `medium` a live pack declares | `iptv.js`, `starter.js` (`medium`) | cascades from `libraries` |
| `channels` | one station: `key` (unique), `kind`, `medium`, `auto_name`, `name_override`, `number`, `enabled`, `item_count`, `grp`, `network`, `number_locked`, `ads` | `channels.js` | cascades to `channel_items`, `programmes`, `blocks` |
| `channel_items` | membership, `PRIMARY KEY (channel_id, item_id)` | `channels.js:695` | both sides cascade |
| `custom_channels` | one channel the owner made: the `group:` key `inferChannels` builds, its name, and the medium it is (`tv`, `movie`, `clips`, `music`) | `channels.js` (`createCustomChannel`, `setPickedSources`) | cascades to `custom_channel_sources` |
| `custom_channel_sources` | what one of them airs: a library, a path, and whether that path is a `folder` (matched as a prefix) or one `item` (matched exactly) | `channels.js` (`writePicks`) | cascades from `custom_channels` and `libraries` |
| `ads` | an advert, ident or bumper: `status` ∈ `pending`, `resolving`, `ready`, `error`; `kind` ∈ `all`, `tv`, `movie`, `ident` | `ads.js`, `scanner.js` (an ads library) | cascades from `libraries` |
| `ads_shown` | the advert rotation window: the break number each advert last aired in, per channel. A settings key could not hold it — `setSettings` drops a key that is not in `DEFAULTS`, and there is one of these per advert per channel | `scheduler.js:142` | cascades from `ads` and `channels` |
| `ad_actions` | what Setup > Diagnostics did to a spot: quieter, or out of the pool for good. The title, source and channel are copied in, so the row outlives the spot it names | `ads.js` (`recordAdAction`) | **none** — a removal deletes the `ads` row, and this is the record that is left |
| `programmes` | what the guide shows: one row per airing, `start`/`end` | `scheduler.js` | cascades from `channels` and `items` |
| `blocks` | the playable pieces inside an airing: `kind` ∈ `content`, `ad`, `promo`, `ident`, `signoff`; `in_point` is the offset into the file | `scheduler.js` | cascades from channel, program, item and ad |
| `promos` | a generated announcement: `segments` (JSON) and `est` seconds | `scheduler.js:365` (`insPromo`) | **none** — `blocks.promo_id` is a plain integer, so a deleted promo leaves a dangling id and the block simply has no narration |
| `popup_facts` | the pop-up facts for a music video: one row per track, keyed by artist, title and year, holding either the facts or a recorded miss with its expiry | `popups.js:61` | — |
| `devices` | one row per client that redeemed a pairing PIN, holding the credential it keeps: name, user-agent, when it paired, the address it was first and last seen at, and the channel it last asked for. The row is the token's only home, which is what makes removing it the revocation | `devices.js` (`openDevices`) | **none** — a client belongs to no library, and a token must not outlive its row |
| `watch_state` | a viewer's place in one file: the position, the duration it was measured against, the file's mtime when the row was written, and whether it is finished | `ondemand.js:376` (`recordProgress`) | cascades from `items` |
| `watchlist` | a viewer's saved titles: the household's list by default (`viewer` = `house` when the request names none), and one row per saved item, ordered by when it was saved | `ondemand.js` (`addToWatchlist`) | cascades from `items` |

## 3. Columns, in full

Every column below exists in `SCHEMA`; the note is only where the name does not say everything.

| Table | Columns |
|---|---|
| `settings` | `key` PK, `value` — the value is `JSON.stringify`d and re-fitted on read (`getSettings`), so a hand-edited bad row is ignored rather than trusted |
| `libraries` | `id`, `name`, `path` UNIQUE, `type`, `last_scan` (ms), `channel_group` (the guide chip, and the channel name in `single`/`both` mode - never a chip on a `starter` library, whose group names the pack's one channel), `group_mode` ∈ `inferred`, `single`, `both`, `enabled`, `live_pick` (the stream URLs a playlist library keeps, JSON; NULL mirrors every entry) |
| `sources` | `id`, `kind` ∈ `jellyfin`, `emby`, `plex`, `navidrome`, `name`, `url` UNIQUE, `token`, `user_id`, `salt` (Navidrome only) — never returned by a route (`server.js:205`) |
| `shows` | `id`, `library_id`, `path` UNIQUE, `title`, `plot`, `year`, `rating`, `mpaa`, `studios`, `genres`, `poster` (a file under `config/covers`), `audio_pref` (the audio language chosen for the whole show, fitted with `normLang` on read; NULL = the global `language`) |
| `items` | `id`, `library_id`, `show_id`, `kind`, `path` UNIQUE, `title`, `plot`, `year`, `season`, `episode`, `aired`, `rating`, `mpaa`, `runtime`, `probed`, `studios`, `genres`, `actors`, `poster`, `mtime`, `size`, `nfo_mtime` (when the sidecar was last read), `artist`, `album`, `probe_attempts`, `probe_checked` (seconds), `streams`, `provider_ids` (JSON `{tmdb, imdb, tvdb}` from the NFO or a Plex/Jellyfin name; NULL when none), `content_hash` (cheap head/tail fingerprint for move recovery; NULL until a new or touched same-size file is hashed), `missing_since` (epoch ms the path vanished; NULL while present or relinked) |
| `live_streams` | `id`, `library_id`, `name`, `url`, `grp` (the playlist's `group-title`), `logo`, `tvg_id`, `src_kind` ∈ `hls`, `youtube`, …, `alive` (NULL = never checked), `checked` (seconds), `channel_id`, `medium` (what the feed carries when its live pack declares it: `music` or `radio`; NULL for every pasted link, which is why `syncLiveChannels` copies it onto the channel rather than guessing), `UNIQUE(library_id, url)` |
| `channels` | `id`, `key` UNIQUE (the inference identity, e.g. `studio:bbc one`), `kind` ∈ `tv`, `movie`, `music`, `radio`, `clips`, `live`, `talk`, `medium` (what a live channel carries, when `kind` cannot say it: `music` or `radio`; NULL = the `kind` is the answer, which every channel is today, and why the guide reads `medium ?? kind`), `auto_name` (what inference chose), `name_override` (what the user chose — `COALESCE`d over the auto name at every read), `number`, `enabled`, `item_count` (denormalised, recomputed by `inferChannels`), `grp` (a guide chip: the channel group whose category this is, the set label `Signature`, `Custom` or `Antenna`, or NULL - never the name of a group that holds one channel), `network` (the brand a genre, era or catch-all channel belongs to — `channels.js`'s roster; NULL for a studio, group, talk or live channel), `number_locked` (1 once the owner pinned the number by hand, so the band pass never moves it), `ads` (1 = this channel takes advert breaks, 0 = it does not; a channel the owner made starts at 0) |
| `channel_items` | `channel_id`, `item_id`, PK on both |
| `custom_channels` | `key` PK (`group:<slug(name)>`, the identity `inferChannels` builds), `name` (the authored name; renaming is still `name_override` on the channel), `kind` (the medium the owner picked, and what the guide's Movies / TV / Clips / Music Videos chip reads) |
| `custom_channel_sources` | `channel_key`, `library_id`, `path`, `kind` ∈ `folder`, `item`, PK on `(channel_key, path)` — a folder matches every item path under it, an item matches one file, so a channel can name a film folder inside a 500-film library without touching the library |
| `ads` | `id`, `title`, `source` UNIQUE (the URL it came from), `file` (a path, or an archive.org URL that is streamed rather than stored), `duration`, `status`, `error`, `kind`, `library_id`, `cuts` (the adverts a recorded break holds, JSON `[{start,len}]` — NULL means the file is one spot), `gain` (dB quieter than its own file, 0 = unchanged, set by the screening helpers in `ads.js`) |
| `ads_shown` | `ad_id`, `channel_id`, `last_shown` (the break number it last aired in), PK on both |
| `ad_actions` | `id`, `at` (ISO), `action` ∈ `quieter`, `removed`, `ad_id`, `title`, `source`, `channel_id` (the channel it was screened on), `detail` (the levels it moved between) |
| `programmes` | `id`, `channel_id`, `item_id`, `start`, `end` — one row per airing; a live channel has none |
| `blocks` | `id`, `channel_id`, `programme_id`, `kind`, `item_id`, `ad_id`, `in_point` (seconds into the file where the block starts), `start`, `end`, `promo_id` |
| `promos` | `id`, `segments` (JSON: `[{label, text}]`), `est` (estimated seconds, used to fit the slot before the audio exists) |
| `popup_facts` | `key` PK (artist, title and year joined), `mb_id`, `payload` (JSON), `status` ∈ `hit`, `miss`, `fetched`, `expires` (seconds) |
| `devices` | `id` PK (8 characters — what the panel shows), `token` UNIQUE (32 characters, the credential itself, never returned by a read), `name` (what the client or the owner called it, 40 characters at most), `ua` (the user-agent as it arrived: the kind of device the name does not say), `created`, `first_ip`, `last_ip`, `last_seen` (milliseconds, because they are compared against `Date.now()`), `last_channel` (the channel it last asked for; NULL until it plays one) |
| `watch_state` | `viewer` (a short opaque string the client keeps for itself, 64 characters at most), `item_id`, `position` (seconds), `duration` (seconds; NULL when the client did not say), `mtime` (the file's own when the row was written — the read compares it, so a file that changed since reads back as `0`), `updated` (seconds), `done` (1 once `position` passes 95% of `duration`), PK on `(viewer, item_id)` |
| `watchlist` | `viewer` (the household `house` by default, or an explicit id 64 characters at most), `item_id`, `added` (seconds since the epoch — the first save is kept, and the rail orders newest first), PK on `(viewer, item_id)` |

Nothing stores a foreign key to `promos`, and `sources` is linked to `libraries` only by the
`ms://` prefix. Both are deliberate: a promo can be regenerated, and a source can be re-added without
rewriting every path.

## 4. Indexes, and the query each one serves

| Index | Serves |
|---|---|
| `idx_items_channel` | nothing (#34) |
| `idx_items_lib` | the scan's per-library sweep and `item_count` |
| `idx_items_show` | the show cascade and episode lookup by show |
| `idx_shows_lib` | the show cascade on a library delete |
| `idx_prog` (`channel_id, start`) | the guide window and "what is on now" |
| `idx_prog_item` | the program cascade when an item goes |
| `idx_ci_item` | the `channel_items` cascade from `items` |
| `idx_blocks` (`channel_id, start`) | `getBlockAt` — every segment decision the broadcaster makes |
| `idx_blocks_prog`, `idx_blocks_ad`, `idx_blocks_item` | the three cascades into `blocks` |
| `idx_ads_shown_ch` | the rotation read per channel (`scheduler.js:142`) |
| `idx_popup_expires` | the expiry sweep that lets the fact cache fill itself |
| the `watch_state` primary key (`viewer, item_id`) | the continue route's read — no index of its own is declared, because the key already is one |
| the `watchlist` primary key (`viewer, item_id`) | the watchlist routes' read — no index of its own is declared, for the same reason |
| the `devices` primary key and its UNIQUE `token` | the two lookups that table has: the panel reads one row by id, and the access hook reads one by the token a request carried — no index of its own, for the same reason `watch_state` has none |

## 5. What grows

| Thing | Grows by | Trimmed by |
|---|---|---|
| `programmes` | one row per airing, per channel, per roll-forward | `prune` (`scheduler.js:612-619`): everything that ended more than 3 h ago |
| `blocks` | 1 + one per ad, ident and promo, per airing | the same prune, same cut-off |
| `promos` | one row per generated announcement | the same prune deletes any promo no block refers to |
| `items` | one row per file | `safeRemovals` on scan, two scans apart |
| `ads` | one row per URL added | the user; `DELETE /api/ads/:id` also re-plans |
| `ad_actions` | one row per press in Setup > Diagnostics | nothing — it is the record of what was screened, and trimming it would be a decision to forget |
| `config/covers` | one image per poster, capped at 300 downloads per scan | nothing |
| `config/tts` | one audio file per announcement | `pruneCache`, 3 days, every 6 h |
| `config/live/*` (tmpfs) | 4-second segments | the broadcaster's 25 s reaper and the boot-time wipe (`server.js:901`) |
| `devices` | one row per client that paired | the owner, by removing one; a new access key clears them all, which is what keeps "un-pairs them all" true |
| `watch_state` | one row per viewer per unfinished file | nothing yet — the row goes when the file does, and a viewer who never comes back leaves theirs behind |
| `watchlist` | one row per viewer per saved title | the viewer, by removing a title; the row goes when the item does (foreign key cascade) |

## 6. Migrations that exist today

`migrate()` (`db.js:213-296`) repairs what it finds, each repair guarded by a pragma, so it is safe to run
on every open:

1. a pre-`music` `libraries` table whose `CHECK` refused every new type is rebuilt without it
   (foreign keys off, copy, drop, rename, back on);
2. `items.artist`, `items.album`, `items.probe_attempts`, `items.probe_checked`, and `items.channel_id`
   dropped with its index, because membership has always been `channel_items`;
3. `blocks.promo_id`;
4. `channels.grp`, `channels.network`, `channels.number_locked`, `channels.ads`, `channels.popups`,
   `channels.medium`;
5. `live_streams.medium`, the medium a live pack declares for its feed;
6. `libraries.channel_group`, `libraries.group_mode`, `libraries.enabled`, `libraries.live_pick`,
   `libraries.antenna`, `libraries.genres`, `sources.salt`, `ads.kind`, `ads.cuts`, `shows.audio_pref`;
7. `ads.gain`, the level a screened spot airs at. The table the screening is recorded in
   (`ad_actions`) needs no migration of its own: `openDb` runs `SCHEMA` before `migrate()`, and its
   `CREATE TABLE IF NOT EXISTS` is what an installed database meets on the next start.

A schema change that drops or renames a populated column is not a migration — it is an owner
decision, because an installed database is somebody's library.

