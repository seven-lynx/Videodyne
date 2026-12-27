# Brand and identity

Where the name, the wordmark, the colors and the artwork live, and the one rule that keeps them from
drifting: **one file holds the values and one command regenerates every copy from it.** A page that
restated them would be a second source, free to disagree with the first.

## The file

[`brand/brand.json`](../brand/brand.json) is the source. `test/brand.test.js` pins each block against
the surface that shows it, so the file and the clients cannot part company without a red suite.

| Field | What it fixes | Where it shows |
|---|---|---|
| `name` | the product's name in prose and in the interface | `public/index.html`, the documents |
| `onAir` | the name a viewer sees on air | the plates the broadcaster draws |
| `wordmark` | the spelling and the letterforms of the mark | `Images/Assets/` |
| `tagline` | the one line under the name | `README.md` |
| `palette.art` | the art's colors | `Images/Assets/` |
| `palette.chrome` | the two colors the runtime plates and the UI chrome use | `src/broadcaster.js`, `public/` |
| `ident` | the ident card's colors, its two closing lines and the live-radio plate | `src/broadcaster.js` |
| `assets` | every master, the copies made from it, and the files that refer to it | `Images/`, `public/img/`, the clients |

## The artwork

A master lives under `Images/Assets/` and every copy is generated from it: `node brand/export.mjs`
writes each copy, and `--check` reports drift without writing anything. Never hand-save a copy - the
two 1024 px icons that shipped 60 KB heavier than their master are the reason. An entry with a
`width` is scaled to it (`public/img/logo.png` is 400 px, the launcher icon 256); an entry without
one is the master, byte for byte. The step-by-step is
[`DEVELOPMENT.md` §3](DEVELOPMENT.md#3-five-checklists), "Replace a brand asset".

One master is the larger half of a pair. The desktop's tray is two drawings of the same mark,
`desktop/assets/tray.png` at 32 px and `desktop/assets/tray@2x.png` at 64, and the master is
[`Images/Assets/13.png`](../Images/Assets/13.png), the 2x one: a taskbar asks for either size, and a master
taken from the small drawing would have to stretch to make the large one.

## The repository's About card

The About card on the repository page is the one identity surface that lives outside this tree, so
nothing here fails when it drifts - and it had: it described the product as an Android TV app, with no
On Demand and no Windows or Linux install, and the support link it offered belonged to the parent
project. The values are written down here so the next change to the opening of `README.md` carries
them along.

| Field | Value |
|---|---|
| Description | `Your own media library as real live TV, plus On Demand: an EPG-style guide, channels auto-built from NFO tags, retro ad breaks and 'coming up next' voice-overs. On Demand is a poster Home screen that resumes what you were watching. Install on Windows or Linux; Android TV and Roku apps too. Free, MIT.` |
| Homepage | empty - the product has no site of its own yet |
| Topics | `self-hosted`, `docker`, `iptv`, `live-tv`, `epg`, `xmltv`, `plex`, `jellyfin`, `emby`, `android-tv`, `fire-tv`, `roku`, `electron`, `ffmpeg`, `hls`, `media-server`, `homelab`, `tv-guide` |
| Social preview | `Images/Assets/6.png`, the 1280x640 `socialCard` master. Uploaded by hand: the API has no field for it |

The description names On Demand and the Windows/Linux installer because the README now leads with
them, and a container appears nowhere in it. A change to that opening is a change to this row.

### The support link

Three files, five places: `README.md` states it three times (under the headline, in the FAQ and in
`## ☕ Support Videodyne`), `.github/FUNDING.yml` draws the repository's Sponsor button, and
`.github/ISSUE_TEMPLATE/config.yml` the card in the issue chooser. It is the owner's own account,
`https://buymeacoffee.com/7lynx`. The README this fork inherited named the parent project's account,
so a coffee bought through this repository paid somebody else; `test/brand.test.js` now pins the five
places against each other.

Questions go to [`.github/SUPPORT.md`](../.github/SUPPORT.md), which GitHub links from the page where
an issue is opened: it names the documentation in reading order, what a report has to carry, and the
two routes that are not support. The coffee link is deliberately not repeated there, so the places
counted above are all of them.

## Attribution

The fork relationship is stated once, in [`NOTICE`](../NOTICE): this is a fork of WBTV, both are MIT,
the name and the artwork are this fork's, and the name also belonged to a set maker that no longer
trades - no continuity, and nothing endorsed, sponsored by or affiliated with WB2024.
[`LICENSE`](../LICENSE) keeps the parent's copyright line and appends this fork's beneath it; the MIT
text itself is never rewritten.

### Third-party channel logos

Logos downloaded by **Setup > Channels > Download missing logos** are third-party artwork from
[tv-logo/tv-logos](https://github.com/tv-logo/tv-logos), used under CC BY-SA / CC BY-NC-SA. Each mark
remains the trademark of its holder and is offered there as a convenience for lawful use. They are
downloaded into the owner's `config/logos` and are not part of this repository, the image or the
installer.

The marks in [`public/networks/`](../public/networks) are **not** third-party work: they are this
fork's own emblems for the networks, stations, eras and catch-alls its roster names, drawn for the
corner bug and shipped with the app. They follow the identity in `brand/brand.json` (the same
`#12212B` outline, the same flat fills) and are replaced by an owner's upload rather than competing
with it.

## Changing the identity

1. Change the value in `brand/brand.json`, not in the surface that shows it.
2. `node brand/export.mjs` if a copy is affected, then `node brand/export.mjs --check`.
3. `npm test` - `test/brand.test.js` fails when a value and its surface part company.
4. If the change adds a field, add it to the table above: this page and the file are a pair.
