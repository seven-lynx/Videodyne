# `packaging/` - what leaves this tree as an installer

Two things are built here: the desktop installer (`prepare.cjs` stages its payload, `electron-builder.yml`
packs it) and, since the PI plan, two `.deb` packages for a Raspberry Pi. Neither needs a dependency, and
neither is a build step for the web UI, which is still plain files.

## The version - one source

`versions.json` is the single version source. Its `version` row is **the fork's release line, and that is
the product version** - the number the `desktop-v*` tag family carries, which is why `desktop` and the two
Pi artefacts read it. The two manifests this tree does not own stay **pinned** in the `pinned` block: a bump
made here would make every rebase of `package.json` or `android/app/build.gradle.kts` conflict, so a bump is
an upstream PR of its own. `npm test` (`test/packaging.test.js`) holds the file against both the manifest it
follows and the two it only records.

## The matrix - the same two platforms the container builds

`matrix.json` lists `linux/amd64` and `linux/arm64` and nothing else, because `docker.yml:48` already
builds exactly those and that workflow is frozen. A third platform here would be a package the container
does not have, which is the contradiction this file exists to prevent. `npm test` reads the workflow as
text and fails if the two lists ever disagree.

## The two commands

```bash
node packaging/build-server.mjs --arch arm64 --dry-run   # the headless deb
node packaging/build-viewer.mjs --arch amd64 --dry-run   # the kiosk deb
```

`--dry-run` prints the artefact, its `control` file and every payload row, and writes nothing; it is the
only form that runs on a machine that is not Debian, and it is what the P1 gate checks for both
architectures. Dropping `--dry-run` stages the tree under `out/` and calls `dpkg-deb --build`, which needs
`dpkg` and, for the server, a Maintainer (`VIDEODYNE_MAINTAINER` or `--maintainer "Name <email>"`) plus the
Node runtime P2 unpacks into `packaging/cache/`. Both debs declare `Depends: ffmpeg` and carry no encoder:
a full ffmpeg build measures 417 MB against a 300 MB ceiling.

Exit codes are the answer: `2` is what the caller got wrong (an unknown `--arch` or flag, with the list it
should have used), `1` is what the machine cannot do (no `dpkg-deb`, a payload row that is not there, no
Maintainer), and `dpkg-deb`'s own code otherwise.

## What is still somebody else's

This is the skeleton. The systemd units, the Node tarball, the `chrome-sandbox` permissions and the proof
that a package boots belong to P2 (server), P3 (viewer) and P4 (the Pi measurement); the rows in
`docs/OPERATIONS.md`, `docs/CLIENTS.md`, `docs/COMPARISON.md` and `docs/ENVIRONMENT.md` belong to P5. What
is here changes no file outside this directory, on purpose.
