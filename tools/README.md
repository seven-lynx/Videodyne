# Videodyne tools

## mvtool: tidy your music videos

Sorts out a music video folder so Videodyne (and Jellyfin / Kodi) get proper artist, title, **release year** and genre, instead of YouTube upload dates and file-name noise.

Target layout: `<Music Videos>/<Artist>/<Artist> - <Title>.mp4`, with `<Artist> - <Title>.nfo` and `-poster.jpg` beside each file.

- **audit** reads only. It reports what each file is called, what it should be called, and where the year and genre would come from.
- **fix** is a dry run by default. With `--apply` it renames and moves files, writes a clean `.nfo` for each (backing up the old one), and moves extra copies of the same song (keeping the best quality) into a hidden `.duplicates` folder. Nothing is deleted. A folder whose artist your music library does not know is left alone.
- **undo** puts everything back from the undo log that `fix --apply` writes into `<folder>/.mvtool/`.

Years and genres come from your own music library (Videodyne's database, filled from folders or Navidrome): the earliest real year of the matching song, and its genre (or the artist's usual genre).

```bash
# 1. read-only report (the media folder is mounted read-only, so this cannot change anything)
docker run --rm -v "/path/to/Music Videos":/mv:ro -v /opt/wbtv:/db:ro wb20244/wbtv:latest \
  node tools/mvtool.mjs audit /mv --db /db/videodyne.db --csv /tmp/report.csv

# 2. dry run, then do it
docker run --rm -v "/path/to/Music Videos":/mv -v /opt/wbtv:/db:ro wb20244/wbtv:latest node tools/mvtool.mjs fix /mv --db /db/videodyne.db
docker run --rm -v "/path/to/Music Videos":/mv -v /opt/wbtv:/db:ro wb20244/wbtv:latest node tools/mvtool.mjs fix /mv --db /db/videodyne.db --apply

# 3. changed your mind
docker run --rm -v "/path/to/Music Videos":/mv wb20244/wbtv:latest node tools/mvtool.mjs undo /mv/.mvtool/<date>/undo.json
```

If your Videodyne database is in use, copy `videodyne.db` (and its `-wal`/`-shm` files) somewhere first and point `--db` at the copy. An install from before the rename keeps the same file under its old name until the server has booted once: start it, then point `--db` at `videodyne.db`. Then let Videodyne scan the library twice (the second scan confirms the old file names are really gone).

## mvdl.py - fetch music videos from the command line

A stand-alone, dependency-free Python tool (needs `yt-dlp` and `ffmpeg`) that fills the same `Artist/Artist - Title.mp4` + poster + `.nfo` layout Videodyne reads.
Artists come from Navidrome, video lists from MusicBrainz, files from yt-dlp. Lyric / audio / "Topic" uploads and still-image-with-audio files are rejected.

    python tools/mvdl.py setup                   # Navidrome login + your local music video folder (saved to ~/.mvdl.json)
    python tools/mvdl.py artists                 # your Navidrome artists and how many videos you have of each
    python tools/mvdl.py list "Morrissey"        # what MusicBrainz knows, marked have / MISSING
    python tools/mvdl.py get "Morrissey" -n      # dry run; drop -n to download, or use --all-artists
    python tools/mvdl.py url <youtube-url> --force   # one chosen video (--force skips the checks)

**List files:** `python tools/mvdl.py top 20 --lists lists` writes an empty `Artist.txt` per top artist. Paste YouTube links in (one per line, optionally `link | Song title`; `#` lines are ignored), then
`python tools/mvdl.py batch lists` (or a single file; `-n` for a dry run) downloads them all into `Artist/Artist - Title.mp4` with poster and nfo. Links you choose yourself skip the official-upload checks.

## installer-check: the owner's one-command Windows installer check

Rebuilds the Windows setup from the current tree, stages the check record beside the artifact and
prints the two-install walkthrough. The components page shows **Full**, **Lite** and **Custom** with
a description box; Full fetches the encoder pair, yt-dlp and Piper with its voice (or a failure
names the piece and points at Setup > Diagnostics), and Lite fetches nothing. Your own install,
library and data are not read or written by the staging command.

```bash
node tools/installer-check.mjs              # rebuild the setup, write desktop/dist/installer-check.json, print the walkthrough
node tools/installer-check.mjs --verify     # after the two installs: check the recorded build and both trees
node tools/installer-check.mjs --self-test  # offline check of the record, fixture trees and walkthrough
```

Install once with **Full** into the printed `Videodyne` folder and once with **Lite** into the
printed `Videodyne-lite` folder, then run `--verify`: it hashes the recorded setup again, checks the
Full tree for the ffmpeg pair, yt-dlp at its pinned digest and Piper with the pinned voice pair,
and checks the Lite tree carries the app and none of the optional files. It prints the note line,
with the build sha256, for the owner to record beside what the components page looked like. The
two installs stay the owner's.
