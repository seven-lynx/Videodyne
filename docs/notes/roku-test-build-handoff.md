# Side-load build 30 to a Roku

The package segment 136 builds for the owner's Roku, what the suite and the package check prove about it,
and the behavior only the television can answer. Read this before side-loading; nothing here is uploaded
to a Roku and nothing here is published.

## Package

`C:\Users\Seito\Github\Videodyne\roku\roku.zip`

sha256 `3EF81ADD0AAEC420918F45E330805847AB64D0179718543A0E3B9E60E3C6FE5B`

The check reads the version out of the `manifest` inside the zip, which is the copy the installer compares:

```
roku 0.2 build 30
```

Build 30 is one above build 29, the number on `origin/main`. The installer declines a package that is not
above the build already installed, so 30 would have been ignored with nothing on screen. The zip holds 38
entries, every path written with `/` and the package not inside itself, which is the form the installer
reads.

## The crash build 29 had

Build 29 did not start: the Roku held the startup splash on every launch, and the debug console said

```
*** ERROR compiling pkg:/source/view_guide.brs: Syntax Error (compile error &h02)
```

`to` is a BrightScript keyword (`for i = 0 to n`), and the music band's `drawBandCells()` and
`drawBandBox()` used it as a variable at `view_guide.brs:391`, `:394`, `:415` and `:420`. A compile error
stops the whole channel before `Main` runs, so no screen can explain it. Build 30 renames the variable
`bandTo`; that is its first change, and the rest of the tree is build 29's.

BrighterScript 0.73.8 parses the channel on this machine and reported exactly those lines on build 29's
source (`view_guide.brs:391:5`, `:394:12`, `:394:20`, `:394:38`, `:415:5`, `:420:15`), and reports nothing
after the rename. That is why the suite now refuses the class: `test/roku-client.test.js` reads every
script with comments and string literals blanked and fails on a keyword used as an assignment target, a
`for` / `for each` / `catch` variable, a parameter, or a function name. An associative-array key is not a
variable, so `dim:`, `type:` and `stop:` stay.

## Changes

- **The compile error is fixed**, which is the whole reason for this build.
- **Three boot lines** join the startup trail: `[videodyne] boot: main`, `[videodyne] boot: scene` and
  `[videodyne] boot: first screen`. A splash that never leaves prints only the lines it reached.
- Everything build 29 added is still here: the watchlist, the library search, the next track, up next, the
  music band, a film's audio and subtitle tracks, and Setup's two Channel assignment rows.

## Proven

`npx --yes brighterscript` with a no-emit config over `roku/` parses and validates the channel and exits 0;
on build 29's `view_guide.brs` it exited 1 with the four `to` errors above.

`node --test test\roku-client.test.js` holds the shape of the channel, including the new keyword rule; the
case fails on build 29's `view_guide.brs` and passes after the rename.

`node scripts\roku-package-check.mjs` holds the package: `roku/roku.zip` exists, its `manifest` equals
`roku/manifest`, its `build_version` is above `origin/main`'s, and no file under `roku/manifest`,
`roku/source`, `roku/components` or `roku/images` is newer than the zip.

None of these proves a picture. BrightScript and SceneGraph are not run by any tool here; the compile above
is the one thing a tool can prove about the language.

## Not proven

- **That build 30 starts on the television.** A compile error is gone, and that is a proof about the source;
  nothing here has run the channel on the owner's box.
- **A picture in the guide's header window.** The preview from build 28 is unchanged in this build. Roku's
  `Video` reference documents `width`, `height` and `translation` as ordinary read-write fields with no
  condition on when they may be set, and says nothing about a window fixed once `content` is set - which is
  the gap, not a promise.
- **The fallback.** That a box which will not resize a playing node is noticed - no frame through the window
  for eight ticks - and the picture comes back full screen with the preview off for that session.
- **The seven surfaces build 29 added.** The suite proves the button, the label, the route and the setting key
  exist and are wired; it cannot prove what a press does on the screen.
- **Nothing was installed from this package.** The television holds build 29, which does not start.

## What to watch on the dev console

- `[videodyne] boot: main`, `boot: scene`, `boot: first screen` - how far the start got. A splash with only
  `main` is a scene that failed to compile or threw in `init()`; with `scene` and no `first screen`, the first
  `render()` threw before it painted.
- `[videodyne] preview on <x>,<y> <w>x<h>` - the window the picture was given. A guide over a channel that
  should show the picture and prints no such line put the preview nowhere.
- `[videodyne] preview off: <reason>` - the fallback or the setting turned it off. The reason is the part to
  read: a picture that never reached a frame in the window is the box refusing to paint there.
- `[videodyne] live <n> ...` - one line per second while a picture is open. A number that stops climbing is
  a render loop that stopped, which the remote cannot tell you by itself.

## Turning the preview off

Settings, `Guide preview`, toggled from the remote. The row lives in the device's own registry, so it
survives a restart and is not the server's setting; the server has no switch for it.

## Going back

Keep this zip until the next build is proven. The installer declines a lower `build_version`, so going back
to an older tree is not a side-load of an old zip: it needs a new build of that tree, with a number above the
one installed.
