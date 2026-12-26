# Side-load build 31 to a Roku

The package this branch builds for the owner's Roku, what the suite and the package check prove about it,
and the behavior only the television can answer. Read this before side-loading; nothing here is uploaded
to a Roku and nothing here is published.

## Package

`C:\Users\Seito\Github\vd-roku31\roku\roku.zip` - `roku\` in this branch's checkout, beside the source it
is made of.

sha256 `CD34F6AFD36CA21473AA5B4F1952A04F971FC940FC94CF6180F409D761DF986F`

The check reads the version out of the `manifest` inside the zip, which is the copy the installer compares:

```
roku 0.2 build 31
```

Build 31 is one above build 30, the number on `origin/main` and the build the television holds. The
installer declines a package that is not above the build already installed, so 31 is the number that makes
this one land. The zip holds 38 entries, every path written with `/` and the package not inside itself,
which is the form the installer reads.

## What changed

**Back from the picture opens the guide over the channel.** This is the fault of the three, and the reason
the other two were never seen on the screen. `playerKey()` sent Back to `playerStop()`, which calls
`apiStop`, clears `playingId` and leaves the guide with nothing playing - so the header window had nothing
to preview, and build 30's console has no `[videodyne] preview on` line at all, because that path was never
entered. Back now sets the guide's mode, keeps the channel, selects the row the viewer left, and prints
`[videodyne] back: guide over channel <id>`. In that guide, Back stops the channel and leaves the plain
guide: the two Backs then do two different things, and the channel still has a key that ends it. A press
that lands while the picture is still buffering opens the guide too, and the window's eight-second fallback
now waits out the buffer instead of spending its ticks before the first frame.

**The one-second tick no longer aborts.** `[videodyne] tick failed: Type Mismatch. Operator ">=" can't be
applied to "Invalid" and "Integer"` fired on every tick of a buffer, because `onTick` compared `m.baseline`,
which is invalid until the first playing frame. Everything after that line in the tick never ran: the
live-latency measure, the window's fallback, the skip hop and the banner. The node's numbers now read
through one guard, which answers `invalid` for a field the node has not filled in, and the picture line
formats them as `-`.

**The live line says what the box reports.** `stream=0x0` came from reading `width` and `height` off
`streamInfo`, a field that carries neither - Roku's key list for it is `isUnderrun`, `isResume`,
`measuredBItrate`, `streamBitrate` and `streamUrl`. Both console lines now print the stream's bitrate, the
segment's own type in words, and a size only for a video segment, because a muxed one has no picture of its
own.

## What the owner presses

1. OK on a guide row, and let the channel play full screen.
2. **Back.** The guide comes up with the channel still playing in the header window. The console says
   `[videodyne] back: guide over channel <id>`, then `[videodyne] preview on <x>,<y> <w>x<h>`, and six
   seconds later `[videodyne] picture hole state=playing ... rect=<the same window>`.
3. Arrows move the cursor through the guide; the window keeps the channel that was playing, whatever the
   cursor is on. OK on a row tunes that channel full screen.
4. **Back again** (once from a row to the filter chips, once from there) stops the channel and leaves the
   plain guide, with no window.

A guide opened with OK while the banner says `Starting...` is the same path: the window stays dark until
the first frame arrives, and the fallback does not run while the node is buffering.

## Proven

`node scripts\roku-package-check.mjs` prints `roku 0.2 build 31` and exits 0: the zip exists in `roku\`, the
`manifest` inside it equals `roku\manifest`, its `build_version` is above `origin/main`'s, and no file under
`roku\manifest`, `roku\source`, `roku\components` or `roku\images` is newer than the zip.

`node --test test\roku-client.test.js` passes 42 cases. The three changes are held as follows:

- the key handler's Back reaches the guide without `apiStop`, the guide's Back reaches `playerStop()`, the
  guide's row keys never tune, and the note in `docs\notes\roku-guide-preview.md` says so;
- `test\roku-brs.mjs` runs the BrightScript of the three guard functions themselves against an invalid
  `duration`, `position` and `baseline`, a zero window and a real one. With the edge guard removed the case
  fails with the device's own message: `Type Mismatch. Operator "<=" can't be applied to "Invalid" and
  "Integer"`. That is a behavior test of the guard and a source check of the tick that calls it;
- the picture line reads no size off `streamInfo`, prints the segment's type in words, and prints a size
  only for a video segment. That one is a source check: nothing here has a node to read.

## Not proven

- **That build 31 starts, or that the window shows.** Nothing here has run the channel on a television, and
  BrightScript and SceneGraph are not run by any tool in this repository. The guard's arithmetic is the one
  thing above that a tool executed.
- **That the box paints a resized, already-playing node.** Still the open question from build 28 and the
  reason the fallback exists: Roku's `Video` reference documents `width`, `height` and `translation` as
  ordinary read-write fields with no condition on when they may be set, and says nothing about a window
  fixed once `content` is set.
- **The fallback itself.** That a box which refuses the window is noticed - no frame through it for eight
  ticks while playing - and the picture comes back full screen with the preview off for the session.
- **Nothing was installed from this package.** The television holds build 30.

## What to watch on the dev console

- `[videodyne] back: guide over channel <id>` - the picture's Back took the new path. A guide with no
  window and no such line is a Back that never reached it.
- `[videodyne] preview on <x>,<y> <w>x<h>` - the window the picture was given.
- `[videodyne] preview off: <reason>` - the fallback or the Settings row turned it off. The reason is the
  part to read: a picture that never reached a frame in the window is the box refusing to paint there.
- `[videodyne] picture hole state=playing at=<n> of=<n> rect=... stream=<bitrate> seg=<type> [<w>x<h>]` - six
  seconds in, what the node opened. `at=-` or `stream=-` is a field the node has not reported; `seg=mux`
  with no size is a muxed live segment, which has none.
- `[videodyne] live <n> state=<state> stream=<bitrate> seg=<type> t=<n>` - one line per second while a
  picture is open. A number that stops climbing is a render loop that stopped.
- `[videodyne] tick failed: ...` - the tick threw. Build 31 is meant to have none of these while a channel
  buffers; one that still appears names the operator and the two sides.

## Turning the preview off

Settings, `Guide preview`, toggled from the remote. The row lives in the device's own registry, so it
survives a restart and is not the server's setting; the server has no switch for it.

## Going back

Keep this zip until the next build is proven. The installer declines a lower `build_version`, so going back
to an older tree is not a side-load of an old zip: it needs a new build of that tree, with a number above
the one installed.
