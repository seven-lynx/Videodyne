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

Both packages carry `LICENSE`, `NOTICE` and `THIRD-PARTY.md` beside the payload: `prepare.cjs` stages them
into `packaging/payload/` for the desktop build, and `payload()` installs them under `/usr/lib/videodyne/`
in the headless deb.

`--dry-run` prints the artifact, its `control` file and every payload row, and writes nothing; it is the
only form that runs on a machine that is not Debian, and it is what the P1 gate checks for both
architectures. Dropping `--dry-run` stages the tree under `out/` and calls `dpkg-deb --build`, which needs
`dpkg` and a Maintainer (`VIDEODYNE_MAINTAINER` or `--maintainer "Name <email>"`) plus the Node runtime P2
unpacks into `packaging/cache/`. The deb declares `ffmpeg`, `ca-certificates` and `fonts-dejavu-core` - the
three the container installs for the same jobs, because `drawtext` needs a font a Lite image does not carry -
and carries no encoder: a full ffmpeg build measures 417 MB against a 300 MB ceiling.

`dist:pi` is the other package and it is not built here: it is `electron-builder`'s own `deb` target for
arm64, which installs a menu entry, the icons and `/usr/bin/videodyne` from the target's templates. Build
it on an arm64 host - `prepare.cjs` stages `process.execPath` as the payload's Node, so a cross-build from
x64 puts an x64 runtime inside an arm64 package.

Exit codes are the answer: `2` is what the caller got wrong (an unknown `--arch` or flag, with the list it
should have used), `1` is what the machine cannot do (no `dpkg-deb`, a payload row that is not there, no
Maintainer), and `dpkg-deb`'s own code otherwise.

## The package's own files

`deb/` is what a deb needs that is not payload: `videodyne-server.service`, installed to
`/lib/systemd/system/`, and the three maintainer scripts dpkg runs around it. `postinst` creates the
`videodyne` account and `/var/lib/videodyne`, `prerm` stops the unit before its files move, and `postrm`
deletes that directory on `purge` and never on `remove` - `/media` is the owner's library, and no script
writes there. `build.mjs`'s `support()` returns those rows and `stage()` writes each script with mode 0755,
because dpkg silently refuses a maintainer script it cannot execute. `dpkg-deb` is called with
`--root-owner-group`, so a build needs no `fakeroot`.

## What is still somebody else's

The Node tarball `packaging/cache/` needs, and the proof that the headless package boots on a Pi: the first
is a download and the second needs the hardware. The Pi app's own install (menu entry, sandbox permissions,
launch) belongs to P3, the measurement to P4. `docs/OPERATIONS.md` carries both packages' install and
upgrade steps, and the rows that called the Pi an image were corrected on 2026-12-05.
