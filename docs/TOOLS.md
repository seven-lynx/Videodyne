# Tools

Scripts under `tools/`. Two of them are **part of the server**, which is why the directory is copied into
the image (`Dockerfile:38`) rather than shipped alongside it.

| Tool | Runs where | What it does |
|---|---|---|
| `mvtool.mjs` | anywhere, with a database copy | audits, fixes and undoes a music-video folder: renames to `Artist/Artist - Title.mp4`, writes the NFO and poster, parks duplicates in `.duplicates` |
| `mvdl.py` | your own computer | a standalone downloader: artists from Navidrome, video lists from MusicBrainz, files from `yt-dlp`, the same folder layout |
| `jfplan.mjs` | anywhere | reads a Jellyfin server and proposes a matching set of libraries and channel groups (read-only) |
| `starter.mjs` | anywhere, with `yt-dlp` and a network | validates the starter catalog against archive.org, and asks each live pack whether it is still airing (`--live`) |
| `catalog.mjs` | anywhere, no network | writes `assets/catalog.json` from `src/starters/index.js`: the packs the Android apps carry, without the live ones. `--check` fails when the file has drifted |
| `music.mjs` | anywhere, with `yt-dlp` and a network | asks each offered music channel (`src/music.js`) what it lists now: videos, minutes, and how many titles read `Artist - Title`. `YTDLP_PATH` picks the binary, as it does for the server |
| `mvlib.mjs` | **imported by `mvtool.mjs`** | the library index and name normalisation used when a music video is placed |
| `mvfix.mjs` | **imported by `mvtool.mjs`** | the file-name and NFO repair used by the same path |

`tools/README.md` is the user-facing guide for `mvtool` and `mvdl.py`, with the Docker invocations.

## The load-bearing two

`mvlib.mjs` and `mvfix.mjs` are imported by `mvtool.mjs` and by `mvdl.py`'s own Python, so `tools/`
travels with the image (`Dockerfile:38`) and with the headless deb. The server itself no longer imports
from `tools/`: a change to either file is a change to those commands, not to the process that airs.
by the suite (`test/mvlib.test.js`, `test/mvfix.test.js`).

## The standalone three

- **`mvtool`** has three verbs and is a dry run by default: `audit` (read-only report), `fix` (renames
  and writes, `--apply` to act) and `undo` (replays the log in `<folder>/.mvtool/<date>/undo.json`).
  It reads years and genres from the server's own database — the earliest real year of the matching
  song and its genre — and leaves a folder it does not recognize alone.
- **`mvdl.py`** keeps only official uploads, rejects lyric and audio videos and still images, and can
  read text files of YouTube links (`top 20 --lists lists` writes one empty file per artist).
- **`jfplan.mjs`** proposes; it never writes to Jellyfin or to the server.

All three are convenience: nothing in `src/` depends on them, and the server's music-video path does not
call them at runtime.

## The catalog checkers

`starter.mjs` proves the archive rows (a file that moved, an item that went dark, a duration that drifted)
and, with `--live`, whether a live pack's feed is still airing. `music.mjs` is the same idea for the music
channels the Libraries tab offers: it reads each curator's listing with the scanner's own parser and
prints `OK`, `SHORT` or `DEAD` with the minutes and the share of titles that come apart as
`Artist - Title`. A `SHORT` row would not fill a channel (`minChannelMinutes`), and a `DEAD` one is a
curator that moved or went private: replace it or drop it rather than shipping it. Neither runs in the
suite - both need `yt-dlp` and the network - and the `verified` date in each row is when they last ran.

## Why they live here rather than in a separate repository

`mvdl.py` writes exactly the layout `scanner.js` reads (`Artist/Artist - Title.mp4` + `.nfo` +
poster), so the two stay in step by being in the same tree. The `mvtool` undo log is the reason it can
be offered at all: a tool that renames a media library must be reversible.
