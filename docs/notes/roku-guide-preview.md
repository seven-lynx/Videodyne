# The guide preview on the Roku

What Roku's own reference says about moving and sizing a `Video` node that is already playing, the
design that follows from it, and the behavior the Android TV app already sets - written before the
code, for segment 135.

## Source

Roku's `Video` node reference, <https://developer.roku.com/dev/docs/video>, lists `width` and `height`
as playback fields with `READ_WRITE` access and no condition on when they may be set:

> width - "Sets the width of the video play window in pixels. If set to 0.0 (the default), the video
> play window is set to the width of the entire display screen."

> height - "Sets the height of the video play window in pixels. If set to 0.0 (the default), the video
> play window is set to the height of the entire display screen."

`translation` is the `Group` field every renderable node carries, <https://developer.roku.com/dev/docs/group>:

> translation - "Defines the origin of the node local coordinate system relative to its parent node."

The same reference describes the picture as a window whose bounds the rest of the system already
reads. Its caption render area has an `auto` mode,
<https://developer.roku.com/dev/docs/video>:

> auto: "Roku OS uses current video boundaries to render captions. X, Y, Width, Height attributes will
> be ignored in this mode."

So "current video boundaries" is a runtime quantity: the platform expects a `Video` node to occupy a
rectangle that can differ from the display, and captions placed next to it follow that rectangle.

Two limits of the documentation, stated plainly because the design leans on them:

- Neither page says that a playing node may not be moved or resized, or that its window is fixed once
  `content` is set. Nothing documents a need to re-assign `content` to apply a new window; the
  reference treats `width` and `height` as ordinary fields. That is the gap this segment tests on the
  device, not a thing the docs promise.
- The `Video` page does not state where the picture sits relative to the graphics plane. What this
  tree knows is from its own builds: 17 painted opaque rectangles over the picture, 19 and 20 added a
  second `Video` node and froze, 21 to 24 went back to one full-screen node. The picture is therefore
  treated as a plane behind every graphics node that is proven on the device
  (`test/roku-client.test.js`, "the picture is drawn on a plane behind every screen"), and the guide
  keeps its cut-out: `mkRectAround` (`roku/source/draw.brs`) paints the background and the header
  panel around the hole rather than over it, and nothing covers the hole.

Read against the step's stop condition: the docs do not say a playing node cannot be resized, nor
that its size is ignored once content is set, so the design below stands and the work continues. The
one thing documentation cannot settle - whether a real box draws a resized, already-playing node -
is what the owner's test build answers, and the fallback exists for a box that answers badly.

## Design

One `Video` node, the `id="video"` child that `components/MainScene.xml` already declares at full
screen, first in the children list and always visible. No second node, ever: builds 19 and 20 proved
a scene will not keep two.

One function writes its geometry. `playerPlace(rect)` in `roku/source/player.brs` takes a rectangle
`[x, y, w, h]` and sets `translation`, `width` and `height`, and it is the only place in the channel
that assigns any of the three. `playerOpen()` calls it after handing the node its content; a move or
a resize calls it alone.

A resize never touches `content`. `playerOpen()` returns early when the url it is given is already
open, and places the node instead of re-opening it, so a guide that comes up over a playing channel
moves the picture without a stop, a re-open, or a lost frame.

`playerRect()` decides where the picture belongs, and it is still the one function that answers that
question: `guidePreviewRect(m.theme)` while a channel plays under the guide, `[0, 0, 1920, 1080]`
otherwise. `guidePreviewRect` is the guide's own hole (`roku/source/view_guide.brs`), 313x176 at the
top of the header, left for most looks and right for the two Satellite ones, so the hole and the
picture cannot drift apart.

The guide cuts its hole only while the picture is in it: `renderGuide()` reads `m.inHole`, which
`playerPlace()` sets from the rectangle it was given - true for the hole, false for the full screen.
A hole with nothing behind it is a black rectangle where the header's text belongs, which is exactly
what the guide's background and header panel must not draw.

`## Behavior` in the next section fixes when OK takes the picture full screen and when the guide
keeps it.

## Behavior

The Android TV app is the rule (`android/app/src/tv`, `android/app/src/main`):

- The guide is drawn over a playing picture, and the picture is the header window: `Screens.kt:118-121`
  aligns `PlayerSurface` top-start with `pvW x pvH` (16:9, the header less its 24dp) while
  `guideVisible` is true, and fills the screen otherwise; the theme's `previewRight` puts it on the
  right for the two Satellite looks.
- OK on a row tunes, and whether the guide steps out of the way is the viewer's setting: `AppVm.kt:1207`
  passes `fullscreen = autoFullscreen`, which defaults to true (`Prefs.kt:30-32`) and is the settings row
  that switches fullscreen-on-select (`Screens.kt:501`). With it on, a chosen program is full
  screen and the guide is gone. With it off, the guide stays up and the program plays in the window.
- Back from the guide's chips with a channel playing returns to the picture (`TvNav.guideBack`), which
  is how a viewer gets from the window to the whole screen without tuning again.

The Roku follows that with the setting left out, because its OK is already the Android default: OK on
a row tunes full screen and the guide steps away (`handleOk()` calls `playerTune(ch.id, true)`), and
the window is what the viewer sees when they come back to the guide over a channel that is still
playing - **Back from the picture**, or OK on the picture. Neither is a stop: the picture is the same
node moved into the hole, and no request goes to the server on the way. Tuning again from the guide
always fills the screen. Nothing on the Roku turns the preview into a second fullscreen mode; it is
the guide's own picture.

The one place the Roku parts from the Android app is which Back ends the channel. `TvNav.guideBack`
returns to the picture, so on the television app the pair of Backs reads as a toggle. Here the
picture's Back opens the guide over the channel (`playerBackToGuide()`) and **the guide's Back ends the
channel** (`guideKey()` calls `playerStop()`), leaving the viewer on the plain guide. Two Backs then do
two different things, and the channel has one key that stops it wherever the viewer is; mirroring the
Android app instead would have left the guide with no key that stops a channel at all.

A press that arrives before the first frame is still a press. The guide opens at once, and the hole's
fallback clock only runs once the node is playing, so a channel that takes ten seconds to start cannot
spend those eight ticks before its first frame and turn the preview off for the session
(`playerWatchHole()`). A held OK over a picture with nothing to skip is a tap, not a hold, for the same
reason: a busy box reports a slow press as a held one.

The line `[videodyne] back: guide over channel <id>` marks this path in a device log, so a guide that
shows no window can be told from a Back that never went through it.
