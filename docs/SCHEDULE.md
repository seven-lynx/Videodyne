# Schedule

The schedule is generated ahead of time and **persisted**, so the guide, the stream and the XMLTV feed
always describe the same thing, and "what was on an hour ago" is a query rather than a guess
(`scheduler.js:9-15`).

Two tables carry it: `programmes` is what the guide shows, `blocks` is what actually plays. One
program is usually several blocks — the content slices and the adverts between them.

## 1. The window

| Constant | Value | Meaning |
|---|---|---|
| `HORIZON_HOURS` | 14 | how far ahead every channel is planned |
| `HISTORY_HOURS` | 2 | a channel with no schedule starts no earlier than this, so a fresh install does not backfill yesterday |
| prune cut-off | 3 h | everything that ended earlier is deleted (`scheduler.js:612-619`) |
| top-up | every 10 min | `server.js:1000`; a broadcaster that finds a hole calls `ensureChannelSchedule` for its own channel |

The 14-hour horizon is the reason `iptvout.js` asks for 14 hours of guide (`iptvout.js:44`): asking
for more leaves an IPTV player's grid blank at the end.

## 2. One channel at a time, never two planners

`ensureSchedule` (`scheduler.js:627-647`) is single-flight: a second call while one is running returns
the same promise. It builds the plan context once (settings, ready adverts, idents), then plans each
channel and `setImmediate`s between them so the web server stays responsive. A channel that throws is
logged and skipped — one broken channel must not stop the eleven after it.

`rescheduleFuture` (`scheduler.js:648-661`) is the destructive one: it waits for a running plan, then
deletes future `programmes` and any orphaned ad blocks in one transaction, and re-plans. It is called
when a setting, a library or a channel changes.

## 3. Choosing what airs

`makePicker` (`scheduler.js:46-107`) reads the last 400 programs on the channel and then:

| Channel kind | Rule |
|---|---|
| movies | never one of the last `min(films/2, 100)` films it aired, then the oldest band of what is due, drawn by daypart |
| tv | the **show that is due** - one that has not aired in the window before one that has, then the one that aired longest ago - never the same one twice in a row, then that show's **next episode** in season/episode order, wrapping to the first |
| tv, with films mixed in (a channel group) | `show_id` is null for films, so the group is one turn in the order, and the film inside it is picked at random and never the one just played |

Two details that look like bugs and are not: a show's episodes are ordered by `season`, `episode`,
then path (`scheduler.js:56`), and the "where the show got to" position is recovered from what already
aired — which is why a restart continues the series rather than starting it again.

### Which show goes next

Every pick starts from what the channel has **not aired in the window**. `dueOrder`
(`scheduler.js:769`) reads the last airing of each show out of `programmes`, and a show with no row is
due before any show that has one. Nothing is stored to remember a position — a pick writes the row the
next pick reads — so a cold window works through the channel's shows once each before repeating any,
and a restart carries on with the cycle rather than starting it again.

Once every show has had its turn the draw is daypart-weighted **inside the oldest band**: `byKey`
(`scheduler.js:788`) narrows the pool to `max(3, ceil(shows/8))` of the shows that aired longest ago.
That is what a channel bigger than its window needs — the shows that have waited are the ones on offer,
and each pick moves one of them to the back.

So a window promises this, and only this:

| Shows `S` against entries `N` | What the window does |
|---|---|
| `S ≤ N` | every show airs once before any show airs twice |
| `S > N` | the window is one slice of a cycle `ceil(S/N)` windows long, and the next one opens with what this one never reached |

`N` is the horizon divided by what a program costs: roughly 27 to 37 entries of 22-minute episodes, 16
to 18 of 44-minute ones, single figures for films. A library bigger than that is a library bigger than
the channel, and the answer is another channel rather than a longer window — the guide and the XMLTV
feed are both fourteen hours (`iptvout.js:44`), so planning further ahead fills a player's grid with
what it will not read.

Two more things that look like bugs and are not. An episodic show spends **one turn per episode**, so
"every show once" and "every episode once" are different promises, and the second is far longer. And
`autoDaypart` decides the hour among the shows that are due rather than whether they air, so a horror
show that comes up at noon still airs — once.

Dayparting is a **weight**, never a filter (`weigher`, `scheduler.js:23-36`): with `autoDaypart` off
every item weighs 1; with it on, `classify` puts the item in a bucket from its genres and age rating
and `daypartWeight` scores it for the hour. A channel therefore never runs out of things to play — it
just plays the right things more often.

## 4. Filling one slot, in order

For every program the planner emits (`extendChannel`, `scheduler.js:337-448`):

1. **Closedown first.** If the clock is inside the sign-off window, one `signoff` block covers the
   whole window and planning resumes when it ends (`scheduler.js:377-379`).
2. **Before the program**: adverts up to the next grid line (`alignMinutes`), then the "coming up
   next" announcement, then the station ident. The order is deliberate — the promise is that the
   program starts on the grid line, so the filler goes before it, sized to fit.
3. **The ident** is the user's own clip when an ident library has one of 1–20 s — the clip whose file
   name carries the channel's network (`bump-nightshade.mp4`) when there is one, any of them
   otherwise — else a generated card of `IDENT_SECONDS = 5` (`scheduler.js:289,389-393`).
4. **The program is split** only when adverts are on and it runs at least 15 minutes:
   `breakSegments(D, every) = clamp(round(D / everyMinutes), 2, 40)` parts (`scheduler.js:303-311`),
   each cut nudged by ±6 % of a part so breaks do not land on the same beat every time.
5. **Each mid-break** targets `breakLengthMinutes × 60 × rand(0.7, 1.2)` seconds (`scheduler.js:439`),
   filled by `fillAds` to within a second, out of whole spots.
6. The `programmes` row is inserted with `end = start` and corrected once its last block is placed
   (`scheduler.js:433,444`) — a program's duration is the sum of its blocks, not the file's runtime.

`fillAds` (`scheduler.js:243-288`) is worth knowing when adverts look odd. A break is a
**combination** of spots landing within a second (`FILL_TOLERANCE`) of the slot it was given — a bounded
search over `ads.duration` (`bestFill`, `scheduler.js:215-236`, at most 24 ranked candidates) rather than one
pick at a time, so a 66 s slot against 24/23/22/21 s spots plays 23 + 22 + 21 whole instead of reaching 69 s and
cutting one. An ad is never repeated inside one break, and never the same one twice running across
breaks. Where the slot itself is the promise — the fill before a program starts on its grid line — the
last spot is trimmed onto it, never below `FILL_FLOOR` seconds (`CUT_FLOOR = 3` in `media.js:60-61`, where
the number lives, so the scan and the break drop the same fragment); a mid-break plays whole spots and
runs short instead of padding itself with a repeat, or does not happen at all when the rotation window
has emptied the pool, and one log line a pass says so. A "reel" — anything over `REEL = 600` seconds,
i.e. a recorded ad break — is entered at a random offset and played for as long as the slot needs, unless
the row carries a **cut list** (`ads.cuts`): `blackdetect` runs once, at import, over the file that was
downloaded (`detectCuts`, `media.js:106`), and each advert the scan found is a spot of its own - played
whole, entered at its own start (`adSpots`, `scheduler.js:203`) rather than halfway into the recording. A
reel nothing could be cut out of keeps the random offset. A break is capped at 60 pieces.

## 5. The other three channel shapes

| Kind | What a "program" is | Where |
|---|---|---|
| music, radio | a 30-minute rotation of tracks, one block per track; the guide entry's title is the first track and its description is the whole list. No adverts: a jukebox plays back to back | `extendRotation`, `scheduler.js:457-503` |
| clips | the same 30-minute rotation, and a break after each entry when adverts are on - the one rotation channel that breaks, because its programs are television | `extendRotation`, `scheduler.js:457-503` |
| talk (podcasts, audiobooks, interviews) | one item per entry, and a break between two programs when adverts are on | `extendTalk`, `scheduler.js:521-593` |

Which spot a channel may air is one table, `AD_KINDS` (`scheduler.js:335`): a spot made for
television (`tv`, the kind every shipped pack carries) airs on TV, clips and film channels, a trailer
(`movie`) stays on film channels, and `all` airs anywhere. A break on a rotation or talk channel is
sized like a mid-break (`breakLengthMinutes × 60 × rand(0.7, 1.2)`) and is written with no
`programme_id`, so it belongs to no guide entry and the guide shows the gap a viewer sees.

Rotation rules: a zero-length file is filtered out (it would otherwise add thousands of blocks to fill
half an hour), the last `min(tracks/2, 200)` tracks are avoided, and the same artist is not played
twice in a row when the pool allows it (`scheduler.js:457`).

Talk rules, per library type:

- **interviews** — shuffled, avoiding the last `min(items/2, 100)`.
- **podcasts** — grouped by album (else artist), each group in `episodeOrder` (air date, then
  disc/track, then file name), rotating between shows and continuing each show where it left off.
- **audiobooks** — one book at a time: the next chapter, then the next book starting at chapter one.

The position comes from the last 400 rows of `programmes`, so a restart resumes the story.

## 6. Dayparting and era-matched adverts

`daypart.js` holds the two pure functions that decide this, and both are testable without a server:

- `classify(genres, rating)` folds genres and a normalized age rating into a bucket (children,
  family, general, teen, adult, horror and so on).
- `daypartWeight(bucket, ts)` scores a bucket for a local hour — cartoons after school and on Saturday
  morning, horror and mature content late.
- `guessAdYear(text)` reads a year out of an ad's title or folder (`1994`, `1990s`, `80s`);
  `programmeYear(item)` answers the program's; `eraWeight` prefers the near ones.
- A pool can come from a pack: `src/adpacks/` holds the curated archive.org spots grouped by decade
  ([ADPACKS.md](ADPACKS.md)), and each row's year arrives in its title for exactly this reason. One
  rule follows: no year may survive inside a manifest title, or `guessAdYear` reads that one instead.

Both are *soft*: no item is ever excluded, and `pickWeighted` (`daypart.js`) only changes how often
something comes up.

## 7. Closedown

`signOffEnd(settings, t)` (`scheduler.js:313-334`) answers "when does the closedown that contains `t`
end", or null. A window that crosses midnight (`23:00`–`06:00`) is handled, and `from === to` means
"off" rather than "all day". The guide shows the block as *Off air / Closedown* (`guide.js:89-95`), and
the broadcaster plays a test card for it.

## 8. Why a rescan does not reshuffle the guide

`runScan` (`server.js:120-178`) records how many upcoming programs each channel has **before**
scanning, then again after, and re-plans only the channels that lost some (their media vanished). A
scan that found no change does not even rebuild the channel list (`server.js:146-148`). That is what keeps
"what's on at 8" stable across an hourly rescan — the alternative, re-planning everything, would change
the answer every hour.

## 9. What a planner failure looks like

- One channel throwing → `[plan] channel N could not be planned: …`, the rest continue
  (`scheduler.js:638`).
- No items with a known runtime → that channel is skipped silently: `extendChannel` returns when its
  item query is empty (`scheduler.js:347`). A channel in the guide with nothing on it therefore
  means "every item on it is unprobed", which is a scanning problem, not a scheduling one.
- A hole found at play time → the broadcaster calls `ensureChannelSchedule` for its own channel only
  (`broadcaster.js:696`, via `ensureChannelSchedule`, `scheduler.js:620-626`).

