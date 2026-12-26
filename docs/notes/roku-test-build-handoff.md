# Side-load build 29 to a Roku

The package segment 136 builds for the owner's Roku, what the suite and the package check prove about it,
and the behavior only the television can answer. Read this before side-loading; nothing here is uploaded
to a Roku and nothing here is published.

## Package

`C:\Users\Seito\Github\Videodyne\roku\roku.zip`

sha256 `61219FB7B5F2FC22198D49599B4CB08C5834098874AC644B186F08484A55E9EC`

The check reads the version out of the `manifest` inside the zip, which is the copy the installer compares:

```
roku 0.2 build 29
```

Build 29 is one above build 28, the number on `origin/main` and the number the television holds. The
installer declines a package that is not above the build already installed, so 28 would have been ignored
with nothing on screen. The zip holds 38 entries, every path written with `/` and the package not inside
itself, which is the form the installer reads.

## Changes

Build 28 carried the guide preview, the work of segment 135 merged as `5737f4a`. This build is the two Roku
commits on top of it, `6225b72` (#409) and `4c6c2db` (#411):

- **The film page saves a title to the watchlist.** **Add to Watchlist** on a film or a series page, and
  **Remove from Watchlist** on one already saved; either press writes the household's list through
  `POST` and `DELETE /api/ondemand/watchlist`, the list the web page reads, so a saved title survives a
  reinstall and stands in the **Watchlist** rail above the shelves.
- **The library carries a search.** Up from the first shelf puts the cursor on the library's strip, where
  **Search** stands beside Home, Movies and TV Shows; its keyboard narrows the grid through the catalog's
  own `q` - title, show, genre, cast, plot and year - and an empty answer says **Nothing matches**.
- **The banner offers the next track on a rotation.** **Next song** stands beside **Skip Ads** while a
  track airs with time left, and a held OK cuts every viewer of that channel to the next track through
  `POST /api/channels/:id/next`; a press the server refuses says why.
- **The guide draws music and radio on a band of tracks**, one box per track at 24 pixels a minute, after
  the television rows, and a station's pane names the track playing and the one after it.
- **A film's Options lists its audio and subtitle tracks.** Off first, then every subtitle and audio
  stream the file carries; choosing one re-opens the film at the same place through
  `/vod/:id/hls/master.m3u8`, and the choice is kept for the next episode.
- **The next episode is offered when one ends.** The card names it **S2E3 - Title**, with **Play** and
  **X**, and nothing starts by itself.
- **Settings carries Setup's two Channel assignment switches.** A title that fits several channels airs on
  every one of them or on the one whose tag is rarest, and the same film found in two libraries is kept
  twice, folded to one copy or folded to the folder copy; the guide is read again after either.

The package is the tree at `4c6c2db`, the last commit that touched `roku/`, plus the `build_version` bump;
`git log --oneline 4c6c2db -- roku` lists every Roku commit it holds.

## Proven

`node --test test\roku-client.test.js` holds the shape of the channel: that `roku/` is a channel Roku would
load, that every helper a component calls is a script it includes, that every server path it asks for is a
route the server registers, that the access key stays in one place, that the launcher art is the size Roku
asks for, and that the key map in `roku/README.md` is the map the code implements.

`node scripts\roku-package-check.mjs` holds the package: `roku/roku.zip` exists, its `manifest` equals
`roku/manifest`, its `build_version` is above `origin/main`'s, and no file under `roku/manifest`,
`roku/source`, `roku/components` or `roku/images` is newer than the zip.

Neither proves a picture. BrightScript and SceneGraph are not in `npm test`, and no tool here runs them.

## Not proven

- **A picture in the guide's header window.** That a `Video` node already playing accepts a new `width`,
  `height` and `translation` and keeps painting there. Roku's `Video` reference documents those fields as
  `READ_WRITE` with no condition, and says nothing about a window being fixed once `content` is set -
  which is the gap, not a promise.
- **A held OK.** That holding OK on a guide row fills the screen and releasing it returns the picture to
  the window without a drop.
- **The fallback.** That a box which will not resize a playing node is noticed - no frame through the
  window for eight ticks - and the picture comes back full screen with the preview off for that session.
- **The seven surfaces this build adds.** The suite proves the button, the label, the route and the
  setting key exist and are wired; it cannot prove what a press does on the screen. The watchlist rail
  behind a page just saved, the search keyboard's own layout, a held OK cutting the track, the band's
  boxes standing against the guide's rows, a track change restarting the film at the place it stopped,
  the next-episode card, and both assignment switches changing what the guide puts on air wait on the
  owner's next side-load.
- **Nothing was installed from this package.** Build 29 has not been uploaded to a Roku, so the build the
  television holds is still 28.

## What to watch on the dev console

- `[videodyne] preview on <x>,<y> <w>x<h>` - the window the picture was given. A guide over a channel that
  should show the picture and prints no such line put the preview nowhere.
- `[videodyne] preview off: <reason>` - the fallback or the setting turned it off. The reason is the part to
  read: `no frame` is the box refusing to paint there, and anything else is the setting.
- `[videodyne] live <n> ...` - one line per second while a picture is open. A number that stops climbing is
  a render loop that stopped, which the remote cannot tell you by itself.

## Turning the preview off

Settings, `Guide preview`, toggled from the remote. The row lives in the device's own registry, so it
survives a restart and is not the server's setting; the server has no switch for it.

## Going back

Keep this zip until the next build is proven. The installer declines a lower `build_version`, so going back
to the build the television holds now is not a side-load of an older zip: it needs a package with a number
above the one installed, which means a new build of the older tree rather than a reinstall of the old file.
