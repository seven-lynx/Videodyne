# `packaging/` - what leaves this tree as an installer

Two things are built here: the app itself (`prepare.cjs` stages its payload, `electron-builder.yml` packs
it as the Windows installer, the Linux AppImage/.deb/.rpm **and the Raspberry Pi's arm64 `.deb`**) and, for
the PI plan, a headless `videodyne-server` `.deb` for a Pi with no display. Neither needs a dependency, and
neither is a build step for the web UI, which is still plain files.

## The version - one source

`versions.json` is the single version source. Its `version` row is **the fork's release line, and that is
the product version** - the number the `desktop-v*` tag family carries, which is why `desktop` and the two
Pi artifacts read it. The two manifests this tree does not own stay **pinned** in the `pinned` block: a bump
made here would make every rebase of `package.json` or `android/app/build.gradle.kts` conflict, so a bump is
an upstream PR of its own. `npm test` (`test/packaging.test.js`) holds the file against both the manifest it
follows and the two it only records.

## The matrix - the same two platforms the container builds

`matrix.json` lists `linux/amd64` and `linux/arm64` and nothing else, because `docker.yml:48` already
builds exactly those and that workflow is frozen. A third platform here would be a package the container
does not have, which is the contradiction this file exists to prevent. `npm test` reads the workflow as
text and fails if the two lists ever disagree.

## The commands

```bash
node packaging/build-server.mjs --arch arm64 --dry-run   # the headless deb
npm --prefix desktop run dist:pi                         # the Pi's app package (arm64 deb)
```

`--dry-run` prints the artifact, its `control` file and every payload row, and writes nothing; it is the
only form that runs on a machine that is not Debian, and it is what the P1 gate checks for both
architectures. Dropping `--dry-run` stages the tree under `out/` and calls `dpkg-deb --build`, which needs
`dpkg` and a Maintainer (`VIDEODYNE_MAINTAINER` or `--maintainer "Name <email>"`) plus the Node runtime P2
unpacks into `packaging/cache/`. The deb declares `Depends: ffmpeg` and carries no encoder: a full ffmpeg
build measures 417 MB against a 300 MB ceiling.

`dist:pi` is the other package and it is not built here: it is `electron-builder`'s own `deb` target for
arm64, which installs a menu entry, the icons and `/usr/bin/videodyne` from the target's templates. Build
it on an arm64 host - `prepare.cjs` stages `process.execPath` as the payload's Node, so a cross-build from
x64 puts an x64 runtime inside an arm64 package.

Exit codes are the answer: `2` is what the caller got wrong (an unknown `--arch` or flag, with the list it
should have used), `1` is what the machine cannot do (no `dpkg-deb`, a payload row that is not there, no
Maintainer), and `dpkg-deb`'s own code otherwise.

## What is still somebody else's

The systemd unit, the Node tarball and the proof that the headless package boots belong to P2; the Pi app's
own install (menu entry, sandbox permissions, launch) to P3, and the measurement to P4. The rows in
`docs/OPERATIONS.md`, `docs/CLIENTS.md`, `docs/COMPARISON.md` and `docs/ENVIRONMENT.md` belong to P5, and
the Pi ones landed on 2026-12-05.
