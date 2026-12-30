# Development

Everything here runs from the repository root. Node 22.13+ (24 is what CI and the container use),
`ffmpeg` and `ffprobe` on `PATH`. There is no build step: `src/` and `public/` are served as written.

## 1. Run it locally

```bash
npm ci
PORT=8099 VIDEODYNE_CONFIG=./cfg VIDEODYNE_TMP=./tmp VIDEODYNE_BROWSE_ROOTS=/path/to/media node src/server.js
```

All three of `VIDEODYNE_CONFIG`, `VIDEODYNE_TMP` and `VIDEODYNE_BROWSE_ROOTS` must be set outside a
container: their defaults are container paths (`/config`, `/tmp/videodyne`). `VIDEODYNE_FONT` needs
pointing at a font that exists on your platform if you want captions and the channel bug.
`VIDEODYNE_DEBUG=1` logs tune-in timings. Every name is also still read under its pre-rename `WBTV_`
spelling, so an existing script keeps working. See [ENVIRONMENT.md](ENVIRONMENT.md) for the full list.

## 2. The test suite

```bash
npm test                        # node --test "test/**/*.test.js"
node --test test/one.test.js    # the file you touched
```

Rules the suite lives by, because they are what makes it runnable anywhere:

- `node:test` + `node:assert/strict`, each test named for the behavior;
- **no real ffmpeg, no media file, no port binding** — anything that needs those is a manual check,
  and the write-up says which machine and which file;
- `new DatabaseSync(':memory:')` for the database; a fixture builds the tables it needs from `SCHEMA`;
- no assertion on wall-clock time without a tolerance;
- a pure function is the easy thing to test, which is why `promo.js`, `speech.js`, `daypart.js`,
  `streams.js` and `plex.js` keep their decisions in pure functions.

Four tests keep the documents honest, and they will fail the suite if you skip the doc:

| Test | Fails when |
|---|---|
| `test/api-docs.test.js` | a registered route is missing from `docs/API.md`, or vice versa; a library type is undocumented |
| `test/docs-config.test.js` | a `DEFAULTS` key is missing from `docs/SETTINGS.md`, an environment name from `docs/ENVIRONMENT.md`, or `RANGES`/`ENUMS` names a key `DEFAULTS` does not declare |
| `test/docs-index.test.js` | a document is not linked from `docs/README.md`, or a relative link points at nothing |

## 3. Five checklists

**Add a route.** Register it in the module that owns the data (not in `server.js` if it can be a
`register…` function — that is what makes it testable). Add a row to `docs/API.md`; the contract test
then enforces it in both directions. Inside a protected prefix (`/api/`, `/live/`, `/iptv/`, `/auto/`,
`/lineup`, `/discover.json`, `/device.xml`) it inherits the auth gate; outside one, say in
`docs/API.md` why it is deliberately open.

**Add a setting.** `DEFAULTS` in `src/db.js` (and `RANGES`/`ENUMS` if it is bounded or enumerated);
validation in `PUT /api/settings` (`server.js:718-726`) only when `fitSetting` cannot express the rule;
`docs/SETTINGS.md` (enforced by the test); and decide its effect — add it to `scanKeys` if it needs no
re-plan, or to `inferKeys` if it changes which channels exist (`server.js:733-734`).

**Add a library type.** The whitelist in `POST /api/libraries` (`server.js:234`), the dispatch in
`scanLibrary` (`scanner.js:213`), the channel inference in `channels.js` (what kind of channel it
becomes), the type list in `docs/API.md` (enforced by the test), and `docs/FEATURES.md`.

**Add a module.** A design note at the top saying *why* it exists (`src/plex.js:1` and
`src/popup-sources.js:1` are the models); `node:` prefixes; named exports only; no I/O at import time (the one
sanctioned exception is `src/config.js`); no top-level `await`; imports acyclic, with `config.js`,
`db.js` and `media.js` as the shared floor; a test file beside the behavior it adds.

**Replace a brand asset.** Draw the master into `Images/Assets/`, point its entry in
[`brand/brand.json`](../brand/brand.json) at it, then run `node brand/export.mjs`: every copy a client
loads is regenerated from that master, byte for byte where the entry gives no `width` and scaled to the
`width` it does (`public/img/icon.png` 256 for the favicon, `public/img/logo.png` 400 for the header).
Never hand-save a copy; both 1024 px icons had drifted into 60 KB heavier re-encodes of an older master
where nothing was looking. `node brand/export.mjs --check` writes nothing and is the proof — `npm test`
runs the same check, without needing a decoder — while regenerating needs `ffmpeg` on `PATH` or
`FFMPEG_PATH`. An asset whose master is still `null` is reported rather than invented.

## 4. Style, as the tree actually is

ES modules, two spaces, single quotes, semicolons. Comments explain why; a comment that restates the
line is noise. `catch { /* ignore */ }` is allowed only when the comment says what is being ignored.
Never reformat a file you did not otherwise change. `public/` stays dependency-free vanilla JS — no
framework, no bundler, ever.

A `file.js:N` is a citation and the suite checks it: `test/doc-anchors.test.js` holds every one in
`docs/`, the README and the four code trees to the module it names — the line exists, it is not blank,
and a sentence that names a symbol may not point outside it, in backticks (`pickFiller`,
`broadcaster.js:526`) or in parentheses after the number (`main.js:573-576 (startEmbedded)`). So name
the symbol first and let the number follow; a bare number with nothing beside it is the one that
goes stale while every test stays green, which is how eight anchors came to point at blank lines (#36).
Adding a note to the top of a module moves every anchor below it: the documents move in that commit.

Published text is American English — the docs, both READMEs, `CHANGELOG.md`, the interface copy and every
commit message: `behavior`, `color`, `catalog`, `program`, `license`, `gray`, `analyze`, `organize`,
`initialize`, `artifact`, `while`, `among`. A route name, a payload field or a quotation keeps its
spelling, because renaming one is an API change and not a docs edit.

## 5. Before you commit

- `npm test` green, and say how many tests.
- The docs that the change invalidates are in the same commit ([API.md](API.md), [SETTINGS.md](SETTINGS.md),
  [ENVIRONMENT.md](ENVIRONMENT.md), [FEATURES.md](FEATURES.md)).
- A wire format is frozen: `x-videodyne-key`, `videodyne_session`, `tvg-id="videodyne.`, `WBTV_*`. Changing
  one is a decision for the maintainer, not a refactor. The rename away from the `wbtv` spellings kept the
  old header and cookie accepted (`src/auth.js`) and moves a pre-rename `wbtv.db` on the first boot
  (`src/db.js`); a tuner source has to be re-added for the new `tvg-id` prefix.
- The master plan's two generated blocks are fresh: the plan table in section 3 and the countable
  rows in section 5 are derived from the docs and the tree, never edited by hand. The master is kept
  outside the repository with the rest of the local plan set, so there is no committed copy to edit:
  regenerate both blocks with `plan_digest.py --write` after any change that adds, retires or moves a
  plan, and after any step that lands. Every landed step moves a plan's `Head` and `Progress`
  columns, and adding or removing a `test/*.test.js` or `src/*.js` file moves the section 5 rows, so
  the two are not the plan editor's change alone: a working copy whose blocks were refreshed before
  the step still stales on the step's own commit. The plan gate's rule W4 is what refuses a stale
  block, and it fails on the first gate after the step lands, so the digest is part of a step's
  finish, never a later repair. The gate and the digest are one command apart.
- A change that alters behavior and is not purely cosmetic gains its line in
  [`CHANGELOG.md`](../CHANGELOG.md) under `[Unreleased]`, in the same commit, under `Added`,
  `Changed`, `Fixed` or `Removed`; cutting a release moves that block under a dated version
  heading. [UPSTREAM.md](UPSTREAM.md) is the archive of what diverged from upstream and what was
  offered back before the upstream lane closed. A change can appear in both, for
  different reasons.
