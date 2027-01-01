# Privacy policy

Effective 2026-12-21.

Videodyne is a self-hosted media server and player: it turns your own media library into live
television channels. It runs on hardware you control, and it has no accounts, no telemetry, and no
server operated by the project. Nothing about your library, your viewing, or your settings is sent
to the maintainer, an analytics provider, or an advertising network.

This policy describes the storage and outbound requests in the code of this repository. If you run
a modified build, its behavior is its own.

## What is stored locally

### Server

The server keeps its state in the configured config directory: `/config` in the container,
`%APPDATA%\Videodyne` on Windows, or `/var/lib/videodyne` in the headless Raspberry Pi package.
The desktop app passes its own profile directory to the server it carries. That directory holds:

- **`videodyne.db`**, a SQLite database containing library records and the metadata read from your
  files and `.nfo` files (file paths, titles, plots, years, ratings, studios, genres, cast,
  durations, poster references); channel definitions, scheduling state and play history; advert
  records and their source URLs; cached pop-up facts; viewing progress and resume positions;
  and settings.
- **Access control, if you enable a password.** The password is stored as a salted scrypt hash,
  never as plaintext. The generated API access key and the per-device pairing tokens are stored in
  the database, together with each paired device's name, kind, last address and last channel. A
  signed session cookie is set in the browser that logs in. The database is not encrypted, so
  filesystem permissions on the config directory are what protect these values.
- **Cached files**: cover images, channel logos, downloaded adverts, generated announcement audio,
  installed speech voices, optional binaries (ffmpeg, ffprobe, yt-dlp, Piper), and live stream
  segments under the temp directory, which is wiped at boot.
- **Logs.** The server writes operational logs to stdout/stderr; the desktop app also writes
  `server.log` in its profile directory. Logs can contain file paths, encoder output, peer IP
  addresses, and requested routes with query strings removed. Access keys and other secrets are
  scrubbed from logged command lines.

Your media folders are read only, and their contents are never uploaded. Deleting the config
directory or the container volume removes the database and caches. A backup of the database and
cached files is a copy of that directory.

### Desktop app

The Electron shell keeps a profile directory with:

- **`settings.json`**: the server address (and its access key if you entered it in the address),
  whether this app runs an embedded server, chosen library folders, LAN and TLS settings
  (including certificate and key file paths), window size, kiosk mode and fit preferences.
- **`server.log`** and the embedded server's config directory.
- Downloaded update packages and any optional binaries or voices installed into the profile.

### Browser UI

The web interface stores a few preferences in the browser's `localStorage` on the server's origin
(theme, channel filter, subtitle mode, auto-fullscreen and the Setup sections you left open). It
generates a random viewer ID per page load to report your live pause/rewind position and resume
points to your server. If a password is set, the login cookie is `HttpOnly` and `SameSite=Lax`.
The UI loads no third-party scripts, fonts, analytics, or CDNs; every asset comes from your server.

### Android, Roku and desktop clients

- The Android app stores the server address, access key, theme, filter, auto-fullscreen choice,
  last channel, a persistent viewer ID for resume points, and crash-restart timestamps in private
  `SharedPreferences`.
- The Roku channel stores the server address, key and its preferences in the channel's own
  registry.
- Every client talks only to the server address you enter. None of them has an account, an
  analytics SDK, or a project-operated endpoint.

## Outbound requests

The server does not check for updates and does not contact the maintainer. Outbound traffic
happens only through the paths below.

- **Desktop update check.** An installed desktop copy (other than a Microsoft Store copy) asks
  GitHub Releases about newer versions through `electron-updater` about fifteen seconds after
  start and when you choose **Check for updates**. The request carries the current version and
  standard HTTP information, never your library or settings. Set `VIDEODYNE_NO_UPDATE_CHECK=1` to
  disable the check. Server-only installs and the web UI make no update request.
- **Optional components.** When you install an optional binary or voice from the installer or
  **Setup > Diagnostics**, the app downloads a pinned release from GitHub Releases (FFmpeg-Builds,
  yt-dlp, rhasspy/piper, dejavu-fonts) or from Hugging Face (`rhasspy/piper-voices`). Channel logo
  downloads read the `tv-logo/tv-logos` repository on GitHub. Downloads are hash-checked and land
  in your config or profile directory.
- **Pop-up facts (optional, off by default).** When you turn on pop-ups for music videos, the
  server sends the artist, title and year to MusicBrainz and follows the returned links to
  Wikidata and Wikipedia. Results are cached in the local database.
- **Sources you configure.** Connecting Jellyfin, Emby, Plex or Navidrome contacts the server
  address and credentials you supply. Adding IPTV playlists, live streams, archive.org adverts or
  starter channels contacts those URLs; YouTube and Twitch links are resolved and downloaded with
  `yt-dlp`. Live streams are health-checked and relayed to your viewers. The third-party server
  receives the same request a direct client would, including its own credentials sent only to
  that configured server.
- **Network helpers.** The public-address check in **Setup > Access** sends one request to
  `api.ipify.org` (override with `VIDEODYNE_ECHO_URL`; an empty value disables it) only when you
  press the button. If you configure `VIDEODYNE_DDNS_HOST` and `VIDEODYNE_DDNS_TOKEN`, the server
  periodically sends your public address and that token to DuckDNS to update the name you chose.
- **Links you click.** Links in the interface (for example GitHub, Buy Me a Coffee or DeepWiki)
  open in your browser and are governed by those sites' policies.

There is no telemetry, usage analytics, crash reporting, advertising, fingerprinting, or sale or
sharing of data. No project-operated server exists to receive any of it.

## What third parties can see

Any outbound request carries standard network information such as your IP address, a
`Videodyne` user agent, and the requested URL or query. That is the case for GitHub, Hugging
Face, MusicBrainz, Wikidata, Wikipedia, archive.org, iptv-org, `api.ipify.org` (or your configured
echo URL), DuckDNS, your configured media servers, and the stream sources you add. Each of those
services handles the request under its own privacy policy.

## Your choices

- Delete the config directory or container volume to remove local server data; clear site data in
  the browser to remove web preferences and the session cookie; reset or uninstall a client to
  remove its stored preferences.
- Protect the server with a password and TLS, and expose it only to the network you intend.
- Disable the desktop update check, leave pop-ups off, leave the echo URL empty, and do not
  configure DuckDNS or external sources if you do not want those requests made.
- The source for every claim here is in this repository: `src/config.js`, `src/auth.js`,
  `src/db.js`, `src/network.js`, `src/popup-sources.js`, `src/tools.js`, `src/tts.js`,
  `src/logodl.js`, `desktop/main.js`, `desktop/update.js`, `desktop/deps.js`, `public/app.js`,
  `android/`, and `roku/`.

Questions about this policy can be raised in the project's issue tracker at
<https://github.com/seven-lynx/Videodyne/issues>. Changes are made in `docs/PRIVACY.md` and appear
in the repository's history.

This policy is the statement about data. What the software asks of you in exchange for using it -
which is nothing beyond the MIT license, since there is no account, no payment and no hosted
service - is in [TERMS.md](../TERMS.md).
