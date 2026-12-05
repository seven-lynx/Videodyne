# Ad packs

An ad pack is a curated list of commercials that **stream from archive.org**: adding one puts a whole
decade of adverts in the pool, removing one takes them out again, and nothing is ever downloaded. A
pack is a manifest in `src/adpacks/` — one module per pack, assembled by `src/adpacks/index.js` — and
the Ads tab is where an owner adds one.

Nothing is seeded and nothing airs until it is ticked: `adsEnabled` is off by default, and no pack is
ever added for you.

## The catalog

| Pack | Era | Spots | Advertising | Basis |
|---|---|---|---|---|
| `ads-1950s` | 1950s | 57 | 1 h 35 min | `pd-us` |
| `ads-1960s` | 1960s | 83 | 2 h 48 min | `uploader-claim` |
| `ads-1970s` | 1970s | 154 | 2 h 12 min | `uploader-claim` |
| `ads-1980s` | 1980s | 158 | 4 h 31 min | `uploader-claim` |
| `ads-1990s` | 1990s | 207 | 6 h 28 min | `uploader-claim` |
| `ads-2000s` | 2000s | 219 | 8 h 52 min | `uploader-claim` |
| `ads-reels` | every era | 84 | 78 h of tape | `uploader-claim` |

962 rows. The decade packs are single spots; `ads-reels` is 84 **whole recorded breaks** — a night of
advertising as it was taped off air, which the scheduler airs as a random chunk of the sitting it came
from rather than from the beginning.

## What a basis is

Every pack states the claim it rests on, and the Ads tab repeats it next to the pack's name. The word
is used literally: it is the reason the material can be aired, and it travels with the rows.

| Basis | Means |
|---|---|
| `pd-us` | an American work from before 1964, most often in the public domain because its copyright was not renewed |
| `uploader-claim` | after 1963, so **no series-wide public-domain claim can carry it**. The basis is the uploader's, as archive.org hosts it, and it is unverified |
| `cc-by` | offered under a Creative Commons licence |
| `us-gov` | a work of the US federal government |

Advertising is a weak claim even in its best decade, which is why only the 1950s pack rests on
`pd-us`: the first spot sampled after 1963 carried no licence mark at all. A pack from 1964 onwards
therefore says what it really is instead of quietly asserting a public-domain claim it cannot support —
and every pack is opt-in, so this is an offer an owner accepts, not something a first boot switches on.

There is no 2010s pack. On those uploads archive.org's `year` is the year the uploader posted, not the
year the advert aired: a dozen sampled rows in the 2010s bucket were 1970s-to-2000s spots, so the pack
would have dated them a generation late and the era matcher would have avoided exactly the programmes
they belong against. The reason is recorded at `src/adpacks/index.js:22`.

## How a spot airs

- **It is streamed, not copied.** The row's `file` is an `https://archive.org/download/...` URL and
  ffmpeg reads it over HTTP, the way a remote library is played. Adding a pack writes no file at all:
  the rows arrive `ready`, so the download queue never sees them.
- **Its year is in its title.** `addAdPack` (`src/ads.js:115`) writes `Title (1985)`, which is exactly
  the shape `guessAdYear` reads (`src/daypart.js:67`), so a 1989 programme draws 1980s spots at 8x
  weight and 1970s ones at 0.6x (`src/daypart.js:79`). A spot with no year is neutral rather than
  excluded.
- **A recorded break plays a random chunk.** Anything over ten minutes is a reel
  (`REEL`, `src/scheduler.js:105`), so `ads-reels` behaves like the middle of a real break rather than its
  opening titles. A reel whose adverts were found at import plays one of them whole instead (the cut list
  in `ads.cuts`, `docs/SCHEDULE.md` §4), but a pack's rows are streamed and never downloaded, so nothing is
  scanned for them and every `ads-reels` row keeps the random chunk. Two channels airing reels at once is
  two range requests to archive.org, not two copies on disk.
- **A hole in the schedule can be filled from a pack.** `pickFiller` (`src/broadcaster.js:428`) asks
  `adPlayable` (`src/ads.js:175`) rather than checking for a local file, which is what lets a streamed
  spot cover a gap.
- **A spot made for television is television wherever it airs.** A pack declares `kind` (`tv`), and
  `AD_KINDS` (`src/scheduler.js:315`) decides which kinds accept it: a `tv` spot airs on TV, clips and
  film channels alike, a `movie`-kind trailer stays on film channels, and `all` airs anywhere. There is
  no movie-trailer pack yet; the column is there for one.
- **A channel can be switched off for adverts.** `channels.ads` (`src/db.js`) is the owner's switch, and
  `extendOne` (`src/scheduler.js:583`) hands the planner an empty pool when it is 0 - no break, and no
  filler before a programme, on that channel alone. A channel made in Setup > Channels starts at 0
  (`createCustomChannel`), so a custom channel is a channel and not a commercial break between two films
  until its owner says otherwise.
- **Every channel that can break does.** A TV and a film channel break mid-programme, a clips channel
  breaks after each 30-minute rotation entry, and a spoken-word station breaks between two programmes.
  A music or radio station plays back to back and never breaks (`docs/SCHEDULE.md` §5).

## Adding and removing

| Route | Effect |
|---|---|
| `GET /api/adpacks` | every pack with its spot count, its length, its basis, and how much of it the pool already holds |
| `POST /api/adpacks` `{id}` | writes the whole pack as ready rows; adding it again restores only what is missing |
| `DELETE /api/adpacks/:id` | removes that pack's rows and nothing else |

Nothing stores which pack a row belongs to. A pack owns the rows whose `source` is one of its items'
pages, and `ads.source` is `UNIQUE` (`src/db.js:66`), so the set is exact — which is why the catalog
needs no table, no column and no migration, and why one spot must never appear in two packs.

Removing a pack **leaves the airtime in place**: `blocks.ad_id` cascades on delete, so
`removeAdPack` (`src/ads.js:135`) clears `ad_id` first and the break stays scheduled for another ad.
No file is unlinked, because a streamed ad has no file of ours. The full contract is in
[API.md](API.md).

## Making a pack

`tools/adpacks.mjs` is the authoring aid and the only thing that asks archive.org whether a row is
still real:

```bash
node tools/adpacks.mjs --discover 1990s --write   # search, filter, write the manifest
node tools/adpacks.mjs --verify                   # re-check every row against the archive
```

`--discover` searches one decade of the `classic_tv_commercials` collection, most-downloaded first,
keeps what is playable and between 15 and 600 seconds, drops anything another pack already pins, and
writes `src/adpacks/ads-<decade>.js` with the basis its own rows imply. `--verify` compares every
pinned file name and duration with the item's metadata and fails loudly when an item has gone dark or
its copy has moved; the `verified` date in each pack is when that last ran clean.

One rule the tool enforces on titles: **no year survives in a manifest title.** The row carries its
own year, `addAdPack` appends it for the pool, and `guessAdYear` reads the *first* year it finds — so a
year left inside a title hijacks the era match for that spot, and a 1988 promo titled after its 2009
DVD release would air against noughties programmes.

## Where the code is

| File | Holds |
|---|---|
| `src/adpacks/index.js` | the catalog, `packById`, and the `source` URLs a pack owns |
| `src/adpacks/ads-*.js` | one pack: id, name, era, kind, basis, source, and the pinned rows |
| `src/starters/row.js` | the `row()` shape a pack and a starter pack share |
| `src/ads.js` | add, remove, status and the "can this air" predicate |
| `src/server.js` | the three routes |
| `src/archive.js` | `archiveDetailsUrl` (a row's `source`) and `downloadUrl` (its `file`) |
| `tools/adpacks.mjs` | the generator and the verifier |
| `test/adpacks.test.js` | the shape, the round trip, and the hole a streamed ad fills |

