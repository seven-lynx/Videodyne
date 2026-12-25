# Channel names and the roster

Every channel the server creates is named automatically; a `name_override` is the only name that is the
user's (`docs/DATA-MODEL.md`). The automatic names come from one roster, `NETWORKS` in
`src/channels.js:25-134`, and follow three rules:

1. **A network is a brand word, and its channels lead with it.** `Nightshade` is the network;
   `Nightshade` (shows) and `Nightshade Grindhouse` (films) are two of its channels.
2. **The medium is never in the name.** No `TV`, `Cinema`, `Movies` or `FM`: the number band, the
   guide's filter and the logo lockup are what say which is which.
3. **Brand repetition is the point; generic repetition is the defect.** Three channels all saying
   "Cinema" describe nothing; three saying `Nightshade` describe a network.

Real networks are lumpy, so not every genre has a sibling: four film genres carry a brand of their own,
because their television counterpart belongs to a different network.

## Names that are not cleared yet

Everything above is the fork's own invention, but six names are close enough to an ordinary phrase that
they want a trademark search before a release markets them: **`Gavel Lineup`**, **`Hearthside Popcorn`**,
**`After Hours`**, **`Extra Time`**, **`Bulletin`** and **`Cadence`**. NAMES Q2 put them in the roster
before that search existed and asked for them to be flagged here (ruled 2026-11-27: ship them, flag
them). The flag is what keeps a later rename cheap — each is one table row and one `NETWORKS` entry in
`src/channels.js`, a user override (`name_override`) wins over all of them, and no `tvg-id` is derived
from a name.

The network words are coined and share no mark with a broadcaster. These six are ordinary English used
across the industry, which is exactly why they get the search before a store listing or a printed guide
names them.

A genre that is **not** on the roster invents no channel. The item falls to the catch-all for its medium
(below), because a genre nobody funded is not a brand.

## Scripted networks: a show channel and a film channel, 200 apart

| Network | Television | Film | Numbers (TV / film) |
|---|---|---|---|
| Nightshade | Nightshade | Nightshade Grindhouse | 110 / 310 |
| Nailbiter | Nailbiter | Nailbiter After Dark | 113 / 313 |
| Chortle | Chortle | Chortle House | 116 / 316 |
| Longform | Longform | Longform Goldleaf | 119 / 319 |
| Herringbone | Herringbone | Herringbone Cipher | 122 / 322 |
| Gavel | Gavel | Gavel Lineup | 125 / 325 |
| Slowburn | Slowburn | Slowburn Candlelight | 128 / 328 |
| Warpwell | Warpwell | Warpwell Deep Field | 131 / 331 |
| Runegate | Runegate | Runegate Mythos | 134 / 334 |
| Hearthside | Hearthside | Hearthside Popcorn | 137 / 337 |
| Inkwell | Inkwell | Inkwell Flipbook | 140 / 340 |
| Fieldwork | Fieldwork | — | 143 / — |
| Redline | Redline | Redline Blast Radius | 146 / 346 |
| Trailhead | Trailhead | Trailhead Compass Rose | 149 / 349 |
| Foxhole | Foxhole | Foxhole Beachhead | 152 / 352 |
| Dustline | Dustline | — | 155 / — |
| Recollect | Recollect | Recollect Monolith | 158 / 358 |
| Portrait | Portrait | Portrait Testament | 161 / 361 |
| Backbeat | Backbeat | Backbeat Amplifier | 164 / 364 |
| Marquee | Marquee | — | 167 / — |

Six more channels share a network without pairing with one:

| Channel | Network | Genres |
|---|---|---|
| Chortle Open Mic | Chortle | stand-up |
| Longform Short Season | Longform | mini-series |
| Longform Teleplay (film) | Longform | tv movie |
| Slowburn Longstory | Slowburn | soap |
| Hearthside Kites | Hearthside | children, kids |
| Inkwell Cel Frame | Inkwell | anime |

The scheduler's station idents read the same slugs: a bumper whose file name carries a network
(`bump-nightshade.mp4`, `Chortle Bump.mov`) plays before every program on that network's channels,
and a network with no bumper of its own keeps the random choice from the rest of the ident library.

## Film-only brands

| Channel | Number | Genre |
|---|---|---|
| Verity | 370 | documentary |
| Tumbleweed | 373 | western |
| Overture | 376 | musical |
| Guffaw | 379 | comedy |

## One-brand television channels

| Channel | Number | Genre |
|---|---|---|
| Buzzer | 170 | game show |
| After Hours | 173 | talk |
| Unscripted | 176 | reality |
| Skillet | 179 | food |
| Passages | 182 | travel |
| Curio | 185 | special interest |
| Extra Time | 188 | sport |
| Bulletin | 191 | news |
| Small Print | 194 | indie |
## Franchise networks: a body of work, played in order

A franchise is a brand whose membership is a rule over the library rather than a genre
(`src/franchises.js`). It is inferred only when the library holds it: a film franchise needs three
matching films, and a television franchise the same `minChannelMinutes` a genre channel needs. Its
number block is reserved like every other network's, so a channel created later never takes 197 or
397.

| Network | Television | Film | Numbers (TV / film) | Membership |
|---|---|---|---|---|
| Marvel | Marvel | Marvel Multiverse | 197 / 397 | a title the brand owns, or a `Marvel Studios` credit |
| DC | DC | DC Universe | 200 / 400 | a DC title; *Dredd* and *Judge Dredd* are 2000 AD and stay off |
| Star Wars | Star Wars | Star Wars Saga | 203 / 403 | `Star Wars`, `Rogue One`, `Solo`, or the shows |
| Bond | — | Bond | — / 406 | the 25 official films; the 1967 *Casino Royale* spoof is not one |
| Tradecraft | Tradecraft | Tradecraft Ops | 206 / 409 | the *Mission: Impossible* films and television series |
| Precinct | Precinct | Precinct Lineup | 209 / 412 | the *Lethal Weapon* films and the 2016 series |
| Vault | Vault | Vault Heist | 212 / 415 | the *Ocean's* heist films |
| Behemoth | Behemoth | Behemoth Colossus | 215 / 418 | the *Jurassic Park* and *Jurassic World* films and shows |
| Paradox | Paradox | Paradox Loop | 218 / 421 | *Back to the Future* on film and in the animated series |
| Apex | Apex | Apex Dominion | 221 / 424 | every *Planet of the Apes* film and the 1974 series |
| Hive | Hive | Hive Brood | 224 / 427 | *Alien*, *Aliens*, *Prometheus* and the *Alien* shows; *Alien Nation* stays off |
| Castle Rock | Castle Rock | Castle Rock Night | 227 / 430 | Stephen King adaptations, from *Carrie* and *The Shining* to *Castle Rock* and *The Outsider* |
| Treasure | Treasure | Treasure Quest | 230 / 433 | the *Indiana Jones* films and *The Young Indiana Jones Chronicles* |
| Outbreak | Outbreak | Outbreak Isolation | 233 / 436 | the *Resident Evil* films and the series |
| Machine | Machine | Machine Uprising | 236 / 439 | the *Terminator* films and *Terminator: The Sarah Connor Chronicles* |
| Pixar | Pixar | Pixar Films | 239 / 442 | a *Pixar Animation Studios* credit, or one of the studio's own titles |

The film channel plays in the order the source material asks for, not the order the files arrived:
Star Wars runs Episode I-III, *Solo*, *Rogue One*, IV-IX; the Marvel channel runs the MCU timeline and
then the legacy Fox and Sony titles by year; Bond and DC run in release order. The second wave runs
in release order too, with *Back to the Future* pinned to Part I, Part II and Part III. A television
channel plays the earlier show first and each show's episodes in season and episode order. At the end
the marathon loops, and a restart carries on from what last aired rather than the top.

Unlike a genre channel, a franchise channel is not re-weighted by the time of day: a marathon that
reordered itself after dark would not be a marathon. The member patterns are anchored, because
`avengers` sits inside `Scavengers` and `blade` inside `Sling Blade`; each exclusion is a test.

These names are third-party franchises, used here to describe the content the owner's library holds.
They are not marks the fork claims, no `tvg-id` is derived from them, and an owner's `name_override`
wins as it does everywhere else. A franchise brand ships no mark yet, so its channel draws its name
in the corner until art exists.



## Music: one channel and one station on a brand

The video channel is the bare brand; the station is the same brand plus a **dial position**, the way a
real station is known by its frequency. Radio folds sub-genres into one family (Indie Rock, Hard Rock
and Rock are one station); music video keeps one channel per genre tag, so a second sub-genre of the
same brand is told apart by its genre in brackets.

| Video channel | Station | Genres |
|---|---|---|
| Blocks | Blocks 92.1 | hip, rap |
| Velour | Velour 94.7 | r&b, soul, funk |
| Strobe | Strobe 88.3 | dance, electro, house, techno, trance |
| Anvil | Anvil 96.2 | metal |
| Pin | Pin 90.9 | punk |
| Bedsit | Bedsit 91.7 | indie, alternative |
| Watt | Watt 98.4 | rock |
| Gloss | Gloss 100.1 | pop |
| Dusty | Dusty 87.9 | country |
| Cadence | Cadence 103.2 | jazz |
| Smokestack | Smokestack 89.5 | blues |
| Kindling | Kindling 90.3 | classical |
| Tidepool | Tidepool 95.8 | reggae |
| Moonshine | Moonshine 93.6 | folk |
| Score | Score 97.5 | soundtrack |
| Caliente | Caliente 99.1 | latin |
| Hallyu | Hallyu 101.8 | k-pop |

### Video-only brands: a channel with no station

A genre can reach the guide as a music-video channel without a station. These rows are marked
`videoOnly` in `src/channels.js`, have no dial position, and invent no station: the owner's own folder
of that genre already names one, and a frequency nobody chose would be a name for a channel that never
airs. A local track tagged with one of these falls to `Frequency`, exactly as it did before the brand
existed.

| Video channel | Genres | Offered by (`src/music.js`) |
|---|---|---|
| Sublevel | drum and bass, dnb, jungle, dubstep | UKF |
| Sunbird | afrobeats, afropop, amapiano | COLORS |
| Brisa | reggaeton, latin trap, cumbia, bachata | — |
| Shinkansen | j-pop, city pop, j-rock | THE FIRST TAKE |
| Haze | shoegaze, dream pop, ambient, chillwave | Ashley Macallister (Chilling) |
| Angst | pop punk, emo, post-hardcore | Fueled By Ramen |
| Chrome | synthwave, retrowave, darksynth, synthpop | NewRetroWave |
| Cartridge | game music, video game music, chiptune | GameChops |
| Chorus | gospel, worship | Bethel Music |
| Porchlight | americana, bluegrass, folk punk | GemsOnVHS |
| Monsoon | bollywood, desi, indian film | T-Series |

The last column is the curator the Libraries tab offers, not a requirement: the genre channel exists
whenever an item carries the tag, from a folder or from an added channel. A dash is a genre with no
curator offered yet. A brand can also offer a **second row**, and that row may name a playlist rather than
a channel: Strobe offers *Night Out* beside Spinnin' Records, Sublevel offers *Tripping* beside UKF, and
each one's tag (`electro`, `dubstep`) already belonged to that brand, so the two rows air on the one
channel instead of inventing a second one.

A tag that merely contains another family's key resolves to the *longer* one — `k-pop` reaches Hallyu,
not Gloss, and `city pop` reaches Shinkansen — because the family is chosen by exact key first and then
by the longest key the tag contains (`musicFamily`, `src/channels.js`).

## Eras: deliberately not network-branded

An era is its own identity; it is not "the old-film channel of a brand".

| Era | Film | Music video | Radio |
|---|---|---|---|
| pre-1960 | Nitrate | Shellac | Wireless |
| 1960s | Pop Art | — | — |
| 1970s | Grain | Glitter | AM Gold |
| 1980s | Neon | VHS | Cassingle |
| 1990s | Rental | Dial-Up | Minidisc |
| 2000s | Millennium | Ringtone | MP3 |
| 2010s | Widescreen | Feed | Streamline |
| 2020s | Now | Loop | Airwave |

A dash is a medium that has no channel for that era: a 1960s music video stays on its genre station
rather than being filed under a name nobody chose. Era channels are on for films by default
(`movieDecadeChannels`; switching it off folds a film back into its genre channel) and always on for
music videos and radio (`docs/SETTINGS.md`).

## Catch-alls

| Medium | Channel | Network | When |
|---|---|---|---|
| shows | The Spare | `the-spare` | no studio tag reached the threshold and no genre is on the roster |
| films | Backlot | `backlot` | the same, for films |
| music video | The B-Side | `the-b-side` | the same, for music videos |
| radio | Frequency | `frequency` | the same, for tracks |

## Starter packs

The archive.org starters (`docs/STARTER.md`) are `libraries` rows of type `starter` whose path is
`starter://<id>`, each carrying its own name as `channel_group` with `group_mode='single'`
(`src/starter.js`). That pair is the whole mechanism: `src/channels.js:614-616` gives the pack one
channel named after it and keeps it out of the genre, studio and decade channels - the same rule a
hand-made "one channel" library gets. So a pack is curated the way a group channel is.

What that group does not do is add a chip of its own. One chip per group would give every pack a tab
holding the single channel the TV, Movies or Radio chip already lists, so a group of one channel never
reaches `channels.grp` as its name (`src/channels.js:459-466`): it carries a **set label** instead.
`stampChannelSets` (`src/channels.js:502-518`) writes `Signature` on a channel fed by starter packs only
and `Custom` on one built from a group the owner named, and `syncLiveChannels` writes `Antenna` on the
channels of a place the owner installed from iptv-org (a country, a broadcast area or a city, `Antenna`
below) - one chip per set, and no chip at all when a set is empty. Both clients build a chip per distinct
`grp` and drop an empty one, so nothing in the web guide or the Android app had to change.

A group that also keeps its genre channels (`group_mode='both'`) is a category, not a set: it keeps a
chip of its own name, beside the set labels. All three labels are reserved - `createCustomChannel` refuses
them as a channel name, because a channel of that name would put its own group on the chip row.

One pack has no catalog to fold: a `live` pack (`nasa`, then the twenty channels beside it) has its sync
write a single `live_streams` row - the row a pasted YouTube link writes - and `syncLiveChannels` in
`src/channels.js` makes its channel the way it makes any other live one. That is why the guide gives it a
rolling entry instead of a schedule, and why it needs `yt-dlp` to play. They are all `optIn`, so a first
boot offers them and does not add them. A pack whose feed is a music station declares `medium: 'music'`, and
its channel takes that medium instead of the `Signature` chip: that shelf is the television the pack ships, a
station of Rhino's is not, and the medium is the chip that lists it (`docs/STARTER.md`). Eighteen of the
twenty-one declare one; a link pasted into Setup declares none and keeps the chip it had. A Twitch source is
a live event rather than a 24/7 stream: `syncLiveChannels` keeps it at one program even when the check says
it is off air, and the guide says `Off air` instead of dropping the channel.

## Custom channels

A channel the owner makes by hand is a channel `inferChannels` builds from an authored record - never a
`channels` row somebody inserted, because a row the planner did not produce is zeroed by the next re-plan.
There are two such records, and the **pick** is the one a folder inside a library needs:

- **Picks** (`custom_channels` + `custom_channel_sources`, `POST /api/channels/custom` with `picks`).
  `custom_channels` holds the key, the name and the medium the owner chose; each source row is a folder
  (matched as a path prefix) or one file (matched exactly). That is the only record that can name a film
  folder in the middle of a 500-film library: a Bond channel is twenty-five folder picks, and nothing is
  added to the library, moved or rescanned. The medium the form carries is `channels.kind`, so the guide's
  Movies, TV, Clips or Music Videos chip inks the channel, and `stampPicked` writes the **Custom** label.
- **Groups** (`channel_group` + `group_mode='single'` on the libraries behind it), the older answer, which
  is what a starter pack is too. `createCustomChannel` still takes `libraryIds` and `folders` this way, and
  a channel built so can be converted: the first `picks` save writes the record under the key it already
  had and takes the group off the libraries, so nothing it aired leaves the channel. A **pack** is refused,
  because its sources are the catalog.

A pick is **additive**: the title also stays on the genre, decade or studio channel it aired on, so a
channel the owner makes is one more place it shows and never a move (the owner's 2026-12-12 ruling). Two
custom channels may therefore hold the same title, and a pick claims nothing. A folder that loses its
media is reported `missing` by `GET /api/channels/:id/sources` rather than quietly shrinking the channel.

A channel the owner made starts with **advert breaks off** (`channels.ads = 0`): their broadcast, their
choice. The tick is on the create form and in the **Ads** column, and switching it changes that channel's
future guide and nothing else. Removing every source empties the channel without deleting it - its name,
number, logo and picks are kept, so it comes back when a folder does, and Setup > Channels says why it is
empty meanwhile (`why` on the row, `GET /api/channels?all=1`) - and `DELETE /api/channels/:id`
removes the record too, or the next plan would build the channel straight back.

Two rules follow from the key being the name. **Renaming is `name_override`**, never the group: a rename
keeps the channel, its number, its logo and everything it has aired, while renaming the group would orphan
the row. And **a name belongs to one channel** - a name another library's group or another record already
carries is refused with `409`, because two channels with one name would merge on the next scan.

Every custom channel sits under the **Custom** chip, so fifty of them are still one tab in the guide. The
name is reserved - `createCustomChannel` refuses `Signature`, `Custom` and `Antenna` as a channel name, and
the retired `Included` with them - and a channel that loses every source keeps no chip at all, so the Custom
chip disappears again when the last one is emptied.

A custom channel with a playlist behind it is a **live** channel instead, because a stream has no schedule
to plan: `POST /api/live/preview` reads the list, the owner ticks an entry, and the picked URLs go into
`libraries.live_pick` so a rescan mirrors only those (`src/iptv.js`). One playlist is one library - `path`
is `UNIQUE` - so two custom channels from one city list share it and each keeps its own entry. The same
preview offers the whole list as one source when the owner wants every stream, tested, with its switches.

## Antenna

Setup > Libraries installs a **place** rather than a list: pick a country, a broadcast area (an ISO 3166-2
subdivision - a US state, a Spanish province) or a city, and every free channel iptv-org publishes for it
arrives as one `iptv` library. The catalog is iptv-org's own `PLAYLISTS.md` (`src/places.js`): it is the
index of the playlists that exist, nested country > area > city, so a pick cannot 404 a moment later -
which a list built from their JSON city database, most of which has no playlist, could.

The library row carries the place's code in `libraries.antenna` (`us`, `us-ca`, `uslax`), and that one
column is the whole difference between an antenna and a pasted playlist:

- its channels wear the **Antenna** chip, ahead of `Signature` and `Custom`;
- they are all switched on, with no 80-channel cap. The owner asked for one place, not for a list to prune,
  and the health check takes a dead stream off the guide on its own (`item_count`) and puts it back when
  the stream answers again, so nothing has to be switched off to hide it.

Installing a place whose playlist was already added by hand adopts that library rather than adding a
second (`libraries.path` is `UNIQUE`) and keeps the name the owner gave it; a playlist that cannot be read
leaves no source behind. Removing the source removes its channels, as it does for any live source.

## Logos

The corner draws one of three things, in this order:

- **the file you uploaded**, one per channel in `config/logos/<channelId>.png|jpg|webp` (`src/logos.js`), scaled to 7.5% of the picture height at 75% opacity;
- **the mark the app ships for that brand** - a network, a station, an era or one of the four
  catch-alls - drawn from `public/networks/<stem>.png` (`src/networkart.js`), so a channel that came
  with Videodyne wears its own emblem instead of its name;
- **the channel name**, in white, when it has neither (`src/broadcaster.js`).

The uploaded file is not a database blob, so it survives a rescan and is not carried by a database
backup alone; the shipped marks travel with the image, and an upload always outranks one.

Setup > Channels offers two ways to set a file of your own:

- **Add / Change** uploads a PNG, JPEG or WebP up to 2 MB. It wins: the download below never replaces
  a logo the owner added.
- **Download missing logos (N)** fetches station logos from
  [tv-logo/tv-logos](https://github.com/tv-logo/tv-logos) for the channels that have none, the
  streaming services included. The job runs
  on the server with four downloads in flight; Setup can be closed and the guide keeps playing, and the
  toolbar says `Logos 12/48` until it finishes. The Channels tab shows the same progress with **Stop**.

Only the owner's own media is touched: television, film and clips channels that are a studio or group
channel (named after something in the library) and whose items come from a library that is not `iptv`,
`youtube`, `youtube_games` or `starter`. Live channels, IPTV playlists, YouTube channels, replay
channels, starter packs, talk stations, music and radio channels, the roster brands and the catch-alls
are skipped - a roster brand and a station already wear their own mark, and tv-logos has no catalog
for a radio station. A channel that already has a logo is skipped, so a run is safe to repeat, and the
run names the channels it could not match (`no match: ...`) instead of reporting only a count.

The catalog is organized by country, and four listings are read: `united-states` (790 files),
`united-kingdom` (747), `canada` (291) and `misc/media` (54), the streaming services - Apple TV+,
Netflix, Hulu, Max, HBO Max, Disney+, Paramount+, Peacock, Prime Video, YouTube TV - which carry no
country suffix at all. A channel name is matched against a file's base name
(`abc-us.png` -> `abc`, `bbc-one-uk.png` -> `bbc-one`), with `&` read as `and` and `+` as `plus`
(`A&E` -> `a-and-e`, `Disney+` -> `disney-plus`), and with dashes ignored when that is the only way to
match (`ITV1` -> `itv-1`). A few short names are read as their long form (`CW` -> `the-cw`,
`Nat Geo` -> `national-geographic`, `AppleTV` -> `apple-tv-plus`, `Prime Video` ->
`amazon-prime-video`). When the name finds nothing, the medium word is tried both ways, so `Discovery`
finds `discovery-channel`, `Hallmark` finds `hallmark-channel`, `Sundance` finds `sundance-tv`, and
`USA Network` finds `usa`. A base that exists in two countries without a hint in the name
(BBC/ITV/Sky are UK; CBC/CTV/Citytv/TSN and a name that says Canada are Canadian) is left for a manual
upload rather than guessed, and local affiliates and call signs are not guessed either. When a
streaming service has both a country-suffixed copy and a suffix-less `misc/media` entry
(`disney-plus-us.png`, `disney-plus-uk.png` beside `misc/media/disney-plus.png`), the suffix-less
`misc/media` entry wins, so Disney+, HBO Max and Paramount+ match; a base that exists only in two
country folders is still skipped. A few
country-tagged names and longer catalog bases are matched by a small alias table (`ABC (US)` ->
`abc-us.png`, `CBS` -> `cbs-logo-white-us.png`, `History Canada` -> `history-channel-ca.png`,
`Sky Atlantic (UK)` -> `sky-atlantic-uk.png`, `TNT (US)` -> `tnt-us.png`).

A sub-brand or retired service with no logo of its own gets its parent network's mark from a fixed
list (`CBS All Access` -> CBS, `Amazon Freevee` -> Amazon, `ITVX` -> ITV, `Space` -> CTV), tried
only after every direct spelling misses; the run reports how many logos used the parent network's
logo. A name with no table row stays unmatched.

The listing is cached for seven days at `config/logos/tv-logos.json` (names only, four GitHub
requests), so a repeat run with the same channels is just the logo downloads; if GitHub is unreachable
the stale cache is used, and a run with no cache at all reports the error instead of failing silently.
A cache written before `misc/media` was read is fetched again rather than trusted.
The third-party artwork is **not bundled** with Videodyne: tv-logos is CC BY-SA / CC BY-NC-SA and every
mark belongs to its holder, so a downloaded logo is for the owner's own screen and is never
redistributed by the app (`BRAND.md`). The marks in `public/networks/` are this fork's own artwork,
drawn for its brands, and are the one part of the corner that ships.

A logo appears on the channel's next program, not mid-program: the broadcaster builds the
filtergraph for one item at a time, so no viewer's stream is restarted to add one.

## Numbers

A guide number is a band, so the medium is legible from the number alone and a network added later takes
the next free slot in its own band instead of renumbering every channel below it.

| Band | What sits in it |
|---|---|
| `110-299` | television: a roster channel on the number the roster reserves for it (Nightshade 110), with studios, groups and the catch-all filling the free slots around them |
| `310-449` | films, 200 above their television sibling (Nightshade Grindhouse 310); the film-only networks sit here as well |
| `450-499` | a group of clips |
| `500-599` | the music video channels (`Cadence`), whose station carries its dial position in its name rather than its number |
| `600-699` | live channels, one per stream |
| `800-899` | the radio stations (`Cadence 103.2`) |
| `1000-1999` | a Plex source's films, then `2000-2999` its television, and a thousand per kind after that: one block per source kind, so a server arrives beside the folders instead of inside their bands |

A channel a media server built also carries `channels.source_id`, which the guide draws as a dim line under the
channel name and as a chip beside the group chips, and which the tuner puts beside the channel name in
`tvg-name` and as a second `<display-name>`. A folder guide and a Plex guide can each hold a `Horror`, and
those three places are how a viewer tells them apart without opening either one.

`number` is assigned when the channel is created (`src/channels.js:170-188`, used at `channels.js:770`), and a
channel that exists keeps the number it has. `PATCH /api/channels/:id` (`src/server.js:451-461`) lets the
owner pin one by hand, and that number is **locked** (`channels.number_locked`): the pass below moves
every other channel and never that one.

An install that predates the bands is laid out once, at boot and before the port opens (`renumberBands`,
`src/channels.js:902`): every unlocked channel moves to the number the roster reserves for it or to
the first free slot in its band, each move is logged as `[numbers] <name>: <old> -> <new>`, and
`settings.numbers = 'bands2'` keeps it to one run. A guide that reorders is something the owner can read
in the log rather than discover.

Studio, group, talk and live channels are outside the roster and carry no `network`, so they take the free
slots of their band rather than a reserved number - and a reserved number is held for its channel even while
that channel does not exist yet, so a studio cannot sit on it and keep it when the library that funds the
network arrives. A band that runs out of slots continues past its ceiling and then past the bands after it:
hundreds of live streams fill `600-799` and then `900` and up, never a number a station owns in `800-899`.

## Where this lives

| Thing | Where |
|---|---|
| the roster, and which genre reaches which channel | `src/channels.js:25-134` |
| the franchise roster, its member patterns and the order it plays in | `src/franchises.js` |
| the bands, and the number a network reserves | `src/channels.js:146-181` |
| the one-time pass that lays an existing guide out | `src/channels.js:902` |
| the music families and the station dial positions | `MUSIC_FAMILIES` (`src/channels.js:212-253`), and the lookup that picks one (`musicFamily`, `channels.js:254-269`) |
| the genres that reach a channel but no station | `videoOnly` rows in `src/channels.js:217-227` |
| the music channels the Channels tab offers, the curator behind each, and the ones the owner pasted | `src/music.js` (the rows, `musicCatalog`, `musicOwned`, `channelUrl`, `addMusicLibrary`, `seedPlaylistChannels` for the three rows that air as a channel of their own, `GET /api/music`, `POST /api/music/channels`), `musicGenres` (`src/channels.js`) for the genres a pasted channel may be filed under, `tools/music.mjs` (the check) |
| a YouTube channel read as music videos: the artist split, the source's genres, and the Videos tab | `artistAndTitle` + `libraryGenres` + `scanUrl` (`src/youtube.js`), `libraries.genres` (`src/db.js:23`), the `youtube_music` branch of `scanLibrary` (`src/scanner.js:186-189`) |
| the era table | `src/channels.js:283-292` |
| the catch-alls | `src/channels.js:303-308` |
| a starter pack's one channel, and the set chip it is under instead | `channel_group` + `group_mode='single'` on its `libraries` row (`src/starter.js`); `stampChannelSets` (`src/channels.js:502-518`) |
| the place an antenna source was installed for, and the chip and cap it changes | `libraries.antenna` (`src/db.js:22`), `installAntenna` (`src/iptv.js:176-192`), `ANTENNA_CHIP` + `syncLiveChannels` (`src/channels.js:452`, `channels.js:840-903`) |
| the countries, broadcast areas and cities a source can be installed for | `src/places.js` (the parse, the cache and the address), `GET /api/live/places`, `POST /api/live/antenna` (`src/server.js:621-628`) |
| the `network` and `number_locked` columns | `src/db.js:58-65` (fresh), `src/db.js:253-256` (upgrade) |
| the row the API sends, `network` and `medium` included | `CHANNEL_COLUMNS` (`src/channels.js:199`) |
| the guide's Networks and Genres chips, which filter that field for video, and the medium every medium-deciding chip reads | `mediumOf` + `FILTERS` (`public/app.js:63-79`) |
| what a scan produces | `test/channelnames.test.js` |

