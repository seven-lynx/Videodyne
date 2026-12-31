# Videodyne for Roku

A channel that draws the same guide, plays the same channels and holds the same library as the Android
TV app, side-loaded onto a Roku in developer mode. No build step: `manifest`, `source/` (BrightScript) and
`components/` (SceneGraph) are what Roku runs.

## Install it

1. On the Roku: **Settings ▸ System ▸ Advanced system settings ▸ Developer mode**, enable it, accept the
   agreement, set a password, and write down the IP address it shows.
2. On this machine, build the package, and read the version back out of it:

   ```powershell
   node scripts\roku-pack.mjs
   ```

   The packer prints the version it packed - `roku 0.2 build 47` - read back out of the package it just
   wrote, so the number you see is the one in the `manifest` **inside** the zip, which is the copy the
   installer compares and the file beside it on disk is not. The package's `build_version` has to be above
   the channel on the television, or the upload is declined in one line and the screen keeps the build that
   was already there (`When an install does not take`, below) - so a package built before a bump reads like
   a fix that did nothing.

   `--build 53` and `--bs-const perf=true` write those two lines into a staged copy of the manifest, which
   is how a tester build carries a number and a compile flag without `roku/manifest` in the repository
   moving. `--out X.zip` writes somewhere else.

   Every entry in the package uses `/`, which is the form the installer reads: `Compress-Archive` writes
   `source\api.brs` on PowerShell 5.1, and a package built that way uploads and then cannot find its own
   scripts - the box says `Install Failure: Script directory "/source" does not exist in plugin.` (build
   52, 2026-12-30). The packer refuses a package it cannot vouch for rather than writing one: a manifest
   that is not first, any backslash, no `source/*.brs`, no `components/`, or a `source/preset.brs` that
   answers a server and a key.

   `.gitattributes` pins every text file under this folder to LF, so the tree the packer reads is the tree
   the tests read whatever the clone's `core.autocrlf` says. A package already built can be read back with
   `node scripts\roku-package-check.mjs`, entry by entry.

3. Open `http://<roku-ip>` in a browser, sign in as `rokudev` with that password, choose
   **Upload**, and pick `roku.zip` from this `roku` folder.
4. The channel appears on the Roku's home screen as **Videodyne**. Open it, type the server's address -
   `192.168.1.110` is enough, it takes the published `8420`; a typed `https://` with no port takes the TLS
   door `8443` instead, `:port` is only for a server that answers on another one, and `http://` or
   `https://` in front is fine in any letter case - and either the access key from
   **Setup ▸ Access** or the eight characters the server shows in **Setup ▸ Access ▸ Pair a
   device** (the settings screen has a row for each). A channel with no address opens on that screen, with
   the cursor on **Server address**, and says it is a first run. The address is asked for before it is kept: an address
   that does not answer says so on the screen, and nothing is stored.

The address and the key are kept in the channel's own registry. **Forget this server and its key** in
Settings clears them, which is the way out of an address that does not work - deleting and reinstalling the
channel does not clear them, because the registry outlives the package. The guide's strip ends in **On
demand** and **Settings**: Fast-forward past the last chip lands the cursor on them, OK opens the screen,
and any arrow brings the cursor back to the filter so OK still tunes. **Back** in the guide puts the cursor
in the strip from any row - the way the TV app reaches its chips - and one more Back leaves the guide. On a
channel with no server yet the guide says so, and OK opens Settings from that sentence.

## Handing a tester a build

A channel handed to a tester arrives already knowing the server. The `source/preset.brs` in this tree answers
empty on purpose - an address and a key belong to whoever runs the server, not to a repository - so the
package that holds them is built from a **staging copy** of `roku/`, outside the tree:

```powershell
$stage = Join-Path $env:TEMP 'videodyne-roku-beta'
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
Copy-Item -Recurse roku $stage
```

Then three edits in the copy, and one `tar`:

1. `source/preset.brs`: put the address between the quotes of `presetServer()` and the access key between
   the quotes of `presetKey()`, keeping the quotes - `return "https://<your-name>:8443"` is the encrypted
   door of the Android guide, and the key is the one **Setup ▸ Access** shows.
2. `manifest`: raise `build_version` above the build the television already holds. An install of the same
   number is declined in one line, so the number in this tree is a floor rather than a promise.
3. Build the zip from the copy, with the same packer as step 2 of *Install it*: `node scripts\roku-pack.mjs
   --roku $stage --out ..\roku-beta.zip --build <n>`. It refuses a copy whose `source/preset.brs` still
   answers empty, so a tester build that opens on Settings instead of the guide is caught here rather than
   by the tester, and it refuses one whose preset holds nothing but a key or nothing but an address.

4. Upload it the way step 3 of *Install it* does: `http://<roku-ip>`, `rokudev`, then **Upload**.

Before you hand it over, read the package back: `node scripts\roku-pack.mjs --check ..\roku-beta.zip`
answers `roku 0.2 build <n>, and the package is the tree` when every entry is the copy's bytes, and
exits 1 on the first entry that disagrees - a copy edited after the pack, a file the package left out, a
manifest below the tree, or a preset that answers a server.

The channel opens on the guide with nothing typed. What the tester types still wins, including nothing at
all: **Settings ▸ Forget this server and its key** stores an empty value rather than deleting the name, so
the copy's address does not come back on the next launch.

**The package is not a secret, and it is not public.** The address is text inside the zip, and the key
travels as `?key=` on every URL the channel asks for, so hand it to testers you can name rather than linking
it anywhere, and make a new access key on the server once the builds are back.

**The beta channel** is the other route: a private channel in Roku's developer dashboard takes the same
`manifest`, `source/`, `components/` and `images/` and installs from the store once it is published. Two
things there are not this tree's - the `id` in a submitted `manifest` has to be the id that channel is
registered under, where this tree ships the developer-mode `dev_videodyne`, and the submission itself is
made in the dashboard.

## When an install does not take

Seven things cost a build, or an hour, if you meet them first at the television:

- **A BrightScript keyword used as a variable is a compile error, and a compile error is the splash screen for
  good.** The scene never runs, so nothing on the channel can say why; the Roku debug console is the only place
  with the answer, `ERROR compiling pkg:/source/<file>.brs: Syntax Error` and the line. `to`, `step`, `then`,
  `each`, `end`, `next`, `type`, `dim` and the rest belong to the language, not to this channel - `to` in the
  music band's two drawing functions is what held build 29 up, and `test/roku-client.test.js` now refuses that
  class before a package is built. An associative-array key is not a variable, so `dim:`, `type:` and `stop:`
  stay. The three `[videodyne] boot:` lines say how far a start got: `main`, `scene`, `first screen`.

- **The installer declines a package whose version has not changed**, in one line: `Identical to previous
  version -- not replacing.` Bump `build_version` in `roku/manifest` before every reinstall, or the upload
  appears to work and the channel on the screen is the one you already had.
- **Deleting the channel does not clear it.** The address, the key and the last channel live in the
  channel's own registry, which outlives the package: a reinstall comes back holding the address that did
  not work, and looks identical to a reinstall that failed. Clear it with **Settings ▸ Forget this server
  and its key**, which needs the channel to start - and a channel that cannot start still opens Settings on
  OK.
- **ECP is limited by default.** **Settings ▸ System ▸ Advanced system settings ▸ Control by mobile apps**
  is set to **Limited**, and that answers `403` to `/query/apps` and `/keypress/*`: a script can install and
  launch the channel but cannot press a key on it. `/launch/dev` and `/query/active-app` still work, which is
  enough to install it, start it, and read the version it reports.
- **The dev console replays the last session's log when it connects**, so an error from a build you have
  already replaced arrives looking live. Connect while no channel is launching and the console prints its
  beacon line alone: that is the clean read.
- **A preview that falls back is the build giving up on that box, not an install that failed.** The picture
  returns to the full screen after eight seconds without a frame in the guide's window, the preview stays off
  until the channel is started again, and the dev console prints `[videodyne] preview off: ...`. The guide, the
  picture and the remote are all still there; **Settings ▸ Guide preview** is the row that keeps it off.
- **A channel that stays on the splash image is saying nothing on purpose.** Roku holds the splash up until
  the scene paints, so a build that never paints has thrown on the way up; from 0.2.6 it also writes the
  reason on screen as `Videodyne could not start: …`. A sentence there means the fault is in the channel's
  start and not in the install. From 0.2.7 that sentence names the step it stopped in and the `file(line)` of
  the first frame its backtrace gives, the whole catch is printed on the dev console, and a guide that throws
  while it loads or tunes leaves a painted guide with the reason on it instead of a failure screen. From
  0.2.8 the address on the settings screen is asked for before it is stored, so a start is never failing on
  an address the screen accepted and nothing answered. From 0.2.11 the published `8420` is filled in on any
  address that omits a port, a typed `http://` (or `HTTP://`) included, so a full URL and a bare IP reach the
  guide alike, the keyboard that sets it closes on Save or Cancel, and the save can no longer be aborted by a
  transfer call the firmware lacks. A refused PIN now says whether no pairing is open, the PIN is wrong, or a
  character is not in its alphabet. From 0.2.12 every request runs on a Task thread, because Roku forbids
  `roUrlTransfer` on the render thread where a component's own scripts run - the reason nothing could reach
  the server before. From 0.2.12 build 13 a request reads its answer off the transfer's own event, because
  the component has no status code and no PUT to read: the address probe made its request, then asked for a
  code the transfer does not have, so a server that had answered still read as unanswered. From 0.2.12 build 14
  the reason the guide is empty is drawn once, and it is the reason the server gave: no channels on it, a
  refusal, or an address that is not set. A guide that has just been connected no longer says the address is
  missing, a request that fails prints its surface, code and reason on the dev console, and a request that
  never comes back says so instead of leaving the last frame up. From 0.2.12 build 17 the guide fills the
  screen instead of sitting 96 px in from each edge, a channel tunes during an advert break instead of saying
  its program has not started, a film is played from `/vod/:id/file` with the verdict's container as its
  `streamFormat` instead of the pipe whose response the player cannot open, a start that never reaches a
  frame gives the remote back after 25 seconds with the guide behind it, and a resume begins where it says it
  does. From 0.2.12 build 18 the picture is on the screen: Roku composites a `Video` node's picture on a plane
  behind every node of the scene, so the channel no longer paints a full-screen backdrop over it, the guide's
  background and its header are drawn around the hole its preview goes in rather than over it, a film plays on
  its own screen with the library it came from behind it, and the first start after a channel has been watched
  no longer stops on `The guide answer could not be shown: Type Mismatch` - the registry holds text, so the
  saved channel is read with `Val()`. From 0.2.12 build 19 the channel opens on the guide with nothing
  playing, and the picture is drawn on one of two `Video` nodes - the whole screen, or the guide's header
  hole - instead of on one node resized between the two, which is what kept a channel's audio playing under
  a view that never opened. The dev console prints one `[videodyne] picture ...` line per tune: the node
  holding it, its rectangle, and what the stream turned out to hold. From 0.2.12 build 20 the channel has
  one `Video` node again - a scene will not keep two, and a second stream fails to get a media player, which
  is what froze the screen and the remote while the audio played on - and its state is read from the
  one-second tick rather than watched, so nothing of the channel runs inside a video state callback. The
  picture is configured while the node holds nothing and given its source afterwards; `open` and `opened`
  on the dev console, then ten tick lines, say where a picture that never arrives stopped. From 0.2.12 build
  21 the guide's chips are reachable with the remote - Up from the first channel puts the cursor in the strip,
  Left and Right walk it, Down comes back to the grid - so On demand and Settings can be opened without
  holding OK over a row. The picture node's visibility comes from `MainScene.xml` and the channel never
  writes it; its rectangle is placed by `playerPlace()` alone, full screen or the guide's header hole. A
  chosen program always fills the screen, and the dev console
  carries the node's state, the segment type and the stream's own size once a second and on every remote
  press, which is what tells a live channel that never paints from a box that is still starting. From 0.2.12 build
  23 the picture node is the scene's first child and always visible: its empty black sits under the guide,
  the library and the settings rows, so no screen is hidden to keep it off them, and it is never toggled -
  which is what keeps a `Video` node from being shown only after it is handed content, the way build 22
  played a channel's audio over a black screen. The channel writes it `content` and `control` and, since
  0.2.12 build 28, its rectangle through `playerPlace()`. The one-second tick, the airing and retry timers and the
  network observer are wrapped like the key handler already was, so a throw there prints
  `[videodyne] <name> failed: ...` and the remote keeps answering instead of the channel freezing with its
  audio still playing. A paint that throws still prints its message and its line and picks up the scene's
  own label, so a screen with nothing on it always has a sentence on it. The console also marks the way up:
  `[videodyne] boot start`, then `[videodyne] first frame`. From 0.2.12 build 24 the info banner says a
  plain "Starting..." rather than the node's own state and hides again a few seconds after the picture
  starts (the one-second tick draws it away), and On demand shows "Loading the library..." and retries a
  slow first answer twice before it calls the library empty. From 0.2.12 build 25 the channel can be handed
  to a tester already holding the address and the key: `source/preset.brs` answers them when the registry
  has never held the name, so the guide opens with nothing typed, a value the viewer typed still wins, and
  **Forget this server and its key** stores an empty value rather than deleting the name - a forgotten
  server does not come back on the next launch and read as a server that was never forgotten. From 0.2.12
  build 27 the filters are reachable the way the TV app reaches them: Back in the guide puts the cursor in
  the strip from any row, and one more Back leaves it for the picture, the hint under the grid names it, and
  the chips take the width that is left of On demand and Settings - they drew under the two before, and a
  cursor past the last drawn chip had no highlight anywhere - with the bar scrolling to the chip under the
  cursor. Back on a guide with no server yet still leaves the channel. From 0.2.13 build 33 a channel with
  no address opens Settings on **Server address** instead of on **Theme**, the connection rows lead the
  list rather than sitting eighteen rows below the eleven the screen draws, and the screen says in words
  that it is a first run - type the address, then pair this device with the PIN from **Setup > Access >
  Pair a device**, or type the access key. Build 31 opened on Theme: its first OK changed the theme, and
  the address and the PIN were both off the screen, so a fresh install looked like one with nothing to set.
  From build 34 that screen belongs to the install's first start alone: the boot keeps `firstRunSeen` in the
  registry before it opens, so a viewer who backs out without an address lands on the guide next time - with
  the no-server sentence on it, OK opening Settings - and is never asked again. A saved address still opens
  the guide, and a build with a baked server asks nothing.

## Guide preview

The guide shows the channel that is playing in its header, the way the web UI and both Android apps do, and
it is the same `Video` node the channel plays on: there is one, it is never hidden, and it is moved and
resized rather than replaced. The window sits at the top of the header - on the right for the two Satellite
looks, on the left for the other seven, because those two put their title bar above it - and the guide's
background and header panel are painted around it, so nothing covers the picture.

What a viewer sees:

- the picture stays in the window while the guide is up over the channel, and comes back to it when the
guide closes;
- OK on a row watches a program full screen and the guide steps out of the way, as the Android TV app's
fullscreen-on-select does by default;
- Back on the guide with a channel playing returns to the whole picture.

**Settings ▸ Guide preview: ON / OFF** turns it off, and that row is on the device's own registry, not the
server's settings - one Roku's box is not another's. It is ON until it is turned off, and it works with no
channel playing.

The dev console says which way it went:

- `[videodyne] preview on <x>,<y> <w>x<h>` each time the picture is moved into the window, so a test session
  can be read back;
- `[videodyne] preview off: <reason>` when the window never showed a frame and the picture was put back on
  the whole screen.

Neither line carries a url or a key.

## The remote

| Where | Key | Does |
|---|---|---|
| Guide | up / down | previous / next channel; **up from the first one** puts the cursor in the strip |
| Guide | left / right | previous / next program in the row |
| Strip | left / right, rewind / fast-forward | the filters, then On demand and Settings |
| Strip | OK | open On demand or Settings on the last two stops |
| Strip | down | back to the channels |
| Guide | OK | watch; on the strip's last two stops, open On demand or Settings; **held** OK opens the program sheet |
| Guide | options (✱) | the program sheet |
| Guide | play | asks for a channel number |
| Guide | rewind / fast-forward | steps the strip: the filters, then On demand and Settings |
| Guide | replay | back to All channels |
| Guide | back | up to the filters from any row; from the filters, the picture when a channel is playing, or out of the channel |
| Watching | up / down | channel up / down |
| Watching | left / right, rewind / fast-forward | 30 seconds back or forward; past the live edge returns to live |
| Watching | play | pause and resume |
| Watching | pause / playonly | the two keys a pause-aware channel gets instead of one toggle |
| Watching | replay | previous channel |
| Watching | OK | the **Skip ads** pill while a break airs, otherwise the guide; **held** OK cuts the ad break, then the track on a music or radio rotation |
| Watching | options (✱) | the picture's tracks: Off, then each subtitle and audio track, the one in force marked; up / down move, OK takes, Back closes |
| Watching | back | leaves the channel for this viewer alone |
| Library | left / right, up / down | tiles and shelves; **up from the first shelf** puts the cursor in the strip |
| Library | strip: left / right, OK | Home / Movies / TV Shows / **Search**, and a keyboard over the catalog |
| Library | OK | open; on a film's page it runs the chosen action |
| Library | options (✱) | See all, and the grid's chips |
| Library | rewind / fast-forward | Home / Movies / TV Shows |
| Library | back | the guide |
| Film | left / right | 30 seconds back or forward |
| Film | OK | pause and resume |
| Film | back | leaves the film and keeps its place |
| Settings | up / down | a row |
| Settings | OK | change the row |
| Settings | back | the guide |

A Roku remote has no digit keys, so a channel number is asked for in a dialog rather than typed: that is
the one place this remote differs from a Fire TV one, and the guide page says so.

## The art

`images/` holds the two launcher posters and the two splash screens Roku asks for, padded from the brand
masters with the chrome ground (`#0A1030`):

```powershell
$icon='..\Images\Assets\2.png'; $splash='..\Images\Assets\5.png'; $o='images'
ffmpeg -v error -y -i $icon -vf "scale=540:405:force_original_aspect_ratio=decrease,pad=540:405:(ow-iw)/2:(oh-ih)/2:color=0x0A1030" "$o\icon_fhd.png"
ffmpeg -v error -y -i $icon -vf "scale=290:218:force_original_aspect_ratio=decrease,pad=290:218:(ow-iw)/2:(oh-ih)/2:color=0x0A1030" "$o\icon_hd.png"
ffmpeg -v error -y -i $splash -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0A1030" "$o\splash_fhd.png"
ffmpeg -v error -y -i $splash -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x0A1030" "$o\splash_hd.png"
```

## Checking it without a Roku

Roku has no compiler on a workstation, so the channel is checked two ways: the suite holds its shape
(`test/roku-client.test.js` - the manifest keys, every component and its includes, every server path as a
route the server registers, one `?key=`, the art's pixel sizes, and this file's key map against the keys
the code handles), and an optional global BrighterScript check parses and type-checks every `.brs` and
component:

```powershell
npm i -g brighterscript
cd roku; bsc --create-package false --copy-to-staging false
```

`bsconfig.json` is that check's config and never ships inside the zip.

## What the checks cannot prove

Neither check can prove a picture: the first HLS frame, a held OK on a real remote and a seek inside the
server's own buffer are the device's to answer. The device has answered them - the channel was side-loaded
as build 24 and run with the remote in hand, and the guide, a channel's picture, the library and Skip Ads
all drew - so what is left here is what these two checks catch before an upload, not whether the channel
works.
