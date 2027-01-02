# Broadcast

One `Broadcaster` per **watched** channel, shared by every viewer of it, started on the first tune-in
and stopped about 50 seconds after the last one leaves. It is not a transcoder you call per request: it is a
continuous 4-second-segment HLS feed written to disk, and the HTTP layer only serves files from it.

## 1. What one broadcaster owns

| State | Value | Why |
|---|---|---|
| `SEG_SECONDS` | 4 | segment length; also the shortest thing a viewer can skip |
| `LEAD` | 10 s | how far ahead of wall clock the encoder runs, so a slow segment does not starve a player |
| `WINDOW` | 6 | segments advertised in the live playlist — a 24 s live edge |
| `streamTime` | seconds produced so far | carried across ffmpeg runs so the channel is one timeline, not one per block |
| `runNo` | 1, 2, 3 … | each block is its own ffmpeg process writing `r<n>_%v_%05d.ts` into the channel's folder; `%v` is `v` (video) or `a0`, `a1` … (audio renditions) |

A new run starts for every block — a content slice, an advert, an ident, an announcement — with
`-output_ts_offset streamTime`, so the segments concatenate into a continuous stream even though each
one was produced by a different process (`broadcaster.js:1274`). That is the single most important
design decision in the module: it is why an advert can be spliced into a film without re-muxing
anything.

## 2. The common encoder settings

Every run ends with the same HLS arguments (`broadcaster.js:1275-1279`):

```
-f hls -hls_time 4 -hls_list_size 0 -hls_flags independent_segments
-hls_segment_filename <dir>/r<n>_%v_%05d.ts
-var_stream_map "v:0,agroup:aud,name:v a:0,agroup:aud,name:a0,default:yes …"
<dir>/r<n>_%v.m3u8
```

and the same picture pipeline (`encodeArgs`, `broadcaster.js:1092-1101`):

`yadif` (deinterlace) → `scale` + `pad` to `cfg.width × cfg.height` (aspect preserved, black bars) →
`setsar=1` → `fps=25` → `format=yuv420p`, then the hardware tail when VAAPI is active.

The codec is `videoCodec(4, firstRun ? 'superfast' : cfg.preset)` plus `aac 128k, 48 kHz, stereo`
(`broadcaster.js:953-961`). The first run of a channel uses `superfast` deliberately: tune-in latency
matters more than the bitrate of the first four seconds.

Input files are read with `-readrate 1 -readrate_initial_burst <n>`: real time, with a burst big
enough to catch up after a slow seek. A URL input (`ms://` resolved, archive.org, a live source) adds
`-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5 -rw_timeout 15000000`
(`broadcaster.js:1036`, `broadcaster.js:1367`), so a dropped connection is ridden out instead of
failing the segment.

## 3. The seven things it can put on air

| Piece | Function | What it looks and sounds like |
|---|---|---|
| content | `runContent` (`broadcaster.js:1123-1186`) | the file, with the preferred audio track selected, subtitles burned in when needed, pop-up facts on a music video when the switch is on, the channel bug, and a lower-third for a music video |
| a radio track | `runAudio` (`broadcaster.js:1227-1255`) + `audioVisual` (`broadcaster.js:1227-1255`) | generated background, cover art, now-playing text, a live waveform, and synced lyrics when the track has them |
| an announcement | `runPromo` (`broadcaster.js:963-1022`) | a clip from inside the next program at 0.18 volume under the announcer at `promoVolume` (70 % unless it is changed), with UP NEXT / AFTER THAT captions in a bar at the bottom |
| a station ident | `runIdent` (`broadcaster.js:1325-1345`) | a solid color chosen by channel id, the channel number and name, a fade, and a 659 Hz sting |
| closedown | `runSignoff` (`broadcaster.js:1306-1324`) | `pal75bars` with a caption — "has closed down for the night" and when programs resume — over a quiet 1 kHz tone |
| a tuning card | `runTuning` (`broadcaster.js:1359-1377`) | a dark card with the channel's number and name and "Tuning in…", over silence: what a channel that has not put a frame on air yet shows instead of the test card |
| a failure slate | `runSlate` (`broadcaster.js:1346-1358`) | `smptebars` and a tone: what a viewer sees when a piece produced nothing after the channel was on air, or after every cold try produced nothing |

`pickCard` (`broadcaster.js:250-264`) decides between the last two. A channel that has not put a frame on
air yet (`this.aired`) gets the tuning card for its first `COLD_CARD_TRIES` cold failures, and the
test card after that or once it has aired - so the bars and their tone keep meaning that something
failed. A failed `yt:` address is resolved again while the card runs, so the retry is paid behind it
rather than after it.

The radio picture deserves a note because it is the most complex graph in the codebase (`audioVisual`,
`broadcaster.js:1111`): the audio is split, one branch drives `showwaves` (classic) or `showfreqs`
(bars), a second supplies the background — a blurred, enlarged copy of the cover in `blur` style, or a
flat color — the waveform is overlaid at the bottom, the cover is overlaid on the left, and four
`drawtext` layers read their text from files. Text lives in files because a caption with an apostrophe
or a comma in it is otherwise a filtergraph injection (`textFile`, `broadcaster.js:1102-1115`).

## 4. Paths, fonts and the colon rule

`filterPath` (`streams.js:234`) turns a Windows path into something ffmpeg's filter parser can read:
forward slashes, and **every colon doubled**, because ffmpeg unescapes the graph and then the option —
a drive letter needs two backslashes to survive both passes. A path without a colon is byte-identical,
so the Linux container is unaffected.

A quote is the one thing it cannot escape (#24): neither one nor two backslashes before it survive the
two parsing levels, so a file from outside the channel's own folder is **copied in first**.
`stageAsset` (`streams.js:243`) writes it into `<this.dir>/assets` under a name hashed from its path,
modification time and size — a re-uploaded logo is a new copy — and the graph names the copy (`asset`,
`broadcaster.js:964`). That covers every option carrying a config or media path: `movie=` for the
channel logo, `subtitles=filename=` and `fontsdir=`, and every `drawtext` `fontfile=`
(`broadcaster.js:895-896,956,1045,1049,1062-1063,1084-1085,1115`). A copy that fails hands back the
original path, so a staging problem costs the logo, never the channel. What this instance writes
itself (`captions/*.txt`, the lyrics `.ass`) already lives in that folder and goes straight through
`filterPath`.

When no font file exists, every `drawtext` layer is skipped rather than failing the run - each graph
adds its text only behind `fs.existsSync(cfg.fontFile)` (`broadcaster.js:882`, and again in each
card's own graph) — the program still plays, it just has no captions or bug.

## 5. The loop that decides what plays

`loop` (`broadcaster.js:773-896` onward) is one `while (!this.stopped)` cycle: ask the schedule for the
block at `now + LEAD` (`getBlockAt`, `scheduler.js:662`), then dispatch on `block.kind`:

| Block kind | Played by |
|---|---|
| `content` | `runContent` (or `runAudio` when the item is a track or talk) |
| `ad` | `runContent` with `in_point` and a duration, no bug text logic beyond the usual |
| `promo` | `runPromo`, using the `promos` row the block points at |
| `ident` | `runIdent`, or the user's own clip when the block carries an `ad_id` |
| `signoff` | `runSignoff` until the block ends |

A hole in the schedule is not a crash: the broadcaster asks the scheduler to extend its own channel
(`ensureChannelSchedule`, `scheduler.js:620`) and, if the hole is immediate, fills it with a ready
advert of the right kind (`pickFiller`, `broadcaster.js:1023-1060`, logged as
`schedule hole of Ns filled with ad`). With no advert available it plays a card, chosen by `pickCard`:
the tuning card while the channel has not aired yet, the test card otherwise.

`signoff` blocks are the one kind that is not re-evaluated at `LEAD`: the test card runs until the
block's `end`.

## 6. The pause / rewind window

The live playlist *is* the window: `windowSegs = max(6, pauseBufferMinutes × 60 / 4)` segments are
advertised (`broadcaster.js:302`), so with the default ten minutes a player can seek back 150 segments
— there is no second playlist and no separate buffer to keep in sync. `playlist()`
(`broadcaster.js:584`) answers the master at `/live/:id/index.m3u8` when the window carries audio
renditions (`masterPlaylist`, `broadcaster.js:150-171`): one `EXT-X-MEDIA:TYPE=AUDIO` entry per audio
stream of the channel, rendition 0 the `choose()` pick (`audioOrder`, `broadcaster.js:134-141`), beside one
video `EXT-X-STREAM-INF` that carries the group. Each rendition's media playlist is the same route
with `?r=v` or `?r=aN`, and emits the last `windowSegs` entries with `#EXT-X-MEDIA-SEQUENCE` and a
`#EXT-X-DISCONTINUITY` at each run boundary so a player knows the encoder restarted between blocks. The
segment after that tag also carries `#EXT-X-PROGRAM-DATE-TIME`, the wall clock the loop started the run
for, so a player can tell a program change from an ordinary segment and knows the instant to start from.
A run whose file has one audio stream fills every rendition slot with that file, so a switch made during
a program stays continuous through the ident or advert after it. The trim drops the video segment and
every rendition's segment on the same schedule (`broadcaster.js:589-593`).

The master also carries the file's own **subtitle** tracks: one `EXT-X-MEDIA:TYPE=SUBTITLES` entry per
text track - a sidecar beside the video, and every embedded text stream the probe saw, never a bitmap
a browser could not draw - grouped as `subs` and named by the same `SUBTITLES="subs"` on the video
variant (`masterPlaylist`, `broadcaster.js:150-171`). A list of one is one entry; a channel that has never
carried a text track leaves the master exactly as it was, and one that has keeps its group for as long as
it is on air, whatever piece is playing. Each subtitle rendition's media playlist is the video's own
schedule with `.vtt` files in place of the `.ts` ones, and each file holds the cues that are on screen
inside its segment - the window counted from the run's first frame, so a cue and the picture it
belongs to cross a run boundary together (`writeSubs`, `broadcaster.js:726-744`). Every file opens with
`X-TIMESTAMP-MAP`, the pair that says where its zero sits on the stream's clock, because the cues are
cut against the file and the picture is stamped by the encoder. The track is extracted
once to the config folder and cut in Node (`src/webvtt.js`), so there is no second ffmpeg per segment;
a piece with no text track - an ident, an advert, a music video - answers a one-line empty WebVTT for
every slot, which is what stops the last program's line from being drawn over what comes next. The web
player's `V` key lists these, and a player that was handed only the master finds them by itself
(`hls.subtitleTracks`).

The players bound their own distance from that edge. The web UI starts three segments behind it and pulls a
picture back once it is six behind - `SYNC_SEGS` and `DRIFT_SEGS` (`public/app.js`); the Android app opens
every channel through `LiveRules` (`android/app/src/main/java/com/videodyne/LiveRules.kt`), which is the same
three-and-six. A player with no ceiling keeps whatever drift a slow minute gave it for the rest of the
program, and on a link that is one segment short that is a rebuffer every few minutes.

On the web that ceiling is a seek, not a speed-up: hls.js re-seeks to its own sync point on every playlist
refresh, and it answers a paused picture as readily as a playing one. Six segments is 24 s from the edge and
a clean picture plays 12 s from it, so a rewind or a pause that left the picture 12 s or more behind the sync
point was dragged back to live, and the window described above could never be reached. The ceiling is
therefore armed only while the picture is at the edge (`guardDrift()`): a step back or a pause stands it
down, and `goLive()`, a skip, or a picture that has played its way back to the edge arms it again. hls.js has
a `maxLiveSyncPlaybackRate` to close a gap by playing faster, but it reads that only in low-latency mode and
this playlist is not one - so on the web the ceiling is the only lever, and on Android the 1.2x is Media3's
speed band in `LiveRules`.

Files are kept a little longer than they are advertised — `windowSegs + 6` before the oldest is
dropped (`broadcaster.js:574`) — which absorbs a player that is a segment behind. A dropped file the
OS refuses to unlink is parked by `createReaper` and retried on the next sync, reported once if it
never comes free; stopping the channel removes the folder entirely, which is the backstop
(`broadcaster.js:428-433`).

The same hold meets a channel at the other end, and there it used to cost the viewer the stream: a
start wipes its folder before it plays (`broadcaster.js:343`), so a player still holding a segment of
the previous run answered `EPERM`/`EBUSY` and the tune-in failed. Now the wipe retries, and if the
folder still will not go the channel starts in the next numbered folder instead — the one it could not
clean is reported and left behind (`clearLiveFolder`, `broadcaster.js:1538-1549`; `nextFolder`,
`broadcaster.js:1317`), never reused.

Two different stops, and the difference matters when a stream seems to linger:

- **explicit** — the last viewer calls `POST /live/:id/stop`, `leave()` stops the channel at once
  (`broadcaster.js:376`);
- **abandoned** — a viewer that simply stops fetching is forgotten after 48 s and the channel then
  stops, but not before it has been alive 25 s (`broadcaster.js:354`).

So "one encoder per watched channel, stopped 48 seconds after the last viewer leaves" is true for the
abandoned case; an explicit stop is immediate.

One encoder is the steady state, and for a few seconds at each run boundary it is two. A run that has
written its first segment hands the loop back when the media it has left is within the pre-roll, so the
next piece's ffmpeg starts while the last seconds of this one encode and the edge of the playlist keeps
moving instead of standing still for the 2.0 s start and 5.2 s first segment measured on a live server.
The pre-roll is what the channel measured, the worst spawn-to-first-segment of its last three runs less one
target duration plus a second (4.2 s for 7.2 s), between 3 s and 12 s. Two is a ceiling: a third spawn
waits for a close. The next run's segments are listed only after the run before it has ended, so the
media sequence and the one discontinuity on a run's first segment are as they always were. Stop, Skip
ads and Next song end every encoder the channel has, and a skip drops the run started early without
listing any of it. Because the next piece starts early the channel runs a little ahead of its schedule at
each boundary, so the piece after it is read up to 10 % slower until the lead is back inside `LEAD` plus
the pre-roll.

A **paused** viewer is the third case, and it is why `?hold=1` exists. A native player (Media3, a
Roku's `Video` node, a browser tab in the background) makes no request at all while the picture is
held, so on the playlist request alone it would be forgotten 48 s in — and `stop()` deletes the folder
it had paused into. So a paused client sends **one** request,
`GET /live/:id/index.m3u8?v=<viewer>&hold=1`, and `hold` (`broadcaster.js:428-433`) keeps that viewer. It
stays until `pauseBufferMinutes` runs out — the setting's own promise, "how long you can pause live
TV" (`src/db.js:335`), 0 meaning no hold at all. The next ordinary playlist request clears it, because
a viewer fetching the playlist is watching again, and `leave()` clears it at once. A timer on the
client cannot do the same job: a hidden tab and a phone in Doze both throttle one to nothing. The
reaper's rule is `reapViewers` (`broadcaster.js:195-208`), pure and tested on its own; the channel is
still stopped the moment nobody is left. A pause therefore holds the encoder and its share of the
uplink for as long as the buffer lasts, which is the cost of the window being there when the viewer
comes back.

A skip is the other end of that same window. `POST /api/channels/:id/skip` takes the break off the
*schedule* and kills the run on air (`skipBreak`, `broadcaster.js:941`), which ends it on the stream
at that instant — but the player holds whatever it has already fetched, and it sits three target
durations behind the edge (`SYNC_SEGS`, `public/app.js`). The window keeps only the killed run's
segments that had finished airing when the press landed (`broadcaster.js:513`), so the programme's
discontinuity is where the window starts and the sync point cannot land on a spot the viewer skipped.
Every client still moves itself: each reads the playlist edge at the press - the end of the last
segment the killed run finished, which is where the next run starts its PTS, `broadcaster.js:1274` -
and hops there once a cushion of program follows it. On the web that is
`resumeAt` and `hopPastBreak()` in `public/app.js`, once `liveSyncPosition` has passed it; on the TV
and the phone it is `skipResumeAtMs` and `LiveRules.hopReady`; on the Roku it is `m.resumeAt` and the
one-second tick. The press costs a moment of rebuffer rather than the spots. Landing at the cut itself
is deliberately avoided: the encoder is back at 1x, so a picture placed there would starve.


## 7. Live channels

An IPTV or YouTube channel has no schedule at all (`loopLive`, `broadcaster.js:1256-1271`): resolve the
source (`openLive`, cached for a few minutes), relay it with `runLive`, and if it produces nothing,
play six seconds of slate and retry. A YouTube live with separate audio and video is mapped as two
inputs (`runLive`, `broadcaster.js:1272-1282`). A live radio stream is given the same generated picture as
a radio track, labelled `LIVE RADIO`.

## 8. When it goes wrong, what you see

| Symptom | Cause | Where to look |
|---|---|---|
| `[chN] ffmpeg: …` with three stderr lines | the encoder rejected something; the last 1500 chars of stderr are kept | `broadcaster.js:1310` |
| `[chN] failed command: …` | the run produced no segments at all — the full command, key-redacted, is logged so it can be reproduced by hand | `broadcaster.js:1310` |
| `run N made no segments` in `WBTV_DEBUG` | same, at debug level with the arguments | `broadcaster.js:1308` |
| a viewer sees bars and a tone | the slate — nothing playable for that block | `runSlate` |
| `schedule hole of Ns filled with ad` | the schedule ran out and an advert covered it | `pickFiller` |
| tune-in timing lines | `WBTV_DEBUG=1` prints schedule, probe, spawn and first-segment timings | `broadcaster.js:334` |

Every command and every stderr line passes through `hideKeys` (`config.js:20`) before it is printed:
`api_key=`, Subsonic `t=`/`s=` tokens and `X-Plex-Token` are replaced with `***`. A source URL with a
password in it never reaches a log.

## 9. What the tests cannot tell you

Nothing in `test/` spawns ffmpeg, by design (`test/streams.test.js` tests the *choice* functions, not
the process). So a change to a filtergraph is verified by watching a channel, and the honest evidence
for it is: the channel id, the block kind, and the `[chN]` line or the picture. A filtergraph nobody
watched is a hypothesis — and it fails loudly rather than subtly, because a rejected filter means no
segments at all and the failure is logged with the command.

A skip makes a claim about the *player* as well as the encoder, and no test can hold it either: the
hop above is a seek, so the evidence for it is a press taken on a real break, with the seconds between
the press and the resumed program read off a stopwatch by whoever pressed. A channel id and a
`[chN] advert break skipped` line prove the cut; they say nothing about what the picture did.
