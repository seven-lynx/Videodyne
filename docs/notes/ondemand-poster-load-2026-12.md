# On Demand poster load, 2026-12

Measured 2026-12-25 against a read-only copy of the owner's desktop library database
(`%APPDATA%\videodyne-desktop\videodyne.db`) in a fresh config folder, on a temporary server
(`PORT=8431`, `VIDEODYNE_HOST=127.0.0.1`) running this repo's code. The owner's installed app,
database and media folders were not modified. The browser was headless Chromium 1260 at
1920x1080, driven through the same CDP Network domain the browser devtools panel uses; cache
was disabled for one pass and enabled for the next on the same profile. Each time is from the
click that opens On Demand to all poster images complete plus two paint frames, over three
runs per mode.

## One On Demand Home screen, before any change

- 22 rails, 176 rendered `.odtile` tiles, and 159 `/api/art/` images in the DOM: 157 tile
  posters plus 2 in the hero and info header. There are 148 distinct `/api/art/:id` URLs.
- Cache disabled: 148 `/api/art/:id` requests reached the server, 143 answered `200` and 5
  answered `404`. The `200` poster bodies total 77,363,401 bytes (73.8 MiB); the largest
  single poster is 2,265,199 bytes (`In the Grey`, id 591). Wire transfer for the pass was
  77,408,604 bytes.
- Cache enabled: 143 of the 148 were served from the browser cache and the same 5 `404`s
  were requested again (810 bytes on the wire); the poster content is still 77,363,401 bytes.
- Time to the last poster painted: cache disabled 1966.0 / 3528.9 / 2805.3 ms (median
  2805.3 ms); cache enabled 713.6 / 1070.1 / 1121.1 ms (median 1070.1 ms). This workstation
  showed the usual run-to-run spread; the values are as printed by the three runs.
- Empty tiles: 24 of 176. 19 tiles have no `posterId` and draw an empty `.odart` box; 5 tiles
  have a `posterId` whose `/api/art/:id` answered `404` and its `onerror` hides the image. 152
  tiles painted a poster.
- The full 22-rail payload carries 405 tiles with a `posterId` over 366 distinct poster ids:
  349 answer `200` and 17 answer `404`. The rendered screen at 1920x1080 shows one page per
  rail, which is why 5 of the 17 appear as rendered tiles.

## 404 ids and poster paths

The 5 rendered 404s are marked `*`. Every item below has `items.poster` = `NULL` and
`shows.poster` = `NULL`; the show path is where a poster file would otherwise live.

| id | library type | item | `items.poster` | `shows.poster` | show path |
|---|---|---|---|---|---|
| 6574 * | Shows | Lanterns S1E1 Pilot | `NULL` | `NULL` | `E:\Shows\Lanterns` |
| 6593 | Shows | Malcolm in the Middle: Life's Still Unfair S1E1 Episode 1 | `NULL` | `NULL` | `E:\Shows\Malcolm in the Middle - Life's Still Unfair` |
| 6639 | Shows | Marshals S1E1 Piya Wiconi | `NULL` | `NULL` | `E:\Shows\Marshals` |
| 8187 * | Shows | Rooster S1E1 Release the Brown Fat | `NULL` | `NULL` | `E:\Shows\Rooster` |
| 8653 * | Shows | Scrubs (2026) S1E1 My Return | `NULL` | `NULL` | `E:\Shows\Scrubs (2026)` |
| 11833 | Shows | Widow's Bay S1E1 Welcome to Widow's Bay! | `NULL` | `NULL` | `E:\Shows\Widow's Bay` |
| 12841 | starter | Dragnet S1E1 The Human Bomb | `NULL` | `NULL` | `starter://dragnet/show` |
| 12861 | starter | The Beverly Hillbillies S1E1 The Clampetts Strike Oil | `NULL` | `NULL` | `starter://hillbillies/show` |
| 12880 | starter | The Adventures of Ozzie and Harriet S1E1 The Rivals | `NULL` | `NULL` | `starter://ozzie/show` |
| 12992 | starter | The Lone Ranger S1E1 Enter the Lone Ranger | `NULL` | `NULL` | `starter://lone-ranger/show` |
| 13001 | starter | Annie Oakley S1E1 Annie Finds Strange Treasure | `NULL` | `NULL` | `starter://annie-oakley/show` |
| 13006 | starter | The Cisco Kid S1E1 The Bates Story | `NULL` | `NULL` | `starter://cisco-kid/show` |
| 13048 | starter | One Step Beyond S1E1 The Bride Possessed | `NULL` | `NULL` | `starter://one-step-beyond/show` |
| 13052 | starter | Flash Gordon S1E1 The Planet of Death | `NULL` | `NULL` | `starter://flash-gordon/show` |
| 13097 * | starter | Sherlock Holmes S1E1 The Case of the Cunningham Heritage | `NULL` | `NULL` | `starter://sherlock-holmes/show` |
| 13103 * | starter | The Adventures of Robin Hood S1E1 Friar Tuck | `NULL` | `NULL` | `starter://robin-hood/show` |
| 13107 | starter | The Roy Rogers Show S1E1 Jailbreak | `NULL` | `NULL` | `starter://roy-rogers/show` |

## Cause named

- The six `Shows` rows are recently scanned shows whose folder exists but has no
  `poster.jpg` or other poster/cover/folder/thumb image; the scanner left `shows.poster` and
  `items.poster` `NULL`, so there is no file for `/api/art/:id` to open.
- The eleven `starter` rows point at `starter://...` paths and the starter pack writes no
  poster at all; both poster columns are `NULL`.
- `GET /api/art/:id` (`src/server.js:655-659`) checks only `items.poster` then `shows.poster`
  and answers `404` when neither exists. `src/ondemand.js:108` (`s.posterId ??= s._first`)
  gives every series its first episode's id as `posterId` even when no artwork exists, so a
  series with no poster always requests art that can only answer `404`. The 19 no-`posterId`
  tiles are the other path: a film or series row with `posterId: null` makes no request and
  draws the empty `.odart` box.
