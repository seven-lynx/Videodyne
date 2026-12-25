# Logo misses, 2026-12

Measured 2026-12-25 against a read-only copy of the owner library database, on a temporary server
(`PORT=8431`, `VIDEODYNE_HOST=127.0.0.1`, `VIDEODYNE_CONFIG` a fresh temp folder) running the repo
code with the tv-logos path fix. The owner's installed app and its logos folder were not touched.

## Job status as printed

`GET /api/channels/logos` after `POST /api/channels/logos`: total 96, added 22, skipped 0,
unmatched 74, failed 0, candidates 74. The job finished in 2512 ms with no `[logos]` failure line in
the server log (so class (d) is empty). `unmatchedNames` is capped at 20 by the job; the table below
lists all 74 unmatched channels from the same copy and the fetched index.

```json
{
  "running": false,
  "phase": "done",
  "total": 96,
  "done": 96,
  "added": 22,
  "skipped": 0,
  "unmatched": 74,
  "unmatchedNames": [
    "ABC (US)",
    "Adult Swim",
    "Amazon Freevee",
    "AMC",
    "CBS",
    "Comedy Central",
    "Crackle",
    "Disney+",
    "Disney Channel",
    "FOX",
    "HBO Max",
    "History Canada",
    "ITVX",
    "Last Week Tonight",
    "Paramount+",
    "Paramount Network",
    "Sky Atlantic (UK)",
    "Space",
    "Spike",
    "STARZ"
  ],
  "failed": 0,
  "current": "",
  "started": 1798175793157,
  "finished": 1798175795669,
  "error": null,
  "candidates": 74
}
```

## Classes

- (a) catalog has the logo under another spelling: 5
- (b) sub-brand or retired service whose parent is in the catalog: 3
- (c) no catalog entry in the four read listings: 54
- (d) download failure (`[logos] <name>: HTTP ...`): 0
- (e) catalog base exists in more than one country, so the country-ambiguity rule leaves it unmatched: 12

`CBS All Access` is not in this library's unmatched list: the live catalog direct-matches it to
`misc/media/cbs-all-access.png`, and the parent pair `cbs-all-access` -> `cbs` is the example in step 02.

| id | channel | class | catalog file it should get / reason |
|---|---|---|---|
| 76 | ABC (US) | (a) | countries/united-states/abc-us.png (base `abc`; alias `abc-us` -> `abc`) |
| 77 | Adult Swim | (e) | us: united-states/adult-swim-us.png; ca: canada/adult-swim-ca.png |
| 78 | Amazon Freevee | (b) | misc/media/amazon.png (parent Amazon, base `amazon`) |
| 79 | AMC | (e) | us: united-states/amc-us.png; uk: united-kingdom/amc-uk.png |
| 85 | CBS | (a) | countries/united-states/cbs-logo-white-us.png (base `cbs-logo-white`; alias `cbs` -> `cbs-logo-white`) |
| 89 | Comedy Central | (e) | us: united-states/comedy-central-us.png; uk: united-kingdom/comedy-central-uk.png |
| 90 | Crackle | (c) | only misc/vod/crackle-vod.png, not in the four read listings |
| 91 | Disney+ | (e) | us: united-states/disney-plus-us.png; uk: united-kingdom/disney-plus-uk.png; misc: misc/media/disney-plus.png |
| 92 | Disney Channel | (e) | us: united-states/disney-channel-us.png; uk: united-kingdom/disney-channel-uk.png; ca: canada/disney-channel-ca.png |
| 94 | FOX | (e) | us: united-states/fox-us.png; uk: united-kingdom/fox-uk.png |
| 98 | HBO Max | (e) | us: united-states/hbo-max-us.png; misc: misc/media/hbo-max.png |
| 99 | History Canada | (a) | countries/canada/history-channel-ca.png (base `history-channel`; base is in US and CA, so the name also needs a Canada country hint) |
| 103 | ITVX | (b) | countries/united-kingdom/itv-uk.png (parent ITV, base `itv`) |
| 104 | Last Week Tonight | (c) | no entry in the four read listings |
| 107 | Paramount+ | (e) | us: united-states/paramount-plus-us.png; misc: misc/media/paramount-plus.png |
| 108 | Paramount Network | (e) | us: united-states/paramount-network-us.png; uk: united-kingdom/paramount-network-uk.png |
| 112 | Sky Atlantic (UK) | (a) | countries/united-kingdom/sky-atlantic-uk.png (base `sky-atlantic`; alias `sky-atlantic-uk` -> `sky-atlantic`) |
| 113 | Space | (b) | countries/canada/ctv-ca.png (retired Canadian service owned by CTV, base `ctv`; successor CTV Sci-Fi Channel is countries/canada/ctv-sci-fi-channel-ca.png) |
| 114 | Spike | (c) | retired US network; catalog has only foreign spike-au/spike-nl, successor paramount-network is ambiguous US/UK |
| 115 | STARZ | (e) | us: united-states/starz-us.png; uk: united-kingdom/starz-uk.png |
| 116 | Swearnet | (c) | no entry in the four read listings |
| 117 | SYFY | (e) | us: united-states/syfy-us.png; uk: united-kingdom/syfy-uk.png |
| 119 | The Roku Channel | (c) | no entry in the four read listings |
| 120 | The WB | (c) | no entry in the four read listings |
| 121 | TNT (US) | (a) | countries/united-states/tnt-us.png (base `tnt`; alias `tnt-us` -> `tnt`) |
| 122 | truTV | (e) | us: united-states/tru-tv-us.png; uk: united-kingdom/tru-tv-uk.png |
| 124 | WOWOW | (c) | no entry in the four read listings |
| 125 | Yahoo! Screen | (c) | no entry in the four read listings |
| 29 | 20th Century Fox | (c) | no entry in the four read listings (film studio) |
| 30 | 20th Century Studios | (c) | no entry in the four read listings (film studio) |
| 31 | AGBO | (c) | no entry in the four read listings (film studio) |
| 32 | Amblin Entertainment | (c) | no entry in the four read listings (film studio) |
| 33 | Apatow Productions | (c) | no entry in the four read listings (film studio) |
| 34 | Carolco Pictures | (c) | no entry in the four read listings (film studio) |
| 35 | Castle Rock Entertainment | (c) | no entry in the four read listings (film studio) |
| 36 | Columbia Pictures | (c) | no entry in the four read listings (film studio) |
| 37 | Davis Entertainment | (c) | no entry in the four read listings (film studio) |
| 38 | Dimension Films | (c) | no entry in the four read listings (film studio) |
| 39 | DreamWorks Pictures | (c) | no entry in the four read listings (film studio) |
| 40 | Dune Entertainment | (c) | no entry in the four read listings (film studio) |
| 41 | EON Productions | (c) | no entry in the four read listings (film studio) |
| 42 | EuropaCorp | (c) | no entry in the four read listings (film studio) |
| 43 | Focus Features | (c) | no entry in the four read listings (film studio) |
| 44 | Fox 2000 Pictures | (c) | no entry in the four read listings (film studio) |
| 45 | Fox Searchlight Pictures | (c) | no entry in the four read listings (film studio) |
| 46 | Legendary Pictures | (c) | no entry in the four read listings (film studio) |
| 47 | Lionsgate | (c) | no entry in the four read listings (film studio) |
| 48 | Lucasfilm Ltd. | (c) | no entry in the four read listings (film studio) |
| 49 | Malpaso Productions | (c) | no entry in the four read listings (film studio) |
| 50 | Marvel Studios | (c) | no entry in the four read listings (film studio) |
| 51 | Metro-Goldwyn-Mayer | (c) | no entry in the four read listings (film studio) |
| 52 | Miramax | (c) | no entry in the four read listings (film studio) |
| 53 | Morgan Creek Entertainment | (c) | no entry in the four read listings (film studio) |
| 54 | New Line Cinema | (c) | no entry in the four read listings (film studio) |
| 55 | Original Film | (c) | no entry in the four read listings (film studio) |
| 56 | Orion Pictures | (c) | no entry in the four read listings (film studio) |
| 57 | Paramount Pictures | (c) | no entry in the four read listings (film studio) |
| 58 | Pixar | (c) | no entry in the four read listings (film studio) |
| 59 | Regency Enterprises | (c) | no entry in the four read listings (film studio) |
| 60 | Relativity Media | (c) | no entry in the four read listings (film studio) |
| 61 | Renaissance Pictures | (c) | no entry in the four read listings (film studio) |
| 62 | Silver Pictures | (c) | no entry in the four read listings (film studio) |
| 63 | Summit Entertainment | (c) | no entry in the four read listings (film studio) |
| 64 | The Weinstein Company | (c) | no entry in the four read listings (film studio) |
| 65 | Touchstone Pictures | (c) | no entry in the four read listings (film studio) |
| 66 | TriStar Pictures | (c) | no entry in the four read listings (film studio) |
| 67 | United Artists | (c) | no entry in the four read listings (film studio) |
| 68 | Universal Pictures | (c) | no entry in the four read listings (film studio) |
| 69 | Village Roadshow Pictures | (c) | no entry in the four read listings (film studio) |
| 70 | Walt Disney Feature Animation | (c) | no entry in the four read listings (film studio) |
| 71 | Walt Disney Pictures | (c) | no entry in the four read listings (film studio) |
| 72 | Walt Disney Productions | (c) | no entry in the four read listings (film studio) |
| 73 | Warner Bros. Animation | (c) | no entry in the four read listings (film studio) |
| 74 | Warner Bros. Pictures | (c) | no entry in the four read listings (film studio) |
