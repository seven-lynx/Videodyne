# Brand and identity

Where the name, the wordmark, the colours and the artwork live, and the one rule that keeps them from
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
| `palette.art` | the art's colours | `Images/Assets/` |
| `palette.chrome` | the two colours the runtime plates and the UI chrome use | `src/broadcaster.js`, `public/` |
| `ident` | the ident card's colours, its two closing lines and the live-radio plate | `src/broadcaster.js` |
| `assets` | every master, the copies made from it, and the files that refer to it | `Images/`, `public/img/`, the clients |

## The artwork

A master lives under `Images/Assets/` and every copy is generated from it: `node brand/export.mjs`
writes each copy, and `--check` reports drift without writing anything. Never hand-save a copy - the
two 1024 px icons that shipped 60 KB heavier than their master are the reason. An entry with a
`width` is scaled to it (`public/img/logo.png` is 400 px, the launcher icon 256); an entry without
one is the master, byte for byte. The step-by-step is
[`DEVELOPMENT.md` §3](DEVELOPMENT.md#3-five-checklists), "Replace a brand asset".

The Android TV banner is the one master a client draws at half its width: `Images/Assets/12.png` is
1280x720, and its `drawable-nodpi` copy is 640 px - 320x180 dp at 2x, which is the size a TV launcher
asks for - with the master kept at 2x that for a 4K home screen to read from rather than upscale.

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

## Changing the identity

1. Change the value in `brand/brand.json`, not in the surface that shows it.
2. `node brand/export.mjs` if a copy is affected, then `node brand/export.mjs --check`.
3. `npm test` - `test/brand.test.js` fails when a value and its surface part company.
4. If the change adds a field, add it to the table above: this page and the file are a pair.
