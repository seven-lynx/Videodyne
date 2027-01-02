# Changelog

Every notable change to this fork, newest first. It describes what a change does for the person
running the server or using a client, not which file moved.

Versions follow the `desktop-v*` release line, the only tag family this fork publishes; the plain
`v` tags on the repository are upstream's and belong to the server image. The fork starts from
upstream `v0.9.3`. [docs/UPSTREAM.md](docs/UPSTREAM.md) records what changed against upstream and
what was offered back, and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) says when an entry is owed
here.

## [Unreleased]

- **Every encoder runs at above-normal priority, so a busy machine no longer starves a live channel.** A live
  encoder reads its source at real time, and a child that waits for a CPU core loses that time for good: the
  newest segment stands still, the player drains its buffer and jumps. Measured on a busy server, one gap was
  17.3 s against a 4 s segment. Each encoder child is now raised as soon as it starts, and so is the server, on
  Windows through the process priority and on Linux and macOS through the nice value. A machine that refuses
  the raise logs one line and keeps playing at the priority it inherited. `VIDEODYNE_ENCODER_PRIORITY=0` turns
  it off.

- **A channel whose encoder is falling behind says so, and replaces it.** ffmpeg knew all along: its progress line
  carries `speed=`, the rate it is producing media against the media's own clock, and a live channel that reads
  its source at real time needs 1.00x. That line was thrown away, so a starved encoder looked like a stream that
  had simply stopped moving - a 17 s standstill, seen as a skip. The server now keeps the line, reads the rate,
  and logs one sentence when the encoder has been under 0.95x for fifteen seconds. A run that stays under 0.8x
  for that long is replaced through the pre-roll the channel already has, so the next piece starts at the end of
  what actually aired. The rate and the channel's verdict are on Setup > Diagnostics.

- **The live window carries more buffer, so a standstill no longer reaches the player.** A player buffers
  against the live window, and a stalled encoder is survived by that buffer alone. The window advertised 24 s
  of media, which left a player about 14 s before its picture stopped on the standstill measured here - 17.3 s.
  It now advertises at least 28 s, so the same standstill leaves 14 s of buffer rather than draining it. The
  rewind setting still raises it further, and the pause buffer works exactly as before.

- **Setup > Diagnostics names a starved encoder.** The encoder speed row reads each channel's own rate, the
  worst it has hit since start and how long it has been behind, and marks the row when one is behind. It is the
  one fault the owner met that no screen showed before: the picture stopped and every log line said nothing.

- **The desktop app's icon has a transparent background.** The mark sat on an opaque navy square, so it read as
  a navy tile rather than the picture on a light taskbar or Start menu. The background is now transparent and
  the navy that is left is the screen inside the set; the `.ico` carries the sizes Windows asks for (16 to
  256), so the shell no longer downscales one large image.

- **YouTube videos play at up to 1080p instead of being capped at 720.** The request asked for a combined
  format capped at 720, and a combined and separate format are both capped there by yt-dlp, so a 1080p upload
  always came back at 720. The request now asks for the height in the new **YouTube height** setting (1080 by
  default, 480 to 2160), and for a video that is only served as separate tracks it takes the video and the
  audio as two inputs rather than refusing it, which is the shape a YouTube live source already uses.

- **Captions on a channel are drawn, and stay available for as long as the channel is on air.** Two things made
  a channel's subtitles useless. Each `.vtt` file was cut to its own segment with no `X-TIMESTAMP-MAP`, so no
  cue carried a place on the stream's clock and a player had nothing to synchronize it to: the captions were
  listed, the button did nothing, and nothing was drawn after the first few seconds. The file now opens with the
  pair that says where its zero sits, taken from the picture's own start. And the master kept the subtitle
  renditions only while the segment window happened to hold cue files, so the ident after a program - or any
  piece with no text of its own - took the group off the master while the player still held it; a channel that
  has offered a text track now offers it until it stops. The stamp itself is measured from the encoder: a run
  asked to start at 30 s starts its picture at 31.52 s, and a file stamped 30 put the words a second and a half
  ahead of the mouth that spoke them.

- **A channel no longer freezes for about nine seconds when an ad break ends or a title starts.** The next piece's
  encoder only started after the previous one had closed, and a new ffmpeg takes two seconds to start and five to
  write its first segment, so the newest segment stood still for nine against a four second target - the
  "buffering" and the jump. The next encoder now starts a measured pre-roll before the one on air runs out, so the
  playlist keeps advancing through the boundary; two encoders run for those few seconds and never more, the
  second one's segments are listed only after the first has ended, and stop, Skip ads and Next song end both.
  Measured with an encoder that starts as slowly as the server's: the longest wait between new segments across an
  ad-to-content and a title-to-title boundary goes from 9 s to 4 s.
- **A live picture that stalls is put back at the live edge instead of waiting where it stopped.** hls.js
  was only asked to recover from a fatal error, so an ordinary stall - a segment late, an encoder a segment
  behind real time - made no error and the player sat buffering until the media element filled, which on a
  channel whose playlist moves on ends somewhere the stream has passed. A `waiting` or `stalled` event now
  starts a clock, and a stall that outlasts six seconds is resynced once, never over a picture the viewer
  paused and never twice for the same stall.
- **The Setup dialog says, on screen, that a text field needs a keyboard.** The walk that lets a remote
  reach every Setup control already showed the sentence at a focused field; a case now holds the words
  and the painter that shows them together, so the one thing a sofa cannot do stays said out loud instead
  of becoming silence.

- **The Roku caption guard reads labels, not only lines.** A single-row `mkLabel` box now has to hold the
  font family it draws, the same rule `mkLine` already had, so the clipping shape reported against the
  library, settings and sheet screens fails a case instead of a screen. Every literal box in every view
  passes it: 102 boxes across 5 files, none shorter than its family.

- **A Roku says on its console whether the Skip ads pill was drawn.** The channel prints
  `[videodyne] skip true` when the server says a break on air may be cut and `false` when it ends or is
  cut, so a session log answers the one question a source read cannot. The verdict function is also run
  by the suite now rather than only matched, so a clock or a banner window added to it fails a case.

- **The status badges say what has actually shipped.** Roku and the Android phone read `beta` instead
  of `live`: both run, and both are sideload-only until a launch plan exists, so neither has a release
  of its own to be live from. `docs/RELEASE.md` now states what the word means, because the badge sits
  under "where it ships" and was reading as "the code exists".

- **The test suite no longer fills the checkout with temporary folders.** Every fixture tree now comes
  from one root outside the repository, private to the test process and removed when it exits, and a
  gate refuses the next `mkdtemp` under `os.tmpdir()`. A full run adds no entry under `.openclaw\tmp`
  where it used to add 150.

- **A refused push prints a row you can paste.** When the pre-push hook stops a commit with no row in
  `docs/commit-log.md`, the row it hands you now carries a claim the log accepts - the step that landed
  the commit, or `no plan: fix-found` when no step did - instead of `show: <?>`, which the log rejects.
  The line under it still says to run `rundown status` when a step fits better than the kind.

- **The product has a brief: who it is for, what it promises, and what it deliberately does not do.**
  `docs/PRODUCT.md` states the user, the problem, the non-goals with their reasons, the data and the
  interfaces a third party depends on, the risks with the cheapest test for each, what done means, and
  the verification row behind every promise. The appetite and any decision the owner has not made are
  marked as such rather than guessed.

- **The project has a code of conduct, and the page you report a bug from links it.** It says what
  is welcome here, what is not, how to report something that falls short - privately, if that is what
  it needs - and what happens next. `CONTRIBUTING.md` links it under *How we treat each other*.

- **The project now says, in one page, what it asks of you: nothing beyond the MIT license.** `TERMS.md`
  is a draft for review, written from what the code actually does - self-hosted, no account, no
  payment, no hosted service - with each clause that needs a decision marked **owner to confirm**
  rather than guessed. `docs/PRIVACY.md` and the README link it.

- **The launch plan is written down.** `docs/RELEASE.md` now says who a release is for, where it goes,
  what has to be true before the tag is cut, which assets ship with it, how it is judged afterwards, and
  how to step back per platform. The audience, the date and the measure are still yours to name and the
  page says so rather than guessing them.

- **The release page answers "where does this one come from" per platform, in one table.** Artifact,
  signing, store, install proof, update path, rollback and the copy's origin - one row for every
  platform this project builds, each cell naming the file or the command behind it. The page also states
  the position the project ships under: Android TV, Roku, Fire TV and Windows are sideload-only until a
  launch plan exists, and the launch plan is a form with its fields still to set rather than a promise.

- **The status table names every platform this project builds, and the Raspberry Pi reads what it is.**
  The entry behind the badges (`docs/platforms.json`) listed five platforms while the tree builds seven:
  the Android phone app ships beside the TV one and the Roku channel is a client of its own, so both now
  have a row. The Pi's row says **beta**, because the arm64 packages have been built but have not run on
  real Pi hardware yet - which is what the README has said all along and what a green badge contradicted.

- **The phone app's Skip ads button no longer fails silently, and no longer vanishes under the advert it
  belongs to.** It is drawn at 48 dp after the transport, so a transport panel never covers it: in
  portrait inside the picture pane's bottom-right corner, where the advert is and never over the guide
  below it, and in landscape full screen at the bottom-right of the safe area. A failed airing question - a timeout, a
  refused certificate, a 401 - keeps the last answer for one poll plus the request's own time and is
  logged, instead of reading as "no break" and taking the pill off; the TV reads the same rule. And
  because `canSkip` closes two seconds before a break ends while the viewer's picture is seconds behind
  it, the pill stays through that tail, dimmed and reading **Ad break ending**, with a press that says
  the break is already ending rather than a dead button.

- **The desktop app gains two window modes: always on top and minimal.** Always on top floats the window
  over other windows, off until it is turned on and remembered after that; it is a row in the right-click
  menu of the window's title bar (Windows), in the tray menu and in the menu bar, and a window told from
  elsewhere - Alt+Space, the taskbar's own menu - writes what it was told back to the profile. Minimal mode is the small
  window a desktop media player offers: the native frame stays, the guide and the app's own bars go, and
  the window is a locked 16:9 picture with the playback bar - it opens at 720x405, remembers a size the
  viewer drags it to, and restores the normal window's own size when it is left. Ctrl+Shift+M toggles
  minimal mode and Ctrl+Shift+T always on top; both sit in the right-click menu of the window's title bar
  and in the tray menu. `desktop/window-mode.js` holds the rules and `desktop/main.js` the window. The
  window-mode tests read the shell's placement, and the modes were proved once in a real window: the
  title bar raised a menu with both rows, the window floated after the toggle, minimal mode hid the guide
  and kept 16:9 at 720x405, and leaving it put 1100x700 back.

- **Skip Ads is on the page beside the transport, not only inside the player box.** The web UI - the page
  the desktop app wraps, the page a Raspberry Pi shows, and the page a phone loads - drew its Skip Ads
  button inside the 400 px player, and moved it out only in the player's own full screen. A phone whose
  browser refuses element fullscreen (an iOS home-screen web app does) therefore watched a break it could
  cut with the only control clipped to a small box at the top of a long guide. The button now also sits at
  the bottom right of the page, above the guide rows, for as long as the server says the break may be cut.

- **A forward skip on a live channel reaches the newest segment.** The player clamped a seek one second
  short of the end of what had been fetched, so a ten-second press from near the edge landed nine seconds
  of its ask and the edge itself could not be reached by pressing. The clamp is the seekable end.

- **A program change in the live playlist now says when it happened.** Every run of the encoder (an advert,
  the ident, the programme) starts the playlist's discontinuity; that segment also carries
  `#EXT-X-PROGRAM-DATE-TIME` with the wall clock it aired at, taken from the piece the loop started the run
  for. A player reading the playlist can tell a title start from an ordinary segment and knows the instant
  to start from, instead of deriving a position from the edge.

- **Skip Ads no longer leaves the picture in the break it cut.** The skip kills the encoder at the wall
  clock, and the run it killed had already written a few more seconds of adverts; those stayed in the live
  playlist, and a player's sync point sits three segments behind the edge, so the picture jumped back onto
  the spots the viewer had just skipped and then caught up forward. A killed run now keeps only the segments
  that had finished airing when the press landed, so the programme's discontinuity starts the window.

- **Android, Android TV and the desktop window: a server name typed without a port now connects.** The
  server holds its plain door on `8420` and its encrypted one on `8443`, and a name with no port typed
  carried `443` or `80` instead - doors nothing answers on - which read as "nothing is listening". A bare
  name is now tried at `8443` and then `8420`, and the address that answered is the one kept. A port you
  type is the only one tried.

- **Android TV, Fire TV and phone: six fixes to the guide, the player and the music page.** A launch opens
  the guide with the last channel's row under the cursor, and the guide keeps the chip the viewer chose when
  the list is rebuilt. The page keeps its top margin, so a set that overscans cannot cut the header. The
  phone transport waits for the picture before it fades. The Fire TV player seeks from the remote's arrows,
  30 seconds back and forward on a live channel. The music page's track boxes keep their time line inside the
  row.

- **A Roku paint line names the file and the line, not `[object Object]`.** The frame helper that reads
  the box's backtrace joined a bare `(` behind the file it had already read, so the location was lost
  before it reached the console. It is read once and checked, and the harness now answers the shapes the
  box sends - a device string is an `roString`, an associative array answers `DoesExist()`, and `for each`
  walks a list - so a case reads a frame the way the box builds one.

- **The Roku guide paints again.** Every paint from build 51 threw `Type Mismatch`, so the screen said
  `Videodyne could not draw a frame: Type Mismatch.` and no guide was drawn: the plate's pick sized the
  name column with `Len(widths)` on an array, and `Len` reads a string. Both counts are the array's
  `Count()` now (#562). The BrightScript harness throws the same Type Mismatch a television does when
  `Len()` is handed anything but a string, and one case runs the real pick over a list, so a line that
  compiles here and not on the box is red here first.

- **A Roku package cannot be built with one function defined twice.** Build 53 stopped at
  `SUB or FUNCTION defined twice. (compile error &had) in pkg:/source/util.brs(147) 'errorFrame'`:
  two overnight changes defined `errorFrame()` in files that compile into one scope, and nothing in the
  suite compiled BrightScript. The key handler's helper is `frameOfKey()` now, and a test fails on any
  two `function` or `sub` definitions of one name under `roku/source`, or in a component beside the
  scripts its `.xml` loads.

- **Every Roku paint failure reaches the console, not just the first one.** The line was printed inside
  `if msg <> m.paintFail then`, so a screen that threw twice said its reason once and then went quiet -
  which is what build 52's first run did with the one sentence `[videodyne] paint failed: Type
  Mismatch.` The print now sits in the catch's own body, so each throw is one line on the console, and
  the status label keeps the last one.

- **A Roku paint that throws names its file and line.** Build 52 said `[videodyne] paint failed: Type
  Mismatch.` once on its first run and named nothing else, because the catch was read as an associative
  array that carried `file` and a `backtrace` list: on the device a catch's backtrace is one string and
  its reason is an `roString`, so the frame was dropped every time. `errorFrame()` now reads the first
  `pkg:/source/x.brs(n)` out of that string and the console says
  `[videodyne] paint failed: Type Mismatch. at view_library.brs(212)` (#557).

- **The Roku package is built by the tree, and read back before it is handed over.** `node
  scripts\roku-pack.mjs` writes `roku/roku.zip` with a `/` on every entry and the manifest as its first
  entry, then reads the package it just wrote and refuses one an installer would turn down. The build
  handed over on 2026-12-30 could not be installed - the box answered `Install Failure: Script directory
  "/source" does not exist in plugin.`, because its packer wrote `source\keys.brs` and an installer reads
  that as one file name - and the package beside it looked exactly like the one before it. The packer
  refuses a `source/preset.brs` that answers a server and a key, so a build carrying its owner's address
  cannot be produced from this tree, and `--build`/`--bs-const` write a staged manifest so the number and
  the compile flag of a tester build never touch `roku/manifest`. `node scripts\roku-pack.mjs --check
  <zip>` reads a package that was built somewhere else against the tree beside it, entry by entry, and
  exits 1 on the first entry that disagrees: a package packed before the last edit, a source file it left
  out, a manifest behind the tree, or a preset that answers a server.
- **A branch whose one commit carries its own `docs/commit-log.md` row can now push.** The pre-push hook
  read every commit it was sending against the log *below* it, so a row naming the commit that carries it
  could never satisfy the hook: the row had to land in a second commit, and a squash merge then landed on
  the base with no row at all. The hook now reads the log at the tip's own tree, so the tip may carry the
  row for itself - matched on its subject, because a commit cannot predict the sha it is about to make -
  while every commit behind the tip still needs its row in the log below the push. The check also no longer
  trims the final newline off a blob (which had silently dropped the log's last row) and prints a
  seven-character key where it once printed forty.
- **The Setup dialog's D-pad walk no longer stops at the first checkbox on Playback, Ads, Access and
  Diagnostics.** The dialog treated any `INPUT` as a text field, so a focused checkbox, number, range or
  password field swallowed every arrow and Down never left row 2. What a focused control is now comes from
  `classifyControl` in `public/keymap.js`: a text field still keeps every key, a checkbox or radio owns no
  arrow so the ring walks past it, a number field and a range keep the arrows that change their value, and a
  select keeps Up/Down (they open and change it) while Left/Right and Escape walk out to the row. Escape still
  closes the dialog from anywhere. `test/keymap.test.js` walks each of those cases.
- **The Roku guide's name column caps at 320, and the plate follows it to 430.** Sizing the column from the
  65th percentile of the list's names left it at 344, because the cap sat at the 348 two lines hold, so the
  plate still read 454 on a real list. The cap is 320 now: on the owner's 2004-channel list the plate is
  430 (a four-digit number column, the 6 px gap, and the column), 830 names take a second line and 91 end
  in an ellipsis, and the program cells gain 76 px - 2.9 points of the screen. Radio is unchanged at 290, because
  its 65th percentile is 180 and no cap in this range binds. The plate's own cap is derived from the name
  column rather than carried as a second number, and nothing is walked on a press.
- **The Roku guide's channel plate is measured from the list it draws.** The plate was a fixed 480 px with a
  fixed 348 px width, sized for a four-digit number and a 30-character name on two lines, so most rows
  paid for room its name never used. It is now the widest number's column, a 6 px gap, and the 65th
  percentile of the list's name widths at 20 px, floored at 180, and the program cells and the ruler take
  back what the plate gives up. The longest name alone answered the cap, the same as the old fixed column,
  so it freed nothing. The walk runs where the filter's rows arrive, not on
  a press. A name still past the column takes the plate's second line.
- **The pre-push hook names the step a commit belongs to.** A commit with no row printed
  `` `show: <segment>/<step>` `` as its claim, and that placeholder is what a person pasted - so the log
  held a literal `<segment>/<step>` where a claim belongs (a refused tag push on 0.8.0 hit it). The row now
  carries the step whose `done` landed the commit; a commit no landed step names prints `show: <?>` and the
  command that finds the claim. `test/commit-log-hook.test.js` runs the hook against a fixture log and
  asserts both rows.
- **The Roku guide repaints only what a chip change can show.** Build 48 left 134-273 ms on a strip move
  and 39-132 ms of it in the paint, where the presses that kept the page cost 8 and 66 ms. The bar's
  section key read every chip's label *with its count*, so a chip change whose chips looked the same
  emptied and refilled every chip node; the key is the label the bar draws now, and the paint is handed
  the same first chip the key computed. In the row draw - the measured pass - every cell walked its title
  twice (once for its width, once for the split) and the cursor's plate walked every row's name a third
  time; a title is walked once, and the cursor reads the split its row already took.
  `test/roku-strip-paint.test.js` holds the key, the walks and the shared split.
- **A chip change on the Roku stops counting every channel.** Walking the guide's strip rebuilt the bar's
  chips on every chip change, and each rebuild asked every chip for its count - one walk of the whole
  channel list per chip, inside the key press. Build 46 measured 1298-1371 ms per strip move with
  43-119 ms of it in the paint, ~1.2 s of handler time for a bar that would draw the same chips it already
  held. The chips are built where the list arrives and on a reload; a press filters the list once and
  draws. `test/roku-strip-walk.test.js` holds the key path to no per-chip walk and
  `test/roku-guide-key-cost.test.js` holds `guideSetFilter()` to no rebuild.

## [0.8.0] - 2026-12-30

- **A document cannot cite a line without naming its module.** The anchor case read `file.js:N` only, so a
  bare `:606` behind a name was never opened - which is how `docs/BROADCAST.md` carried 31 of them more
  than 250 lines out (#510). A case in `test/doc-anchors.test.js` now fails a `docs/*.md` or `README.md`
  line that writes the form, naming the file and the line it found; `CHANGELOG.md` is history and is not
  read. Run against the tree it found three: `docs/ARCHITECTURE.md:180`, where `:606` meant `server.js:606`;
  `docs/SCANNING.md:110`, `scanner.js:528` for `backfillCovers`; and `docs/SCHEDULE.md:105`,
  `scheduler.js:215-236` for `bestFill`. Each is corrected here, so a citation now names the module the
  case can hold it to.

- **Every line `docs/BROADCAST.md` cites is the line that carries it.** The page named most of
  `src/broadcaster.js` as a bare `:572` behind the function's name, and a count on 2026-12-30 found 31
  anchors in that form beside twelve absolute ones that had moved with the module - so a reader who
  followed either reached a line that said something else: `runContent` was cited at `:572` and sits at
  877, `pickCard` at `:122` and 213, `runIdent` at `:733` and 1072, `hideKeys` at `:54` where it is
  `config.js:20`, and the reconnect flags at `:718` where they are 903 and 1198. Each citation now names
  the module its sentence means, re-measured against the tree it ships with, and the page carries 52 of
  them; no bare relative anchor is left on it (#510). No software changed.

- **A television launch opens the guide instead of the last channel.** The 2026-12-30 Fire TV run started
  straight into channel 501: the launch tuned the last-played channel, which started an encoder and drew a
  picture before anyone asked to watch anything, while the beta README promises the app boots on the guide.
  A launch now draws the guide with the last channel's row under the cursor, and OK is the press that tunes
  it; coming back from the background still rejoins what was playing. The device proof is owed on the next
  beta.

- **The television guide keeps the chip the viewer chose when the channel list is rebuilt.** A trip through
  On Demand on the 2026-12-30 Fire TV build came back to a guide whose chip row named no page at all, and the
  next rebuild answered `All channels`: the strip is drawn from the server's list while the grid is drawn from
  the filtered one, and a rebuild that could not hold the chip moved the viewer onto another page. The chip is
  the viewer's now - the strip always draws it, and only a first load may land on a page the list really
  holds - so Back from On Demand returns to the page it left. The device proof is owed on the next beta.

- **The television guide keeps the same margin at the top as at the bottom.** A pixel scan of the
  2026-12-30 Fire TV capture measured the content 96 px in from each side, 76 px from the bottom and 0 px
  from the top: the page column padded the sides and the bottom by the safe area's 5% and left the top on the
  frame's own edge. The page, the preview hole above the guide and the guide's first row now keep that margin
  on all four sides, so a set that overscans cannot cut the header.

- **The phone app's transport stays up while a channel tunes or a film loads.** The pane's own rule was
  that the controls wait while the picture is paused or still coming, but the fade asked only about the
  pause, so a slow tune - 32 seconds on the Fire TV build measured on 2026-12-30 - lost the bar, the clock
  and the buttons four seconds in, and only a tap brought them back. The four-second fade now starts when
  the picture actually plays.

- **A Fire TV remote can rewind and fast-forward a live channel.** The player's arrows stepped the channel
  and opened the guide, and the seek answered only the media keys an Alexa remote does not carry, so a
  viewer on a live channel had no transport at all. Left and Right now move 30 seconds back and forward, a
  held Right walks back to the live edge, the previous channel keeps its own Replay key, and OK or the Guide
  key still opens the guide - the same two arrows the web player and the Roku channel already read. The
  banner names the arrows instead of the `play` and `fast-forward` keys the remote lacks.

- **The music page's track boxes keep their time line inside the row.** The selected track (`Jud...` /
  `6:48`) and the live boxes (`Billie Eilish` / `7:00 AM`) drew their two lines at the type scale's own
  height, which is taller than the 46 dp row they sit in, so the second line was sliced by the box's bottom
  edge - and the selected fill and the live border made the cut easy to see, where a plain box next to it
  looked whole. Both lines now carry the 14/13 dp heights the guide grid's cells already had, so a selected
  or live box on the music page shows its title and its start time the way a plain one does.

- **A long channel name in the Roku guide takes a second line instead of being cut.** The plate's name column is 348 px inside a 96 px row, which is two lines of about 30 characters, and the drawing handed the whole name to one label - so `Scientology Network WFTT-TV` was clipped where the device chose to break it. `layoutPlateNameSplit()` now picks the space a too-long name breaks at (the one whose halves are the most even and both inside the column), and one `drawPlateName()` places both lines for the row and for the cursor, so a highlighted row cannot show a name its neighbor does not. On a station row the medium line (`RADIO`) gives its room to the second line, because the chip row already names the page. A name that fits one line is drawn exactly as it was.

- **The channel count in Setup > Channels agrees with the rows under it again.** The sentence above the table counted a channel by its item count alone, while the table draws every channel the server returns and shows a live channel as `on air` until its stream is first checked - so the note could say one fewer channel than the rows it sits over. Both now read the one rule, `kind === 'live' || item_count`, so a live channel is counted for the same reason it is drawn.

- **The doc-anchor check now says why it leaves non-code citations alone.** A citation whose target is a `.md`, `.json`, `.yml` or `.brs` file is counted and skipped on purpose: 47 across the docs, the readme and the code trees on 2026-12-30, fourteen read by hand and eleven right. A Markdown line can be a heading or a blank with no symbol a sentence names, so the module rule cannot hold it without firing on prose; the case's own comment now records that count and the reason, so the next person does not reopen it.

- **A source commit with no row in the commit log now stops the push.** The rule was prose and a test that ran after the commit existed, so a commit landed and its row came in a later PR or never. `.githooks/pre-push` runs `tools/commit-log-check.mjs` over the commits a push is about to send and refuses with the missing sha and the row to paste; enable it once per clone with `git config core.hooksPath .githooks`. A log-only refill is exempt, since its own sha cannot exist when it writes the rows.

- **The commit log names the three commits merged after `#524`.** `7f48a27`, `1e299b6` and `5dcde5b` were in the tree with no row in `docs/COMMIT-LOG.md`, so `test/commit-log.test.js` failed on `main` and every branch built on it. Each row states a claim a person made: the step the squash carried, and `no plan: fix-found` for the anchor-shape fix and the badge count that no plan owned.

- **The doc-anchor check holds the two shapes it used to skip.** A sentence quoting several identifier-shaped tokens, and one quoting a token that repeats in the module, were both excused - the first for naming no single place, the second because a repeated word looked ambiguous. Both excuses hid drift: `docs/ARCHITECTURE.md`'s boot table cited the starter seed at `server.js:917` where it sat at 921, the bind at 942 where it was 952, and a row listing `detectHw`, `probeFilters`, `ensureSchedule` and `processAds` pointed at a line inside the TLS block. `docs/ENVIRONMENT.md` cited `VIDEODYNE_DEBUG` at a constructor where the module only reads it at 305 and 354, and `docs/STARTER.md` cited `openLive` where the live branch had moved to 1008. A citation is now held to the token nearest it in its own clause: one that appears on a single line has to land on that line, and one that repeats has to have an occurrence beside the number. Seven anchors across six documents are corrected here; no software changed.

- **The doc-anchor check now fails a citation whose sentence names one token, not a symbol.** A prose citation such as `src/config.js:127` for the bind knob was held only to the line existing and not being blank, so a pointer to the wrong line passed - `docs/REMOTE.md` cited the bind at a comment and the cookie flags at a reader and the test stayed green (#523). When the citing sentence quotes exactly one identifier the module writes on a single line, the citation must land on that line; a token that repeats, or a sentence that quotes several, is left to the symbol rule above it. Four anchors in `docs/DATA-MODEL.md`, `docs/SCHEDULE.md`, `src/music.js` and `src/popup-sources.js` had drifted and are corrected here.

- **The remote-access page points at the line that carries each thing it names.** Three citations in `docs/REMOTE.md` had drifted from the code they described: the bind knob moved from `src/config.js:100` to `:127`, the cookie flags are `src/auth.js:125` rather than the `cookieOf` range the page named, and the playlist window is `src/broadcaster.js:66` rather than a runtime read. Nothing in the software changed; a reader following the page now reaches the line that holds the value.

- **The commit checklist names the plan digest for a landed step, not just a plan edit.** `docs/DEVELOPMENT.md` section 5 asks for the two generated blocks in the master plan to be refreshed with `plan_digest.py --write`, and it now says when: every landed step moves a plan's head and progress columns, and a test or source file that appears or goes moves the countable rows. Regenerating only after a plan was added or moved left the blocks stale on the next step's own commit, which the plan gate reports as rule W4 on the first gate after the step lands.
- **The user guide's EPG example no longer trips the spelling gate.** `GET /api/epg` returns a field named `programmes`, the wire key clients read, and the guide's example now carries the line marker the rule file documents for exactly that case. No API name changed; `check_rules.py` is clean again.
- **A live channel is not stopped under a player that is still playing its buffer.** The server counts a viewer by
  the playlist request it makes, and a player keeps the segments it plays next - six 4 second ones is what the
  live window always holds, 24 seconds it can play without asking for anything. The reaper's window was 25
  seconds, one past that 24, so a Roku that had taken the whole window was forgotten, the channel stopped, and
  the request that followed started it cold: the 38 second stall the 2026-12-29 proof saw after 50 seconds of a
  tune. The window is twice the playing time that base window hands a player, so a viewer that is only playing
  out its buffer keeps the encoder, and one that vanished without asking to leave still ends it.

- **Pausing a live channel on the Roku no longer logs a BrightScript error.** The pause fires the request that
  asks the server to keep the channel for the pause buffer, and that request's answer is an HLS playlist - which
  went through the JSON reader every GET in the channel is answered with, so the dev console carried
  `ParseJSON: Unknown identifier '#EXTM3U` on every pause. A request nobody reads an answer from is now answered
  without the reader: the status is the whole answer, and the address is still built in the one place the key is
  appended. The package is build 45, so it replaces build 44 on the box.
- **A music channel shows a picture while it tunes in, instead of a black screen.** A music channel is nothing but
  `yt:` items, and a cold one pays two network waits before its first frame: the yt-dlp resolve, up to 45 seconds,
  and the ffprobe of the address it answers. The first playlist request was held for 25 seconds and then answered
  503, so a Fire TV tuned to Sunbird or Porchlight drew its own "Tuning" line over black and nothing else - the
  same frame at 5, 15 and 20 seconds. A channel that has put nothing on air yet now puts its tuning card up after
  two seconds and resolves behind it, so the playlist answers with a segment about seven seconds into a tune-in.
  A piece that answered nothing still goes to the card and then the test card, so a broken address is not covered
  for ever.

- **The TV guide's episode line is whole, and the last row clears the screen edge.** A cell's title and its
  episode line carried a font size and no line height, so material's type scale gave a 12.5 sp run a 24 sp
  line and two of those are 48 dp in a row the guide draws at about 45 dp: `Plebs`, `Year of the...` and
  `Cuckoo` lost the bottom of their second line to the cell border. Both lines now carry their own 14 dp and
  13 dp heights, which is 29 dp of the row. The page column also keeps a 5% margin under the grid, the same
  margin the sides have kept since the 294 step - 54 px at 1080p - so row 116 is no longer cut in half by the
  frame's bottom edge.

- **A pack the catalog drops takes its library with it, instead of failing a scan every hour.** Five packs left
  the catalog on 2026-12-23 and their modules stayed on disk, so every scan of the installs that had added one
  threw "points at starter://<id>, which no pack in the catalog has" while the rows from that pack's last sync
  stayed frozen on its channel - 11 series and 135 episodes, artless and unplayable, in the log from 17:33 to 21:00
  on 2026-12-29. A boot now retires the library of any pack the catalog does not carry: the library, its rows, its
  shows and its channel go together, and one boot line names them. The five modules (`open-movies`,
  `annie-oakley`, `cisco-kid`, `one-step-beyond`, `roy-rogers`) are gone from the tree, so a retired pack can no
  longer look present to anyone reading `src/starters/`.

- **On Demand is the owner's library again, not the last starter pack to sync.** A pack's rows carry an
  archive.org URL as their path, so `/vod/` has no mode for one and the card offers Add to Watchlist and no
  Play; the catalog drew them anyway and, because "recently added" sorts on the row's insert order, the
  pack synced last sat at the head of the rail. A starter pack is a channel, and `starter` libraries are now
  left out of the catalog: 126 blank tiles leave the shelf, and the Recently Added rail is what the scan
  last added to the owner's own folders. Nothing about a pack's channel, its guide entry or the app's own
  catalog changes.

- **A starter pack's films and series draw their picture.** Every row a pack writes carried no poster at all,
  so the 99 pack films, 11 pack series and 135 pack episodes on the shelf were blank tiles: the pack's path is
  an archive.org URL and nothing about it named an image. Each row and each pack series now carries
  `https://archive.org/services/img/<identifier>`, and the art route copies that picture into
  `covers/remote` on a tile's first view and serves the copy afterwards - so the shelf costs one request per
  pack row once, a scan still reads no network, and a picture archive.org will not give is a 404 the tile
  falls back from rather than an error. A tile's ETag now names the poster the thumbnail was cut from rather
  than the thumbnail's own write time: two renders inside one millisecond used to answer the same ETag for
  different bytes, which left a client holding the first picture.

- **A series that arrived the way Plex lays one out now draws its tile.** Plex keeps a show's picture as
  `season01-poster.jpg` at the show's root and names it nowhere else, and the scanner read only `poster.*`,
  `folder.*`, `cover.*` and `<base>-poster.*` - so fifteen of the sixteen local series in this library, 211
  episode pages, showed a blank tile and a blank series page while the file sat beside the episodes. The
  lowest season file is now the show's poster, and a `tvshow.nfo` `<thumb>` that names a file in the same
  folder is read too. A remote thumb is deliberately not used: the NFOs on this library carry a thetvdb
  person portrait in that element, and an actor's face on a series tile is worse than no tile.

- **The guide draws no horizontal scrollbar, and its default view holds the now line still.** The grid is
  fourteen hours wide at five pixels a minute, so the box always panned, but the rail was drawn across the
  last row as well; it is gone and the vertical scroll is unchanged. The now line also sat wherever the
  clock left it after a redraw, because a refresh restored the scroll it found; the default view now puts it
  a half hour and 20 px past the channel column on the first draw, on every redraw the viewer did not steer,
  and again on coming back to the guide. The arrows, the wheel and a drag still move the guide, and a redraw
  after one keeps that scroll.

- **The Roku waits out a channel's cold start and says what came back.** It gave up after 25 seconds,
  the same 25 000 ms the server waits for a first segment, so a slow channel was abandoned on the
  second its answer arrived and read as dead. It now waits 60, past the 33-40 s a cold Antenna channel
  was measured taking to paint on a Roku on 2026-12-29 (build 43, channel 1739), and one console line
  per tune carries the server's status, the body's size and the segments it listed - never the url or
  the key - with the give-up sentence naming the status ("HTTP 503") when the server refused. The probe
  runs as a job on the channel's own task thread: a component's scripts run on the render thread, where
  Roku creates no `roUrlTransfer`, so the transfer made there came back a null object and the engine
  printed its own error before the guard could answer. The task asks with a forty-second rate floor, so
  a request the server is still holding is not called unanswered before its first-segment window has
  closed.

- **The commit-log coverage test and the plan gate exempt the landed tip on a branch.** A branch cut
  from a commit whose row had not landed yet failed both, though a row can only name a commit after
  it exists. Both now exempt the commit the branch's history ends on, so that row lands with the next
  refill instead of blocking every branch.

- **The gzip threshold `docs/API.md` states is now the constant the server reads.** The sentence said
  "over about 1.4 KB", and the figure was a literal inline in the gzip hook with nothing holding the two
  together; it is `GZIP_MIN_BYTES` in `src/server.js` now, and `test/api-docs-gzip.test.js` fails when the
  sentence and the constant disagree. The size itself is unchanged - a JSON answer over 1.4 KB is gzipped.

- **The footer strip says **Enter** opens the program, not that it watches one.** Since the guide's
  row started opening the program's card, Enter asks about the program and the card's own Enter
  watches it; the strip kept the old word for three weeks and now reads "program", which is what the
  key does.

- **The artwork is the approved orange set everywhere it still showed teal.** The README hero and
  feature strip, the web header mark, the player's no-signal card, the four feature cards and the social
  preview now carry the orange mark, the navy plate and the brand's three colors. The logo master is
  1200x316 instead of 1200x370, because the header sets the image by height and the new canvas draws the
  mark at 28.4 px instead of 23.7; `public/img/logo.png` follows at 400x105. The repository's social
  preview is uploaded by hand in its settings, so the master lands here and the upload is the owner's.
- **The TV chip keeps an interview channel.** Its comment said clips and interviews sit with TV, but the
  predicate named only `tv` and `clips`, so a `talk_interviews` channel that was not a radio station reached
  no chip but All. The predicate now carries the kind the comment names, and `ChannelFilterTest` holds it.
- **The live-cleanup retry case waits for the retry, not for 60 ms.** The case asserted a second removal
  attempt after a fixed delay, so a loaded suite could land the 10 ms retry later and the case failed with
  `1 !== 2` (issues #440, #447). It now polls the attempt count to a five-second deadline; nothing in
  `src/` changed, because the retry itself was always right.

- **The web reads a time of day the way the channel does: `h:mm AM/PM`.** `toLocaleTimeString` followed the
  browser's 24-hour setting, so a machine set to 24 hours drew `17:30` on the guide ruler, the station page,
  the card and the banner while the TV app and the Roku read 12 hours. One module (`public/clock.js`) formats
  every web clock, including the header clock, the date line and a saved title's last look. Proved by
  `web-clock.test.js` (midnight, noon, the first afternoon hour) and the Android `Clock` tests.

- **A Roku's labels fit the strings it is given.** The chip bar, the channel plate, the cell titles, the sheet's
  and the library's buttons, and the library rails were sized from a character count times 11, 13 or 14 px
  while the channel draws at 17-22 px, so every chip lost its count, `Go to Series` read `Go to Seri.`, the
  channel number was cut to `10.`, and rail captions ran under the next heading. One module now measures the
  drawn advance (`roku/source/layout.brs`) and every box comes from it: chips and buttons are measured, the
  number column never truncates, a station name wraps to two lines on a 480 px plate, a cell title takes two
  lines (and no text is drawn under 96 px), and the library paints two shelves on a derived 420 px pitch.
  The guide shows 2h32m instead of 3h because the plate took the width. Proved by `roku-label-fit.test.js` and
  the Roku client tests.
- **A Fire TV guide cell keeps its program title, and the header keeps clear of the clock.** A cell cut its
  title at one line (`Linki...`, `Flo Rid...` in the owner's beta 18 screenshot), and a long header title ran
  under the clock at the header's top end. A title now takes two lines when it must and the subtitle is drawn
  only when the title settled on one; the header's text column stops 96 dp short of the clock. Proved by
  `GuideTextTest` and both Android flavors.

- **The loading splash is the approved brand, on the TV, the web and the Roku.** The TV drew the 2026-11-25 teal
  3D set while the launcher showed the flat orange mark, and `brand/brand.json` still named that teal master and
  the old orange and gold, so `brand/export.mjs` would have put the old art back. The Android drawable and the
  web's loading image are now the approved 1060x420 transparent splash, the Roku's two splash frames are the
  approved 1920x1080 and 1280x720 screens, and the manifest's splash master and art orange/gold name the same
  files. Proved by `SplashArtTest` (byte hashes, both flavors) and `node brand/export.mjs --check`.

- **The guide keeps a 5% margin from the screen's edge on a Fire TV or Android TV.** The channel plate and its
  yellow highlight bar began at x=0, so a set that overscans cut the channel numbers. Every TV page is drawn
  inside a 5% inset per side (`TvInset`, 48 dp of the 960 dp design frame), and the player's preview hole moves
  in with it, so the guide, the station page and the whole library share one margin. Proved by `TvInsetTest`
  and `TvSafeAreaTest`.

- **A Music Videos or Radio station is watchable on a Fire TV.** OK on the station page opened the card for the
  track under the box, and a track whose file is resolved at air time has no servable copy, so the card could only
  say a channel airs it and the press did nothing; the card's own line still promised "OK go". A short OK now
  tunes the station under the cursor, as Roku's row OK and the web's channel plate already did, and a held OK
  opens the track card, the same short/hold split the channel grid uses. A card with nothing to take no longer
  names OK. Proved by `StationPressTest` and `SheetHintTest`.

- **A Fire TV or Android TV has a way out of On Demand.** Once a title was open there was no control back to the
  guide: Back stepped from the title to the list it came from and from the grid to the rails, so a title opened
  from a grid was three presses away, and a Fire TV remote carries no Guide key. Back is now the two-press stack
  the owner asked for (title, then its list, then the guide), and every title and episode page carries a
  `Back to guide` chip beside the server's actions. Proved by `OnDemandBackTest` and `OdNavTest`.

- **A desktop build can arrive already knowing its server.** `beta-seed.json` beside the packed `main.js` is the
  profile a first run writes, so a window built for one person opens their library on the first start instead
  of asking for an address; an empty or unreadable file is the plain first run, and a release checkout has no
  such file to pack. It names the same address a browser tab would be given, so the build carrying it is
  handled like that key: named recipients, no public link, and the key rotated after the round. Proved by
  `npm test` and a cold start in a scratch profile (`desktop/README.md`, *Build it yourself*).

- **A Roku's library survives its Options key.** Select on the guide strip's On demand stop, and the library threw
  `Type Mismatch. Operator "+" can't be applied to "String" and "Invalid".` on its first paint and on every paint
  after it, so a viewer was left with the tabs and a sentence. `libSeeAll()` built the scope a rail's See all opens
  at without the search term, and the search tab's label added that absent key to a string; the scope now carries
  the term with its other defaults, and the label reads it through the default the rest of the file already uses.
  Proved by `node --test test/roku-library-scope.test.js`.

- **A Roku's failure sentence goes when the viewer leaves the row it was about.** `Could not start Dragnet. Press OK
  to try it again.` is written when a tune gives up after twenty-five seconds, and it stayed on screen after Up into
  the strip, Right to On demand and Select - painted over the library's own tiles, where nothing could dismiss it.
  The status line now has one writer that dismisses it, called where the screen changes to the library or to
  Settings and where the guide's strip steps to another section. OK on the failed row is unchanged: it tunes the
  channel again, and a second failure says the same sentence. Proved by `node --test test/roku-status.test.js`.

- **A Roku says the time the way a viewer reads it: `4:30 PM`, not `16:30`.** Every clock this channel draws came
  from one function that read the television's own hours, so a box set to 24-hour time wrote `17:30` on the guide's
  ruler, in the program's header and on the info banner. The channel now formats the hour itself - no leading
  zero, `AM` or `PM` from the hour, midnight and noon as `12` - and the two ruler boxes and the banner's `min left`
  line are wider, because the 12-hour string is longer than the one they clipped already. Proved by
  `node --test test/roku-clock.test.js`.
- **A Roku row move no longer walks the channel list ten times.** Build 40 keyed the guide strip's bar on each
  chip's label, and the label asks how many channels that chip holds - a walk of every channel, once per chip,
  on every press, taken before the paint clock started. That is the second the owner feels on the remote: about
  1050 ms a key on build 40 against 19.5 on build 39. The count the chip list already takes when it loads is now
  kept, so the key, the chip widths and the labels are lookups, and the clock starts before the keys are built
  so a cost there can be timed. Proved by `node --test test/roku-guide-key-cost.test.js`.

- **The phone's Skip ads pill clears the status bar and any display cutout.** The pill sat 12 dp from the top end of a
  window the app draws edge to edge, so on a phone with a notch the status bar and the cutout drew over it: drawn,
  pressable, and invisible. Its drop is now the taller of the two insets above the picture plus the margin the pane
  always used, a cutout beside the picture moves it in from the end edge when the phone is on its side, and a window
  with neither keeps the 12 dp it had. The next-song pill moves with it. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`.

- **A Roku draws Skip ads over the picture, and OK presses it.** The pill stood inside the info banner, which is
  up for five seconds after a key, so a break that ran on offered nothing to press while the cut itself still
  worked from a held OK nobody had been told about. It now stands at the top right for as long as the server says
  the break may be cut, and a short OK presses it. No node in this channel is focusable - every key goes to one
  dispatcher - so a focused button here is the shape the up-next card already uses, a drawn control that OK
  answers before the transport; the guide moves to Back, which already brings it over the channel, and the held
  OK still cuts the break. Proved by `node --test test/roku-client.test.js`.

- **The TV draws Skip ads over the picture for as long as a break airs.** The pill stood inside the info
  banner, and the banner closes five seconds after a key, so a viewer looking at a break that ran on had
  nothing to press even though a held OK still cut it. It now stands at the top right of the picture from the
  server's `canSkip` alone - a channel rather than a film, and no guide or settings screen over it - and the
  banner no longer draws a copy of its own. A focusable ring of its own is not built: nothing under the
  picture holds focus, and the held OK is still the one press. Proved by
  `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **The TV's info button opens a channel's subtitles and audio.** It did on a film and did not on a channel:
  the list answered `KEYCODE_MENU` alone, and the button a remote labels Info (`KEYCODE_INFO`, and
  `KEYCODE_BUTTON_Y` on some) only flashed the banner, so the languages a channel carries had no way in.
  Both keys now open the list a film opens, a channel that has not reported its renditions yet says so and
  keeps the banner, and the banner names the key. Proved by
  `android\gradlew.bat -p android :app:testTvDebugUnitTest :app:testPhoneDebugUnitTest`.

- **Subtitles have a fourth mode that burns nothing.** `subtitleMode` takes `soft` beside `off`, `foreign` and
  `always`: a viewer who picks it gets a clean picture, and the same text through the player's own subtitle
  list - the CC control on a channel (the master publishes one rendition per text track) and a film's Subtitles
  menu, which now opens on the preferred track instead of Off. The two burn-in modes and the default are
  unchanged. Proved by `node --test test/settings.test.js test/vod.test.js`.

- **The station page sorts a channel's tracks once per window, not once per row per tick.** `MusicPage` asked
  for every visible station's cells inside composition, and the key handler asked again; each call flattened,
  clipped and sorted that channel's programs, and every box formatted its own start time. The boxes are now
  cached per (channel, window) and shared by the paint and the key handler, each box derives its past/now from
  the clock instead of re-running the page, and a start label is formatted once per start in the window.
  Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **The TV's first frame no longer waits for the view model to open the disk and the player.** The constructor
  read the download index, parsed the catalog asset, built a fourteen-hour guide on a fresh install and
  constructed the ExoPlayer, all inside the first composition. The constructor now keeps state initialization,
  the index read, the catalog parse and the guide build run off the main thread, and the player is built at the
  first tune behind the guide's loading state. Proved by
  `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **A Roku press that changes nothing paints nothing.** The guide's strip was one section, so every press
  that moved its highlight - a chip change, Rewind or Fast-forward along it, Up into it, Down back into the
  grid - emptied and refilled the whole bar of chip labels, and on the owner's Premiere the first press after
  an earlier paint had emptied it cost 2.2 s. The bar is now its own section, keyed by the chips it holds
  (each label carries its count), the width it has and the first chip it draws; the highlight is an overlay
  of two nodes over it, and the bar is rebuilt only when that key moves. A press that moves no section writes
  no field at all. Proved by `node --test test/roku-perf.test.js test/roku-client.test.js`.

- **A guide key the cursor cannot follow writes nothing.** Left on a row's first program, or Right on its
  last, still cleared the item the header draws, so the answer that came back rebuilt the header on the next
  press; and a strip walk that wrapped back onto the chip the guide already shows wrote that filter again,
  re-filtered the grid and bumped the revision every section reads. Neither press moves the guide, so neither
  writes a field now, and the cursor still lands on the chip it stepped to. Proved by
  `node --test test/roku-perf.test.js`.

- **A TV key no longer waits for the JSON to be parsed.** The API read its bytes off the main thread but parsed
  them wherever the caller was, which is the view model's main dispatcher: a fourteen-hour guide, a screen of
  rails or a page of two hundred catalog rows was decoded inside a frame, on the first screen and on every
  chip change. The read and the parse are now one block on the IO dispatcher, so the frame that asked for an
  answer does not wait for it to be understood. Proved by
  `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **A held arrow on the TV walks a list instead of restarting it.** Every cursor-keyed scroll on the guide, the
  filter strip and the library was an animation keyed on the cursor, so each D-pad repeat cancelled the one in
  flight and started another: the picture stuttered forward, and every visible shelf relaunched its own effect
  on every key. One rule now answers all of them - a target already on screen scrolls nothing, one off screen
  jumps while the key is held and animates for a single press - and a shelf's effect is keyed on its own
  tile only while it is the focused shelf. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **The TV library's shelves keep their place.** The library's two lists were unkeyed, so a shelf was known by
  its position: when a download landed or the watchlist moved a film, the shelf that took an index inherited
  the scroll state of the shelf that held it before, and the wrong row opened half scrolled. Both lists are
  now keyed by the rail's own id and the row's own key, with the position as the fallback only for a shelf the
  server named nothing. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`.

- **A Roku cursor move paints a selection, not the guide.** The guide's layer was emptied and rebuilt on
  every remote press - around a hundred and seventy nodes, including the full-screen background around the
  picture plane - so a Down on the TV page cost about 1.9 s even though the cursor moved one row. The layer
  is now kept in seven groups, each redrawn only when the content it holds changes, and the cursor is one
  overlay group moved over the row and the cell it selects. A press that only moves the cursor writes the
  header and the overlay; the strip, the ruler, the rows and the footer are left as they are. The before
  and after press times are the re-measurement's to print. Proved by
  `node --test test/roku-perf.test.js test/roku-client.test.js`.

- **A Roku draw split can name the clear.** Build 38's `[perf] draw` put 1775 ms of a 1905 ms press in
  `chips` while the strip is seven labels; the layer's teardown ran before the clock started, and Roku
  disposes the removed children during the next scene-graph write, so the cost surfaced in the first timed
  pass. The line now leads with `clear=`, timed across the pass that empties the layer and repaints the
  background, so the strip's own cost is the number beside its name. Proved by
  `node --test test/roku-perf.test.js`.

- **A Roku measurement package can leave the console quiet.** The channel's two dev-console lines - one
  per remote press, one per second of picture - now go through `roku/source/perf.brs`, so a package packed
  with `bs_const=nodbg=true` carries neither and a key press can be timed with and without the console
  write on top of it. A release package still prints both, because the release manifest names no constant.
  Proved by `node --test test/roku-perf.test.js`.

- **A television with no server still has channels.** The public-domain starter packs now ship inside both
  Android apps as `assets/catalog.json`, written from `src/starters/` by `node tools/catalog.mjs`, and a
  viewer who has not added a server lands on them: the same channel page, the same chips and the same now
  line, one channel per pack, and the twenty-one `live` packs are left out because they need yt-dlp. A
  channel plays what the pinned schedule says is on air, straight from `archive.org/download/<id>/<file>`,
  and the next row follows when the file ends - no server, no playlist and no encoder. Every client counts
  from the epoch in that file, so two devices agree about what 9:40 PM is playing, and an address is still a
  deliberate act: the first start asks once and **Settings** opens it afterwards. Proved by
  `node --test test/catalog.test.js test/android-catalog.test.js`, `CatalogTest` on both Android test tasks,
  and `assets/catalog.json` listed inside both debug APKs.

- **The server address is a first-run question, not a launch screen.** Every client that has no address
  opened its settings screen on every start: the Roku's boot sent a channel to Settings whenever
  `apiBase()` was empty, and the TV and phone apps opened it whenever `apiBase` was empty in `AppVm.init`,
  so closing and reopening the app pulled up the same address box. Each client now keeps a first-run flag
  the first time it starts - `firstRunSeen` in the Roku's registry and in the Android app's preferences,
  `askedServer` in the desktop profile - and the prompt is shown once. After that a viewer with no server
  lands on the guide, where OK (Roku) or the Settings row/tab (TV, phone) opens the screen deliberately.
  On the Roku and the two Android apps that is the whole screen; the included channels are the server's
  starter packs, so they arrive with an address and not before. The desktop is the client that carries
  them: a finished profile with no address now starts its embedded server and the starter channels instead
  of the connect page, and **Videodyne > Change server...** opens it on purpose. The PIN pairing is
  unchanged. Proved by `node --test test/roku-first-run.test.js test/android-first-run.test.js
  test/desktop-wizard.test.js` and the two Android JVM flavors.

- **The desktop's tray icon is the mark, drawn for the taskbar.** The old tile-sized image is gone: the
  tray now carries `tray.png` at 32 px with `tray@2x.png` beside it at 64, the same drawing at exactly twice
  the size, so the glyph keeps its shape on a 100 and a 200 percent taskbar instead of one being a stretched
  copy of the other. The navy tile is dropped - the taskbar supplies the ground - and the cream bar and the
  yellow bar are the small-size mark's own. `Images/Assets/13.png` is the master and `node brand/export.mjs`
  owns both copies, so the two can no longer be saved by hand out of step with the rest of the icon set.

- **A Roku picks its subtitles from a list, as the web does.** Options over a channel now opens the same
  list a film's Options opens: Off first, then every subtitle rendition and every audio stream the channel
  carries, the one in force marked ON, moved with Up and Down and taken with OK; Back closes it without
  changing anything. A film's list marks its own choice the same way, so the mark no longer moves with the
  cursor. The rows are the renditions the picture's own player reports, so a channel whose piece has no
  text track lists no subtitle row. Proved by `node --test test/roku-client.test.js`.

- **Roku sources are pinned to LF, so a package packed on any clone is the package that was tested.** Eight
  files under `roku/` were committed with CRLF while the tested zip held LF, so `tar` on a Windows clone packed
  bytes the tested package never had - eight of thirty-five entries differed, `preset.brs` among them, and
  nothing in the suite or the channel said so. A tracked `.gitattributes` now pins every text file under
  `roku/` (`text eol=lf`), the four images `binary`, and leaves `android/` alone because `gradlew.bat` is a
  batch file. The eight blobs were renormalized in this commit; their first bytes and their last differ and
  nothing else does, so `manifest` still reads `build_version=33`. `test/roku-lf.test.js` holds the pin - every
  pinned file answers `lf` to `git check-attr` and carries no CR byte on disk - and
  `scripts/roku-package-check.mjs` now refuses a zip whose entries differ from the committed blobs, byte for
  byte. **The package beside these sources must be rebuilt from them before it is side-loaded**: until it is,
  the check reports the first entry that differs, which is that rebuild's job.

- **Every client's icon is the orange family.** Android gains an adaptive launcher icon - a foreground,
  a background and a monochrome layer for themed icons at mdpi through xxxhdpi, with the pre-26 square
  in each bucket - so a launcher mask composes the mark inside the safe circle instead of cropping one
  bitmap. Roku's two home-screen posters, the Windows `.ico` at 16, 24, 32, 48 and 256, the web favicon
  and the two PWA icons are the same drawing, and `node brand/export.mjs` still owns every copy. The
  Android TV banner is new art at the size the leanback slot wants: 640x360, which is 320x180 dp under
  `drawable-nodpi`, carrying the mark and the script wordmark instead of the old teal set. Nothing was
  installed on a device: the proof is file-level.

- **The Android TV and Fire TV station page's now line stands on the clock.** The line is drawn with a pixel
  offset, and it was handed the box scale's dp x, so on a density-2 screen it sat at half its place - about
  seven and a half minutes behind the clock above it. `MusicBand.nowPx` crosses the density once, the column's
  scroll is subtracted in pixels, and the same crossing places the scroll that follows the focused box.
  Proved by `MusicGuideTest` and `test/guide-chips-android-tv.test.js`.

- **The Android TV guide has one page for television and one for music.** A music or radio station now
  answers only the Music Videos and Radio chips: All channels, TV, Movies, Live, Networks, Genres and every
  server group chip reject it, and there is no new Music chip. The pinned band under the grid is gone - the
  channel rows fill the area below the ruler, each stretched so the last one ends at the bottom edge, so no
  row is cut and no dead gap is left. A station chip draws the station page on its own 24 px a minute with
  15-minute ticks and one red now line across every shown row; a television chip never draws that page, so
  two scales never sit one above the other. Proved by `com.videodyne.ChannelFilterTest`,
  `com.videodyne.GuideLayoutTest` and `com.videodyne.MusicGuideTest`.

- **The Android phone guide follows the same chip rule.** A station answers only Music Videos and Radio,
  the pinned "Music and radio" band under the channel list is gone, and a station chip draws the station
  rows alone - one box per track on the band's window, with no channel row above them. Proved by
  `com.videodyne.ChannelFilterTest` and `com.videodyne.PhoneNavTest`.

- **The web guide and the desktop window that opens it draw a station page, not a pinned band.** All
  channels, TV, Movies, Live, Networks, Genres, every server group and every media-server source reject a
  station; Music Videos and Radio draw a full page at the band's own 24 px a minute with 15-minute ticks
  and one now line. The desktop client is a window around this web UI, so it follows with no code of its
  own. Proved by `node --test test/guide-band.test.js` and `test/guide-chips-web.test.js`.

- **The Roku channel measures a key press in a perf build.** A package built with the `perf` build constant
  prints one line per key press to the developer console - the surface, the chip under the cursor, the
  handler time, the paint it caused, the nodes under the guide and the total - plus one split of the guide's
  chips, header, ruler, rows and footer, and one line for the boot. The release manifest defines no
  constant, so a shipped channel prints none of it. Proved by `test/roku-perf.test.js`.

- **The Roku station page keeps its key hint and shows each channel's whole number.** The line under the
  hint that explained the box size is gone, and a station row's number column now grows with the widest
  number on the page, so a four-digit station reads `4931` rather than `4...` while the name is the only
  text that truncates. Proved by `test/roku-client.test.js` and `test/station-explainer.test.js`.

- **The Roku guide draws a station page on the band's axis.** All, TV, Movies, Live, Networks, Genres and
  every group chip reject a station; Music Videos and Radio draw only station rows, under a 15-minute
  axis at 24 px a minute, with one now line across every row. Proved by `test/guide-chips-roku.test.js` and
  `test/roku-client.test.js`.

- **Subtitles are a list, not a cycle.** `V` used to step through the tracks one press at a time; it now
  opens the list the owner asked for - Off first, then every track the source carries, the one in force
  marked - and clicking a row takes it. The transport's CC control opens the same list on a live channel,
  where the master's renditions are the rows; a film keeps the Subtitles/Audio menu it already had. The list
  is built by one function, `subtitleMenu`, with tests for an empty source, one track, many, Off in force, a
  track in force and one that vanished. Proved by `node --test test/player-tracks.test.js`.

- **The Android apps open the audio and subtitle list on a channel from the info key.** The info key on a
  live picture used to open settings, which is the one place a viewer never wanted it; it now opens the same
  two columns a film opens - the audio and subtitle renditions the channel's master lists for what is
  airing, Off first on the subtitle side, the one in force marked. An audio row switches the track at once
  through the player's own override and posts its language to `POST /api/channels/:id/track`, so a series
  keeps the language for its next episode, and the banner offers the undo the answer allows: the old
  language put back, or the first choice forgotten. A subtitle row is the player's text override and is
  never posted, Back closes the menu with nothing taken, and the phone reaches the same list from its CC
  chip. There is no cycle key anywhere. Proved by `com.videodyne.LiveTracksTest` and
  `com.videodyne.ApiTest`; the picture on a device is still owed.

- **Every time in the Android apps is 12-hour, whatever the device is set to.** The TV guide and the phone
  wrote `21:30` on the ruler, in the music band, on the header clock, in the info sheet and down the phone's
  guide, each screen with its own `HH:mm` formatter, and that pattern follows the device's 24-hour setting. One
  `Clock` now writes every time: `h:mm a`, no leading zero, English AM/PM pinned so the device's language cannot
  change the text, and a range that names its meridiem once (`9:40–“10:41 PM`) unless it crosses noon or
  midnight. The phone's guide time column widened to 62 dp so `10:30 PM` fits. Proved by
  `com.videodyne.ClockTest`, including midnight, noon and a device in an Arabic locale.

- **The Android TV guide's music band sits in rows of its own, drawn like the grid.** The band used to take
  whatever height the channel grid left, so the last row was cut by its top edge and read as an overlay on
  the channels, and its boxes were smaller and shaped differently from the guide's cells. The band's axis and
  station rows are now reserved first, the grid draws whole rows only, a rule separates the two, and the band
  reuses the grid's channel plate, cell shape, border, colors and focus ring while keeping its own 24 px a
  minute, 15-minute ticks and nowline. More stations than rows scroll as a window that follows the cursor.
  The phone's band takes its guide row's header type and box corner for the same reason.
  Proved by `com.videodyne.GuideLayoutTest` at 1080p and 720p.

- **The desktop guide shows fewer, taller channel rows, so a title has room around it.** The grid drew 58px
  rows, twelve of them at 1080p, and a title sat 4px inside its cell - close enough to the row above and the
  row below that the guide read as a wall of text. A row is 78px now, with the title 17px (up from the 15px
  it inherited) and 10px of padding inside the cell, so the same screen shows nine rows at 1080p and five at
  1366x768, and the letters sit clear of their neighbours. The rows still touch: no gap, no margin, and the
  2px inset inside a row is the one it always had. The grid still scrolls, keyboard focus still lands on a
  cell, and the now-line still tracks the clock. Proved by `node --test test/guide-row.test.js`, which pins
  the height, the padding and the title's size, and by captures of the running guide at 1366x768 and
  1920x1080 before and after the change.


- **A Roku channel with no server opens on the address, and says how to join.** Build 31's first run put the
  cursor on Theme, so the first OK changed the theme, while Server address, Access key and the PIN row sat
  below the eleven rows the settings screen draws - a fresh install showed a list of switches for a server
  nobody had, and neither saved an address nor offered to pair. The connection rows now lead the list, the
  screen opens on Server address, and it says in words that this is a first run: type `192.168.1.110`, then
  pair with the eight characters from **Setup > Access > Pair a device** or type the access key. The dev
  console prints `[videodyne] first run: no server`, `[videodyne] settings opened`, `[videodyne] server saved
  <host>` and `[videodyne] pair status <code>` along that path, and never the key. Build 33. Proved by
  `node --test test\roku-first-run.test.js`, which runs the channel's own address and registry functions.

- **A live channel's subtitle tracks are on the master playlist, cut on the picture's own boundaries.** The
  master carried one `EXT-X-MEDIA` per audio stream and nothing else, so a channel's subtitles could only be
  pixels burned in at encode time and a player had no track to switch to. It now lists one `TYPE=SUBTITLES`
  entry per text track of the file airing - every sidecar beside it and every embedded text stream the probe
  saw, never a bitmap - grouped as `subs`, with `SUBTITLES="subs"` on the video variant. Each rendition answers
  WebVTT cut on the segments the video is cut on (`src/webvtt.js` slices a track extracted once, so there is no
  second encoder per segment), a piece with no text track answers a one-line empty file so the program before
  never draws over the ident after, and a file with one track or none leaves the master exactly as it was.
  Proved on a throwaway server at port 18433 with a synthetic file carrying two audio and two subtitle tracks
  plus a sidecar: the master listed all three subtitle renditions, `?r=s1` and `?r=s2` served WebVTT carrying the
  same cue in English and in Spanish at the same timestamps, and the video and audio playlists were unchanged.
  Proved by `node --test test/webvtt.test.js` and `test/live-renditions.test.js` as well.

- **A channel's audio can be switched while it plays, and the choice is remembered where it should be.**
  The live master playlist advertises one rendition per audio stream, and the web player now reads them: **A**
  lists the tracks a channel carries, hls.js switches on the next segment, and the language is posted to
  `POST /api/channels/:id/track` so a series starts its next episode on it - a film answers `once` and stores
  nothing, so the next film is back on the server's language. The answer sits beside the picture with
  **Undo** (**U** or a click): the picture goes back and, on a series, so does the language the press
  replaced. **V** cycles the subtitles the player itself draws - off, the first track the file carries, the
  next, and off again after the last - with a one-line label each press; a channel's subtitles are burned in at
  encode time and its master carries no subtitle rendition, so the key says that there. Neither key fires while
  typing in the library's search box. Proved by `node --test test/player-tracks.test.js` and
  `test/keymap.test.js`; nobody has pressed either key in a browser here.

- **The Roku package check passes on the shipped package, and still refuses a stale or unbumped one.**
  `scripts\roku-package-check.mjs` compared the zip's `build_version` to `origin/main`'s, so the check
  failed the moment the package it describes merged: main was then the package. It now passes when the
  zip's manifest equals main's, fails when the zip is below main, and for a new bump above main reads the
  build the television holds from `docs\notes\roku-test-build-handoff.md` and fails if the bump is not above
  it. A source newer than the zip still fails. Proved by `node --test test\roku-package-check.test.js`.
- **A stopped channel's live folder is reclaimed on Windows.** `stop()` killed ffmpeg, waited 500 ms, and
  made one folder removal; a handle that outlived that window left the folder behind for good, because the
  next tune-in took a new folder number and never looked at the old one. A proof run left 89 files and 40 MB
  this way. The removal now waits for the encoder's `close`, retries a held folder once, and the next
  tune-in sweeps this channel's other folders. Proved by `node --test test\livecleanup.test.js`, and by a
  held handle that reproduces `left behind: EPERM` and is reclaimed on the next tune-in.

- **The Roku's live line says what the box actually reports.** `stream=0x0` was a read of `width` and
  `height` off `streamInfo`, a field that carries neither, so the line printed a resolution that was never
  there. It now prints the stream's bitrate, the segment's own type in words, and a size only for a video
  segment, because a muxed one has no picture of its own. Both console lines read it in one place. Build 31.

- **The Roku's one-second tick finishes what it starts while a channel buffers.** `onTick` compared
  `m.baseline`, which is invalid until the first playing frame, so every buffering second threw
  `Type Mismatch. Operator ">=" can't be applied to "Invalid" and "Integer"` and everything after that line
  in the tick never ran: the live-latency measure, the preview window's fallback, the skip hop and the
  banner. The node's numbers now read through one guard (`videoNum()`) that answers invalid for a field the
  node has not filled in, and the picture line formats them as `-` instead of throwing. Build 31.

- **The Roku's guide shows the channel it is drawn over, and Back is the way in.** Back from the picture of a
  live channel used to stop it (`playerStop()` -> `apiStop`), so the guide a viewer landed on had nothing
  playing and the header preview window never appeared. Back now draws the guide over the channel, which
  keeps playing in that window without a stop, a re-open or a request to the server, and Back again in the
  guide stops the channel and leaves the plain guide. A press that lands while the picture is still buffering
  opens the guide too, and the window's fallback timer waits out the buffer instead of turning the preview off
  for the session. The device log marks the path with `[videodyne] back: guide over channel <id>`. Build 31.

- **A Roku build that would not compile no longer reaches the television.** Build 29 used `to` as a variable in
  the music band's two drawing functions, and `to` is BrightScript's own keyword (`for i = 0 to n`), so the
  channel failed to compile and Roku held the startup splash on every launch. The variable is `bandTo` now, the
  Roku suite refuses any keyword in an identifier position before a package is built, and the channel prints
  `[videodyne] boot: main`, `boot: scene` and `boot: first screen` so the next device log says how far a start
  got. Build 30.

- **The Roku side-load package is built into `roku\`, beside the source it is made of.** `roku\README.md`
  writes `roku\roku.zip` from inside `roku\`, and `node scripts\roku-package-check.mjs` reads it there, so the
  repository root no longer holds a 2 MB build artifact. Build 29 of the channel adds the watchlist, the
  library search, the next track, up next, the music band, a film's audio and subtitle tracks, and Setup's
  two Channel assignment rows. Proved by `node scripts\roku-package-check.mjs` and
  `node --test test\roku-package-check.test.js`; not yet side-loaded to a Roku.

- **The desktop installer check runs a test copy of the app, never the installed one.** `npm --prefix desktop run
  dist:check` packs `VideodyneCheck` with its own appId, executable name, uninstall key and `desktop\dist-check`
  folder, and `node scripts\installer-bin-check.mjs` installs, updates and uninstalls only that copy. The check no
  longer exports, deletes or restores a registry entry or a shortcut to get around the copy installed on the
  machine; it refuses to run against that folder, against a shared appId, or over a running copy. Proved by
  `node --test test\installer-check-config.test.js` and `node --test test\installer-check-isolation.test.js`.

- **The Android phone app's settings carry Setup's two Channel assignment switches.** A title that fits several
  channels airs on every one of them or on the one whose tag is rarest, and the same film found in two libraries
  is kept twice, folded to one copy or folded to the folder copy - both are rows now, drawn from the one
  description the television draws, each writing its one key through `PUT /api/settings`; the guide is read again
  after either because both change what the plan puts on air. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; not yet pressed on a phone.

- **The Android phone app draws music and radio on a band of their own.** Under the last guide row the music and
  radio channels stand on their own band, one box per track rather than one row per half hour - the same
  `MusicBand` cells, at the web's 24 px a minute, that the television draws - and a tap on a box on air tunes the
  channel while any other box explains itself in the sheet. A station's pane names the track playing and the one
  after it, with the art the track's item carries; the picture behind it is the server's own encoded station,
  which is where the waveform and the lyric line are drawn. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; not yet seen on a phone.

- **The Android phone app offers the next song on a music or radio rotation.** While a track airs with time left
  the pane draws **Next song** beside the break pill, from the same server answer the television reads, and a tap
  cuts the channel to its next track for every viewer of it through `POST /api/channels/:id/next`. A server that
  refuses - the track is already ending, the channel is not a rotation, nobody is watching - says so in a
  sentence, and a refusal hops nothing. Proved by `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`;
  not yet tapped on a phone.

- **The Android phone app offers the next episode when one ends.** The end of an episode draws a card naming the
  one after it in the series' own order, with **Play now** and **Cancel**: Play starts it in the same pane with
  the voices, subtitle and rate the last one played with, and Cancel keeps the stopped picture and puts the card
  away. A film and the last episode of a series draw nothing, the card is offered once per file however often
  the player says the file ended, and nothing plays by itself. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; the card has not been drawn on a phone.

- **The Android phone app plays a film at 0.5x, 1x, 1.25x, 1.5x or 2x.** The transport's speed chip says the rate
  in force and one press steps the five rates, coming back round to 0.5x past 2x - a thumb has one direction
  where a remote has two keys. A pause, a seek and a source change keep the rate, and a live channel is
  untouched: its rate belongs to the catch-up band that closes drift nobody asked for. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; not yet pressed on a phone.

- **The Android phone app plays a file with the subtitle and audio it was asked for.** A film's transport
  carries a **CC** chip that lists **Off**, each subtitle the server can serve as WebVTT and each audio stream
  the probe found, all from `GET /vod/:id/tracks` - the same answer the web player's menu and the television
  draw. A tap re-asks the pipe at the place it left with `audio=` and `subs=off`, so the server's own burn-in
  cannot cover the chosen line, while a direct file's audio is chosen through the player's track override; the
  choice a series was watched with carries into its next episode by language and title rather than by index.
  Proved by `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; no file with two audio tracks has
  been played on a phone.

- **The Android phone app's library carries a search field.** A field over the rails narrows the shelves to the
  titles it names as it is typed - a title, its show, its genres or its year, every word of the term landing in
  one of them - and an answer nobody carries says **Nothing matches** with the term in it. **Clear** puts every
  rail back. A phone draws a column of rails and no grid, so the field narrows what the server already sent
  rather than asking it again. Proved by `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; not yet
  typed on a phone.

- **The Android phone app's library saves a title to the watchlist.** A film's or an episode's sheet carries
  **Add to Watchlist**, and **Remove from Watchlist** on a title already saved; either press writes the
  household's list through `POST` and `DELETE /api/ondemand/watchlist`, and the **Watchlist** rail the server
  folds above the shelves is read again, so the title is on it on the way back. The list is the household's
  one list - the same the web library reads and writes - so a title saved on the phone stands in the browser
  too, and a phone and a television cannot disagree about what is saved. Proved by
  `android\gradlew.bat -p android :app:testPhoneDebugUnitTest`; not yet pressed on a phone.

- **The Android TV app's settings carry Setup's two Channel assignment switches.** A title that fits several
  channels airs on every one of them or on the one whose tag is rarest, and the same film found in two
  libraries is kept twice, folded to one copy or folded to the folder copy - both are rows now, each writing
  its one key through `PUT /api/settings`, and the guide is read again after either because both change what
  the plan puts on air. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`; not yet walked on
  a television.

- **The Android TV app offers the next episode when one ends.** The end of an episode draws a card naming the
  one after it in the series' own order, with **Play now** and **Cancel**: Play starts it with the voices,
  subtitle and rate the last one played with, and Cancel keeps the stopped picture and puts the card away. A
  film and the last episode of a series draw nothing, and nothing plays by itself - a file is something the
  viewer asks for. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`; the card has not been
  drawn on a television.

- **The Android TV app plays a film at 0.5x, 1x, 1.25x, 1.5x or 2x.** The rewind and fast-forward keys step the
  five rates, the banner says the rate it is playing at, and a pause, a seek or a source change keeps it.
  A live channel is untouched: its rate belongs to the catch-up band that closes drift nobody asked for, so
  the keys seek there and never change how fast the broadcast runs. Proved by
  `android\gradlew.bat -p android :app:testTvDebugUnitTest`; not yet stepped on a television.

- **The Android TV app plays a file with the subtitle and audio it was asked for.** A film's info key opens
  **Subtitles and audio**: **Off**, each subtitle the server can serve as WebVTT, and each audio stream the
  probe found, all from `GET /vod/:id/tracks` - the same answer the web player's **CC** menu draws. Choosing
  one re-asks the pipe at the place it left with `audio=` and `subs=off`, so the server's own burn-in cannot
  cover the chosen line, while a direct file's audio is chosen through the player's track override; the
  choice a series was watched with carries into its next episode by language and title rather than by index.
  Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`; no file with two audio tracks has
  been played on a television.

- **The Android TV app's library carries a search.** The grid's chip row ends in **Search**, which opens a pad
  of letters and digits the remote walks; the term travels as the catalog's own `q`, so the grid narrows by
  title, show, genre, cast, plot and year the way the web box does, and an empty answer says **Nothing
  matches**. **Clear**, or an empty field, puts the whole shelf back, and Back leaves the pad with the grid
  as it was. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`; not yet typed on a
  television.

- **The Android TV app's film page saves a title to the watchlist.** The page carries **Add to Watchlist**, and
  **Remove from Watchlist** on a title already saved. Either press writes the household's list through
  `POST` and `DELETE /api/ondemand/watchlist`, the same list the web page reads and writes, so a saved
  title survives a reinstall of the app and stands in the **Watchlist** rail the server already draws
  above the shelves; the rails are read again on the way back, so the shelf behind the page shows what
  was just saved. Proved by `android\gradlew.bat -p android :app:testTvDebugUnitTest`; not yet pressed on a
  television.
- **A Roku film's Options lists its audio and subtitle tracks.** Off first, then every subtitle the file
  carries and every audio stream, from `GET /vod/:id/tracks`; choosing one re-opens the film at the same
  place through `/vod/:id/hls/master.m3u8`, because a Roku draws no WebVTT sidecar and a progressive file
  gives it no track menu. The choice is kept for the next episode. The HLS door now honors `audio` and
  `subs` - `off`, an embedded text track's index, or `sidecar:<n>` - and encodes a file that would have
  direct-played when a track is asked for, since a copy cannot carry one. Proved by
  `node --test test/vod.test.js` and `node --test test/roku-client.test.js`; not walked on a Roku.

- **The Android TV app has the library**, so a Fire TV or Google TV box is no longer a guide and nothing
  else. The toolbar's **On demand** entry turns the guide's own screen into the catalog: a Home screen of
  rails with the hero above them, **Movies** and **TV Shows** as tabs stepped with rewind and skip, **See
  all** on the info key for the grid with its four orders and its filters, a film's page with **Play from
  beginning** or **Resume at 14:02**, and a series with its seasons and episodes. A file is served straight
  off the disk when the television can play it and remuxed or transcoded when it cannot, and the place you
  stopped is written every ten seconds - so a film started on the sofa resumes in the browser, and one
  started in the browser resumes on the sofa. **Back** walks one page at a time before it returns the guide.
- **A held OK on the TV opens the program's sheet**: poster, `S/E Â· subtitle`, times, year, certificate,
  genres, studios, plot and cast, with the actions the server has already agreed to - play from the
  beginning, resume, or go to the series. A short OK still tunes, and a starter-pack title with no servable
  file offers no button and says where it can be watched instead.
- **Skip Ads on the TV**: while an advert break is on air a semi-transparent pill sits in the banner and
  holding **OK** cuts the break for every television watching that channel. The pill is drawn from the
  server's own answer, so it cannot appear over a program, over a channel whose advert switch is off, or
  in the last two seconds of a break.
- The TV settings screen gains the server's **subtitle mode** (off, foreign speech or always, from the next
  program), which is the same setting the web UI's `C` key flips.

- **The Android TV app's On demand screen opens the library.** Every question the library asked went out
  with the server's address on it twice –” `http://192.168.8.227:8420http://192.168.8.227:8420/api/–¦` –” so
  the screen showed `For input string: "8420http"` and no rails. All three ask correctly now –” the grid, the
  rails and the stored place –” which also restores resume points: the place a film stopped at is read back
  instead of failing quietly, so **Resume at 14:02** and Continue watching fill in. A runtime the probe
  measured as a fraction of a second (`6087.518`) no longer stops the screen from decoding: the app reads
  whole seconds, and a series sums its episodes whole on the server. A library that cannot be read says why
  in a sentence –” the address it tried, and whether it answered –” instead of a message from the decoder.
- **The guide's toolbar keeps its own buttons on the screen.** A server that offers a channel group adds a
  chip per group, and past the row's width **On demand** and **Settings** were pushed off the right edge.
  The chips now take the width that is left and the two buttons keep theirs, with the focused chip scrolled
  into view.
- **The channel column is narrower**, so a short channel name no longer leaves a fifth of the screen empty
  beside it, and the programs gain the difference.
- **Back in the guide goes up to the filter chips** instead of hiding the guide from wherever the cursor is,
  so a viewer forty rows down is one press from the chips; one more press from the chips leaves the guide for
  the picture, and with nothing playing it is the twice-asking exit.
- The **container installs a named yt-dlp release** –” the same one the desktop installer pins –” and
  checks the file against a recorded digest before it runs it. Until now the image took whatever the
  project's newest release was on the day it was built, so two images a week apart could resolve a music
  channel differently and neither could say which build it carried. `packaging/versions.json` now holds
  the release and the two Linux digests, the build reads that row and refuses a file whose digest is not
  the one recorded, and a newer release cannot reach a channel merely by being newer.

- **A Roku film's Options lists its audio and subtitle tracks.** Off first, then every subtitle the file
  carries and every audio stream, from `GET /vod/:id/tracks`; choosing one re-opens the film at the same
  place through `/vod/:id/hls/master.m3u8`, because a Roku draws no WebVTT sidecar and a progressive file
  gives it no track menu. The choice is kept for the next episode. The HLS door now honors `audio` and
  `subs` - `off`, an embedded text track's index, or `sidecar:<n>` - and encodes a file that would have
  direct-played when a track is asked for, since a copy cannot carry one. Proved by
  `node --test test/vod.test.js` and `node --test test/roku-client.test.js`; not walked on a Roku.

- **The HLS film stream carries the access key into its playlists.** A player that logs in with `?key=`
  does not pass it on to what a playlist names, so on a server with a password the variant, the init
  segment and every fragment were refused; the master now names its variant with the key and the media
  playlist names each of its segments with it, as the live route already did. Proved by
  `node --test test/vod.test.js`.

- **The Roku's guide draws music and radio channels as a band of tracks.** Those rows now sort after the
  television ones and place one box per track on the band's own 24-pixels-a-minute scale, starting fifteen
  minutes back, so what has played, what is on and what comes next read as one line; a program whose
  track list has not arrived yet draws its half-hour box instead of nothing, and the hint under the grid
  says the rows are on another scale. A radio station's cover art, now-playing text, live waveform and
  lyric line are the server's own picture, which this channel plays like any other. Proved by
  `node --test test/roku-client.test.js`; the band has not been seen on a Roku.

- **The Roku offers the next episode when one ends.** The card names it **S2E3 - Title**, from the series
  page the episode was opened on, with **Play** and **X**; Play opens the next file through the verdict
  the server already answers, and X keeps the stopped picture. A film and the last episode of a series
  draw nothing, and nothing starts by itself. Proved by `node --test test/roku-client.test.js`; the card
  has not been seen on a Roku.

- **The Roku's settings screen carries Setup's two Channel assignment switches.** A title that fits several
  channels airs on every one of them or on the one whose tag is rarest, and the same film found in two
  libraries is kept twice, folded to one copy or folded to the folder copy - both are rows now, each
  writing its one key through `PUT /api/settings`, and the guide is read again after either because both
  change what the plan puts on air. Proved by `node --test test/roku-client.test.js`; not yet walked on a
  Roku.

- **The Roku's banner offers the next track on a music or radio station.** While a rotation airs a track
  with time left, the server's own answer about that channel draws **Next song** beside **Skip Ads**, and a
  held OK cuts every viewer of that channel to the next track through `POST /api/channels/:id/next`. Both
  pills read the airing answer - never a clock of the channel's - so a track that is already ending draws
  nothing, and a press the server refuses says why instead of leaving the old picture playing on. Proved by
  `node --test test/roku-client.test.js`; the pill has not been pressed on a Roku.

- **The Roku's library carries a search.** Up from the first shelf puts the cursor on the library's strip,
  where **Search** stands beside Home, Movies and TV Shows; its keyboard narrows the grid through the
  catalog's own `q` - title, show, genre, cast, plot and year, the same term the web box sends - and an
  empty answer says **Nothing matches**. **Clear**, or an empty field, puts the whole shelf back. Proved by
  `node --test test/roku-client.test.js`; not yet typed on a Roku.

- **The Roku's film page saves a title to the watchlist.** The page carries **Add to Watchlist**, and
  **Remove from Watchlist** on a title already saved. Either press writes the household's list through
  `POST` and `DELETE /api/ondemand/watchlist`, the same list the web page reads and writes, so a saved
  title survives a reinstall of the channel and stands in the **Watchlist** rail the server already
  draws above the shelves; the rails are read again on the way back, so the rail behind the page shows
  what was just saved. Proved by `node --test test/roku-client.test.js`. Not yet pressed on a Roku: the
  button and the rail wait on the owner's next sideload.

- **An update stops deleting the tools it downloaded.** Installing a newer build over an existing one deleted
  `resources\bin` - the encoder pair, `yt-dlp`, Piper and its voices - because electron-builder runs the
  previous build's uninstaller before it copies anything, and that uninstaller removes the install folder
  whole. Setup now sets that directory aside before the old uninstaller runs and renames it back once the new
  files land, on a silent update (`--updated /S`, which the app's own updater uses) and on the wizard alike, so
  the presets' skip-if-present checks find what is already there and fetch nothing; an uninstall still removes
  it, as `docs/ENVIRONMENT.md` says. Proved by `node --test test/installer-bin.test.js` and by a real
  install-update-install of a built setup in a temporary directory.

- **The Roku's guide carries the channel playing under it.** A guide that comes up over a live channel now shows
  the picture in its header window - right for the two Satellite looks, left for the rest - on the one `Video` node
  the channel plays on, moved and resized by one function rather than a second node a Roku scene will not keep. OK
  on a row still fills the screen, and Back from the chips returns to the whole picture. A box that will not resize
  a playing node gets the full screen back after eight seconds without a frame in the window, the guide preview
  stays off for that session, and `Settings > Guide preview` turns it off deliberately - the row lives in the
  device's own registry, not the server's settings. Not yet proved on a Roku: the build segment 136 hands over is what
  answers that. Proved by `node --test test/roku-client.test.js`.

- **A Plex server says how it stands, and one button rescans both sides.** Setup lists each Plex source with whether it
  answers and over which link, whether the token is still good, when its sections were last read, and how many items
  and sections it holds, and the same rows ride in `/api/status` as `plex`. A stopped server reads `not answering` with
  the reason instead of failing the page. `Rescan` asks Plex to refresh every section added here and then queues
  Videodyne's own scan of those libraries, returning before that scan finishes. Proved by
  `node --test test/api-docs.test.js test/mediaserver.test.js`.

- **A Plex film's trailers and featurettes air as adverts.** A film scan now reads `/library/metadata/{id}/extras`
  for up to twenty-five films and turns each extra into a ready `ads` row whose file is the extra's own part,
  addressed `ms://<source>/<part>` like an item: nothing is downloaded and no file appears in `config/ads`. The year
  rides in the title, so the decade match reads it, and re-reading a film inserts nothing new. The scheduler places
  them like any other spot, the broadcaster resolves the address when it airs, and removing one unlinks nothing,
  because the bytes are on the Plex server. Proved by `node --test test/plex.test.js test/archive.test.js`.

- **A Plex music library becomes radio stations.** Setup now offers a Plex `artist` section as a radio library, and
  the scan stores its tracks the way Navidrome already does - part key, artist, album, no season or episode - so
  `songKey` and the radio families build the genre and decade stations without a branch of their own. A track plays
  from its part URL with the token in the query and is never probed. A server whose only section is photographs
  still says it has no film, TV or music library. Proved by `node --test test/plex.test.js test/radiotracks.test.js`.

- **A Plex item is learned at scan time, not by probing it.** The scan now stores each stream's index beside its
  language, title, codec and default/forced flags, keeps `bitrate` and `videoResolution`, and files directors and
  writers in the cast map above the cast. A Plex item with an optimized version beside the original stores that
  one when `plexPreferOptimized` is on, which a relay link can keep up with. The broadcaster answers a media-server
  row from those facts and never runs ffprobe against its URL - a row with no facts is assumed to carry sound
  rather than airing silent - while a local file is probed exactly as before. A Plex subtitle is burned in from the
  item's own stream by index; the sidecar search is only for folder files. Proved by
  `node --test test/plex.test.js test/streams.test.js`.

- **A Plex collection or playlist becomes a channel.** The scan now reads `/library/sections/{key}/collections`
  and `/playlists`, and every member already stored becomes a channel of that source: `plex:collection:<id>`
  or `plex:playlist:<id>`, taking a number from the same 1000s block a Plex channel does. The channel carries
  `channels.manual=1`, so a re-plan rebuilds every other channel around it and leaves its number, name and
  members alone, and a collection emptied in Plex keeps its row at `item_count: 0` rather than vanishing. A
  server that does not answer either endpoint still scans its films. Proved by
  `node --test test/plex.test.js test/groups.test.js`.

- **A title's second channel and a library's second copy are settings.** Setup > Playback gains two rows:
  a film tagged Horror and Comedy airs on both channels by default, or - with *Airs on one channel only* -
  on the one whose tag is rarest, read as the lowest total seconds and tie-broken by key so a rescan makes
  the same choice. The same film found in two libraries is assigned twice by default, or once: *Assign one
  copy* keeps the copy that was scanned first, *Assign the folder copy* prefers a folder library over a
  media server. The copy that loses keeps its item row, so a rescan and a setting changed back both find it
  again. A value outside the two enums is ignored and the previous setting stays. Proved by
  `node --test test/overlap.test.js test/settings.test.js`.

- **Plex channels sit in a block of their own.** A channel built from a Plex source leaves the local bands
  for the 1000s - films 1000-1999, television 2000-2999, and a thousand per kind after that - and keeps the
  plain name of the folder channel it mirrors, so a `Horror` from a folder and a `Horror` from Plex are two
  entries, not one. The guide shows the server's name on a dim line under the channel and as a chip beside the
  group chips, and the tuner puts it in `tvg-name` and in a second `<display-name>` so a lineup can tell them
  apart. `channels.source_id` records the server. Proved by
  `node --test test/groups.test.js test/channelnames.test.js test/guide-shape.test.js`.

- **A Plex server is read from whichever of its addresses answers.** The account's connection list is
  walked local, then remote, then relay, and a network error or a server error moves on to the next
  address instead of spending every retry on the dead one; the address that answered is kept first for
  ten minutes, so a scan pays the walk once rather than once per page. A Plex library therefore scans
  and schedules from outside the LAN, and the sign-in itself reaches the server the same way. Adding a
  server already stored at a second address now updates that row and joins its connection list
  instead of answering `409`, so one machine stays one source with both of its addresses. A new
  `GET /api/sources/:id/check` answers `{reachable, link, ms}` - which address a scan would use right
  now, and whether the token is why it cannot - and a scan reports the link it used. Proved by
  `node --test test/plex.test.js test/mediaserver.test.js`.

- **Fictional network marks regenerated through Calotype and duck-ai-api.** Every brand a roster
  names now ships a mark drawn from its prompt in `docs/network-art.md` through Calotype's
  duck-ai-api engine, and `public/networks/SOURCE.json` records each file's stem, engine, prompt
  and date. A shipped PNG with no manifest row, or a row naming another engine, fails
  `node --test test/network-art.test.js`.

- **Tiles without a poster show the title and year.** An On Demand tile with no `posterId`, or
  whose thumbnail fails to load, now swaps the image for the title and year centered in the same
  2:3 box instead of leaving an empty or collapsed slot; the guide info card's poster slot does the
  same, and a year is omitted when unknown. The fallback uses the existing On Demand colors and
  fonts. Proved by `node --test test/ondemand-view.test.js`.

- **On Demand tiles load cached thumbnails.** The tiles ask for `GET /api/art/:id?w=240` instead of
  streaming the full poster file, and the server renders one 240 or 480 px JPEG per item into
  `<config>/covers/thumbs/<id>-<w>.jpg` with ffmpeg, answers an `ETag` and a seven-day `max-age`,
  and reuses the file until the source poster's mtime changes. A resize that fails falls back to the
  original poster. The hero and info card keep the original. `docs/API.md` documents the parameter and
  `docs/notes/ondemand-poster-load-2026-12.md` records the measured improvement.

- **Streaming-service logos resolve when the catalog duplicates them.** The tv-logos catalog lists
  several streaming services both under `misc/media` without a suffix and under a country folder
  (`misc/media/disney-plus.png` beside `disney-plus-us.png` and `disney-plus-uk.png`), and the
  country-ambiguity rule treated those bases as unmatched. A suffix-less `misc/media` entry now wins
  when a base is otherwise ambiguous, so Disney+, HBO Max and Paramount+ download their logo; a base
  that exists only in two country folders with no country hint stays unmatched, and the alias and
  parent tables are unchanged. Proved by `node --test test/logo-download.test.js`.

- **Unmatched station logos fall back to a parent network.** `matchLogo` adds the measured spelling
  aliases (`ABC (US)` -> `abc-us.png`, `CBS` -> `cbs-logo-white-us.png`, `History Canada` ->
  `history-channel-ca.png`, `Sky Atlantic (UK)` -> `sky-atlantic-uk.png`, `TNT (US)` -> `tnt-us.png`)
  and a small parent table (`CBS All Access` -> `cbs`, which resolves through the alias to
  `cbs-logo-white-us.png`; `Amazon Freevee` -> `amazon`; `ITVX` -> `itv`; `Space` -> `ctv`), tried
  only after every direct spelling misses and carrying `via: 'parent'`. An unlisted name and a base
  in two countries without a country hint stay unmatched. The job status counts parent matches as
  `parent` beside `added`, Setup's logos panel reports them, and `docs/CHANNELS.md` and
  `docs/API.md` describe the fallback. Proved by `node --test test/logo-download.test.js`; the
  measurement is `docs/notes/logo-misses-2026-12.md`.

- **Station logos download again.** The logo job asked GitHub for `contents/united-states` and
  `main/united-states/...`, but the country folders sit under `countries/`, so every listing 404ed
  and each run failed with "could not reach tv-logos". The folders now carry their repository path
  (`countries/united-states`, `countries/united-kingdom`, `countries/canada`, `misc/media`) for both
  the listing and the raw file, and the index cache version is 3. Proved by
  `node --test test/logo-download.test.js`, whose fetcher serves the real paths and answers 404 to
  the old ones.

## [0.7.1] - 2026-12-24

- **The 0.7.0 setup installs again.** The Full / Lite presets declare NSIS install types, and NSIS
  then left electron-builder's own `install` section (it carries no `SectionIn`) out of every type:
  the wizard ran through its pages and copied nothing, so neither a manual install nor **Restart and
  update** replaced the app. `customInit` now keeps that section selected and a components-page hook
  re-sets it after an install-type change (#386). Proved by `node --test test/desktop-release.test.js`.
- **Plex signs in with a code instead of a pasted token.** Setup > Libraries > Plex gains **Sign in to
  Plex**: the server asks plex.tv for a strong pin (`requestPin`), shows the code and the
  `app.plex.tv/auth` link, polls until the viewer authorises it (`pollPin`), then stores one source
  whose `conns` lists the account's server connections - local, remote and relay - from
  `plex.tv/api/v2/resources` (`resources`); the token stays on the server and no response body
  carries it, and `conns` is stripped like the token. A plex.tv that cannot be reached leaves the
  token field as the fallback. Routes: `POST /api/sources/plex/pin`, `GET /api/sources/plex/pin/:id`,
  `POST /api/sources/plex/claim`; `sources.conns` is an additive column in `SCHEMA` and `migrate()`.
  Proved by `node --test test/plexauth.test.js test/api-docs.test.js`.
- **The Windows installer check is one command.** `node tools/installer-check.mjs` rebuilds
  `desktop/dist/Videodyne-Desktop-<version>-win-setup.exe`, records its sha256 and the two install
  folders in `desktop/dist/installer-check.json`, and prints the Full and Lite walkthrough for the
  owner; `--verify` reads the record after the two installs and exits 0 only on the recorded setup
  hash, the Full tree's pinned pieces and a Lite tree with none, printing the note line to record;
  `--self-test` proves the staged record and fixture trees without electron-builder. Proved by
  `node --test test/installer-check.test.js`.
- **The shipped dependency lock is clean on `npm audit`.** Nine packages resolve to their fixed
  releases inside the ranges `package.json` already declares - `minimatch` 11.0.22, `semver`
  7.8.6, `glob` 14.0.9, `fast-xml-parser` 5.12.2 and the helpers beneath them - so the four
  audit findings (one high, three moderate) are gone and `THIRD-PARTY.md` lists the resolved
  versions. No declared dependency or `engines` field changed. Proved by `npm audit` and
  `npm test`.

- **The live HLS playlist now publishes every audio track as a rendition.** Each run writes one
  video variant and one AAC rendition per audio stream with `var_stream_map`, rendition 0 the track
  `choose()` picked, and `/live/:id/index.m3u8` is a master playlist whose `EXT-X-MEDIA` entries point
  at `?r=a0`, `?r=a1` and so on beside the video at `?r=v`; every rendition's segments are trimmed on
  the same schedule. Proved by `npm test` (`test/live-renditions.test.js`).
- **Five Signature packs leave the shelf instead of airing as stubs.** `roy-rogers`, `cisco-kid`,
  `annie-oakley`, `one-step-beyond` and `open-movies` cannot reach 15 programs and 8 hours from the
  public-domain and Creative Commons material the archive holds; their modules, ids and rows stay on
  disk and an install that already added one keeps airing it, while `PACKS` no longer offers them to
  fresh installs. Proved by `npm test`.
- **Eight Signature packs now fill an evening.** `screwball`, `midnight-gothic`, `matinee`,
  `lone-star-westerns`, `slapstick`, `cliffhanger`, `robin-hood` and `sherlock-holmes` each carry at
  least 15 programs and 8 hours of public-domain films, shorts or episodes, so the shelf no longer
  offers a stub; `node tools/starter.mjs --pack <id>` resolves every row against archive.org. Proved
  by `npm test`.

## [0.7.0] - 2026-12-23

### Added

- **The Diagnostics Font row installs the caption font.** A missing caption font gains an **Install** button from `GET /api/tools` beside its row, fetching the pinned DejaVuSans-Bold into `<config>/fonts` and adopting it as `cfg.fontFile` without a restart, so the broadcaster, streams and server readers pick it up. The rarest fix of the four, because the container ships `fonts-dejavu-core` and Windows has `arialbd`. `public/app.js`, `docs/ENVIRONMENT.md`, `test/setup-tools-buttons.test.js`. Proved by `npm test`.
- **The Diagnostics ffmpeg install re-probes the filters and the encoder without touching a channel on air.** After the encoder pair lands, `probeFilters()` reads the new build's filter list and `detectHw()` re-runs the configured encoder mode, so `caps.drawtext` and `hw.active` follow the pair just fetched while a channel already on air keeps the binaries it started with. A tar that cannot read the `.tar.xz` leaves the error on the `ffmpeg` row and nothing half-extracted. `src/server.js`, `public/app.js`, `docs/ENVIRONMENT.md`, `test/tools-install.test.js`. Proved by `npm test`.
- **A missing yt-dlp points at the Setup > Diagnostics button before the env var.** The scan's error sentence names the button that fetches the pinned build first and `YTDLP_PATH` second, so the remedy starts on the page that draws the press. `src/youtube.js`, `test/youtube.test.js`, `docs/ENVIRONMENT.md`. Proved by `npm test`.
- **The phone steps channels with a swipe in fullscreen.** An up swipe tunes the next channel and a down
  swipe the previous one, wrapping at both ends and leaving the channel alone for a drag shorter than 48
  dp; the step is the TV's up/down rule over the filtered channel list, and a film playing ignores the
  gesture. Proved by `gradlew :app:testPhoneDebugUnitTest :app:assemblePhoneDebug`.
- **First-class playback in the On Demand player.** The transport gains playback speed (0.5x to 2x, keeping its setting through a pause), a next-episode countdown that starts the next episode at zero with Play now and Cancel, and a Resume / Play from beginning prompt for a partly-watched title; the chosen audio, subtitle and speed carry into the next episode. New keys are in the film table (`<`/`>`, `n`, `x`, and Enter/Escape for the prompt and countdown). Proved by `npm test`.
- **Subtitle and audio track selection in the On Demand player.** `GET /vod/:id/tracks` lists sidecar `.srt`/`.vtt` subtitles and embedded text streams plus the audio tracks, `GET /vod/:id/subtitles/:source/:index.vtt` serves any of them as WebVTT, and the player's **CC** menu attaches a chosen subtitle as a `<track>` (Off removes it). `GET /vod/:id/stream` now takes `audio=` for the chosen audio stream and `subs=off` to stop burning the default subtitle when the client draws the track itself. Proved by `npm test`.
- **A household watchlist on the On Demand screen.** `GET /api/ondemand/watchlist?viewer=`, `POST` and `DELETE` save and remove titles, the list is folded into `/api/ondemand/rows` as a **Watchlist** rail on Home, Movies and TV Shows, and a film or episode page has an Add/Remove Watchlist button. A request that names no viewer saves to the household (`house`) list, while an explicit `viewer=` keeps a separate list; the `watchlist` table persists it across restarts. Proved by `npm test`.
- **A film, series and episode page shows the metadata the scanner stores.** The title pages draw
  rating, certification, runtime, genres, studios and cast, a rail of titles sharing the first genre,
  and each episode row its plot and rating; `GET /api/shows/:id` now names `cast` and `runtime` and
  carries each episode's `cast`. Proved by `npm test`.
- **The On Demand library has a search box.** `GET /api/ondemand?q=` matches a title, show title,
  genre, cast name, plot or year case-insensitively, a term survives a sort or page change, and an
  empty answer says **Nothing matches**. Proved by `npm test`.
- **A Music band under the guide's grid draws a track list per song for music and radio channels.**
  The band sits below the grid on its own 24 px per minute scale with 15-minute ticks and a nowline,
  one box per song from the guide API's `trk` list, falling back to the half-hour entry when a
  channel has no track list in the window. A box opens the card for the half hour that holds the song,
  and the grid above keeps its 5 px per minute scale and 30-minute ticks. Proved by `npm test`.
- **Next song cuts a music or radio rotation channel to its next track.** The player offers **Next song** beside Skip Ads while a rotation track airs with at least two seconds left, `GET /api/channels/:id/airing` gains `canNext`, and `POST /api/channels/:id/next` cuts the channel for every viewer while the guide refreshes after the cut. Proved by `npm test`.
- **Twelve more marathon brands join the franchise channels.** *Tradecraft*, *Precinct*, *Vault*,
  *Behemoth*, *Paradox*, *Apex*, *Hive*, *Castle Rock*, *Treasure*, *Outbreak*, *Machine* and *Pixar*
  are inferred from the same anchored title patterns - and, for Pixar, a studio credit - with their
  numbers reserved at 206/409 through 239/442; the first four brands keep the numbers they had.
  Proved by `npm test`.
- **Paid-plan pricing, relay cost and licensing options are recorded in one page.**
  [docs/PAID-PLANS.md](docs/PAID-PLANS.md) summarizes Plex, Emby and Jellyfin pricing, Paddle and
  Stripe Managed Payments as merchant of record, relay egress at about 1.35 GB per viewer-hour, and
  the Ed25519 key design, with the 2026-12-21 brief as its source. Proved by
  `dir /b docs\PAID-PLANS.md | findstr . >nul` and `npm test`.
- **Remote on-demand playback negotiates an HLS ladder under the upload budget, while LAN keeps the
  original.** The verdict names `network`, `uploadCapKbps` and the chosen `rung`; a remote answer uses
  80% of the `uploadMbps` setting (10 by default) as its budget and serves `/vod/:id/hls/master.m3u8`
  with 6-second fMP4 segments at a rung from 1080p/6 Mbps down to 480p/1.5 Mbps, while a LAN client
  still fetches `/vod/:id/file`. Proved by `npm test`.
- **A moved file keeps its item id, channel membership and watch state.** The scanner stores a cheap
  `content_hash` (size plus the first and last 64 KiB) for new or touched same-size files and marks
  vanished rows `missing_since`; a rename relinks the missing row by hash, and a deleted file is
  removed only when a later scan confirms it is still missing. Proved by `npm test`.
- **A Plex/Jellyfin provider id in a film or show name is read without a remote lookup.** The scanner
  stores `tmdb`, `imdb` and `tvdb` ids in `items.provider_ids`, taking them from the `.nfo` first and
  from `Film (2020) {tmdb-123}`-style folder and file names as the fallback, then strips the tag before
  deriving the title and year. Proved by `npm test`.
- **On-demand playback names why a file is transcoded, and follows the client's own profile.** The
  browser sends its container, codec, height, bitrate and subtitle capabilities to `/vod/:id/verdict`
  and `/vod/:id/stream`; the answer carries `transcodeReason` (`container`, `codec`, `resolution`,
  `bitrate` or `subtitle`) for a non-direct play and `null` for direct, and the same reason reaches
  the server log. Proved by `npm test`.
- **Safari on a phone plays live channels natively and can send them to AirPlay.** The web player prefers
  the element's native HLS where `canPlayType` accepts it, falls back to `webkitEnterFullscreen()` when
  element fullscreen is absent, and exposes AirPlay with `x-webkit-airplay="allow"` and the Remote
  Playback API. The on-device Safari checks are documented in `docs/CLIENTS.md`. Proved by `npm test`.
- **The standalone phone layout clears the notch and home bar.** The viewport covers the screen
  (`viewport-fit=cover`), the header, toolbar and bottom bar pad with `env(safe-area-inset-*)`, the
  page uses `100dvh` over the `100vh` fallback, and a narrow-screen rule stacks the phone layout with
  touch-sized controls. Proved by `npm test`.
- **The web UI installs on a phone as a standalone PWA.** A web app manifest served as
  `application/manifest+json`, 180/192/512 px icons, a theme-color meta and an Apple touch icon let
  Safari's Add to Home Screen open Videodyne in its own window with the icon and title. Proved by `npm test`.
- **A privacy policy, and the Windows signing status on the download path.** [docs/PRIVACY.md](docs/PRIVACY.md)
  states what the server, desktop app and clients store locally and which outbound requests the code can
  make, checked against the source. The README and `desktop/README.md` now state the Windows installer's
  signing status. Proved by `npm test`.
- **The dependencies shipped in the server payload and desktop app are listed with their licenses.**
  [THIRD-PARTY.md](THIRD-PARTY.md) is generated from both lockfiles by `node scripts/notices.mjs`, and
  `node scripts/notices.mjs --check` fails when the page is stale or a package names no license.
  Proved by `node --test test/notices.test.js`.
- **The Windows installer and the headless deb ship `LICENSE`, `NOTICE` and `THIRD-PARTY.md`.**
  `packaging/prepare.cjs` stages the three into the desktop payload, `packaging/build.mjs` adds them to
  the headless deb under `/usr/lib/videodyne/`, and a missing one is named before the build proceeds.
  Proved by `npm test`.

### Changed

- **The phone's player carries one bar.** The transport a tap draws is the only bar over the picture,
  in the windowed pane and in fullscreen alike; the always-on strip under the faded transport is gone,
  and a channel step re-arms the transport for its four seconds so the number and name are read on the
  change and the picture is bare again after it fades. Proved by
  `gradlew :app:testPhoneDebugUnitTest :app:assemblePhoneDebug`.
- **The Windows setup's install options are the standard components page.** Full still pre-selects all
  three optional pieces, Lite none, and Custom opens the module list with a description box, matching the
  wizard's own header, font and spacing; the picks install the same files as before. Proved by `npm test`.
- **The guide API carries track times for music and radio programs across the music band's window.**
  `/api/epg` includes `trk` for music and radio programs overlapping one hour before to three
  hours after now, capped at 64 tracks per entry. Proved by `node --test test/guide-shape.test.js`.
- **The Android apps build against and target Android 16 (API 36).** `compileSdk` and `targetSdk` move
  from 34 to 36 to meet the Play Store's target requirement, while `minSdk` stays 25 so the Fire TV
  Stick 4K on Android 7.1 still installs (#173). Proved by `gradlew :app:assembleTvDebug
  :app:assemblePhoneDebug :app:testTvDebugUnitTest :app:testPhoneDebugUnitTest`.
- **Windows installers are unsigned after the SignPath Foundation rejected the application.** The
  SignPath Foundation application was rejected on 2026-12-22, so Windows installers are unsigned and
  no SignPath certificate or signing job is used. The README and `desktop/README.md` now state that
  Windows installers are unsigned and SmartScreen may ask you to click **More info**, **Run anyway**.
  Proved by `npm test`.

### Fixed

- **Paired devices are named by the client's own model.** The Android app sends `Build.MODEL` and a
  Roku its `roDeviceInfo.GetModel()` as the `name` in its pair body, so **Setup > Access > Paired
  devices** shows the set's name instead of `okhttp/4.x`; the server already took an optional `name`
  and an older client still pairs unnamed. Proved by `node --test test/android-pair-confirm.test.js`.
- **The Windows setup's optional downloads retry, time out, and explain a failure instead of leaving
  half an install.** FFmpeg-Builds pruned the 2026-11-28 daily tag (it answered 404), so the encoder pair
  is pinned to the retained month-end `autobuild-2026-11-30-12-45` build in `desktop/ffmpeg.js` and
  `src/tools.js`; INetC now has connect and receive timeouts, retries once automatically, keeps every
  failure reason for the summary, and copies a Piper voice only after both halves verify. A Diagnostics
  install retries a failed fetch and places nothing until every piece is downloaded and verified. Proved
  by `npm test`.
- **The Setup screens answer a remote's D-pad.** Up and Down move between the dialog's rows, Left and Right
  move inside one row, Return or Enter activate the focused control, and Escape closes the dialog; the
  focused control draws a visible ring, and a text field keeps the machine's keyboard and says so in the
  dialog instead of swallowing the press (#220). Proved by `test/keymap.test.js` and `npm test`.
- **A media-server program keeps its sound when the server's stream probe fails.** Scans store Plex and
  Jellyfin/Emby stream facts (audio tracks, subtitles, codecs) on each item, and the broadcaster uses them for
  `ms://` airings instead of probing the part URL over HTTP; a row with no stored facts still probes, and local
  files are unchanged. Proved by `npm test`.
- **The Android lint tasks pass without a lint workflow.** The three `RestrictedApi` errors on
  `MainActivity.dispatchKeyEvent` are suppressed with the reason written beside the override; the guide,
  player and sheet still route every remote key through `AppVm.onKey`. The touch-first phone build
  declares no leanback feature, so lint no longer reads it as a TV app and demands a
  `LEANBACK_LAUNCHER`. Proved by `gradlew :app:lintTvDebug :app:lintPhoneDebug`.
- **docs/API.md groups the channel routes with the guide and the HDHomeRun XML routes with the tuner.** The
  two headings that existed for an upstream patch are gone, every tuner row names its method, and
  `test/api-docs.test.js` no longer treats a bare path as a GET. Proved by `npm test`.
- **The badge check reads CRLF checkouts as current.** `scripts/badges.mjs` normalizes CRLF before comparing, so a Windows checkout no longer reports every committed SVG stale; the suite now checks a CRLF copy. Proved by `npm test`.
- **The remaining Setup hints and comments name Access.** Three desktop comments, the Roku pairing note, two
  server comments, and the broadcaster and streams announcement comments now point at Setup > Access or
  Setup > Presentation; the Setup dialog gate reads desktop/, roku/source/ and src/ beside Android. Proved
  by `npm test`.
- **The guard passes on the test suite's fixtures and case nesting.** The devices API test generates
  its fixture password at runtime, and the three cases in the desktop release and packaging tests sit
  at the top level so Node 22 runs them. Proved by `rundown guard` and `npm test`.
- **The README's On Demand status row names the phone app.** The phone draws the same
  `GET /api/ondemand/rows` rails as its Library tab; the poster Home screen remains the web UI's.
  Proved by `npm test`.
- **ARCHITECTURE.md and ENVIRONMENT.md point at the lines that carry what their sentences name.**
  The environment table's `VIDEODYNE_CONFIG` row opens `config.js:121`, the height and bitrate rows name
  `db.js:297` beside `streamHeight`, the host rows cite `config.js:127` beside the listen, and the
  channel-lifetime section points at `broadcaster.js:131` for `Broadcaster`. Proved by `npm test`.

## [0.6.4] - 2026-12-21

### Added

- **The end of an episode offers the one after it.** When an episode played in the browser reaches its end, a
  card over the picture names what comes next –” `S2E3 Â· Title` –” with **Play**, which starts it at 0:00, and
  **X**. The next one is the neighbour in the series' own order, so a season boundary is the next season's
  first episode and the last episode of the last season draws nothing; a film draws nothing either, and
  nothing plays by itself. `public/ondemand.js`, `public/app.js`, `public/style.css`. Proved by
  `test/ondemand-view.test.js`.

- **The advert on air can be screened from Setup > Diagnostics.** While a channel plays, the tab names the
  spot this window's own picture is on –” its channel, how long it has been running and the level it airs at,
  with a pause leaving it on the spot you stopped on –” and offers two presses. **Quieter** takes 3 dB off that
  spot for every future airing, down to âˆ’24 dB; **Remove from the pool** takes it off every channel's breaks
  and deletes the file, behind a confirm. Both apply from the spot's next airing, so nothing is downloaded and
  nothing is re-encoded, and both are written to `ad_actions` with the title, the source and the channel, where
  the row outlives the spot. The picture is read from the channel's own encoder, so the panel follows what is
  on screen instead of what the guide says. `src/broadcaster.js`, `src/scheduler.js`, `src/adreview.js`,
  `public/app.js`. Proved by `test/ad-review.test.js` and `test/setup-dialog.test.js`.

- **Setup > Access lists the devices that are paired, and un-pairs one at a time.** Each app that redeemed a
  pairing PIN is a row now: the name it was given (editable), the kind its user-agent names, when it paired,
  when it last asked for something, the address it asked from and the channel it is watching, with Remove -
  which closes that device on its next request and touches no other row. The key a pairing hands out is the
  device's own, never the shared one, and Diagnostics names the device behind a viewer instead of counting
  one. The shared access key is still issued and still accepted, so IPTV players, the tuner and every app
  paired before this version keep working, and **Make a new key** still un-pairs them all. A paired device
  cannot read, rename or remove the list: that is the owner's. `src/devices.js`, `src/auth.js`. Proved by
  `test/devices-api.test.js` and `test/auth-pair.test.js`.

- **Three playlist rotations join the music-video offer, as channels of their own.** *Night Out*,
  *Tripping* and *Chilling* are YouTube playlists read at scan time and played as they air, so nothing is
  downloaded and no disk is used. Each is added as a channel of its own in the 5xx band, under the Music
  Videos chip and under Custom, rather than as more videos on Strobe, Sublevel and Haze: the row names the
  channel, its genre still comes from the family those brands carry - `electro`, `dubstep`, `dream pop` -
  and a channel of that name is what the Add button builds. The three are added once on the upgrade that
  brings them, so they are in the guide when you open it, and a removed one stays removed; the other 28
  rows still wait for Add. The offer is 31 rows over the roster's 28 tags. `src/music.js`. Proved by
  `test/music.test.js`.

- **Route E's relay can be built by an apply instead of a console tour.** [`docs/relay/`](docs/relay/README.md)
  is an Oracle Cloud stack: one apply creates the virtual cloud network, the internet gateway, a public
  subnet, the security list that admits `8443` and `51820`, an always-free Ubuntu 24.04 instance, the
  WireGuard tunnel and the nginx forwarder, and a reserved public IPv4 that does not move when the
  instance is stopped. The console trap it removes is named in [REMOTE.md](docs/REMOTE.md) *Route E*: the
  public-IP field stays disabled until a public subnet exists. Nothing in the stack carries a
  certificate or a Videodyne key - TLS still terminates at home, so the relay holds ciphertext only. The
  first bill was read back the way the route was priced: a `$6` Basic droplet and 340,248,524 bytes
  through the tunnel after fourteen minutes - 0.34 GB of the 1,000 GiB allowance, so the estimate in
  [REMOTE.md](docs/REMOTE.md) *What it costs* is confirmed rather than corrected.

### Changed

- **The channel table pages and filters instead of drawing every row.** Setup > Channels draws the channel list
  100 rows at a time behind **Show more**, filters by kind (All, Movies, TV, Music, Radio, Live), *Empty only* and
  *Disabled only* beside the search, and its **Enable shown** and **Disable shown** buttons act on the rows drawn.
  `public/app.js`, `public/style.css`. Proved by `test/setup-dialog.test.js`.

- **Setup > Channels opens on five sections, not one long column.** Signature packs, Music channels, Live,
  Custom channel and All channels are collapsed sections, each carrying the count of what it holds, with a
  chip row above them that opens the one it names and scrolls to it. The channel table is not drawn at all
  until **All channels** is opened, the form for a channel of your own sits behind **New channel** with its
  title list height-capped, and the sections you close are the ones you find closed next time - per browser,
  since that is where the view is kept. `public/app.js`, `public/style.css`. Proved by
  `test/setup-dialog.test.js`.

- **An empty channel says why it is empty.** A channel with nothing in it drew a bare `0`, and four different
  faults produced it: a stream the health pass found dead (`stream down since –¦`), a source you switched off
  (`library off`), a source scanned but never probed (`every item unprobed`), and a source with nothing
  scanned into it (`nothing scanned in its genres`). Setup > Channels now carries the sentence in the Items
  cell, Diagnostics repeats the last one under Right now, and `GET /api/channels?all=1` publishes it as `why`
  on the row - computed from what the planner and the health pass already wrote, so no column, no route and
  no client change is needed for anything that ignores it. `src/channels.js`, `src/server.js`,
  `public/app.js`. Proved by `test/channel-why.test.js`.

- **A `-rc` tag publishes a build to try, without claiming the release slot.** `desktop-v0.6.0-rc1` lands as
  a pre-release and leaves GitHub's Latest slot on the last whole version, while a plain `desktop-vX.Y.Z`
  still publishes a full release and takes it. An installed copy finds either one, so a build can be tested
  before it is handed out. `.github/workflows/desktop.yml`, proved by `test/desktop-update.test.js`.

- **Removing an advert no longer leaves its file behind.** The unlink now waits out a spot that is
  still airing and retries, instead of failing in silence on Windows with the row gone and the file
  orphaned. The removal is also written to a new `ad_actions` table that keeps the title and the
  source of what it names, so the record outlives a spot taken out of the pool.
  `src/ads.js`, `src/db.js`. Proved by `test/ad-review.test.js` and `test/db-schema.test.js`.

### Fixed

- **The Setup screens answer a remote, and the Roku's labels sit in boxes that hold their font.** The Setup
  dialog now walks from the D-pad: Up and Down move between its declared rows, Left and Right move inside one,
  Return or Enter presses what is focused and Esc closes it, and the focused control carries a visible ring. A
  text field keeps the machine's keyboard and says so in the dialog instead of swallowing the press (#220). On
  the Roku, every label box in the library, settings and sheet screens now takes `lineFor()`'s height for its
  font request, so no heading, plot, cast line or hint is clipped; the stacks whose pitch moves with a box moved
  with it (#232). `public/keymap.js`, `public/app.js`, `public/style.css`, `roku/source/`. Proved by
  `test/keymap.test.js` and `test/roku-client.test.js`; the picture on the television is the owner's read.

- **The README badges now follow the derived states the badge writer publishes.** `scripts/badges.mjs`
  read each platform's hand-written `state` instead of the `states` map `badge update` derives from
  the slice fold and release tags, so a platform whose derived state moved left its badge on the
  old color. The renderer now reads `states` first and falls back to the entry's own state;
  `node scripts/badges.mjs --check` and `test/badge.test.js` prove the committed entry and its six
  images agree. `scripts/badges.mjs`, `test/badge.test.js`.

- **The Android apps say a name lookup failed instead of calling the server unreachable, and the tick only confirms a connection that worked.** `Api.describe` now names an `UnknownHostException` ahead of its catch-all, giving the hostname and saying this network could not look it up; the guide's load error now uses that same sentence rather than building one from the raw throwable. The settings confirmation reads the server a successful request reached, not the saved address, so a device that has never reached its server shows no `âœ“ Connected to` line. `android/app/src/main/java/com/videodyne/Api.kt`, `AppVm.kt`, `Pairing.kt`, `android/app/src/tv/java/com/videodyne/ui/Screens.kt`, `android/app/src/phone/java/com/videodyne/ui/PhoneScreens.kt`, `docs/CONNECT.md`, `docs/REMOTE.md`. Proved by `ApiTest` and `PairingTest` on the JVM and `test/android-pair-confirm.test.js`.

- **A renewed certificate is served without restarting the server.** The pair was read once at start-up, so a
  renewal that replaced both files in place left the HTTPS door serving the old certificate - and
  `GET /api/status` and Setup > Access reported the days counted on the first day - until someone restarted the
  app by hand. The pair is now read again every minute: a changed pair goes to the listener, and the next
  connection is served it, while a pair caught half-written (a moment in every renewal) keeps the certificate
  already serving and says so once in the log instead of taking the door down. The days left are counted from
  the certificate's own date each time a screen asks, so a server up for a month cannot report the number it
  read on its first day. `src/tls.js`, `src/server.js`, `src/network.js`. Proved by `test/tls.test.js` and
  `test/network.test.js`.

- **A rewound or paused Android channel stays where it was put, and a kept film remembers its place.** The live
  player's speed controller plays a picture behind its 12 s target at up to 1.2x to close the gap, which quietly
  walked a rewind back to live - a 30 s step in about two and a half minutes, and a five-minute pause in about
  twenty-five. Media3 1.4.1 refuses a changed live configuration in place (the item would re-prepare and
  rebuffer), so the player's speed control is `LiveSpeed`, which closes the band to 1x while the viewer holds the
  picture behind the edge and arms it again on the return to live (#305). A kept film's place was written to the
  device index only when its transfer started, so a film played with the server off resumed at the beginning; the
  index row now moves beside the server report every ten seconds and on leaving, and the kept tile draws the new
  place (#261). `android/`. Proved by `LiveRulesTest.kt` and `DownloadMathTest.kt` on both flavors.

- **A phone that changes network no longer keeps the answer it got on the old one.** Both Android apps asked
  for the server's name when a screen loaded and nowhere else, so a phone that joined a Wi-Fi network, landed
  on mobile data, or came up before a tunnel kept the resolver's answer from before and read it as a server
  that was down - which is why `docs/REMOTE.md` section 3 ended by telling the reader to close and reopen the
  app, in a document, because the app could not do it itself. A default-network callback now rebuilds the
  client when the device moves and the next request resolves the name again; an address that is a literal is
  left alone, and the network the app started on is not a move. The five hints that still named
  **Setup > Settings** and **Setup > Network** - the key, address, pairing and `409` sentences, on both
  flavors - now name **Setup > Access**, the screen they became. `android/`. Proved by
  `android/app/src/test/java/com/videodyne/NetWatchTest.kt` and `test/setup-dialog.test.js`.

- **Setup > Diagnostics now names the advert on air.** The Adverts on air block polled before the render
  attached it, so its first check saw `isConnected` false and cleared the interval it had just started;
  the section stayed on `nothing is playing in this window` and the two presses never enabled. The first
  poll now waits for the block to be attached, and the poll still stops when the dialog closes.
  `public/app.js`. Proved by `test/ad-review-panel.test.js`.

- **An empty entry in `VIDEODYNE_BROWSE_ROOTS` no longer becomes the folder the server was started in.**
  The list is trimmed before each entry is resolved, so `/mnt,/media,` names the two roots it names and
  nothing else, and commas alone name nothing at all; `path.resolve('')` used to turn the hole into the
  process's own working directory, and the empty check ran after the resolve, too late to drop it.
  `src/config.js`. Proved by `test/config-platform.test.js`.

- **The tuner plays the channel on the address the server was started on.** `/auto/v<number>` remuxes the
  channel through an internal dial of its own, and that dial was hardcoded to `127.0.0.1`: with
  `VIDEODYNE_HOST` set to one interface's address nothing answers on loopback, so the client that asked was
  handed a refused connection and an empty stream. The dial follows the bind now - loopback for a wildcard,
  the address itself for a specific bind, bracketed when it is IPv6 - and still not the request's own
  `Host`, which would send a server behind a tunnel out through its own public name to reach itself.
  `src/iptvout.js`. Proved by `test/xmltv.test.js`.

- **A name on a server that answers on IPv6 follows the address too.** The provider takes the family from
  the field name, so an address with a colon is posted as `ipv6` rather than `ip`, where it left the name on
  the old v4 record while the log line said it had pointed it. `GET /api/network` lists the machine's global
  and unique-local IPv6 addresses as `lan6`, bracketed in the URL, and Setup > Access draws them under the
  v4 rows; link-local and loopback rows stay out, because nothing can dial one without a zone id. A house
  with no v4 address outside itself sets `VIDEODYNE_ECHO_URL=https://api64.ipify.org` to be told its v6 one.
  `src/network.js`, `public/app.js`. Proved by `test/network.test.js`.

- **A stalled voice download no longer hangs the install, and a downloaded voice is pinned and checked.**
  `installVoice` now fetches each catalog voice from one pinned commit of `rhasspy/piper-voices` instead of
  a floating ref, and checks the model's sha256 before the bytes are renamed into place, so a replaced or
  intercepted upload cannot become a model the server loads. The fetch is bounded like every other outbound
  request in the tree: a timeout ends a stalled connection, a size cap stops a runaway body, and a failed
  install clears `installing` and names its reason on the row instead of staying "installing" forever.
  `src/tts.js`. Proved by `test/tts.test.js`.

- **A citation that names a symbol in parentheses is held to that symbol now.** The suite read one shape,
  the backticked name, so `packaging/prepare.cjs` could write `main.js:565-568 (startEmbedded)` and a
  parenthesis beside the number only had to sit on a line that was not blank - which is how the same
  sentence pointed at that function more than a hundred lines above its declaration and stayed green
  (#270). A new case plants that citation on today's `desktop/main.js` and expects the refusal, and the
  scan accepts the line the pre-flight names; remove the parenthesized form and the case fails. The eight
  `src/db.js` citations #297 lists were read against the file: seven land where they say, and
  `docs/ARCHITECTURE.md`'s schema range now ends on the schema's own closing line, not two lines past it.
  `docs/DEVELOPMENT.md` §4 states the second shape. `test/doc-anchors.test.js`, `docs/DEVELOPMENT.md`,
  `docs/ARCHITECTURE.md`.

- **The reference pages point at the code that does what they describe.** Twenty-six of the thirty-three
  `server.js` citations across ten documents had drifted off the line their sentence names: the row a
  per-library podcast flag writes sat at `:247`, inside the YouTube branch of `POST /api/libraries`;
  `/api/status` at `:394-413`, the folder browser; the CORS header at `:47-50`, an import. Each now names
  the line it describes, `docs/CHANNELS.md` calls the channel route by the verb the API answers
  (`PATCH`, not `PUT`), and the desktop note no longer has the server hardcoding `0.0.0.0`.
  `docs/CHANNELS.md`, `docs/CLIENTS.md`, `docs/DATA-MODEL.md`, `docs/DEVELOPMENT.md`, `docs/GLOSSARY.md`,
  `docs/OPERATIONS.md`, `docs/REMOTE.md`, `docs/SCANNING.md`, `docs/SCHEDULE.md`, `docs/SETTINGS.md`.

- **The broadcast design note cites the lines that carry what it describes.** Twenty of `docs/BROADCAST.md`'s
  `broadcaster.js` citations had drifted: `runSlate` sat at `:733`, which is `runIdent`; `textFile` at `:535`,
  inside another function's comment; the tuning card at `runTuning`'s old line. Each now names the line its
  function is declared on, which is the one fact a span cannot change under it. `docs/BROADCAST.md`.

- **The client table and four glossary rows name what the tree holds.** Every figure in `docs/CLIENTS.md` had
  drifted: `app.js` is 3231 lines rather than 2520, the phone flavor 1129, the shared Android source 3200,
  Roku 4641 in 27 files, and the desktop shell 964. All of them are the same expression the page already
  names, re-read on 2026-12-17. `docs/GLOSSARY.md` pointed **program** and **block** at the ads table and
  **show** and **item** at the wrong rows; the four now cite the tables they describe. `docs/CLIENTS.md`,
  `docs/GLOSSARY.md`.

- **Two code spans in the channel reference close where they mean to.** `docs/CHANNELS.md` closed two spans it
  never opened, so two rows under *Where this lives* drew the sentence around their citation as code. Both now
  name their function and line range the way the neighboring rows do. `docs/CHANNELS.md`.

- **A music channel that is still tuning in shows a tuning card instead of the test card and its tone.** A
  channel's first `yt:` resolve is cold, and a first piece that produced nothing fell straight through to
  the SMPTE bars and their 1 kHz tone - which is why the three playlist rotations opened on a test card and
  started about ten seconds later. A channel that has not put a frame on air yet now shows a dark card with
  its number and name and "Tuning in–¦", silent, while the failed address is resolved again behind it; the
  test card still answers a failure after the channel has aired, and a channel that keeps failing cold. The
  live path, closedown and every client are unchanged. `src/broadcaster.js`, `src/youtube.js`. Proved by
  `test/tune-in-card.test.js` and `test/youtube.test.js`.
- **A music channel plays its videos again instead of airing the test card.** YouTube refused the watch
  page the pinned resolver asked for - `Sign in to confirm you're not a bot` on every video, exit 1 - and a
  `yt:` block that cannot be resolved is a test card, so the three seeded rotations, and every other music
  channel, went quiet while the guide still showed them playing. yt-dlp `2026.12.12` answers the same
  request with a stream where `2026.11.23` is refused, so the installer, the container and Setup's own
  install move to that release together: `desktop/deps.js`, `packaging/versions.json`, `src/tools.js`.
  Every digest is that release's own `SHA2-256SUMS` line, checked here against the downloaded asset.
  Proved by `test/desktop-deps.test.js` and `test/docker-pin.test.js`; the picture is the channel's.
- **The guide's filters are a Back press away on the Roku.** A beta tester could not reach the chips. The
  TV app sends the focus from a row up to them (`TvNav.guideBack`, "climbing to them one row at a time is
  the long way round"), and the channel instead left the guide or the channel - so a cursor restored to the
  last channel watched could be hundreds of rows from the only arrow route, with nothing under the grid
  naming the filters. Back now climbs to the strip from any row, and one more leaves the guide: the picture
  when a channel plays, the channel otherwise. The same pass keeps the chips clear of **On demand** and
  **Settings** - they take the width that is left of the two and the bar scrolls to the chip under the
  cursor, where a guide with more chips than the bar was wide drew them under the two labels and walked the
  highlight off the screen. `roku/source/keys.brs`, `roku/source/view_guide.brs`, `roku/manifest` (build
  27), `roku/README.md`, `docs/CLIENTS.md`, `docs/FEATURES.md`. Proved by the cases in
  `test/roku-client.test.js`; the presses themselves are the television's to answer.
- **A rewind, or a pause, on a live channel stays where it was put.** The live player's latency ceiling was
  hls.js's `liveMaxLatencyDurationCount`, and hls.js enforces that ceiling by moving the playhead: six segments of
  four seconds is 24 s behind the edge, a clean picture plays 12 s behind it, and the check runs on every
  playlist refresh - a paused picture's included - so anything more than 12 s back, in a window the pause buffer
  pays to keep for ten minutes, was dragged straight to live. The ceiling now stands down while the viewer holds
  the picture behind the edge and comes back once the picture has played its way to it, so a picture that loses
  ground on a slow link is still recovered and a picture the viewer moved is never. The 1.2x the docs promised
  for closing that gap is hls.js's low-latency mode only, which this playlist is not, so the web's lever is the
  ceiling alone. `public/app.js` (`guardDrift`), `docs/BROADCAST.md` §6, proved by `test/player-live.test.js`.

## [0.5.0] - 2026-12-14

### Added

- **Franchise channels.** A library holding Marvel, DC, Star Wars or Bond content now gets that brand's
  channels beside its genre channels: *Marvel* and *Marvel Multiverse*, *DC* and *DC Universe*, *Star
  Wars* and *Star Wars Saga*, and *Bond*. Membership is a rule over titles and studio credits rather
  than a genre, so *Sling Blade* stays off Marvel and *Judge Dredd* stays off DC, and a film franchise
  appears at three films. Each film channel plays in the order its story asks for - Star Wars runs
  Episode I-III, *Solo*, *Rogue One*, IV-IX, and the Marvel channel runs the MCU timeline before the
  legacy titles - then loops; a television channel plays the earlier show first, episodes in order.
  `src/franchises.js`, `src/channels.js`, `src/scheduler.js`, `docs/CHANNELS.md`. Proved by
  `test/franchises.test.js`, `test/channelnames.test.js` and `test/scheduler.test.js`.
- **Skip Ads is on the phone.** While an advert break is on air the phone app puts a semi-transparent
  **Skip ads** pill over the picture - drawn from the server's own verdict, so never over a program or a
  switched-off channel - and a tap cuts the break for every viewer of that channel. It sits outside the
  transport bar, so a press is there while the break plays rather than after a tap brings the controls back.
  `android/app/src/phone/java/com/videodyne/ui/PhoneScreens.kt` (`PlayerPane`), `docs/CLIENTS.md`,
  `docs/FEATURES.md`.

### Fixed

- **The banner says "Tuning–¦" instead of "Paused" while a channel is coming in.** Switching to a cold
  channel, or landing on one that is in an ad break, showed **Paused** until the first frame arrived,
  because the badge read the video element alone - and an element waiting for its stream is paused. The
  banner now names the wait: **Tuning–¦** until a channel's first frame, **Loading–¦** for a film,
  **Buffering–¦** when a picture that has played is waiting, and **Paused** only for the viewer's own
  press. `public/app.js`, `public/playstate.js`, `docs/FEATURES.md`, `docs/CLIENTS.md`. Proved by
  `test/playstate.test.js`.
- **A paused channel is kept for the pause buffer, not 25 seconds.** `pauseBufferMinutes` says "how long you
  can pause live TV" and only ever sized the rewind window; a picture that stopped fetching the playlist was
  forgotten after 25 seconds and the channel was stopped, deleting the window it had paused into. A client now
  asks once - `GET /live/:id/index.m3u8?v=<viewer>&hold=1` - and the server keeps that viewer until the buffer
  runs out (`0` keeps the old rule exactly), with the next ordinary request clearing the hold. The reaper's
  rule is `reapViewers` in `src/broadcaster.js`, tested without an encoder.
- **A remote channel stops freezing every few minutes.** Both players bound their distance from the live edge
  - six segments, with up to 1.2x to close the gap - instead of keeping whatever drift a slow minute gave
  them for the rest of the program, and a segment that has aged out sends the picture back to live rather
  than ending the channel or asking for the same missing fragment forever.
- **A skipped break ends on the picture on the TV and the phone, not on the spots.** The server cuts
the break the instant the button is pressed, but the player keeps playing the advert fragments it
already holds - three target durations behind the edge, and further behind if its picture had drifted -
so a press still showed the rest of the spots. Both Android apps now read the window end at the press
and seek there from the one-second tick once twelve seconds of program follow it, the same cushion the
web player keeps; landing at the cut itself would park the picture in front of an encoder back at 1x.
`LiveRules.kt` (`hopReady`), `AppVm.kt`. Proved by the cases in `LiveRulesTest.kt`; the press itself is
a stopwatch on the TV and the phone.
- **A skipped break ends on the picture on the Roku, not on the spots.** The server cuts the break the
  instant the button is pressed, but the box keeps playing the advert fragments its `Video` node already
  holds, so a press still showed the rest of the break. The channel now reads the window's end at the
  press and seeks to it once twelve seconds of program follow - the same cushion the web player keeps,
  because landing at the cut itself would park the picture in front of an encoder back at 1x.
  `roku/source/player.brs`, `roku/manifest` (build 26), `roku/README.md`. Proved by the source case in
  `test/roku-client.test.js`; the press itself is a stopwatch on the box.


## [0.4.0] - 2026-12-12

### Added

- **A channel of your own out of the folders and titles inside a library.** A custom channel used to be
  made of whole libraries, so a Bond channel out of a 500-film folder meant adding every Bond film's folder
  as a library of its own: a second scan root, items probed twice, and the films still sitting in the first
  library. Setup > Channels now lists what a library holds - a show with its episodes, a film on its own,
  each under the folder it lives in - and the channel is what you tick: a folder, or one title out of a
  folder that holds more. Nothing is added to the library and nothing is rescanned, the titles keep airing
  on the channels they already did, and **Sources** brings the picker back to change the list afterwards.
  The channel carries the medium you pick, so the guide's Movies, TV, Clips or Music Videos chip lists it
  and **Custom** labels it; a folder whose media was renamed is named in red rather than quietly emptying
  the channel. A channel made the older way (whole libraries) converts on its first save with its number
  and name intact, and a Signature pack is refused because its sources are the pack.
  `src/db.js` (two tables), `src/channels.js` (`inferChannels`, `libraryUnits`, `createCustomChannel`,
  `channelSources`, `setCustomChannelSources`), `src/server.js` (`GET /api/libraries/:id/units`, the
  `picks` bodies, the two delete routes), `public/app.js` (the picker and the sources editor).
  Proved by nine new cases in `test/custom-channel.test.js`, four in `test/library-units.test.js` and the
  schema pin in `test/db-schema.test.js`.

- **A beta build arrives already knowing the server.** `assembleTvBeta` and `assemblePhoneBeta` build the
  same two apps with the address and the access key already inside them, from `-PvideodyneServer` and
  `-PvideodyneKey`, so a tester installs one and watches with nothing typed. Only the `beta` type fills the
  two fields, so a debug or release build still holds two empty strings, and a build without the four
  keystore properties produces an unsigned APK rather than failing, because no keystore is in the tree. A
  value the tester typed always wins, and an address cleared to empty stays cleared, because the store
  reads "never set" and "set to empty" the same way. `android/app/build.gradle.kts`, `Defaults.kt`,
  `Prefs.kt`, `docs/CLIENTS.md`. Proved by four cases in `DefaultsTest.kt`, run on both flavors.

- **The Roku falls back to a preset, and a typed `https://` takes the TLS door.** A channel handed to a
  tester opens on the guide holding the address and the key it was built with: the two rows answer from a
  preset only when the box has never stored either, so a value typed on the Roku still wins. **Forget this
  server and its key** stores an empty value instead of deleting the name, because a deleted name is
  exactly what the preset answers and a forgotten server would have come back on the next launch. An
  address typed with no port takes `8443` when its scheme is `https://` and `8420` when it is not.
  `roku/source/preset.brs`, `roku/source/api.brs`, `roku/README.md`, `docs/CLIENTS.md`. Proved by
  `test/roku-client.test.js`, including the case that the tracked preset carries no address and no key.

### Changed

- **One playlist link, not two.** Setup > Channels asked for the same `.m3u` twice - once to install the
  whole list as a source, once to preview it and make a channel of a ticked station - each with its own
  status line. One block now reads the link and offers both outcomes from the same preview: the stations
  you tick become channels of their own, or the whole list becomes one source with every stream tested and
  its own switches. `public/app.js`, and the Suggestions table stayed where it already was.

### Fixed

- **Skip Ads no longer plays out the rest of the break it just ended.** The server cuts the break on the
  channel the instant the button is pressed, but a player keeps the advert fragments it already holds –” it
  sits three target durations behind the live edge, and further behind if its picture has drifted –” so a
  press still showed ten, twenty or thirty seconds of spots before the program came back. The web player now
  hops to the resumed program as soon as the playlist carries it: one rebuffer, and the press lands where it
  says it does. `public/app.js`, `docs/BROADCAST.md`, `docs/FEATURES.md`. Proved by pressing it on a real
  break with a stopwatch, since a seek cannot be a unit test; the Android and Roku clients keep the old
  behavior until they make the same hop.
- **The HTTPS switch can reach the pair it asks for.** Turning on **Serve HTTPS too** named two files under
  the profile's `tls` folder and offered no way to put them there: the folder sits inside `%APPDATA%`, which
  Explorer hides, and the paths were text fields. **Choose–¦** beside each path opens the shell's own file
  dialog, and **Open the tls folder** creates that folder and reveals it, so a pair dropped in is the default
  the switch already reads. A pick or a typed path now restarts the server only when the pair or port it
  would be handed actually changed, instead of once per field - with no pair yet, nothing restarts and
  nothing is interrupted. `desktop/tls.js`, `desktop/main.js`, `desktop/preload.js`, `public/app.js`,
  proved by `test/desktop-tls.test.js`.
- **Two pages still said the desktop app had no HTTPS door.** `docs/CONNECT.md` and `docs/REMOTE.md` sent a
  desktop household to the container for a certificate after the window learned to serve `8443` itself, which
  is where a reader looking for the folder to put the pair in was being sent. Both now name the switch on
  **Setup â–¸ Access** and the profile's `tls` folder.

## [0.3.0] - 2026-12-12

### Added

- **The free name follows the address on its own.** A DDNS name that stops pointing at the house is the
  failure a 90-day certificate hides until it lapses, and the fix was a second tool on a timer. Set
  `VIDEODYNE_DDNS_HOST` and `VIDEODYNE_DDNS_TOKEN` and the server tells DuckDNS the new address once, when
  a look on **Setup â–¸ Access** records that the public address changed - never for a look that found the
  same one, and never on a timer. The line it logs names the provider, the name and the outcome, and never
  the token or the URL that carried it; leaving either value empty is a documented "off", not an error.
  `src/network.js` (`updateName`, `followName`), `src/config.js`, `docs/ENVIRONMENT.md`, `.env.example`.
  Proved by four cases in `test/network.test.js`.

- **The desktop app can serve the HTTPS door itself.** The window supervises its own server, so a household
  that wanted a certificate had to quit the app and run the server by hand - and the phone then met
  `https://<name>:8443` with nothing listening. **Setup â–¸ Access** carries the switch, the two paths
  (defaulting to the profile's own `tls` folder) and the port; the app hands the pair to the server it
  supervises and restarts it, and the certificate's subject and expiry stay on the row above, read from
  `/api/status`. A pair it cannot read leaves the switch off and names the missing file instead of
  stopping the server, and a key that does not match its certificate stays the server's own error at
  start-up. `desktop/tls.js`, `desktop/embedded.js`, `desktop/main.js`, `desktop/preload.js`,
  `public/app.js`. Proved by `test/desktop-tls.test.js` and `test/desktop-embedded.test.js`.

- **The server installs the optional binaries itself, so a recreated container is not a broken one.** A
  missing Piper, yt-dlp, ffmpeg or caption font cost one feature and there was no way to get it back but
  a shell and an env var. The server now answers what each one costs and whether it resolves, and takes
  the one request that fetches a pinned, digest-checked build into the config folder - the folder a
  container recreate keeps. An unknown name is a `404`, one that already resolves is a `409` with the
  path it found, and a platform with no pinned build is a `501` that says to use the package manager. The
  digest is checked before a byte is unpacked, an install never restarts a live stream, and the binary is
  picked up by the next piece that starts. **Setup â–¸ Diagnostics** draws the button beside each missing row
  and **Setup â–¸ Presentation** draws it beside the sentence that says announcements are off, each saying the
  size before it is pressed. `src/tools.js` (`registerTools`), `src/config.js` (the four install
  directories), `src/server.js`, `public/app.js`, `docs/API.md`. Proved by `test/tools-routes.test.js` and
  `test/setup-tools-buttons.test.js`.

- **The television lists the films it keeps and plays them with the server off.** The library's sheet had offered
  **Download** on a TV with nowhere to read the result in, because the store is shared and only the phone drew it.
  The television's library now opens on **On this device**, a shelf of what the device keeps standing above the
  server's own: a kept film draws the poster saved beside it and plays off the disk with the server off, out of
  on-demand sessions or out of reach, its tile saying what it costs and how much of it has been watched. A film
  still arriving is a tile too, its bar the bytes that have landed. Holding OK on a kept tile says what a second
  OK would delete and the second OK deletes it, so a box with no phone beside it can still free the room a
  download is measured against. `android/app/src/main/java/com/videodyne/KeptRail.kt`, `AppVm.kt`, `Models.kt`
  (`CatalogueRow.note`), `tv/ui/Library.kt`. Proved by `KeptRailTest` - 15 classes and 106 tests per debug flavor.

- **A network's own mark in the corner, instead of its name.** The channel bug could draw an uploaded logo
  or the channel's name, and a channel that came with the app had nothing to upload: Nightshade, Cadence
  and Nitrate are brands, not studios, so every one of them read as text. The app now ships a mark for
  every brand its roster names - the 33 television networks, the 28 music and radio stations, and the 26
  era and catch-all brands that had none, rendered through the local edition and keyed to transparent PNG
  - 87 files in `public/networks/`, drawn in the identity's outline and palette. With the channel bug on,
  a roster or station channel draws that mark; an upload still outranks it, and a channel with neither
  keeps its name. Setup's Logo column says whose mark it is (`logoSource`), so a brand's own is replaced
  and only an upload is removed, and the tuner's `tvg-logo` and `<icon>` carry the same image.
  `src/networkart.js`, `src/logos.js`, `src/broadcaster.js`, `src/server.js`, `src/iptvout.js`,
  `public/app.js`. Proved by `test/network-art.test.js`.

- **A phone can keep a film and watch it with the server off.** The library's sheet offers **Download** beside
  its play chips, and `GET /vod/:id/file` is written into the app's own storage with the poster saved beside
  it, so a film plays off the device with the server off, out of on-demand sessions or out of reach. A fifth
  tab lists what is kept: each row says how big it is and how much has arrived while it arrives, a file bigger
  than the free space is refused before a byte is written, a transfer cut off by a kill asks for the rest of
  its part with a `Range` when the tab is opened again, and **Back** leaves the tab in one press.
  `android/app/src/main/java/com/videodyne/DownloadMath.kt`, `DownloadStore.kt`, `AppVm.kt`, `InfoActions.kt`
  (`InfoAction.DOWNLOAD`), `PhoneNav.kt`, `phone/ui/PhoneDownloads.kt`, `phone/ui/PhoneScreens.kt`. Proved by
  `DownloadMathTest`, `InfoActionsTest` and `PhoneNavTest` - 14 classes and 100 tests per debug flavor.

- **A film's page in the library offers Download.** Beside **Play from beginning** and **Resume** there is one
  link that saves the film the library holds, under the name the library gave it, from
  `GET /vod/:id/file?download=1`. The browser does the saving: the page is same-origin and the session cookie
  is the credential, so no access key rides in the URL, and the saved file plays with the server stopped. A
  title with nothing to serve - a starter-pack item, a stream address, a file gone since the scan - draws
  neither button and says where it can be watched instead, which is #198, where the page offered **Play** on a
  file `/vod/:id/file` answers `404` to. `public/ondemand.js` (`detail`), `public/app.js` (`odItem` carries the
  catalog's `file` stamp), `public/style.css` (`a.sm`) and `src/vod.js` (`?download=1` sets
  `content-disposition`). Proved by `test/vod.test.js` and `test/ondemand-view.test.js`.

- **Reaching a carrier-grade connection over IPv6 now has a worked example, and the desktop app's missing
  `https` door is named.** A home connection with no IPv4 port to forward often still has a public IPv6
  prefix: `docs/REMOTE.md` Route D walks the whole of it - an `AAAA` record named at the machine's global
  IPv6, a certificate proved over `dns-01`, the two `VIDEODYNE_TLS_*` knobs, and the two jobs that keep the
  address and the renewal from drifting - and says plainly that the desktop app serves the LAN on `8420`
  and no `https`, so the `8443` door comes from the container, `npm start` or the packaged server.
  `docs/CONNECT.md` step 5 carries the same caveat for a first-timer. `docs/REMOTE.md`, `docs/CONNECT.md`.
- **The phone gets a Library tab.** A fourth tab stacks one screen of the catalog's rails - Continue watching,
  Recently added, Recently released, the film and series doorways, the genres - as rows of posters you flick
  sideways, from `GET /api/ondemand/rows`, with your place in a film drawn along the bottom of its tile. A tap
  on a film opens the sheet and its chips play it in the pane above; a tap on a series opens its page of
  seasons and episodes, and a tap on an episode opens the same sheet, so **Play from beginning**, **Resume at
  14:02** and **Go to Series** reach the phone's library as they reach the television's. **Back** now walks
  out of the library a page at a time before it leaves the tab or closes the app, and leaving the tab hands the
  guide back. A screen with nothing on it says so, and a read that failed offers to try again.
  `android/app/src/phone`, `android/app/src/main`. Proved by the Kotlin suite (`InfoActionsTest`,
  `PhoneNavTest`), 90 tests in 13 classes per debug flavor.
- **A long press on the phone opens the program's sheet.** The sheet the television draws on a held OK is one
  gesture away on a guide row or on an On now card: poster, `S/E Â· subtitle`, times, year, certificate,
  genres, studios, plot and cast, with the actions the server has already agreed to as chips - **Play from
  beginning**, **Resume at 14:02** when a place is stored, and **Go to Series** for an episode. A title no
  channel can serve offers no chip and says where it can be watched instead, and a tap still tunes. A film
  started from the sheet plays in the phone's own pane with its title, its clock and a progress bar, and Back
  leaves it with its place written. `android/app/src/phone`, `android/app/src/main`. Proved by the Kotlin
  suite (`InfoActionsTest`, `PhoneNavTest`), 91 tests in 13 classes per debug flavor.
- **Setup > Channels says how far behind each channel is.** The Items cell carries the shows that have
  no airing in the planned window as a second number - `120 Â· 3 waiting` - with the sentence behind it
  in the cell's own tooltip, so a channel working through a library larger than its window shows what it
  still owes instead of looking like it has nothing left. `GET /api/channels` answers `shows` and
  `waiting` per row out of one grouped query, and a channel with nothing to air answers neither rather
  than `0 of 0`. `src/scheduler.js`, `src/server.js`, `public/app.js`, `docs/API.md`. Proved by
  `test/scheduler.test.js`.

### Changed

- **Setup is seven screens, each one subject.** The strip carried ten names, four of them for work that belongs
  together: Announcements sat beside Settings, Appearance was a tab of its own, the password lived one screen
  away from the network it protects, and Settings held nine unrelated sections in one scroll. Setup now reads
  **Channels**, **Libraries**, **Presentation**, **Playback**, **Ads**, **Access**, **Diagnostics**.
  Presentation is how a channel looks and sounds - the channel bug, station idents, the overnight closedown,
  lyrics, pop-up facts, the radio look, the theme, language and subtitles, and the announcer, which stays a
  section rather than growing a tab again. Playback is what ffmpeg is asked to do - the pause/rewind buffer, the
  on-demand plays, the stream size and the encoder with this machine's own verdict, smart scheduling, and the
  sizes a channel is cut at. Access keeps the password, the access key an app uses instead of it, pairing, the
  addresses, the TLS certificate and the echo check on the one screen that answers "can I watch this away from
  home". The three scan settings moved to the table of libraries they read, beside the button that scans now,
  and the desktop app's own update row to Diagnostics, where a missing binary already sends you. Proved by
  `test/setup-dialog.test.js`.

- **Setup asks for a channel in one place, and for a source in the other.** A Signature pack, a music-video
  curator and a live playlist used to be three different tabs - Libraries, Music videos, Live TV - and each of
  the last two held one thing: the Music videos tab only offered curators, and Live TV only listed the sources
  it had installed. Every Add that produces a channel is now on **Channels**, each offer in its own table with
  its own switch, reporting into the tab's one scan line, and the channel table below redraws when one of them
  adds a channel. **Libraries** keeps what a source is - a folder, a YouTube channel, a media server, and every
  live source with the streams it holds, its own switches and the re-test that clears the dead ones, next to the
  broadcast areas it installs. Live TV held nothing but those sources, so it left with them. The pack and
  curator tables still cannot appear in the library list, so one channel has one row.
  `public/app.js`, `README.md`, `docs/FEATURES.md`, `docs/STARTER.md`, `docs/CHANNELS.md`, `docs/API.md`.
  Proved by `test/setup-dialog.test.js` and `test/starter.test.js`.
- **A music feed the catalog ships is listed by what it plays, not under Signature.** Rhino's seven stations
  and the eleven other music feeds the starter catalog offers are one live channel each, and each pack now
  says what it carries (`medium: 'music'`). `syncLiveChannels` puts that on the channel, so the guide lists
  them under **Music Videos** instead of **Signature**, which is the television the fork ships, and a channel
  that already holds the Signature chip loses it on the next sync. It is the same list on the web page, on
  Android and on Roku: all three read what the channel carries, and a channel with no medium answers as its
  kind, so nothing moved that did not declare one. NASA TV and the two film and television feeds declare no
  medium and stay where they were, as does any stream pasted into Setup. `src/db.js`, `src/starter.js`,
  `src/channels.js`, `src/starters/*.js`, `android/app/src/main`, `roku/source/guide.brs`, `docs/STARTER.md`,
  `docs/CHANNELS.md`, `docs/DATA-MODEL.md`, `docs/CLIENTS.md`. Proved by `test/channel-sets.test.js`,
  `test/starter.test.js`, `test/db.test.js`, `test/guide-chips.test.js`, `ChannelFilterTest`.
- **A channel airs the shows it has not had on before it repeats one.** Coverage was a lottery: the
  picker drew a show at random with "not the same one twice in a row" and nothing else behind it, so a
  channel of forty shows aired about half of them in the fourteen-hour window and the other half sat
  out - and a rescan keeps the window it built, so a miss lasted the whole fourteen hours. The order
  now starts from what the channel has not aired: `dueOrder` reads the last airing of each show out of
  the schedule itself, so nothing new has to be stored, a cold window works through the shows once
  each, and the next window opens with whatever the last one never reached. Dayparting still decides
  the hour among the shows that are due, and once every show has had its turn the draw narrows to the
  ones that have waited longest, so a library bigger than fourteen hours is a cycle rather than a
  lottery. `src/scheduler.js`, `docs/SCHEDULE.md`, `docs/FEATURES.md`. Proved by
  `test/scheduler.test.js`.

### Fixed

- **The logo download found no streaming service, and missed the names libraries use.** The index read
  only the US, UK and Canada listings of tv-logo/tv-logos and required a country suffix, so Apple TV+,
  Netflix, Hulu, Max, Prime Video, Paramount+ and Peacock - which sit in `misc/media` as
  `apple-tv-plus.png`, `netflix.png` and the like - could never match, and a tag the catalog spells
  with another word (`Discovery`, `History`, `USA Network`, `Hallmark`, `Sundance`) matched nothing
  either. The job now reads that fourth listing, tries the medium word with and without its suffix, and
  names the channels it could not match so Setup says which ones want a logo by hand.
  `src/logodl.js`, `public/app.js`, `docs/API.md`, `docs/CHANNELS.md`. Proved by
  `test/logo-download.test.js`.
- **A browser that blocks sound says so, and the next key gives it back.** A channel whose first frame
  arrives a minute after the keypress that asked for it can only be started muted, and the picture was
  left quiet with the reason on screen and no way out of it short of a reload. The next key now turns
  the sound on and says that it did, the mute key clears the notice instead of being pre-empted by it,
  and a refusal that is not about sound - anything but a source changed under the request, which is
  what every tune does - puts its reason in the banner once rather than retrying in silence.
  `public/app.js`. Proved by `test/player-autoplay.test.js`.
- **The quit button belongs to a screen with nothing around it.** TV mode locks the window to the whole
  screen, so the page carries **Quit** in the guide's footer and in the corner of the picture - two presses,
  the second of which stops the guide for the house. It was drawn for any window the desktop shell had put
  on the whole screen, so a plain F11 on a desktop showed a power button over a window that already had a
  title bar, a menu and `Esc`. It now follows the shell's TV-mode answer and nothing else, and both clients'
  documents say which shapes draw it. `public/app.js`, `docs/CLIENTS.md`, `docs/OPERATIONS.md`,
  `desktop/README.md`. Proved by `test/desktop-window.test.js`.
- **A channel starts playing again, however long its first frame takes.** The player asked the browser to
  play once, at the moment the playlist was parsed, and threw the answer away: a refusal was dropped on the
  floor. A channel that has never been watched waits for its encoder to fill the first segments - up to 25
  seconds - and a live music channel resolves its source through yt-dlp before ffmpeg starts, so that one
  request always came back `NotAllowedError`, long after the keypress that asked for it: the picture sat on
  its first frame. One rule now holds the request open, retries while the source is still arriving, and
  answers a refusal by playing the picture muted and saying so, because a muted element may always play.
  `public/app.js`. Proved by `test/player-autoplay.test.js`.
- **A password no longer hides the tuner.** Plex, Jellyfin, Emby and Channels add a Live TV source by
  address, and the first thing they ask - `/discover.json` - came back `401 login required`, which every
  one of them reports as *no devices found*: turning the password on silently removed the tuner, and
  nothing in the docs said so. The handshake is open now (`/discover.json`, `/device.xml` and
  `/lineup_status.json`, which carry a device id, a model name and the lineup URL), and the `LineupURL` it
  advertises carries `?key=`, so the lineup behind the gate opens for the client that was just told where
  it is. `/lineup.json`, `/lineup.xml` and `/lineup.post` stay behind it. `src/auth.js`, `src/iptvout.js`,
  `docs/API.md`, `docs/FEATURES.md`. Proved by `test/auth.test.js` and `test/xmltv.test.js`.
- **A scan survives one bad answer from Plex.** A library is read 500 items at a time with a 90-second
  timeout per page, so a single 503 or timeout on page 4 of a large library aborted the whole scan: nothing
  was deleted - a short answer is never read as a removal - but the scan reported failure, nothing updated,
  and over a relay link every attempt could fail. A network error and a 5xx are now asked twice more with a
  short backoff, while a rejected token still fails on the first answer, because that is a token to fix
  rather than a request to repeat. `src/plex.js`. Proved by `test/plex.test.js`.
- **One Plex server is one source, whatever address it is added at.** A box answers on a LAN IP, a
  `*.plex.direct` name and a relay URI, and a source was unique on its URL - so adding the same server
  twice stored two sources, listed the same libraries twice, scanned the same files twice and duplicated
  every item and every channel. The identity discovery already reported (Plex's `machineIdentifier`,
  Jellyfin's server id) now decides: adding a server at a second address answers `409` naming the source
  it would have duplicated, while re-posting the same address still updates it, which is how a changed
  token is stored. `src/mediaserver.js`, `src/server.js`, `docs/API.md`. Proved by
  `test/mediaserver.test.js`.
- **The documents name the lines that carry what they claim again.** The deb's unit file pointed a
  reader at the container's `PORT=` line for the invocation it meant, and `docs/ARCHITECTURE.md`
  described a `src/server.js` about 260 lines shorter than the one it ships: the boot order, the
  lifetime of a channel and the timer table all landed on lines that carried something else, and the
  `VIDEODYNE_TMP` row in `docs/ENVIRONMENT.md` cited a comment inside `shutdown` for the boot wipe.
  Every anchor in those files is re-resolved against today's source, and `test/doc-anchors.test.js`
  now reads `Dockerfile:NNN` citations and the deb's unit file, so where a sentence names an
  instruction the cited line has to start with it - reverted on purpose, the gate fails.
  `docs/ARCHITECTURE.md`, `docs/ENVIRONMENT.md`, `packaging/deb/videodyne-server.service`.
  Proved by `test/doc-anchors.test.js`.

## [0.2.0] - 2026-12-08

### Added

- **The Roku channel is a television client, not a channel list.** It draws what the TV app draws - a guide
  grid with the filter chips and their counts, a header with the poster, `S/E`, times, year, certificate,
  genres and cast, a now marker, and the nine themes as a palette table - and plays a channel on the
  device's own `Video` node. Pause, 30-second steps, a return to live, channel up and down, the previous
  channel on Replay, a held OK that opens the program sheet, and a held OK that cuts the advert break on
  air: all of it from the server's own answers, so the Skip Ads pill can never appear over a program. A
  channel number is asked for in a dialog, because a Roku remote has no digit keys.
- **The Roku channel has the library**, like the TV app: rails with a Home billboard, Movies and TV Shows as
  tabs, a rail's See all with its four orders and its filters, a film's page offering **Play from
  beginning** or **Resume at mm:ss** and **Go to Series**, and a series with its episodes. A file plays
  straight off the disk through `GET /vod/:id/file` - the route with a length and a Range, with the verdict's
  container named to the node - and reports its place every ten seconds, so a film started on
  the Roku resumes in the browser.
- **A Roku joins with a PIN and carries the server's own switches**: the settings screen holds the nine
  themes, fullscreen-on-select, the advert, announcement, rescan, pause-buffer, stream-size and subtitle
  rows, a library rescan, the address, the access key, and the eight characters from **Setup â–¸ Network â–¸
  Pair a device**.
- `roku.zip` is the side-load package - `manifest`, `source/`, `components/` and `images/` at its root, with
  the launcher poster and the splash screens at Roku's own sizes - built with `tar`, whose entry names are
  the `/` paths the installer reads, and `roku/README.md` carries the install steps and the key map.
- **The Android TV app has the library**, so a Fire TV or Google TV box is no longer a guide and nothing
  else. The toolbar's **On demand** entry turns the guide's own screen into the catalog: a Home screen of
  rails with the hero above them, **Movies** and **TV Shows** as tabs stepped with rewind and skip, **See
  all** on the info key for the grid with its four orders and its filters, a film's page with **Play from
  beginning** or **Resume at 14:02**, and a series with its seasons and episodes. A file is served straight
  off the disk when the television can play it and remuxed or transcoded when it cannot, and the place you
  stopped is written every ten seconds - so a film started on the sofa resumes in the browser, and one
  started in the browser resumes on the sofa. **Back** walks one page at a time before it returns the guide.
- **A held OK on the TV opens the program's sheet**: poster, `S/E Â· subtitle`, times, year, certificate,
  genres, studios, plot and cast, with the actions the server has already agreed to - play from the
  beginning, resume, or go to the series. A short OK still tunes, and a starter-pack title with no servable
  file offers no button and says where it can be watched instead.
- **Skip Ads on the TV**: while an advert break is on air a semi-transparent pill sits in the banner and
  holding **OK** cuts the break for every television watching that channel. The pill is drawn from the
  server's own answer, so it cannot appear over a program, over a channel whose advert switch is off, or
  in the last two seconds of a break.
- The TV settings screen gains the server's **subtitle mode** (off, foreign speech or always, from the next
  program), which is the same setting the web UI's `C` key flips.

- The desktop window fits the screen it is on. On a 4K television the guide was drawn at half the size
  it was designed at - rows, chips, clocks and the footer all too small to read from a sofa - so the
  page is now zoomed to the 1080p layout it is built for, and **Videodyne â–¸ Fit the screen (1080p)**
  turns that off for a viewer who wants the smaller one. The type is still drawn at the panel's own
  resolution, because this is a layout scale and not a stretched picture, and a 1080p screen is
  untouched. The app cannot change the display mode itself: on a Raspberry Pi that is `raspi-config`,
  which is also the cheaper picture while the decoder is software.
- **TV mode** for a machine that drives one television: the desktop window fills the screen with no title
  bar and no panel, and the page carries the way out that takes away - **Quit** in the guide's footer and
  in the corner of the picture, in two presses, the second of which quits and stops the channels the way
  the menu's **Quit** does. `Esc` is still an ordinary window, and a browser tab shows nothing of it.
- **The television's own remote drives the guide** where the machine has HDMI-CEC. A Raspberry Pi's HDMI
  port does, so the app starts `cec-client` itself and turns each press into the key the page already
  answers: the arrows browse the guide and step channels, **OK** tunes, **Exit** goes back, and the power
  button takes the same two-press way out as the on-screen **Quit**. The volume keys belong to the
  television, the Setup screens still want a keyboard, and a machine without `cec-utils` behaves exactly
  as it did before.
- Setup > **Music videos** is now the offer of optional music-video channels, and it covers **every**
  genre the guide names: 28 rows, from UKF and THE FIRST TAKE to Motown, Nuclear Blast and Blue Note.
  Each row is one curator's own address, added only when you press Add, with nothing downloaded and no
  disk used. Every row was read on 2026-12-06 with `node tools/music.mjs --limit 40`, and the table
  carries what it answered: videos listed, minutes of it, and how many titles come apart as
  Artist - Title - the count that decides whether a channel can show a lower-third or a pop-up fact at
  all. `tools/music.mjs` reads `YTDLP_PATH` like the server does, so the check can run on the shipping
  build.
- The guide's **Music Videos** chip, on the web and on Android. It lists every music-video channel that
  has been added, hides itself when none has, and keeps the `music` id so a saved filter still applies.
- **On Demand** from what you are already looking at. The fullscreen info box and the guide's header
  carry a button that opens the library's own page for the program or film they describe - play it,
  resume it, or read its page and reach its series - and it is drawn only when that program has
  something in the library. A channel that is only a stream offers no button.

### Changed

- The **Android TV app installs on a Fire TV running Android 7.1**. The floor was `minSdk 26` (Android 8),
  which answered the 2018 Fire TV Stick 4K with `INSTALL_FAILED_OLDER_SDK` - that model is the one Amazon
  has kept on Fire OS 6, and its newest firmware is still Android 7.1, so no update lifts it. Nothing in the
  app needed 26: no `java.time`, no `java.util.stream`, no desugaring, and every library in it already
  declares `minSdk 21`. Measured on the stick itself, not inferred: installed, launched, and drew the
  pairing screen with the remote's focus ring, with no `NewApi` finding from lint.
- A channel page is now read at its **Videos** tab. YouTube answers a bare `@handle` with three entries
  naming the page's own tabs - "- Videos", "- Live", "- Shorts" - and none of them carries a duration,
  so a curator channel that lists hundreds of videos scanned as empty and failed with "listed no
  playable video". Every row of the offer would have hit it on a fresh install.
- An upload title's decoration is stripped a little further: a bare trailing `MV` or `Music Video`, and
  quotes an uploader wrapped the song in, so `EXO-KASE - 'Waking Up The City' MV` becomes `EXO-KASE` /
  `Waking Up The City`. Only the end of a title is touched, so a song called `MTV` keeps its name, and
  the bracketed forms behave exactly as before.
- The fullscreen player is one layout instead of two corners. **Back to Guide** and the picture's
  poster and words sit in an info box at the top; a transport with pause, ten seconds either way,
  **Stop**, a seek bar and `12:34 / 29:00` runs along the bottom. A channel counts the program it is
  airing, a film counts its own file, and it is the same bar for both - so the separate **Stop
  watching** button in the corner has gone.
- The mouse stops owning a fullscreen picture. The cursor, the info box and the transport answer it and
  then step out of the way three seconds after it stops moving; a move brings all three back, and a
  paused picture keeps them, because a paused screen with no controls on it reads as a broken screen.

### Removed

- **IMVDb**, which no longer issues app keys. Its discovery and download feature is gone: the module,
  its screen, its routes and its tests. A database that used it keeps its rows - nothing is deleted from
  anyone's install - and a downloaded video's `.nfo` is still read for a pop-up fact. `tools/mvdl.py`
  and `tools/mvtool.mjs` stay, because they run on your own machine and never needed the key.

### Fixed

- **The Roku info bar carried the box's own state and never went away, and On Demand read "empty" then an
  error on a first install.** The banner printed `Starting - state=playing 0x0 seg=0 t=...` for the first
  half minute - the node's diagnostic, which belongs on the dev console, not a television - and nothing hid
  it when its five seconds were up, because the one-second tick only ever drew it while it was wanted and
  never drew it away. The banner says a plain "Starting..." now, and the tick draws it once more when the
  window closes, so it hides. On a fresh install On Demand showed "The library is empty" while the request
  was still in flight and turned a slow first answer into an error: the startup scan is still publishing the
  library, so the Roku gave up at its ten-second transfer floor and the screen said the library was empty.
  It shows "Loading the library..." now and retries the rows request twice, three seconds apart, before it
  says empty or names a failure - the "back out and open it again" a viewer had to do by hand. The channel
  is version 0.2.12 build 24.

- **The Roku channel played a channel's audio over a black screen and then stopped answering the remote.**
  Two faults on one screen. The picture node sat third in the scene, so an empty `Video` - which paints an
  opaque black at its own place in the list - carried over the guide. Build 22 hid the node whenever it held
  nothing, and a `Video` node shown only *after* it is handed its content never gets a video surface: the
  channel played its sound on a black screen. The node is now the scene's **first child** and always
  visible: its empty black sits under every screen that covers it, and it is never toggled, so the surface
  is there the moment `content` is set. Its geometry stays in `MainScene.xml` and the channel writes it
  nothing but `content` and `control`. The second fault is the freeze: the one-second tick, the airing and
  retry timers and the network observer were the only framework callbacks with no `try/catch` - the key
  handler, the paint and the answer handler each already had one - so a stray throw there stopped the
  render thread that reads the remote while the media thread kept the audio going, which is the "close the
  app" freeze. Those callbacks are wrapped now, and one that throws prints `[videodyne] <name> failed: ...`
  and carries on. The console's per-second line also reads the segment's type from `streamingSegment`, the
  field the platform actually has, so its `seg=` says whether the stream holds video. The channel is version
  0.2.12 build 23.

- **The Roku guide's chips could not be reached with the remote.** Up from the first channel did nothing -
  `guideStepRow()` clamped the row and returned - so the strip's cursor could only be moved with Rewind and
  Fast-forward, and the next arrow sent it back to the grid. On Demand and Settings, the two stops at the
  far end of the strip, were therefore unreachable, and Settings is the only screen holding the address, the
  access key and the pair-by-PIN route. Up from the first channel now puts the cursor in the strip on the
  chip the guide is filtered by, Left and Right walk it (a chip applies as it passes, the last two stops
  only park), OK opens them, and Down hands the cursor back to the grid on the row it left. The strip draws
  itself focused and the grid drops its row highlight, so the remote's pointing is visible. Issue #234.

- **The Roku channel's picture node is inert now, and its start reports itself.** A film plays with a picture
  on the same node in the same full-screen rectangle, so the presentation was never the fault of a channel
  that plays only its audio; what is left to tell apart is a live stream with no video track from one the
  box cannot decode. The node is `visible`, 1920x1080 and `[0,0]` from `MainScene.xml` and the channel writes
  nothing to it but `content` and `control` - never a rectangle, never a visibility - and a chosen program
  always fills the screen. For the first thirty seconds of a start the banner shows the node's state, the
  segment type and the stream's own size with a ticking counter, the dev console gets a line a second while
  a picture is open and a line for every remote press, and the key handler and the paint are wrapped so a
  throw names itself instead of leaving a frozen frame. The guided preview - the channel in the guide's
  header - is dormant until a live picture is proven, and the "go fullscreen when a program is chosen"
  setting goes with it, because a chosen program now always does. The channel is version 0.2.12 build 21.

- **The Roku channel froze with its audio still playing.** Build 19 gave the scene a second `Video` node, on
  the theory that one node could not be both the whole screen and the guide's hole. A scene will not keep
  two: one has to be fully stopped and removed, and the second stream fails to get a media player - which
  is the wedged screen and the dead remote, with the audio path still feeding. There is one `Video` node
  again, and where it is drawn comes from one function: the whole screen, or the guide's header hole while
  the guide is up. It is configured while it holds nothing and handed its source afterwards, because the
  surface is allocated when the content is set, and the same url and rectangle are never opened twice.
  Nothing of the channel runs inside the node's state observer any more - there is no observer: the state
  is read from the one-second tick and its consequences applied there, so the code that sees a failure is
  never the code that acts on it. Opening or closing the guide re-joins the stream once, which is the price
  of the hole. While a picture is starting, the banner - or the guide's hole itself, when fullscreen-on-select
  is off and the guide stays up - carries the node's state and what the stream turned out to hold, so a
  picture that never arrives can be read off the screen. The channel is version 0.2.12 build 20.

- **The Roku channel opened on a channel nobody picked, and the picture still was not on the screen.** Two
  defects on one path. The start tuned the channel last watched, full screen, over the guide - a channel a
  viewer had to Back out of before they could look at anything - so the guide is where it lands now, on the
  row watched last, with nothing playing until a channel is picked. And the picture was drawn on one `Video`
  node that the guide first sized to its 313x176 header hole and the tune then grew to 1920x1080 while it
  was already playing: a video surface is allocated when the content is set, and that resize is the path
  that never came back with a frame. There are two `Video` nodes now - the whole screen and the guide's hole
  - and the tuned channel is handed from one to the other, so neither is ever resized and only one holds
  the stream. Roku mixes two playing nodes' audio and its `mute` field is honored on a Premiere+ and ignored
  on a Streaming Stick, which is why one at a time rather than one muted. The guide cuts its hole only while
  the preview holds the picture, the header otherwise stays solid with its poster, and the dev console gains
  one `[videodyne] picture ...` line per tune: the node, its rectangle, and what the stream held. The
  channel is version 0.2.12 build 19.

- **The Roku channel played a channel's audio and never its picture.** Roku composites a `Video` node's
  picture on a plane behind the entire graphics plane, whatever the child order - the answer Roku's own
  documentation gives is a cut-out in the overlay - and this channel painted an opaque 1920x1080 rectangle
  over the whole screen and left it there: the scene's backdrop, the guide's own background over the hole
  its header reserves for the preview, and the library screen over a film it had just started. What plays
  is framed rather than covered now: the guide paints its background and its header panel around the hole
  the picture is placed in, and a film plays on its own screen with the library stepped out of the way.
  **The first start also stops failing with `The guide answer could not be shown: Type Mismatch`**: the
  registry answers text and `Int()` takes a number, so the channel last watched - the one thing every
  install that has watched anything carries - threw inside the guide's own handler, which left the guide
  drawn and the first tune never run. It is read with `Val()`, a channel number typed into the dialog is
  checked before it is compared, and the suite follows a registry value to its conversion instead of the
  call. The channel is version 0.2.12 build 18.

- **Four strings a viewer reads on the Roku spelled program the British way**: the guide's hint line, the
  sentence a cursor parked on a program that has not started leaves, and two settings rows. They are American
  now. The identifiers and comments around them keep the spelling they had - the guide's program lookup, the
  field the guide answer carries and the library path are a rename with an API change in it, ruled out of
  scope in PLAN LANG, and a sweep of prose that no viewer sees would bury this fix. The channel is version
  0.2.12 build 17.

- **A Roku spun on a film and then sat there.** Anything the verdict did not call `direct` was played
  through `GET /vod/:id/stream`, which answers a fragmented-MP4 pipe with no `content-length` and no
  `accept-ranges`; Roku's player opens neither, so the node stayed in `buffering` and the viewer got a
  spinner with no way back to anything. Every rung now fetches `GET /vod/:id/file` - the route with a length
  and a Range, and the one the Android client already chose - and the verdict's new `container` field tells
  the node what it is holding, because `streamFormat` is read before the first byte is. A resume is the
  node's own `playStart` rather than a seek written before it is playing, which it silently dropped; a file
  the box cannot decode leaves one sentence naming the container; a start that never reaches a frame gives
  the remote back after 25 seconds; a film that reaches its end returns to the library instead of its last
  frame; and the number-entry dialog is closed when it is answered, so the remote is not posted into a
  keyboard nobody can see. `container` is additive - a client that ignores it parses the verdict unchanged.

- **A Roku refused to change channel during an advert break.** Every channel answered that its program had
  not started yet: a break sits between two programs, the lookup the tune test asked answers the one that
  follows it, and any answer read as "something else is on air", so no channel could be tuned from the guide
  for the length of every break. It asks the strict "what airs at this instant" now - which is GuideNav's
  `current`, beside `atNow`'s next-program fallback - so a gap in the schedule is a channel, as it always was
  on the TV app. A cursor parked on a program that has not started still says so, because that press was not
  a request for the channel.

- **The Roku guide still sat in the middle of the screen, with 96 pixels of nothing on each side.** The
  layout was drawn from a literal inset of 96 and a literal width of 1728 in five places - the chip strip,
  the header and its preview hole, the ruler, the grid and both hint lines - so a 1920-wide television
  showed a guide spanning 96..1824 with the theme's own background at each edge. The bottom had the same
  arithmetic in a second place: rows of 90 ended at 952 and the two lines under them at 1016 of 1080. One
  pair of helpers now answers both - `guidePadX()` is 48, `guideWidth()` is 1920 minus it twice - and the
  rows are 96 tall, so the grid runs 322..994 and the hint and the ad-break sentence under it end at 1062.

- **The Roku guide stopped two-thirds of the way down the screen and clipped every title it drew.** Seven
  rows of 54 ended at y=700 of 1080 with the hint line immediately under them, so a 1080p television showed
  the guide and then a third of a screen of the theme's own background. The rows now run at the TV app's own
  rhythm - 46dp scaled by the screen's height, which is 90 at 1080 - and seven of them reach 952, with the
  hint and the ad-break sentence under them where they can be read. The clipping had a second cause: the
  channel picks one of Roku's fixed system fonts for a size it asks for, and that font is taller than the
  number asked for, so a box sized from the number cut the top and bottom off every line. A cell's title and
  its subtitle asked for 20 and 18, which is the same font both times, in a 26 and a 22 pixel box two pixels
  apart - which is why the titles looked squashed and ran through each other. Every line in the guide, its
  header and the banner over the picture now takes its height from `lineFor()`, the family's own height plus
  Roku's leading, and the row height and the visible count are read from one pair of helpers so the hint
  under the grid can never again be placed by a second copy of the arithmetic. The channel is version
  0.2.12 build 16.

- **A Roku listed no channels on a server that had them, and said only that the answer could not be
  shown.** `guideChips()` de-duplicated a channel group by asking the array for the position of a value it
  might already hold, and `roArray` has no such method: its `ifArray` is Peek, Pop, Push, Shift, Unshift,
  Delete, Count, Clear and Append, and the sort, join, slice and size interfaces it also implements add no
  membership call. So the first guide whose server groups its channels threw where nothing could catch it,
  and the television kept the frame the channel started on - a connected server that looked empty. The
  groups are collected by lookup now (`listHas()`), the same call is gone from the library's action label
  and from the sheet's, where the next keypress would have hit it, and a case in the suite fails if a
  member no component has comes back into the channel. The channel is version 0.2.12 build 15.

- **A Roku that had just connected still said "No server yet", twice, and the top copy sat over the way into
  Settings.** The scene writes that sentence when it starts with no address and then opens Settings; once an
  address answered, nothing cleared the copy, so a connected guide painted it over a list that was about to
  fill in. It was also drawn twice - the scene's centered label across the guide's own panel and across the
  hint under it - so a viewer read the same words through each other and lost the instruction beneath them.
  The sentence now has one writer (`guideNoServerText()`), the settings screen re-derives it from the address
  it leaves behind instead of inheriting it, the label is drawn only on a surface with no panel of its own,
  the panel is sized for its longest sentence with its hint inside it, and the header no longer tells a
  viewer who has already connected to set the address: with one set, the panel says what the server actually
  answered. The channel is version 0.2.12 build 14.
- **A Roku request that never answered left the screen silent for the rest of the session.** Each batch is
  queued onto a task thread and read back from the task's `result`, so a thread that died without setting it
  wedged the queue and kept the last painted frame, and a throw inside a handler was caught by nothing at
  all - which is how a screen can hold a sentence about a server that is connected and answering. A handler
  that throws now says which surface stopped and the `file(line)` it stopped on, a failed answer prints its
  surface, code and reason on the dev console (never a URL, never the key), and a watchdog longer than the
  largest batch's own worst case moves the queue on and says the request never came back, instead of waiting
  for good. The channel is version 0.2.12 build 14.
- **A Roku still could not save a server address: the probe asked the transfer for a status code it does not
  have.** `roUrlTransfer` carries the request, and on the synchronous calls it throws the answer away -
  `GetToString()` is documented as discarding the response code, and `GetResponseCode()` is a method of
  `roUrlEvent`, not of the transfer - so the request left the television, the server answered it, and the line
  that read the code threw: every save ended on `"could not ask <address>"` with the address unsaved. A PUT
  had the same shape through a `PutFromString()` the component does not have. Every reply is now read off the
  `roUrlEvent` the async form delivers on a message port: the code, the body - kept on a refusal through
  `RetainBodyOnError`, so "no pairing is open" arrives in words instead of as an empty string - and the reason
  a transfer never landed, which is what a mistyped address now says. A PUT is its request method and a post
  of its body, a certificate is configured only for an `https://` address because a plain-HTTP one has none to
  trust, and a caught failure names the message and the `file(line)` it came from instead of a bare sentence.
  The channel is version 0.2.12 build 13.
- **A Roku could not reach the server at all: every request was made on the render thread.** `roUrlTransfer`
  is a main/task-only component, and a SceneGraph component's scripts run on the render thread, where
  `CreateObject("roUrlTransfer")` returns `invalid` - the dot-operator error, and then the "no transfer on
  this device" the guard reported, were that. Every request now runs on a `NetTask` (a `Task` component, so a
  task thread) through one serialized queue in `source/net.brs`, and each surface parses its answers in an
  `onNet*` handler. The guide, the library, the poster art, live and VOD start, pairing and the settings save
  can reach the server on a television now. The channel is version 0.2.12.
- **A Roku could not save a server address at all: the first request threw before it was sent.** The
  transfer was set up with a certificate and a rate call that some firmware does not expose, and the
  dot-operator error they raised aborted the whole save - the address stayed blank, and the pairing that
  followed had no server to ask, so a fresh PIN read as "spent already". Those calls are now guarded, a
  transfer that cannot be created is reported instead of dotted, and a caught failure names the
  `file(line)` it stopped on. A refused request now carries the server's own sentence back, and the PIN
  row asks whether a pairing is open before redeeming, so "no pairing is open", a wrong PIN and a bad
  character each say themselves. The channel is version 0.2.11.
- **The OK that dismisses a Roku's keyboard no longer re-opens it.** Choosing Save or Cancel closed the
  dialog, and that same OK's release - delivered to the screen once the keyboard was gone - was read as a
  fresh press on the row underneath, so a blank keyboard replaced the one just filled in and an address
  could never be entered. The key handler now remembers the press, and a release it never saw a press for
  is the one that dismissed a dialog and is dropped. Cancel and Back cancel too, instead of running the
  row's Save. The channel is version 0.2.11.
- **A Roku typed a server address with `http://` in it and the guide never loaded.** The address is
  normalized in one place (`roku/source/api.brs`): the scheme is read in any letter case and written lower,
  and the published `8420` is filled in whenever a port is left off - a typed `http://192.168.1.110` or
  `HTTP://192.168.1.110` included, not only the bare IP that happened to work. So the server's IP alone, the
  IP with a port, and a full URL all reach the guide, and a start that cannot answer now says on the screen
  that the port can be left off. The channel is version 0.2.11.
- **A Roku's settings screen no longer freezes on the keyboard that set the server's address.** That keyboard
  is a dialog, and a dialog does not close itself when its Save button is pressed: it kept the focus, so the
  remote went dead with the keyboard still on the screen while the address it had just taken was already
  stored - and the start that followed failed on an address nobody could correct. The dialog is now closed
  before anything is asked, every row's work is caught so a failure writes a sentence instead of abandoning
  the screen, and the address is proven against the server's open health route before it is kept, so an
  address that does not answer is refused in front of the viewer who typed it. A typed address with no port
  takes the published 8420, on the row as on the wire, and **Forget this server and its key** clears the stored
  address, the key and the last channel, because deleting and reinstalling the channel does not clear the
  registry they are kept in. The channel is version 0.2.8.
- **A Roku whose server works no longer fails on its first tune.** The channel it was last left on is stored
  after it is watched once, and the start read that absent value as a number: on a fresh install pointed at a
  working server it threw before the guide could be drawn. Absent now reads as no channel, so the guide stays
  up on the row it would have tuned. The channel is version 0.2.8.
- **A Roku that starts but cannot finish loading says which step failed, and where.** The way up is caught in
  two places now: a scene that cannot paint still writes its reason on the label the XML declares, and a guide
  that throws while it loads or tunes leaves that guide painted with the sentence on it and Settings a keypress
  away, instead of a failure screen. The sentence names the step and the `file(line)` of the first frame the
  caught error's backtrace gives, and the same catch is printed on the dev console in full, so a fault is read
  off the television rather than found by installing another build. The channel is version 0.2.7.
- **A Roku that cannot paint says why instead of standing on its splash image.** The scene paints its first
  frame before it asks the server for anything, so an address that no longer answers costs a request rather
  than the picture, and a transfer that stops moving is given up in ten seconds rather than after the
  platform's own timeout. The start-up is wrapped as well: a scene that throws writes its reason on screen,
  where Settings can still be reached, because the splash says nothing and cannot be pressed. The channel
  is version 0.2.6.
- **The Roku guide's On demand and Settings entries are stops on its strip, not painted labels.** Fast-forward
  past the last filter chip puts the cursor on them and OK opens the library or the settings screen; any arrow
  brings the cursor back to the filter, so OK there still tunes. Stepping a chip also filters the guide now:
  its highlight, its counts and its saved filter used to move over a list that never changed. On a channel
  that has no server yet, On demand says so in one sentence instead of drawing empty shelves. The channel is
  version 0.2.5.
- **A Roku with no server yet shows its settings screen instead of the splash screen.** The guide drew its
  header from the channel row under the cursor, and there is no such row until an address is set, so reading
  a field of it aborted the scene's start-up and the channel sat on the splash image for good –” on every
  first install. The empty guide now draws **No channels yet**, the status sentence is no longer painted
  across the settings rows it was telling the viewer to walk, and **OK** opens that screen, which is what
  the sentence promised and the only way back into it after Back. The channel is version 0.2.4.
- **The Android TV app's On demand screen opens the library.** Every question the library asked went out
  with the server's address on it twice –” `http://192.168.8.227:8420http://192.168.8.227:8420/api/–¦` –” so
  the screen showed `For input string: "8420http"` and no rails. All three ask correctly now –” the grid, the
  rails and the stored place –” which also restores resume points: the place a film stopped at is read back
  instead of failing quietly, so **Resume at 14:02** and Continue watching fill in. A runtime the probe
  measured as a fraction of a second (`6087.518`) no longer stops the screen from decoding: the app reads
  whole seconds, and a series sums its episodes whole on the server. A library that cannot be read says why
  in a sentence –” the address it tried, and whether it answered –” instead of a message from the decoder.
- **The guide's toolbar keeps its own buttons on the screen.** A server that offers a channel group adds a
  chip per group, and past the row's width **On demand** and **Settings** were pushed off the right edge.
  The chips now take the width that is left and the two buttons keep theirs, with the focused chip scrolled
  into view.
- **The channel column is narrower**, so a short channel name no longer leaves a fifth of the screen empty
  beside it, and the programs gain the difference.
- **Back in the guide goes up to the filter chips** instead of hiding the guide from wherever the cursor is,
  so a viewer forty rows down is one press from the chips; one more press from the chips leaves the guide for
  the picture, and with nothing playing it is the twice-asking exit.
- The **container installs a named yt-dlp release** –” the same one the desktop installer pins –” and
  checks the file against a recorded digest before it runs it. Until now the image took whatever the
  project's newest release was on the day it was built, so two images a week apart could resolve a music
  channel differently and neither could say which build it carried. `packaging/versions.json` now holds
  the release and the two Linux digests, the build reads that row and refuses a file whose digest is not
  the one recorded, and a newer release cannot reach a channel merely by being newer.

## [0.1.8] - 2026-12-06

### Added

- A **headless server package** for the Raspberry Pi: `videodyne-server_<version>_arm64.deb`, with an
  amd64 build beside it. It installs the server, the web UI and a Node runtime of its own under
  `/usr/lib/videodyne`, creates a `videodyne` system account, and ships a systemd unit that starts it at
  boot and restarts it if it stops –” so a Pi with no screen is the box behind the televisions. `ffmpeg`
  and the fonts the channel graphics need come from the distribution, `apt remove` keeps your database and
  settings, and `apt purge` is the one command that deletes them. A Pi with a screen is better served by
  the app package below, which is the same server in a window.

- A **Raspberry Pi build** of the desktop app: `Videodyne-Desktop-<version>-linux-arm64.deb`, the same
  window and the same embedded server, packaged for Raspberry Pi OS Trixie 64-bit. It installs as an
  ordinary package –” a launcher under **Sound & Video**, the `videodyne` command, `Depends: ffmpeg` from the
  distribution –” rather than as a kiosk or a service, and closing its window keeps the guide on air for
  everything on the LAN. It is built on an arm64 host, because the server the app carries needs an aarch64
  Node inside the package. Diagnostics on that machine installs the same pinned yt-dlp and Piper builds as
  the other platforms, so YouTube downloads and announcements work there too.

- A **Skip Ads** button over the picture while an advert break is on air. It ends the break on the channel
  and pulls everything that channel airs next back by the time it saved, so the program resumes at once and
  the guide still matches what is on screen. The button appears only while a break is airing with both
  advert switches on, never over a program, and a press cuts the break for every viewer of that channel: a
  channel is one stream they share, so there is nothing per-viewer to skip.

- `/api/items/:id` also answers **`showId`** and **`kind`**, so a client holding a guide row can offer
  *Go to Series* without a second lookup: a program in the guide carries no show id of its own, and the
  detail route is where it can be learned. Both are columns of the row the route already read, a film with
  no series answers `showId: null`, and nothing else in the answer moved.

- A music-video channel can be a **YouTube playlist** as well as a curator's channel. Paste one under
  Setup > Libraries > *Music video channels*, pick the genre it airs on, and its videos join that genre's
  channel with the Artist - Title lower-third and the pop-up facts a music video already gets. The address
  is read at scan time and played from YouTube, so nothing is downloaded: a 24/7-style rotation kept as a
  playlist is what this is for. A channel or playlist you paste is listed in that same table with its own
  on/off and Remove, which it had to be - a `youtube_music` library added by hand used to appear on no
  table at all, because the generic library table keeps that type out.

- A channel started on the **TV** app can be stopped, not only paused: **Back** leaves it and puts
  the guide back with the row you were watching under the cursor, and a remote that has a stop key
  does the same in one press. Leaving the app used to be the only way to free the server's encoder,
  and the banner now says what Back does.

- A support page (`.github/SUPPORT.md`), which GitHub links from the page where an issue is opened: the
  documentation read in order, what to send with a report - `/api/status` and the end of the server
  log, wherever the server runs - and the two things that are not a support channel, a public issue
  for a security problem and the coffee button.

- Rhino's own themed 24/7 stations can be added as live channels: **Rhino Â· The 70s Station** joins the
  live packs and relays the label's own classic-rock, disco and pop music-video loop. It is the first
  live pack addressed by a station rather than by a channel's `/live` feed, because Rhino runs several
  stations at once and a channel address reaches only one of them - so that row has to move with the
  station when a loop is restarted, which `node tools/starter.mjs --live` reports.

- Rhino's remaining themed stations join *The 70s Station* as live packs: **The 80s Station**, **The 80s Rock
  Station**, **The 90s Station**, **The Soft Rock Station**, **The Metal Station** and **The New Wave
  Station** can each be added on its own, so the label's whole 24/7 lineup is available channel by channel
  rather than one loop at a time. Every one answered as Rhino's own stream on 2026-12-05, and each is its
  own channel under its own name.

- A Microsoft Store copy of the desktop app is updated by the Store and never by electron-updater: the
  window answers before the updater is loaded, the menu leaves out *Install a local build...*, and the
  updates line opens the Store's own page rather than a release download. `npm run dist:store` builds
  the `.appx` a Store submission starts from, and it is a manual run because the identity it is signed
  with is the owner's.

- A channel started on the phone can be stopped. Its player's transport gains a stop control beside
  pause, and **Back** collapses a fullscreen player, returns to the list, then closes the app - it used
  to close the app from the collapsed player, and leaving the app was the only way to free the server's
  encoder.

- A film has a transport of its own: pause, ten seconds either way, stop and a `12:34 / 1:52:00` bar, in
  a window and in fullscreen. The arrows and `,`/`.` scrub the film instead of moving the library's cursor
  behind it, and a remuxed or transcoded file is seeked by restarting its pipe at the new position, which
  the bar says out loud rather than freezing.

- A library row says whether it can actually play. `GET /api/ondemand` and `/api/ondemand/rows` now stamp
  each item with **`file`** - `true` when its path sits inside its own library and the file is still on disk,
  `false` for a stream address, a path outside the shelf, or a file deleted since the scan, and a series is
  `true` when any of its episodes is - which is the same rule the `/vod/` routes serve by, answered before a
  client asks. On Demand draws such a row dimmed and says *there is no file for it* on the click instead of
  asking the server for a verdict that comes back `404`. The key is additive: an older client ignores it, and
  a server that sends none behaves exactly as before.

### Changed

- The library's shelves are pages rather than scroll boxes. A rail draws as many whole posters as the window
  holds and turns them with an arrow at each end, so no shelf carries a scrollbar and no poster is cut off at
  the end of one; the genre and decade rails are shuffled once a day, so a shelf is the same all day and a
  different one tomorrow, while Continue watching and the two recently rails keep the order their names give
  them.
- The header beside the player describes the poster under the cursor while the library is up - title, year,
  runtime, rating and one line of plot - instead of the last program that aired.

### Fixed

- The phone app plays a landscape window full screen. Its player pane asked for 16:9 of the full width,
  which in a landscape window is taller than the window: the pane ran past the bottom edge, so pause,
  stop and both seeks were drawn below it, and the list and the bottom bar were squeezed to nothing
  behind it. A window wider than it is tall now gives the player all of it, **Back** leaves the channel
  for the list - which, with the guide and the settings, is the portrait layout - and once the controls
  have faded the channel strip takes their place instead of drawing over them.

- A PIN that works now says so on both Android apps: the phone returns to its channel list instead of
  staying on Settings with a spent PIN in the field, and Settings carries a `âœ“ Connected to <address>` line
  once the device is paired. A refused PIN is still exactly the sentence it was, and a device that has
  never been paired shows nothing.

- A device can ask whether pairing is open **before** it holds a key. `GET /api/pair/status` used to be
  answered "login required" to anything without a cookie - the same answer a wrong PIN gets - so a phone
  that had not been paired could not tell that the server was simply not showing a PIN yet. It now answers
  `{open, expiresAt}` to a device with no credential, and tells it nothing about the PIN itself: the number
  is the screen's, and a status that carried it would be a pair-free pairing.

- **Pair a device** offers the address a phone can actually dial. A workstation with Docker, WSL, a Hyper-V
  switch or a VPN holds several private addresses at once and the card used to show whichever sorted first -
  often `vEthernet (Default Switch)` or a Tailscale `100.x`, which nothing on the house wifi can reach. The
  server ranks them now: a private address before a carrier-grade or a public one, and a virtual or tunnel
  adapter behind every row of its own kind. The list beside it still shows every interface the machine has,
  so a VPN address a more distant device does need is still there to read.

- The desktop app's *Let the TVs and phones on my network watch too* now opens one dual-stack socket
  (`::`) instead of an IPv4-only one (`0.0.0.0`). With the old answer a machine whose LAN address is an
  IPv6 one could not be reached from outside the house at all - and behind a carrier-grade NAT an IPv6
  address is the only door there is. A machine with no IPv6 stack keeps the IPv4 wildcard, so nothing that
  worked before stops working.

- A fresh install of either Android app opens with an empty **Server address** field, and
  `192.168.1.110:8420` is a greyed-out example rather than a value **Connect** would dial. It used to
  be the field's contents, so the first press of Connect reached the author's own LAN on a viewer's
  network; an empty field now answers "Enter your Videodyne server address" and sends nothing.

- A resume place is stored again for a file the server has to remux or transcode. That pipe reports an
  infinite duration and restarts its own clock at every seek, so those files recorded no position at all;
  the bar and the stored place now count from the offset the pipe was asked for.

## [0.1.7] - 2026-12-04

### Added

- The Android TV banner has a master, so the one image a client loads that nothing could regenerate
  is now produced like every other. `Images/Assets/12.png` is a 640x360 plate with the wordmark
  composited onto it, `brand/brand.json` names it as the `banner` master, and `node brand/export.mjs`
  writes `android/app/src/main/res/drawable-nodpi/banner.png` from it byte for byte (#48). The
  wordmark is composited and not generated: the model that draws the plate misspells type.

- A device pairs from its own screen. The server mints an eight-character PIN that lives five
  minutes, is spent by the first device that types it, and is drawn from an alphabet with no `0`,
  `1`, `I`, `O`, `L` or `U`, so nothing shown on a screen can be read as something else and typed
  confidently wrong. A character outside the alphabet is refused by name rather than silently
  swapped. The phone and TV settings screens ask for the PIN first, with the access key behind
  "Or enter an access key by hand" (#167).
- A desktop switch puts the embedded server on the network. The child bound loopback unless the
  first-run wizard's LAN box was ticked, once, ever - so a phone reported that nothing was
  listening about a server that was running. **Let other devices connect**, in the menu and the
  tray, writes the profile and re-creates the child, then proves itself by dialling `/healthz` on
  every address the machine holds: Setup > Network says reachable at the address, or bound but
  nothing answered, which is usually the firewall. Off by default, and `GET /api/network` reports
  the bind it actually took (#167).

### Fixed

- The phone's bottom bar and transport row clear the system navigation bar instead of being drawn
  under it, and the settings column clears the keyboard (#167).
- An Android guide no longer asks the server for an item that cannot exist: a live channel and a
  closedown slot are rows with no item behind them, so `GET /api/items/0` answered 404 to every tap.
  The player takes audio focus, so a call ducks the channel and an unplug pauses instead of falling
  back to the speaker, and the app no longer declares `ACCESS_NETWORK_STATE`, which no Kotlin source
  read (#177).

## [0.1.6] - 2026-12-03

### Added

- On Demand is a set of screens rather than one grid: Home, Movies and TV Shows, each with rails
  for recently added, recently released, one per genre and one per decade, and a continue-watching
  row filtered to the screen in view. Every rail opens its own full list, and a film, season or
  episode page carries the series it belongs to (OND O5, ODHM X2-X3).
- The On Demand grid and its detail pages can be driven without a mouse (OND O6).

### Changed

- A rail's "recently added" follows the scan's own insert order, so the file a scan has just found
  leads the row.

### Fixed

- A library that cannot scan and a video that cannot resolve say why. An unmounted share, a
  missing `yt-dlp` and a curator page that answered with nothing used to read as one name; Setup >
  Libraries now lists each failed library with its reason, and Diagnostics gains a
  `YouTube resolves` row.
- A `yt-dlp` too old for the flag it is given is retried once without it instead of failing the
  resolve.
- The guide banner no longer flickers on a program that has no poster of its own.
- Setup keeps its width: the tab strip wraps, so the panel no longer paints Close outside the
  window.
- The curator checker counts the titles it splits, so a music library's total matches what aired.

## [0.1.5] - 2026-12-03

### Added

- Setup asks once and installs what is missing. The Windows installer offers Full, Lite or Custom
  after the folder is chosen: Full fetches the encoder pair, `yt-dlp` and Piper with one voice,
  each pinned to an immutable release and checked against its digest, and a failed download is a
  Retry or Cancel that finishes the install without that piece. Setup > Diagnostics adds any of
  the three later, one row at a time, and restarts the server so it sees them. A silent install
  fetches nothing (#139).
- HTTPS beside the plain LAN port. Point the certificate and key settings at a pair and the same
  server answers on its own port, so the televisions and this window keep using the LAN address.
  `GET /api/status` says whether TLS is on, the name the certificate is for and how many days it
  has left, and a pair that is missing or does not match stops the start instead of leaving the
  connection quietly on cleartext (#147).
- Setup > Network says what a connection actually is: every address this server answers on with
  the port already on it, the public address the internet sees when asked, whether that address
  is carrier-grade, whether it has moved since the last look, and the exact URL to type.
- A fifth client: a Roku channel that lists the channels and plays one live (ROKU R1).
- The library as a catalog beside the guide, and a library file served directly with ranges, so
  a film starts where it was asked to (#141, #145).
- Pop-up trivia over a program: four keyless sources assembled into the burned captions, a
  MusicBrainz search for a track's recording or an honest miss, and the facts cached so a repeat
  airing costs nothing (#137, #143, #146).
- Optional music-video channels per genre, streamed from the curator's own channel (#140).
- The channels that come with it are Signature, the Libraries tab shows one row per channel, and
  the first-run row names them.

### Changed

- A public port costs a wrong guess more: ten login attempts a minute per address, then a wait,
  and a rejected access key is counted the same way. No log line carries a key.
- The arrow keys are the remote and the program information folds into the banner; the footer
  says -/+ volume.
- Every released file is attested: `SHA256SUMS.txt` covers the artifacts and the two update
  metadata files, and an attestation proves the bytes came out of this repository's own workflow
  (#132).

### Fixed

- A taken port fails fast: the embedded server asks the wildcard when it probes for a free port,
  so a port the container already published is skipped instead of claimed (#81).
- A filter path that holds a quote no longer stops an apostrophe from airing (#133).
- A channel starts in a fresh live folder when the old one cannot be cleaned, instead of keeping
  a folder no viewer can play (#134).
- A library built from symlinks is walked instead of being reported empty (#138).
- An announcer voice is pinned to a revision the speech engine can load, and a voice that cannot
  speak says why and proves its volume with a sample (#153).
- The Android client: the access key leaves a URL, cleartext stops reaching the internet (#149),
  a redirect is followed, the key is not backed up, and a retry that should give up does.

## [0.1.4] - 2026-12-02

### Added

- The guide controls the browser already had came to the window: a click on a row opens a
  program card, Enter watches that program, Up and Down are the volume, Left and Right change
  channel, the comma and full stop seek, and Page Up and Page Down keep the channel step. With
  nothing playing, the arrows browse the guide (#117, #128).
- A break is filled by a combination of whole spots that lands within a second of the length set,
  instead of one pick at a time, and one advert is held out of the next five breaks so a small
  library does not repeat itself straight away (#120, #122).
- A recorded ad break is scanned once at import and cut into the adverts it holds, so each plays
  whole at its own start instead of entering the recording at a random offset (#124).
- Archive.org ad packs can be added from a rebuilt Ads tab, and a channel can take its adverts
  from folders or from a playlist of your own, one chip per channel set (#115, #116).
- Live sources are installed by country, broadcast area or city under the Antenna chip (#118).
- A missing optional binary is offered as an installer with a pinned, hash-checked download
  instead of a warning (#119).
- Optional classic packs and live replay sources (#112), and one work stays one channel however
  it is addressed (#113).

### Changed

- Loudness is measured once per file instead of on every scan, applied as a gain to program
  audio, and the announcer has a volume of its own (#111, #114).
- `packaging/versions.json` is the single version source for the fork's packages, with a build
  script per format and a two-platform matrix (#127).
- The break policy is written down and the spot floor has one owner (#129).

## [0.1.3] - 2026-12-01

### Added

- The app updates itself, so it is the last build anyone installs by hand. It checks about fifteen
  seconds after it starts, and Setup > Settings > Desktop app puts the running version on screen
  with one button beside it: Check for updates, Restart and update once a build has downloaded, or
  Open the download page where a copy cannot replace itself - a portable exe, a deb or an rpm. A
  setup exe built locally can be installed from the menu (#109, #110).
- Eighteen starter channels from archive.org, up from eight: 252 validated rows, with the
  rights-uncertain packs marked item by item (#104).
- The rights holders' own live channels, offered as opt-in packs rather than seeded (#103).
- A channel can be a YouTube library, each video resolved at air time.
- Station logos downloaded in the background for studio, group and genre channels, never
  replacing one set by hand (#100).
- A library can be switched off without losing its items, names or numbers (#96).
- The live buffer reports what it holds at the stream height in use, so Diagnostics says what
  pause and rewind cost before a channel is blamed (#99).
- A show's audio choice outranks the global language, and a channel's audio track is a choice the
  show keeps.

### Changed

- A starter pack is a channel, not a filter chip: it answers TV, Movies or Radio like any other,
  and a guide that already has the old chips loses them on the next start with nothing to reset
  (#108).
- Guide numbers sit in bands by kind, and an existing guide is rebanded once with every move
  logged.
- Every channel row carries the network its chip filters on, and a radio station appears in
  neither the Networks nor the Genres chip (#101).
- A bumper named for the network plays on its channels.

### Fixed

- Esc leaves fullscreen whatever asked for it, and the window comes back with its title bar and
  resize border (#107).

## [0.1.2] - 2026-11-29

### Fixed

- The desktop app starts its server on the port it reserved. A taken 8420 meant the app reserved
  the next free port, waited on it, retried five times and quit saying it could not start the
  server; the server is now told the port that was actually reserved, and a second Save in the
  first-run wizard stops the previous server instead of leaving a second one running (#80, #82).

## [0.1.1] - 2026-11-29

The first build anyone could download, and the release that carried the rename.

### Added

- A desktop app for Windows and Linux: a portable exe, a per-user installer that needs no admin
  prompt, an AppImage, a deb and an rpm, with `SHA256SUMS.txt` over all of them (#75, #77). It
  opens the guide at a remembered address, F11 goes fullscreen, Ctrl+Shift+S changes the server
  and Ctrl+R reloads, and a link to another site opens in the normal browser. It can carry the
  server itself as a supervised child, wait for the health check to answer, and fetch the encoder
  pair a first run needs (#67, #68).
- A first-run wizard that asks what to start and names what a bug report needs (#69).
- The identity in one file, with one command regenerating every asset copy from its master, so a
  copy a client loads cannot drift from the master it came from (#70, #71).
- A public-domain channel catalog from archive.org, synced into a library the scanner can rescan
  (#79, #83).
- The tracked documentation set, with the API reference checked against the routes the server
  registers and the index checked against the directory it lists (#40).
- Plex requests signed with the install's own client identifier (#66).

### Changed

- Every surface carries the fork's own name, with the old header and cookie still accepted so an
  existing client keeps working (#44).
- Channels are named after networks rather than after the medium (#59).
- A duplicate guide number is refused, and the dead per-item channel column is gone (#60).
- The stream height default is read from configuration once, instead of a second environment read
  that could outrank the documented setting.

### Fixed

- A fresh database gains the three columns only the migration added, so a new install is correct
  without it (#2).
- A channel id and a library id are bound in the two statements that spliced them into SQL text,
  and a filter that is not a number is dropped instead of being written into the query.
- The still-check's probe is bounded by a kill timer that is cleared when the child closes, so a
  probe wedged on a network file rejects instead of holding the download worker for ever, and a
  failed spawn settles once instead of starting a sample for it (#56).
- A mistyped password no longer slows every later login: the wait decays with idle time and is
  capped at three seconds.
- The guide is asked for the horizon the scheduler actually plans instead of one two and a half
  times larger, so an IPTV player's grid does not end a third of the way through the document.
- The on-now route answers in the guide's own program shape, so a client renders it with the
  code it already has.
- A media server's cover art keeps its two id namespaces apart when a series and an item share an
  id, and the covers already downloaded keep their names.
- A file the probe could not read is retried after a growing wait - an hour, then six, then a day
  - instead of being written off, and a failed probe no longer zeroes a duration an NFO supplied.
- Only a unique violation on the adverts source counts as a duplicate, so a failing insert reaches
  the scan result instead of being dropped as already present.
- The process stops every channel and exits 1 when it breaks, instead of leaving encoders running
  behind a server that is gone (#64).

### Removed

- The Samsung (Tizen) TV client (#46).

## [0.1.0] - 2026-11-09

- The tree as it stood at upstream `v0.9.3`, taken as the starting point of this fork's release
  line. Nothing was published for this tag and no entry describes it: `0.1.1` is the first build
  anyone could download.

## Adding an entry

A change that alters behavior and is not purely cosmetic adds its line to `[Unreleased]` under
the heading it earns - `Added`, `Changed`, `Fixed`, `Removed` - in the same commit that changes
the behavior, not in a follow-up. Cutting a release moves the block under a new
`## [<version>] - <date>` heading and leaves `[Unreleased]` empty above it.

Two things this file is not. It is not the upstream ledger: [docs/UPSTREAM.md](docs/UPSTREAM.md)
records what diverged from upstream and what was offered back, which is a different question, and
a change can appear in both for different reasons. And it is not a commit log: internal churn - a
refactor, a test, a dependency bump, a document that trued up a change already listed - earns no
line, because a reader is trying to find out what changed for them.

