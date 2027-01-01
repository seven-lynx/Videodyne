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

## Where each copy comes from

The owner ruled on 2026-12-31 that Videodyne **stays sideload-only on Android TV, Roku, Fire TV and
Windows** until a launch plan exists - a plan with an audience, a channel and a success measure,
which `## Launch plan` below carries as a draft for the owner to set. Sideload-only is a position,
not a gap: nothing here is submitted to a store, and no store listing is owed for a release to go
out. The one store build in the tree is the Microsoft Store package, which is built by hand and
never rides a tag (`SIGN/S2`, ruling 27).

## Release matrix

One row per platform in `docs/platforms.json`. Every cell names the path or the command behind it,
so a reader can check the claim instead of believing it.

The `state` in `docs/platforms.json` is the badge word that platform shows under the README's
*Status* heading - "where it ships" - so it is a claim about a release, not about whether the client
exists in the tree. `live` means the platform ships a release a person can install and update from
that release, and `beta` means it is built and run but has no release channel yet. Roku and the
Android phone read `beta` for that reason: the code runs, and sideload-only is the position the ruling
above states, so neither has a release of its own to be live from. The Raspberry Pi has read `beta`
for the same kind of reason since its packages stopped short of real hardware.

| Platform | Artifact | Signed | Store | Install proof | Update path | Rollback | Copy from |
|---|---|---|---|---|---|---|---|
| `desktop` / Windows | `Videodyne-Desktop-<version>-win-setup.exe` and `-win-portable.exe`, built by `packaging/build.mjs` | No - the SignPath application was rejected 2026-12-22, so SmartScreen warns; the tree's `README.md` states it | None: sideload-only, per the 2026-12-31 ruling; the one store build, `packaging/electron-builder.yml`, is made by hand and never rides a tag | `npm test` plus `node tools/installer-check.mjs`; the hand proof on a clean machine is `141-installer-check-isolation/03` | `latest.yml`, written by `.github/workflows/desktop.yml` and read by `desktop/update.js` | Uninstall, then install the previous `desktop-v*` release | `dist` of the `desktop-v*` release the tag built |
| `desktop` / Linux | `AppImage`, `.deb` and `.rpm`, from the same `packaging/build.mjs` run | No - no certificate is used; `packaging/build.mjs` sets no signing | None: the release page is the channel, and `packaging/electron-builder.yml` points the app there | `npm test`; the packages are installed by hand | the `latest-linux.yml` the workflow writes, for the AppImage only; the deb and the rpm check for a newer version and open the download page | Reinstall the previous `desktop-v*` package over the new one | `dist` of the `desktop-v*` release the tag built |
| `pi` | `Videodyne-Desktop-<version>-linux-arm64.deb` and `videodyne-server_<version>_arm64.deb`, built from `packaging/matrix.json` | No - `packaging/build.mjs` sets no signing | None: two files on the release page, made by `.github/workflows/desktop.yml` | `npm test` and `node scripts\check-packages.mjs`; `README.md` states the arm64 packages have not run on real Pi hardware yet, which is why the platform entry reads `beta` | `sudo apt install ./<newer file>` - the same command as the install | `sudo apt install ./<older file>`, keeping `/var/lib/videodyne` | The release page, beside the Windows and Linux installers |
| `server` | The Node process itself: `src/server.js`, run by `node` or by the unit in `packaging/deb/videodyne-server.service` | Not applicable - there is no installer to sign, and `packaging/matrix.json` has no signing field | None: a checkout, or the headless deb above; `packaging/deb/videodyne-server.service` is the unit a release ships | `npm test` | `git pull` and restart, or the apt command for the deb | Check out the previous tag and restart, beside the service unit `packaging/deb/videodyne-server.service` | The `desktop-v*` release it rides, or the tree |
| `container` | The upstream image, `wb20244/wbtv:latest`, built by `.github/workflows/docker.yml` | No - `.github/workflows/docker.yml` builds it and signs nothing | Docker Hub, published by upstream through the frozen `.github/workflows/docker.yml`, not by this fork | `npm test`; the container smoke is the owner's `26-port/03-p3` | Pull the newer image and recreate the container; `docker-compose.yml` is the compose file | Pull a previous image tag and recreate the container; `docker-compose.yml` holds the tag | Upstream's Docker Hub repository - this fork does not publish an image |
| `android-tv` | `:app:assembleTvDebug`'s APK, `com.videodyne.tv`, and `:app:assembleTvBeta` with the address and key inside | Debug: no. Beta: with the owner's keystore through `-PvideodyneKeystore` and the three passwords, else unsigned | None: sideload-only, per the 2026-12-31 ruling. Fire TV takes the same APK, and `android/app/build.gradle.kts` sets the signing config | `npm test` and `.​gradlew.bat :app:assembleTvDebug :app:assemblePhoneDebug`, then the per-flavor `testDebugUnitTest` | None: install the newer APK over the old one, built by `:app:assembleTvDebug` | `adb install -r` of the previous APK | `android/`, built locally - no signed build of this fork is published |
| `android-phone` | `:app:assemblePhoneDebug`'s APK, `com.videodyne.app`, installable beside `com.videodyne.tv` | Debug: no. Beta: the same keystore flags as the TV flavor, from `android/app/build.gradle.kts` | None: sideload-only, per the 2026-12-31 ruling, and `android/app/build.gradle.kts` sets the signing config | The same Gradle call and the same unit tests, `:app:assemblePhoneDebug` | None: install the newer APK over the old one, from the same `:app:assemblePhoneDebug` call | `adb install -r` of the previous APK | `android/`, built locally |
| `roku` | `roku/roku.zip`, written by `node scripts/roku-pack.mjs` | Not applicable - a channel is unsigned, and `roku/manifest` carries no signing field | None: sideloaded in developer mode; `scripts/roku-pack.mjs` is the only channel, per the 2026-12-31 ruling | `node --test test\roku-client.test.js`; the device proof is the owner's, `roku/README.md` | None: sideload the newer zip over the channel, packed by `scripts/roku-pack.mjs` | Sideload the previous zip of `roku/roku.zip` | `roku/` in the tree, packed locally by `scripts/roku-pack.mjs` |

## Launch plan

The owner ruled on 2026-12-31 that the product stays sideload-only until this plan exists, so the
launch is the one thing a release waits on. Three of the six fields are the owner's to name and are
marked: an audience, a date and a success measure are decisions, and a plan that guesses them is a
plan nobody agreed to. The other three are facts about the tree and are already stated.

| Field | Value |
|---|---|
| Audience | owner to set - the people the README already speaks to are the ones running a media server and reading a guide |
| Channels | the GitHub release page, which every platform already ships from; any community or social channel is owner to set, because no account for one exists in this repository |
| Date trigger | the release the owner cuts, tagged `desktop-v<version>`; owner to set which version that is |
| Assets | `CHANGELOG.md`'s dated section for the version; the GIFs in `Images/Screenshots/`; the social card at 1200x630 (the owner set that size on 2026-12-31); the `SHA256SUMS.txt` the release workflow writes |
| Success measure | owner to set - the one number this release is judged by, and its comparison |
| Rollback | per platform: the Rollback and Copy-from columns of `## Release matrix` above |

The announcement itself is the changelog section for the version, quoted on the release page: it
names the change a person running the server or using a client sees, and it is written before the
tag is cut. A launch that has no plan for what to do if it goes badly is the position the ruling
holds, and the rollback column is why the plan can be filled in without one.

## Checking a release

The suite is `npm test`, and a tag is cut from a green `main`. `docs/DEVELOPMENT.md` section 5
states when a changelog line is owed and how the `[Unreleased]` block moves to a dated heading.
