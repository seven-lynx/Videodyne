# Commit log

The link between the tree and the plan set: every source commit since this file begins has a row
here, or in its plan's commit log, or in the master's section 7. A source commit no record names is
a change nobody can resume - the file, the step that produced it and the plan that still owns it
are all unreadable - so the plan gate reports it as a failure rather than a missing line.

Coverage begins at `d47b064`, the first squash-merge whose work the show recorded while no plan row
carried it. Every older commit is claimed by a plan's own commit log or by section 7, which the gate
still reads.

The rows are generated, never typed from memory: `plan_log.py` folds the show's `done` events, which
carry each landed sha, and the `* <segment>/<step>:` line a squash body names, into one row per
source commit. A commit neither of those attributes is printed and the generator exits 1 without
touching this file, because a claim nobody made is exactly what the rule exists to catch. Run it
before shipping, and commit the rows with the change; the newest commit is the one row still
missing, which is what the `--allow-head` exemption in the gate means. That exemption is true on the
base branch only: on a branch every base commit is claimed. The one commit a row cannot name is a
refill - one whose every touched path is this file - because its sha is made by the commit that
writes it; the generator and the gate exempt it and `test/commit-log.test.js` asserts the same.

A claim is one of `show: <segment>/<step>`, `plan: <key>` or `no plan: <kind>`, the last from the five
tokens section 7 defines. A row already here is kept verbatim by a refill, so a kind and a reason a
person wrote are never overwritten by a subject line.

The pre-push hook prints the row for each unclaimed commit, and its claim is read from the record rather
than left as a shape: a `done` event whose `landed` is a prefix of the commit's sha names that step, so
the printed row carries the real `show:` claim. A commit no landed step names prints
`no plan: fix-found` and a line saying to run `rundown status` - a kind the log accepts, never a
placeholder a person might paste.

| Commit | Date | Claim | What |
|---|---|---|---|
| \PENDING\ | 2027-01-02 | \show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation\ | fix(youtube): the ladder asks for the setting height and takes the pair instead of refusing it |
| `PENDING` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(encoder): a starved encoder names itself and its run is replaced |
| `PENDING` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(hls): the live window carries enough buffer to outlast a standstill |
| `PENDING` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | feat(diagnostics): a starved encoder is named on the page, not in a log |
| `PENDING` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(desktop): the app icon's background is transparent, and the .ico carries every size |
| `PENDING` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(encoder): every encoder child, and the server, run at above normal |
| `4b4a85b` | 2027-01-02 | `show: 210-subs-live-cc/02-segment-relative-cues` | fix(hls): the stamp is the clock the encoder made, not the instant it was asked for |
| `d4c064f` | 2027-01-02 | `show: 210-subs-live-cc/02-segment-relative-cues` | fix(hls): a channel's cue files name where their zero sits |
| `ab815c1` | 2027-01-01 | `show: 209-stream-edge-continuity/03-keep-the-edge-advancing` | broadcaster: start the next piece's encoder before the one on air runs out, so the edge keeps moving |
| `ff70c1b` | 2027-01-01 | `show: 209-stream-edge-continuity/02-each-run-owns-its-encoder` | broadcaster: each run owns its encoder, its wall clock, its planned duration and its stream offset |
| `48f1c9d` | 2027-01-01 | `show: 209-stream-edge-continuity/02-each-run-owns-its-encoder` | test/edge-overlap: reproduce the live standstill at a run boundary with the measured slow start |
| `2e784a0` | 2027-01-01 | `show: 209-stream-edge-continuity/02-each-run-owns-its-encoder` | test/run-chain: the decision half of an overlapping run boundary, measured before and after |
| `1fdf1f4` | 2027-01-01 | `show: 209-stream-edge-continuity/01-measure-the-ad-to-content-boundary` | test/ad-to-content: measure the ad-to-content boundary on the owner's channel, and set the stall grace from it |
| `ee306e9` | 2027-01-01 | `show: 208-stream-skip-diagnosis/03-fix-the-timeline` | fix/live-stall-resync: put a stalled live picture back at the edge instead of waiting where it stopped |
| `df1cdbf` | 2027-01-01 | `show: 208-stream-skip-diagnosis/01-measure-the-live-playlist` | test/stream-skip-diagnosis: hold the live playlist to its spec and measure the title boundary |
| `f25709c` | 2027-01-01 | `show: 206-main-green/03-suite-temp-leak-closed` | 206-main-green/03-suite-temp-leak-closed: The suite builds its fixtures outside the checkout |
| `cd2240f` | 2027-01-01 | `show: 206-main-green/01-issue-582-row-is-pasteable` | 206-main-green/01-issue-582-row-is-pasteable: The refused push prints a row a person can paste |
| `10d3487` | 2027-01-01 | `show: 205-docs-release-frame/06-product-brief-meets-the-contract` | 205-docs-release-frame/06-product-brief-meets-the-contract: The product brief answers the plan contract |
| `c28fc41` | 2027-01-01 | `show: 205-docs-release-frame/05-code-of-conduct-linked-from-contributing` | 205-docs-release-frame/05-code-of-conduct-linked-from-contributing: A contributor meets the code of conduct from the page they start on |
| `95576e2` | 2027-01-01 | `show: 205-docs-release-frame/04-terms-drafted-and-marked` | 205-docs-release-frame/04-terms-drafted-and-marked: The terms are written, and the decisions are marked |
| `08eba50` | 2027-01-01 | `show: 205-docs-release-frame/03-launch-plan-answers-every-field` | 205-docs-release-frame/03-launch-plan-answers-every-field: The launch plan answers every field a plan needs |
| `1e1e754` | 2027-01-01 | `show: 205-docs-release-frame/02-release-matrix-per-platform` | 205-docs-release-frame/02-release-matrix-per-platform: The release page answers per platform, in one table |
| `ab2aef0` | 2027-01-01 | `show: 205-docs-release-frame/01-platform-entry-names-every-platform` | 205-docs-release-frame/01-platform-entry-names-every-platform: The platform entry names every platform the tree builds |
| `85275d2` | 2027-01-01 | `show: 205-docs-release-frame/01-platform-entry-names-every-platform` | 205-docs-release-frame/01-platform-entry-names-every-platform: The platform entry names every platform the tree builds |
| `3a1635e` | 2027-01-01 | `show: 203-skip-ads-every-platform/03-roku-skip-pill-draw-check` | roku-skip-pill-draw-check |
| `7d330ec` | 2026-12-31 | `show: 203-skip-ads-every-platform/04-phone-pill-never-silent` | fix(android): the phone's Skip ads pill cannot fail silently, and sits inside the picture |
| `c725d21` | 2026-12-31 | `show: 204-desktop-window-modes/04-proof-and-docs` | feat(desktop): the window modes proved, documented and shipped in the package |
| `719e6d4` | 2026-12-31 | `show: 204-desktop-window-modes/03-minimal-mode` | feat(desktop): minimal mode, the picture and the transport in a 16:9 window |
| `0128a1f` | 2026-12-31 | `show: 204-desktop-window-modes/02-always-on-top` | feat(desktop): Always on top in the title bar menu, the tray and the menu bar |
| `2d627b2` | 2026-12-31 | `show: 204-desktop-window-modes/01-the-window-mode-rule` | feat(desktop): the window-mode rule, with no Electron in it |
| `3b60ea8` | 2026-12-31 | `no plan: fix-found` | docs: the parity note's web Skip Ads cell names the page dock |
| `542aa11` | 2026-12-31 | `no plan: fix-found` | docs: the Skip Ads paragraph names where each client draws the control |
| `bfe2680` | 2026-12-31 | `show: 203-skip-ads-every-platform/02-phone-airing-on-resume` | feat(android): the phone asks about the airing at a tune, a resume and after a skip |
| `7a9d9ce` | 2026-12-31 | `show: 203-skip-ads-every-platform/01-web-skip-near-the-transport` | feat(web): Skip Ads beside the transport, outside the player box |
| `15f4ab3` | 2026-12-31 | `no plan: fix-found` | docs/user-guide: every citation names the line that holds it |
| `fa0fe5e` | 2026-12-31 | `no plan: fix-found` | fix/commit-log: the row for the squash that landed #550 (#557) |
| `4b5ac5e` | 2026-12-31 | `no plan: fix-found` | fix/commit-log: a branch's tip may carry its own row (#550) (#556) |
| `e98d4a0` | 2026-12-31 | `show: 198-roku-main-compile-and-guide-paint/02-guide-pick-width-count` | guide-pick-width-count |
| `f002bf2` | 2026-12-31 | `show: 198-roku-main-compile-and-guide-paint/01-unique-function-names` | unique-function-names |
| `a26e82b` | 2026-12-31 | `show: 199-roku-frame-shape-reads-the-box/01-frame-file-read-before-replace` | frame-file-read-before-replace |
| `483c87f` | 2026-12-31 | `show: 202-bare-hostname-pair/01-a-bare-name-tries-the-servers-ports` | a-bare-name-tries-the-servers-ports |
| `d508351` | 2026-12-31 | `no plan: gate-edit` | the commit log gains the row the pair commit could not write for itself |
| `b83b4f1` | 2026-12-30 | `no plan: fix-found` | fix/commit-log: a branch's tip may carry its own row (#550) |
| `7b6c688` | 2026-12-31 | `show: 196-roku-pack-and-paint/02-the-packer-refuses-a-package-it-cannot-vouch-for` | feat(roku): a finished package read against the tree, entry by entry |
| `b169d56` | 2026-12-31 | `show: 196-roku-pack-and-paint/03-the-first-run-paint-names-its-file` | fix(roku): a paint that throws names its file and line |
| `e3409eb` | 2026-12-31 | `show: 196-roku-pack-and-paint/01-the-packer-writes-a-package-roku-takes` | docs(client): name the packer in the Roku row |
| `4689ac4` | 2026-12-30 | `plan: 194-roku-plate-measured` | fix/commit-log: the row for the typical-plate squash (#549), so main is green (#554) |
| `97e5cd0` | 2026-12-30 | `show: 194-roku-plate-measured/02-plate-typical` | fix/roku-guide: the plate follows the typical name, not the longest one (#549) |
| `05768f5` | 2026-12-30 | `show: 195-setup-dpad-walk/01-issue-551-fix` | fix/setup-dpad-walk: the ring walks past a checkbox, number or select to the last row (#551) |
| `d8761cf` | 2026-12-30 | `no plan: fix-found` | fix/commit-log: the question says rundown status folds the claim |
| `a7a5b53` | 2026-12-30 | `no plan: fix-found` | fix/commit-log: the hook names the step that landed the commit |
| `6c01480` | 2026-12-30 | `show: 158-roku-key-lag/11-the-strip-walk-stops-counting` | a chip change filters the list once, and the bar is not rebuilt |
| `66987eb` | 2026-12-30 | `show: 193-release/01-desktop-0-8-0` | release(desktop): 0.8.0 (#542) |
| `fdff0c1` | 2026-12-30 | `show: 193-release/01-desktop-0-8-0` | release(desktop): 0.8.0 |
| `2a7e075` | 2026-12-30 | `show: 192-broadcast-anchors/01-the-doc-cites-the-line-it-means` | docs/broadcast: the page cites the line it means |
| `b565943` | 2026-12-30 | `show: 190-firetv-proof-findings/04-the-cold-launch-opens-the-guide` | fix/tv-boots-on-the-guide: a launch opens the guide, not the last channel |
| `1d98ff6` | 2026-12-30 | `show: 190-firetv-proof-findings/03-the-filter-survives-a-trip-through-vod` | fix/tv-chip-survives-on-demand: the guide keeps the chip the viewer chose |
| `b756b2c` | 2026-12-30 | `show: 191-roku-release-47/01-the-package-says-build-47` | release/roku-build-47: the package says build 47 |
| `b128e75` | 2026-12-30 | `show: 190-firetv-proof-findings/02-the-top-inset-reaches-the-frame` | fix/tv-top-inset: the page keeps the top margin the safe area asks for |
| `e97c937` | 2026-12-30 | `show: 190-firetv-proof-findings/06-the-transport-stays-while-the-picture-is-tuning` | fix/phone-transport-while-tuning: the transport waits for the picture |
| `5f4bc09` | 2026-12-30 | `show: 190-firetv-proof-findings/05-the-live-player-seeks-from-the-remote` | fix/firetv-live-seek: the live player seeks from the remote |
| `1639f39` | 2026-12-30 | `show: 190-firetv-proof-findings/01-the-cell-time-line-fits-both-borders` | fix/firetv-band-cell-lines: the music page's boxes keep their time line |
| `6cc51c6` | 2026-12-30 | `show: 189-roku-guide-name/01-the-plate-holds-a-long-name` | fix/roku-guide: a long channel name takes the plate's second line |
| `7c0c359` | 2026-12-30 | `no plan: fix-found` | fix/setup-channels: the channel count reads the rule its rows do |
| `7ee1af1` | 2026-12-30 | `no plan: fix-found` | fix/doc-anchor-nonjs: record why non-code citations are not held |
| `195b123` | 2026-12-30 | `show: 186-commit-log-claims/03-pre-push-hook` | docs/reports: the record for the pre-push hook |
| `0ad03a3` | 2026-12-30 | `show: 186-commit-log-claims/03-pre-push-hook` | fix/commit-log-pre-push-hook: the rule runs before the push, not after it |
| `cf9fb0b` | 2026-12-30 | `no plan: fix-found` | docs/commit-log: the three commits merged after #524 have their rows (#528) |
| `7f48a27` | 2026-12-30 | `show: 185-doc-anchor-exempt/01-the-exempt-shapes-are-held` | 185-doc-anchor-exempt/01-the-exempt-shapes-are-held: the-exempt-shapes-are-held |
| `1e299b6` | 2026-12-30 | `no plan: fix-found` | fix/doc-anchor-exempt-shapes: hold the two shapes the anchor check skipped (#527) |
| `5dcde5b` | 2026-12-30 | `no plan: fix-found` | docs/badges: the progress count follows the fold after #524 (#526) |
| `3d141b3` | 2026-12-30 | `show: 184-doc-anchor-token/01-anchor-token-line` | fix/doc-anchors: a token citation is held to its one line, and four drifted anchors corrected (#524) |
| `d3fe9e5` | 2026-12-30 | `show: 97-audit/02-remote-anchor-fix` | docs/REMOTE.md: config.js:100->127, auth.js:128-137->125, broadcaster.js:56->66 (#522) |
| `618922c` | 2026-12-30 | `no plan: fix-found` | docs/development: the plan digest is refreshed after a landed step, not only after a plan edit (#520) |
| `450249f` | 2026-12-30 | `no plan: hotfix` | docs/user-guide: the EPG example carries the marker RW5 documents (#518) |
| `b26d49b` | 2026-12-30 | `no plan: hotfix` | docs: fix two R8 spelling slips in STARTER and CHANGELOG (#514) |
| `68b0103` | 2026-12-30 | `show: 190-firetv-proof-findings/03-the-filter-survives-a-trip-through-vod` | the-filter-survives-a-trip-through-vod |
| `bd0abb3` | 2026-12-30 | `show: 190-firetv-proof-findings/04-the-cold-launch-opens-the-guide` | the-cold-launch-opens-the-guide |
| `dafbfb8` | 2026-12-30 | `show: 192-broadcast-anchors/02-the-form-that-cannot-drift` | the form that cannot drift |
| `c1ccd10` | 2026-12-30 | `show: 192-broadcast-anchors/01-the-doc-cites-the-line-it-means` | the doc cites the line it means |
| `fbef394` | 2026-12-29 | `no plan: hotfix` | fix: publish the 18/20 progress count the tree folds (#513) |
| `5c3647d` | 2026-12-29 | `no plan: hotfix` | fix/live-hold: the reaper waits twice the window a player is handed (#512) |
| `3dc9de3` | 2026-12-29 | `no plan: hotfix` | fix/music-cold-start: the tuning card covers a cold resolve, so a music channel tunes in (#508) |
| `35abe39` | 2026-12-29 | `no plan: hotfix` | fix/tv-guide: a cell's two lines fit its row, and the grid keeps a bottom margin (#508) |
| `d0e5a5b` | 2026-12-29 | `no plan: hotfix` | music: the comment cites starter.js where it sits now (#507) |
| `bfb0a11` | 2026-12-29 | `no plan: hotfix` | art: a thumbnail's ETag names the picture it was cut from (#507) |
| `8e58f70` | 2026-12-29 | `no plan: hotfix` | fix/web-guide-scroll: the guide keeps its now line and drops its rail (#505) |
| `398de10` | 2026-12-29 | `no plan: hotfix` | docs: American spelling in released notes and a spike table (#501) |
| `448748b` | 2026-12-29 | `no plan: hotfix` | docs/development: the plan digest has an owner in the pre-commit list (#499) |
| `3802dd4` | 2026-12-29 | `no plan: hotfix` | docs/development: the plan digest has an owner in the pre-commit list (#499) |
| `d58e2f5` | 2026-12-29 | `no plan: hotfix` | fix/commit-log: a refill is exempt from its own row (#497) |
| `28f8201` | 2026-12-29 | `no plan: hotfix` | docs/commit-log: the rows two merged repairs left off (#495) |
| `b6e9e20` | 2026-12-29 | `no plan: hotfix` | docs/api: fold the gzip threshold to the constant the server reads (#496) |
| `afba237` | 2026-12-29 | `no plan: hotfix` | docs/commit-log: the row main's #495 commit left off itself (#496) |
| `44c5e45` | 2026-12-29 | `no plan: hotfix` | docs/commit-log: the row for the #491 count-fix row (#494) |
| `3df941e` | 2026-12-29 | `no plan: hotfix` | fix/web-footer: the footer strip says Enter opens the program (#493) |
| `58abdda` | 2026-12-29 | `show: 63-lang/07-rw5-epg-wire-field-ruling` | fix/commit-log: exempt the landed tip; the EPG wire key keeps its name (#502) |
| `ef98d48` | 2026-12-29 | `show: 181-firetv-tv-fixes/01-music-stations-play` | music-stations-play |
| `2b3a3ed` | 2026-12-29 | `show: 181-firetv-tv-fixes/02-guide-cells-and-bottom-inset` | guide-cells-and-bottom-inset |
| `9a4678b` | 2026-12-29 | `show: 180-library-art-and-play/04-stale-starter-packs` | stale-starter-packs |
| `f713c39` | 2026-12-29 | `show: 180-library-art-and-play/03-starter-titles-off-the-shelf` | starter-titles-off-the-shelf |
| `a74fd13` | 2026-12-29 | `show: 180-library-art-and-play/02-starter-pack-art` | starter-pack-art |
| `8cde94e` | 2026-12-29 | `show: 180-library-art-and-play/01-show-art-season-and-nfo` | show-art-season-and-nfo |
| `8923cf1` | 2026-12-29 | `show: 179-roku-live-60/01-cold-start-60` | 01-cold-start-60 |
| `03f13cf` | 2026-12-29 | `show: 178-web-guide-scroll/01-the-guide-keeps-its-now-line-and-drops-its-rail` | the-guide-keeps-its-now-line-and-drops-its-rail |
| `9303fe9` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the row for #491's count fix (#492) |
| `fc6f8f2` | 2026-12-28 | `show: 169-orange-art/02-header-logo` | brand/header-logo: the header mark is the orange lockup at 1200x316 |
| `0f49249` | 2026-12-28 | `no plan: hotfix` | test/livecleanup: wait for the retry instead of 60 ms (#482) |
| `f9abebf` | 2026-12-28 | `no plan: hotfix` | fix/tv-chip: the TV chip carries the interviews its comment names (#481) |
| `e86ac02` | 2026-12-28 | `no plan: hotfix` | fix/changelog-encoding: the double-encoded runs are their real characters again (#480) |
| `b9f73b1` | 2026-12-28 | `no plan: hotfix` | release/android-version: versionCode 19, above the beta 18 on the box (#479) |
| `9feaee7` | 2026-12-28 | `no plan: hotfix` | release/roku: build 41 (#478) |
| `f1b917a` | 2026-12-28 | `no plan: hotfix` | feat/web-clock: the clock reads h:mm AM/PM, not the device's 24-hour setting (#477) |
| `16ea32f` | 2026-12-28 | `no plan: hotfix` | feat/android-tv: a guide cell keeps its title, and the header stops short of the clock (#476) |
| `3b883da` | 2026-12-28 | `no plan: hotfix` | feat/roku: every label box is measured from the drawn advance (#475) |
| `cf61a5a` | 2026-12-28 | `no plan: hotfix` | fix/commit-log: a branch claims its base's history, not its own commits (#474) |
| `a8f17c6` | 2026-12-28 | `show: 292-firetv-ondemand-back` | feat/android-tv: a way out of On Demand, watchable music stations, a TV safe area, and the approved splash (#472) |
| `c884bc8` | 2026-12-28 | `show: 170-roku-guide-key-cost/01-the-strip-key-stops-walking` | 170-roku-guide-key-cost/01-the-strip-key-stops-walking: a Roku row move no longer walks the channel list ten times (#469) |
| `fbb5323` | 2026-12-28 | `show: 169-roku-clock-status-library/01-twelve-hour-clock` | 169-roku-clock-status-library: a Roku reads the time in 12-hour, drops a stale failure line, and paints its library after Options (#468) |
| `833463c` | 2026-12-28 | `show: 168-beta-pool-latest-fixes/01-desktop-beta-already-connected` | feat(desktop): a build can carry the profile a first run writes (#467) |
| `e01ead4` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the row for the #466 squash (#471) |
| `b2b348a` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the rows after the #464 squash (#465) |
| `9adc85a` | 2026-12-28 | `show: 167-skip-ads-button-parity/04-parity-reach-audit` | 167-skip-ads-button-parity/04-parity-reach-audit: the audit asks whether a control can be pressed |
| `797e499` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the rows after the #462 squash (#463) |
| `1740413` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the row for the #459 docs commit after the #460 squash (#461) |
| `7a19080` | 2026-12-28 | `no plan: hotfix` | docs/commit-log: the rows for the #457 squash and the soft-subtitle step (#459) |
| `49485cb` | 2026-12-28 | `show: feat/android-perf` | the first frame does not wait, and the station page sorts once (#457) |
| `f58a981` | 2026-12-28 | `show: feat/android-perf` | the station page derives its cells once a window |
| `063fc8e` | 2026-12-28 | `show: feat/android-perf` | the view model boots without the disk on the first frame |
| `2d73536` | 2026-12-28 | `show: docs/commit-log` | the rows for the two squash merges, and the Steps line a squash needs (#456) |
| `ac00124` | 2026-12-28 | `show: 159-android-perf` | the TV library keyed, the arrow travels, the parse leaves the frame (#455) |
| `f622859` | 2026-12-28 | `show: 07-atrk/10-a5-soft-beside-the-burn` | 10 - soft beside the burn-in path |
| `9bca9b8` | 2026-12-28 | `show: 150-subtitle-list/02-android` | the info key opens a channel's track list, as it does a film's (#462) |
| `28ee226` | 2026-12-28 | `show: 167-skip-ads-button-parity/01-tv-skip-pill` | 167-skip-ads-button-parity/01: the TV draws Skip ads over the picture (#464) |
| `94d34c7` | 2026-12-28 | `show: 167-skip-ads-button-parity/03-roku-skip-button` | 167-skip-ads-button-parity/03-05: Skip ads is drawn for the whole break on Roku and the phone (#466) |
| `50104b7` | 2026-12-28 | `show: 169-orange-art/03-no-signal` | brand/no-signal: the no-signal card is the orange set |
| `16c1a7a` | 2026-12-28 | `show: 169-orange-art/01-readme-art` | readme-art |
| `1293b5f` | 2026-12-28 | `no plan: gate-edit` | docs/commit-log: the rows for #482 and this branch |
| `dcd946d` | 2026-12-29 | `no plan: gate-edit` | docs/commit-log: the refill's own row, so a refill never orphans itself (#486) |
| `a5501f8` | 2026-12-29 | `no plan: gate-edit` | docs/commit-log: the row for #486's refill (#487) |
| `d63694c` | 2026-12-29 | `show: 85-keep/02-k2` | docs/clients: what each client does about keeping a film (#488) |
| `2799531` | 2026-12-29 | `show: 131-badge-count/04-publish-count-after-170` | docs/badges: publish the 13/16 count the fold leaves after 170 (#491) |
| `e5eaa8d` | 2026-12-27 | `show: 158-roku-key-lag/06-the-no-op-does-not-rebuild` | a press that moves the highlight stops rebuilding the strip (#454) |
| `38a13e5` | 2026-12-27 | `show: docs/commit-log` | the row for the refill above |
| `e5eb476` | 2026-12-27 | `show: docs/commit-log` | the rows for the three Android perf steps |
| `549537d` | 2026-12-27 | `show: feat/android-perf` | an answer is parsed on IO, not on the frame that asked for it |
| `fcbc5fb` | 2026-12-27 | `show: feat/android-perf` | a held arrow walks a list instead of restarting it |
| `49cbe68` | 2026-12-27 | `show: feat/android-perf` | the TV library's shelves are keyed by themselves |
| `42ec98f` | 2026-12-27 | `show: 158-roku-key-lag/01-perf-build-38` | feat/roku-perf-38: the Roku console lines are a build constant (#451) |
| `81e411e` | 2026-12-27 | `show: feat/clients` | every install carries the free channels (#449) |
| `1341419` | 2026-12-27 | `show: 156-first-run-asks-once/02-the-android-prompt-is-asked-once` | feat/clients: the server address is asked once (#448) |
| `eba1184` | 2026-12-27 | `no plan: hotfix` | brand: a tray mark built for the taskbar, at 32 and 64 (#446) |
| `e215e17` | 2026-12-27 | `no plan: hotfix` | brand: the TV banner carries the orange mark and the wordmark (#445) |
| `8c9af30` | 2026-12-27 | `show: 150-subtitle-list/03-roku` | feat/roku-subtitle-list: a channel's Options opens its tracks as a list (#435) |
| `b8c83d7` | 2026-12-27 | `show: chore/roku-lf-pin` | chore/roku-lf-pin: pin the Roku sources to LF, and hold the package to the blobs (#430) |
| `c83f4cc` | 2026-12-27 | `no plan: hotfix` | brand: keep the 640x360 TV banner, which is 320x180 dp in nodpi |
| `44e47b3` | 2026-12-27 | `no plan: hotfix` | brand: the approved orange icon set, in every client's icon slot (#442) |
| `bc98762` | 2026-12-27 | `show: 154-roku-perf/01-perf-instrument` | 154-roku-perf: Roku key-press baseline (#441) |
| `061a9eb` | 2026-12-27 | `show: 152-music-only/01-music-only-chips` | fix/roku-guide: a station chip draws the band's axis (#439) |
| `027cdc3` | 2026-12-27 | `show: 152-music-only/01-music-only-chips` | fix/web-guide: a station chip draws its own page (#438) |
| `f6fb06d` | 2026-12-27 | `show: 152-music-only/01-music-only-chips` | fix/android-guide: music only under Music Videos and Radio (#437) |
| `caa3e55` | 2026-12-27 | `no plan: gate-edit` | docs: commit-log rows for the badge count commit |
| `f8c3ddf` | 2026-12-27 | `show: 131-badge-count/03-fold-again` | badges: the published count follows the fold after 147 closes |
| `e14a750` | 2026-12-27 | `no plan: gate-edit` | docs: commit-log rows for the Android track menu commits |
| `0c25942` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the menu keeps one cursor, not four fields |
| `f244a32` | 2026-12-27 | `show: 149-android-tracks/01-menu` | a gate that refuses "cycle" about subtitles |
| `66bd31a` | 2026-12-27 | `show: 149-android-tracks/01-menu` | one menu for a film and for a channel, drawn from the same rows |
| `6166661` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the info key on a channel opens the track menu, and a pick reaches the player |
| `4091d2d` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the audio language has its route, and its body has a test |
| `e525134` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the menu's cursor and its take, as one tested decision |
| `39e6705` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the info key's decision, as a table |
| `9f3821a` | 2026-12-27 | `show: 149-android-tracks/01-menu` | the track menu's rows and its undo, as one tested decision |
| `5c47bd4` | 2026-12-27 | `show: 150-subtitle-list/01-web` | the banner's progress line stands down under an open panel |
| `a5b75d7` | 2026-12-27 | `show: 150-subtitle-list/01-web` | feat/web-subtitle-list: the hints and the docs call the subtitle control a list |
| `afcd140` | 2026-12-27 | `show: 150-subtitle-list/01-web` | brand: the key strip labels C for what it does |
| `fda0600` | 2026-12-27 | `show: 150-subtitle-list/01-web` | feat/web-subtitle-list: the audio list shares the subtitle list's dependency, and a test says so |
| `6575381` | 2026-12-27 | `show: 150-subtitle-list/01-web` | feat/web-subtitle-list: the list fits a laptop pane |
| `00a582f` | 2026-12-27 | `show: 150-subtitle-list/01-web` | feat/web-subtitle-list: the list fits a laptop pane |
| `ddcba65` | 2026-12-27 | `show: 150-subtitle-list/01-web` | the list takes the keyboard, and the guide behind it holds still |
| `392e19f` | 2026-12-27 | `show: 150-subtitle-list/01-web` | import the row label the panel reads |
| `14dc91a` | 2026-12-27 | `show: 150-subtitle-list/01-web` | hls.js is used wherever it can be, the element only where it cannot |
| `88005bc` | 2026-12-27 | `show: 150-subtitle-list/01-web` | poll the master until the subtitle group appears |
| `81fa16e` | 2026-12-27 | `show: 150-subtitle-list/01-web` | subtitles are a list, not a cycle |
| `694bb6e` | 2026-12-27 | `no plan: gate-edit` | docs: commit-log rows for the Android band, clock and desktop guide commits |
| `c3a9ff7` | 2026-12-27 | `show: feat/web-guide-rows` | fewer, taller channel rows on the desktop guide |
| `68935eb` | 2026-12-27 | `show: fix/android-guide` | the phone's band takes the phone guide's own type |
| `9f88a7c` | 2026-12-26 | `show: fix/android-clock` | one 12-hour formatter for every time both apps draw |
| `a355c15` | 2026-12-26 | `show: fix/android-guide` | the music band gets its own rows, in the guide's style |
| `f2a6107` | 2026-12-26 | `show: 25-roku/25-roku-first-run` | S1 - a fresh channel opens on the server address (#429) |
| `f4d39e3` | 2026-12-26 | `show: 07-atrk/09-live-subtitle-renditions` | 07-atrk: Per viewer audio and subtitles - plan (#428) |
| `e1bf038` | 2026-12-26 | `show: 07-atrk/07-a4` | 07-atrk: Per viewer audio and subtitles - plan (#427) |
| `8514ec2` | 2026-12-26 | `show: 146-live-folder/01-sweep` | 146-live-folder: Live folders a stopped run leaves behind (#424) |
| `7bda573` | 2026-12-26 | `show: 144-roku-build31/04-build-31-and-hand-it-over` | Roku build 31: the guide's window, and the tick that aborted (#422) |
| `4e5989b` | 2026-12-26 | `show: 136-roku-test-build/05-the-band-keyword-compile-fix` | 136-roku-test-build: Roku build 30 - the compile fix for build 29's splash (#421) |
| `9402418` | 2026-12-26 | `show: 136-roku-test-build/04-the-package-lives-beside-its-source` | 136-roku-test-build: the Roku package is built into roku/ and ships build 29 (#419) |
| `5bdaeef` | 2026-12-26 | `show: 07-atrk/04-a3-land` | 07-atrk: Per viewer audio and subtitles - plan (#418) |
| `f114075` | 2026-12-26 | `show: 77-swp4/09-s9` | 77-swp4: the Android lint gate, and the commit log's missing row (#417) |
| `76685c2` | 2026-12-26 | `show: 142-commit-log/04-squash-head` | The squash head has its row (#416) |
| `2455372` | 2026-12-26 | `show: 142-commit-log/01-ledger` | 142-commit-log: The commit log the gate can read, and the lanes can fill (#415) |
| `4ba5b8c` | 2026-12-26 | `show: 141-installer-check-isolation/01-test-identity` | 141-installer-check-isolation: The installer check cannot touch the real install (#414) |
| `36ba3bc` | 2026-12-26 | `show: 137-client-parity-fixes/17-phone-watchlist` | Android phone: the eight client-parity fixes (#413) |
| `d33db20` | 2026-12-26 | `show: 137-client-parity-fixes/09-tv-watchlist` | Android TV: the eight client-parity fixes (#412) |
| `4c6c2db` | 2026-12-25 | `show: 137-client-parity-fixes/04-roku-up-next` | Roku: up next, the music band, and a film's audio and subtitle tracks (#411) |
| `6225b72` | 2026-12-25 | `show: 137-client-parity-fixes/01-roku-watchlist` | Roku: the watchlist, a library search, the next track, and two Channel assignment rows (#409) |
| `def33ad` | 2026-12-25 | `show: 138-installer-bin/01-bin-preserved` | 138-installer-bin: an update keeps the binaries it downloaded (#408) |
| `3f0e2e1` | 2026-12-25 | `show: 136-roku-test-build/01-package-check-script` | 136-roku-test-build: Roku build for the owner's hardware test (#407) |
| `5737f4a` | 2026-12-25 | `show: 135-roku-guide-preview/01-approach-note` | 135-roku-guide-preview: Roku guide preview (#406) |
| `47868cf` | 2026-12-25 | `show: 134-client-parity-audit/01-parity-matrix` | 134-client-parity-audit: Client parity audit (#405) |
| `3a14211` | 2026-12-25 | `show: 13-plex2/11-p11` | P11 - document both directions, source and tuner (#404) |
| `0b69796` | 2026-12-25 | `show: 13-plex2/10-p10` | P10 - report Plex health and ask Plex to rescan (#403) |
| `f5e189d` | 2026-12-25 | `show: 13-plex2/09-p9` | P9 - use Plex trailers and extras as adverts (#402) |
| `4087d3d` | 2026-12-25 | `show: 13-plex2/08-p8` | P8 - read Plex music sections as radio stations (#401) |
| `71eb85a` | 2026-12-25 | `show: 13-plex2/07-p7` | P7 - learn what a Plex item contains at scan time (#400) |
| `a359b9b` | 2026-12-25 | `show: 13-plex2/06-p6` | P6 - read Plex collections and playlists as channels (#399) |
| `cf34e35` | 2026-12-25 | `show: 13-plex2/05-p5` | P5 - make channel overlap and duplicate copies user settings (#398) |
| `ae71a61` | 2026-12-25 | `show: 13-plex2/04-p4` | P4 - put Plex channels in their own numbered block (#397) |
| `7598884` | 2026-12-25 | `show: 13-plex2/03-p3` | P3 - reach the server from anywhere, and identify it by machine (#396) |
| `d47b064` | 2026-12-25 | `show: 130-fictional-network-art-regen/01-art-direction` | 130-fictional-network-art-regen: fictional-network-art-regen (#395) |
| `c60c7ac` | 2026-12-30 | `no plan: fix-found` | fix/roku-guide: a chip change repaints only what it can show; the hook names the step that landed a commit (#546) |
| `640f965` | 2026-12-30 | `show: 194-roku-plate-measured/02-plate-typical` | fix/roku-guide: the plate follows the typical name, not the longest one |
| `7ecbdef` | 2026-12-31 | `no plan: release` | chore(android): the store build is 0.10.1, versionCode 20 |
| `96566be` | 2026-12-31 | `no plan: release` | docs/changelog: the Android client is 0.10.1, versionCode 20 |
| `8f4ae4e` | 2026-12-31 | `no plan: release` | chore(android): the store build is 0.10.1, versionCode 20 (#565) |
| `2c3c0dc` | 2026-12-31 | `no plan: hotfix` | chore(android): revert the store version bump, 0.10.1 is back to 0.10.0 |
| `eed058e` | 2026-12-31 | `show: 200-release-build-signs/01-release-signs-with-the-owner-keystore` | 200-release-build-signs/01-release-signs-with-the-owner-keystore: release-signs-with-the-owner-keystore |
| `c04107c` | 2026-12-31 | `show: 201-stop-is-a-square/01-stop-button-is-a-square` | 201-stop-is-a-square/01-stop-button-is-a-square: stop-button-is-a-square |
| `6b3f08a` | 2026-12-31 | `no plan: hotfix` | chore(android): revert the store version bump, back to 0.10.0 and versionCode 19 (#566) |
| `b76de43` | 2026-12-31 | `show: 167-skip-ads-button-parity/06-drop-the-killed-runs-ad-segments` | fix(skip): a killed run keeps only the segments that had aired |
| `e929559` | 2026-12-31 | `show: 167-skip-ads-button-parity/07-a-program-change-says-when-began` | fix(hls): a program change says when it began |
| `1450a64` | 2026-12-31 | `show: 167-skip-ads-button-parity/08-a-forward-press-reaches-the-edge` | fix(web): a forward press on a live channel reaches the edge |
| `39cd010` | 2026-12-31 | `show: 202-bare-hostname-pair/01-a-bare-name-tries-the-servers-ports` | 202-bare-hostname-pair/01-a-bare-name-tries-the-servers-ports: a-bare-name-tries-the-servers-ports |
