# Release scope

A release is a versioned build, with its notes and its checks in the same tree. This page states
what a release includes and what it leaves out. The build is `.github/workflows/desktop.yml`.

## What a release includes

- The fork's release line is `desktop-v<version>`. A plain tag is a full release and takes the
  Latest slot on the releases page; a tag carrying `-rc` is a prerelease and leaves Latest alone.
- One `desktop-v*` tag attaches the Windows portable exe and the NSIS setup, the Linux x86_64
  AppImage, deb and rpm, the Raspberry Pi arm64 desktop deb, the two headless `videodyne-server`
  debs, `SHA256SUMS.txt`, `latest.yml` and `latest-linux.yml`. The Store package is built by hand
  and never rides a release tag.
- The fork-owned manifests move together: `desktop/package.json`, `desktop/package-lock.json` and
  `packaging/versions.json`. `CHANGELOG.md` gets a dated section for the version, and the
  `[Unreleased]` block above it starts the next release. `package.json` and
  `android/app/build.gradle.kts` stay at the versions upstream holds.
- A release ships the tests, the source and the documentation for the behavior the notes describe.
  The changelog entry names the change a person running the server or using a client sees.

## Non-goals

- The project is self-hosted software. A release does not include a hosted service, an account, a
  subscription or any server operated by the maintainer.
- A release carries no telemetry, analytics, crash reporting, advertising or tracking; the outbound
  requests a build can make are the ones `docs/PRIVACY.md` lists.
- A release does not promise a signed Windows installer. The SignPath Foundation application was
  rejected on 2026-12-22, so the installer is unsigned and SmartScreen may warn.
- The fork does not publish the container image or cut the plain `v*` tags. Those tags belong to
  upstream, and `.github/workflows/docker.yml` is upstream's and frozen.
- A release does not sell a paid plan or take a payment. `docs/PAID-PLANS.md` is a decision input,
  not a commitment, and no code in the tree bills anyone.
- A release does not replace the packages that belong to a package manager or a store: the
  portable Windows exe, the deb and rpm packages, and the Microsoft Store copy check for a newer
  version and open the download page instead of updating themselves. Windows installer and Linux
  AppImage copies update through the release metadata.

## Checking a release

The suite is `npm test`, and a tag is cut from a green `main`. `docs/DEVELOPMENT.md` section 5
states when a changelog line is owed and how the `[Unreleased]` block moves to a dated heading.
