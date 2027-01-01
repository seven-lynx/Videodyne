# Contributing to Videodyne

Thanks for wanting to help. Bug reports, ideas, documentation fixes and pull requests are all welcome.

## Reporting a bug
Open an [issue](https://github.com/seven-lynx/Videodyne/issues/new/choose) and include your Videodyne version, how you run it, and the output of `http://<server>:8420/api/status` and the end of the log — `docker logs videodyne` for a container, `server.log` in the profile folder for the desktop app. [.github/SUPPORT.md](.github/SUPPORT.md) has the longer version.

## Running it locally
Needs Node 22.13+ (24 recommended), ffmpeg and ffprobe on your PATH.

```bash
npm ci
npm test                         # unit tests
PORT=8099 VIDEODYNE_CONFIG=./cfg VIDEODYNE_TMP=./tmp VIDEODYNE_BROWSE_ROOTS=/path/to/media node src/server.js
```

Piper (announcement voices) and yt-dlp are optional for local development; without them announcements and YouTube sources are simply skipped.

The Android TV app lives in `android/` (JDK 17+, Android SDK): `./gradlew assembleDebug` and `./gradlew :app:test`. The module builds two flavors, `phone` and `tv`, so there is no `testDebugUnitTest` task — `:app:test` runs the unit tests of all four variants. Gradle finds the SDK through `ANDROID_HOME` or `android/local.properties` (`sdk.dir`); neither is in the tree, so a fresh clone names one.

## How we treat each other
Everyone here is welcome regardless of experience or background. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) states what that means in practice, how to report something that falls short, and how a report is handled.

## Pull requests
- Keep changes focused, and add or update a test where it makes sense (`test/`).
- `npm test` must pass; CI runs it and builds the image for amd64 and arm64.
- The web UI is deliberately dependency-free vanilla JS; please keep it that way. See
  [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the module, route, setting and library-type checklists.
- By contributing you agree your work is released under the project's [MIT license](LICENSE).
