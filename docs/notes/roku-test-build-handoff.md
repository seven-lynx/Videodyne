# Side-load this to test the guide preview

The package segment 136 builds for the owner's Roku, what the suite and the package check prove about it,
and the behavior only the television can answer. Read this before side-loading; nothing here is uploaded
to a Roku and nothing here is published.

## Package

`C:\Users\Seito\Github\Videodyne\roku.zip`

sha256 `2AF397A01403A3D771567D13BA20E39F41A4C9EB9242AC4B1D481E4BAE25FDEB`

The check reads the version out of the `manifest` inside the zip, which is the copy the installer compares:

```
roku 0.2 build 28
```

Build 28 is one above build 27, the number on `origin/main` and the number the television holds. The
installer declines a package that is not above the build already installed, so 27 would have been
ignored with nothing on screen.

## Changes

- **The guide preview.** A guide that comes up over a live channel shows the picture in its header window,
  right for the two Satellite looks and left for the rest, by moving and resizing the one `Video` node the
  channel plays on; OK on a row still fills the screen and Back from the chips returns to the whole
  picture. This is the work of segment 135, merged as `5737f4a`.
- **Nothing from `137-client-parity-fixes`.** That segment is open at 0 of 24 steps, so the Roku watchlist,
  library search, tracks menu, up next, next song, speed keys and assignment switches are not in this
  build. The package is the tree at `5737f4a` plus the `build_version` bump; `git log --oneline 5737f4a --
  roku` lists every Roku commit it holds.

## Proven

`node --test test\roku-client.test.js` holds the shape of the channel: that `roku/` is a channel Roku would
load, that every helper a component calls is a script it includes, that every server path it asks for is a
route the server registers, that the access key stays in one place, that the launcher art is the size Roku
asks for, and that the key map in `roku/README.md` is the map the code implements.

`node scripts\roku-package-check.mjs` holds the package: it exists, its `manifest` equals `roku/manifest`,
its `build_version` is above `origin/main`'s, and no file under `roku/manifest`, `roku/source`,
`roku/components` or `roku/images` is newer than the zip.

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
