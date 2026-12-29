# Everything Videodyne does

The complete feature list, by area. For what's new in each version see the [releases](https://github.com/seven-lynx/Videodyne/releases). For where Videodyne is ahead of, and behind, other tools see [COMPARISON.md](COMPARISON.md).

## Channels, built for you

- **Automatic channel inference** from your `.nfo` tags and folders. You never create a channel.
  - TV shows go on a channel named after their `<studio>` (BBC One, ITV1, Channel 4...). A show can sit on several studio channels.
  - Shows with no (big enough) studio land on themed **genre channels**, e.g. *The Spooky Channel* for Horror.
  - Movie libraries feed movie channels only: **genre** (*Fright Night Cinema*), **studio** and **decade** (*1990s Cinema*) channels.
  - **Franchise channels** when the library holds one: *Marvel* and *Marvel Multiverse*, *DC* and *DC Universe*, *Star Wars* and *Star Wars Saga*, and *Bond*, beside the marathon brands *Tradecraft* (*Mission: Impossible*), *Precinct* (*Lethal Weapon*), *Vault* (*Ocean's*), *Behemoth* (*Jurassic Park* and *Jurassic World*), *Paradox* (*Back to the Future*), *Apex* (*Planet of the Apes*), *Hive* (*Alien*), *Castle Rock* (Stephen King), *Treasure* (*Indiana Jones*), *Outbreak* (*Resident Evil*), *Machine* (*Terminator*) and *Pixar* - each inferred from titles and studio credits, and each playing in the order the story asks for (Star Wars episode order, the MCU timeline) and looping. A film franchise appears at three films.
  - **Music videos** become genre and decade channels (*Pop Videos*, *Rock Box*, *1990s Music TV*), numbered from 500.
  - **Pop-up facts** on a music video channel (Setup > Presentation): short trivia burned into the picture from MusicBrainz, Wikidata, Wikipedia and the NFO beside the file, laid out clear of the lower third and the channel bug. At most eight to a track, a track with nothing to say airs unchanged, and nothing at all is fetched while it plays.
  - **Radio** stations by genre and decade (*Jazz FM*, *1990s Radio*), numbered from 800.
  - **Spoken-word stations**: interviews, podcasts and audiobooks, one station per library.
  - **Live** channels (IPTV playlists, HLS links, YouTube live), numbered from 600.
- **Signature channels on a first boot**: public-domain and Creative Commons packs (*Dragnet*, *The Beverly Hillbillies*, *Ozzie and Harriet*, *Prelinger Reel*, *Old-Time Radio*...) arrive as ready-made channels before any folder is added, and each one is yours to rename where it is listed - the name you give it is kept through every scan, with the channel's number and logo. Add one back, or remove one, on the Channels tab. Seven optional archive packs are offered without being seeded: *Sherlock Holmes*, *The Adventures of Robin Hood*, *Cliffhanger*, *Slapstick*, *Midnight Gothic*, *Screwball* and *Matinee*. Twenty-one **live** packs are offered as an opt-in addition too: NASA TV, two film and television channels (*FilmRise Television*, *The Bill*) and eighteen music channels the labels, stations and curators run themselves (*Nuclear Blast*, *Spinnin' Records*, *Hospital Records*, *Lofi Girl*, *Ninja Tune*, and Rhino's seven themed stations, *The 70s Station* through *The New Wave Station*...). They are streams rather than catalogs, so they are never added for you, and they play through yt-dlp like any YouTube live link.
- **A YouTube channel, opt-in**: paste a channel URL on the Libraries tab and its uploads become one channel. Nothing is downloaded: each video's link is resolved with yt-dlp as it airs. Tick **Full-length videos only** to keep just videos 40 minutes or longer, stored as films with their upload date and played newest first - the replay-channel shape for an official full-game feed. Off until you add one, and the docs recommend public-domain and Creative Commons uploaders only.
- **Music video channels, mostly opt-in**: Setup > **Channels** offers one curator for every genre the roster names and three playlist rotations beside them - 31 rows, from UKF to THE FIRST TAKE, Motown, Blue Note and Night Out, Tripping and Chilling - and adding one files its videos under that genre, so they land on the genre's channel in the guide (Hallyu, Sublevel, Shinkansen...), with the artist taken out of each upload title. The three rotations are channels of their own, added once on the upgrade that brings them and removable like any other channel. Nothing is downloaded and no disk is used: each video's link is resolved as it airs, so a link the site refuses leaves that block as the test card rather than the channel dark, and a channel that has not put a frame on air yet shows a silent tuning card naming it while it starts; **Setup ▸ Diagnostics** counts those refusals with the reason. A folder of your own music videos is the other road, added as a *Music videos* library, and it fills the same genre channels. Not a Signature pack, and `node tools/music.mjs` checks that a curator still lists enough to fill a channel — including how many of its titles come apart as *Artist - Title*, the same count the scanner uses and the number that decides whether a channel can show a lower-third or a pop-up fact at all.
- Duplicate station names are disambiguated automatically.
- **Edit anything**: rename, renumber, switch channels on and off, upload a logo. Your edits survive rescans.
- **Switch a whole source off** (Setup > Libraries, the *On* box on any row): its channels stop airing while the library, its items and every channel name and number stay, so switching it back on restores the guide instead of rebuilding it. A pack, a folder or a whole live playlist you only want out of the way does not have to be removed - and a rescan cannot switch it back on.
- **Station logos in one click**: Setup > Channels can fetch US, Canada and UK logos, and the streaming services (Apple TV+, Netflix, Hulu, Max, Prime Video, Paramount+, Peacock), from [tv-logos](https://github.com/tv-logo/tv-logos) for your studio and group TV, movie and clips channels. The download runs in the background (close Setup and keep watching), an existing logo is never replaced, and IPTV, YouTube, starter, live, music, radio and roster channels are left alone.
- Minimum channel size, genre channels for every show, movie studio/decade channels and the films needed for a studio channel are all adjustable.
- **One title, one home, one copy, when you ask for it**: a film tagged Horror and Comedy airs on both channels by default; *Airs on one channel only* sends it to the channel whose tag is rarest, so a small genre keeps it. The same film in two libraries is assigned twice by default; *Assign one copy* (or *Assign the folder copy*, which prefers a folder over a media server) assigns one and leaves the other's row for a later rescan. Both choices are made again on every plan, so changing one back needs no rescan.
- Channel search box, a kind row (All, Movies, TV, Music, Radio, Live) and *Empty only* / *Disabled only* filters, plus *Enable shown* / *Disable shown* for bulk switching over the rows drawn. Empty channels (their library was removed) are marked *empty* and can be removed with one click.
- **Five sections, one screen's worth at a time**: Setup > **Channels** opens on Signature packs, Music channels, Live, Custom channel and All channels, each a collapsed section carrying how many rows it holds, with a chip row above them that opens the one you name and scrolls to it. The channel table is not drawn until **All channels** is opened, the form for a channel of your own sits behind **New channel**, and the sections you leave open are the ones you find open next time. The table draws 100 rows at a time behind **Show more**, and the filters narrow what is drawn.

## Music videos

- Setup > **Channels** offers one optional channel per genre the roster already names, plus three
  playlist rotations beside them - 31 rows, each naming the curator whose channel or playlist it reads
  (UKF, THE FIRST TAKE, Motown, Nuclear Blast, Blue Note, Night Out, Tripping, Chilling). Adding one files
  its videos under that genre, so they land on the genre's own channel in the guide with an artist taken
  out of each upload title; nothing is downloaded and no disk is used. The three rotations are **channels
  of their own** instead - *Night Out*, *Tripping* and *Chilling*, each in the 5xx band, under the Music
  Videos chip and under Custom - and they arrive already added on the upgrade that brings them, each with
  an on/off and a Remove. A removed one stays removed.
- A channel page or a playlist you paste is read the same way, and a 24/7-style rotation kept as a
  playlist is what that is for. The rights in what it airs stay the curator's: a video being on YouTube
  is not a license to keep a copy of it.
- **`tools/mvdl.py`** is the command-line way to fetch music videos onto your own disk for a folder
  library: it reads artists from Navidrome (`top 20` takes the artists with the most songs), finds
  official videos through MusicBrainz and yt-dlp, and keeps only official uploads (a live recording is
  fine when it is the official video), rejecting lyric, audio and still-image uploads. See
  [tools/README.md](../tools/README.md).
- Downloading from YouTube or Vimeo may go against their terms. It is your choice to use it, and
  Videodyne does not enable it by default.

## Channel groups

- Every TV, movie, music-video and clips library can be given a **channel group** (Setup > Libraries). Libraries that share a group name become **one channel**: for example *Stand Up Films*, *Stand Up Shows* and their *Unmanaged* folders all in the group "Stand Up".
- Each library chooses how it becomes channels: **genre / studio channels** (the default), **one channel** (only the group channel), or **both**.
- **Clips / interviews** is a library type for short videos of every kind: one channel, shuffled in half-hour rotations. It is the one rotation channel that takes ad breaks once they are switched on - its programs are television - while a music or radio station never does.
- **A custom channel**: name it, pick its medium (TV shows, films, clips or music videos), and tick the folders and titles it is made of **inside a library you already have** - a Bond channel is the folder of each Bond film, and a title that shares its folder with another is picked on its own (Setup > Channels). Nothing is added to the library and nothing is rescanned, the titles keep airing on the channels they already did, and the channel appears under the chip its medium names and under **Custom**. Its sources are editable afterwards, its name, number and logo are editable like any other's, and it starts **without advert breaks** with a tick to switch them on. A playlist URL is a live channel instead: check the link, tick the station you want, and that one stream becomes a channel - or take the whole list as a source with its own switches.
- `tools/jfplan.mjs` reads a Jellyfin server and proposes a matching set of Videodyne libraries and groups (read-only).

## The schedule

- **A real, persistent schedule**, planned ahead (about 14 hours) and saved. The guide, the stream and the XMLTV feed always agree.
- **Every show gets its turn**: a channel airs the shows it has not had on in the window before it repeats any, and dayparting decides the hour among the ones that are due. When a library is bigger than fourteen hours it becomes a cycle instead of a lottery, and each window opens with what the last one missed.
- **Join mid-program**, like real TV. Every viewer of a channel shares one live stream.
- **History**: scroll back through what already aired.
- **Programs start on the dot**, with a lead-in of ads and announcements where enabled.
- **Always tunable**: between programs a channel is still on air (ad breaks, announcements).
- **Automatic dayparting**: Videodyne leans towards what suits the time of day from your own genres and age ratings: cartoons after school and on Saturday morning, mature and horror content late. Switch it off in Settings.
- **Stable re-planning**: a rescan only re-plans what hasn't aired yet and doesn't reshuffle the rest of the guide.

## Guide and watching

- **EPG grid** (Freeview-style): what's on now, what was on, what's next, with poster, plot, cast, studio, year, rating and genres. A click on a program opens its card over the guide — the channel, title, times, poster and a two-line description — and Enter inside the card watches that program, Esc closes it. Clicking the channel's own name still tunes it in one click. The header beside the player describes the row under the cursor, and carries **On Demand** for that program when the library holds it.
- **Music band** under the grid: every music and radio channel drawn on its own 24 px per minute scale with 15-minute ticks and a nowline, one box per song from the guide API's track list and a half-hour fallback when a channel has no track list in the window. A box opens the card for the half hour that holds the song; the grid above keeps its 5 px per minute scale and 30-minute ticks.
- **Live preview** in the guide.
- **Filter chips**: All channels, TV, Movies, Music Videos, Radio, Live, Networks and Genres, plus **one chip for every channel group you set** that is a category (its genre channels exist beside it), **Signature** for the channels that came with Videodyne, and **Custom** for the channels you made. A chip with nothing in it is hidden, so a guide with no packs or no custom channels shows neither. A one-channel group is never a chip of its own. Networks and Genres are the video guide's chips, so a radio station answers Radio alone. On Android TV, Up from the top row reaches the chips, and Rewind / Fast-forward step through them from anywhere in the guide.
- **Pause, rewind, skip and return to live**, on a rolling server-side buffer (10 minutes by default, adjustable). The player's transport — pause, ten seconds either way, stop, a seek bar and `elapsed / total` — runs along the bottom of a fullscreen picture, for a channel and a film alike.
- **Info box** at the top of a fullscreen picture: the poster, the channel or the film, what is on now and next, how far behind live you are, **Back to Guide**, and **On Demand** for what is playing. On radio the box follows the *track* you are watching. The pointer, the box and the transport come up when the mouse moves and step out of the way after a few seconds without it — a paused picture keeps them. In fullscreen the **I** key folds the guide header's reading into that same box — the title, a two-line description and the cast — so nothing is ever drawn over the picture. A picture that has not started says **Tuning…** on a channel and **Loading…** on a film, one that has played and is waiting says **Buffering…**, and **Paused** only ever means the viewer pressed pause.
- **Channel surfing**: number entry (0-9), last channel, channel up/down.
- **Nine themes**: Classic, Vintage, 90s, Modern, Aero, Teletext, Synthwave, and two Satellite looks (classic and HD) inspired by the early-2000s UK satellite guide. Web and Android TV.
- **Keyboard control** on the web, reading like a set-top box's remote: in fullscreen **↑**/**↓** change channel and **←**/**→** rewind or fast-forward; with the guide on screen in a window all four arrows move around it; **−**/**+** is the volume either way. `,`/`.` to seek, Enter (open the program the guide is on, and watch it from the card), **Esc** (close the card), 0-9, Space, **S** to stop watching, **C** for the server's subtitle mode (from the next program), **V** for this player's own subtitle list, **A** for a channel's audio tracks and **U** to undo that switch, L, F, G, `[` `]`. In Setup the arrows walk the dialog's rows and the controls inside one row, Return or Enter presses what is focused and Esc closes the dialog; a text field keeps the machine's own keyboard and says so in the dialog instead of swallowing the press.
- **Fullscreen on select** option.
- **On Demand**: an **On Demand** chip pinned in the toolbar opens your library as a **Home** screen — a hero poster of whatever you were last watching, its plot beside it and the buttons to resume or read more, over rails of posters: Continue watching, **Recently added**, **Recently released**, then one rail per genre and one per decade — with **Movies** and **TV Shows** as tabs at the top of the page and `[` / `]` between all three. Recently added is the order the scanner found the files, so a new episode leads its rail as soon as it lands and a series moves up when one of its episodes arrives; Recently released is everything from the current year onwards, and it fills itself in as the year goes on. A rail's **See all** opens the same library as a grid — no channel listed anywhere in it — arranged A–Z, Newest, Genre or Recently added, with the genres and years behind one **Filters** control and a resume bar on anything you have started. A **search box** over the library narrows the grid by title, show, genre, cast, plot or year, and says **Nothing matches** when the answer is empty; clearing it restores the grid. A film or episode page carries an **Add to Watchlist** button; saved titles appear in a **Watchlist** rail beside Continue watching on Home, Movies and TV Shows, newest save first, and the button reads **Remove from Watchlist** on a saved title. The list belongs to the household (`viewer=house` when a request names none) and is kept in the server's database, so it survives a reload and a fresh server; an explicit `viewer=` still keeps a separate list. No chip in the library carries a count: a screen says what it holds by showing it. A film has its own page with poster, plot, cast, studio, genre, rating and certification, plus a rail of titles sharing its first genre; a series has its own page with its seasons and episodes, the same metadata and cast folded from its episodes, and each episode row shows its plot and rating where the scanner stored them; every episode has a page too, with **Go to Series** back to it. **Play from beginning** or **Resume at mm:ss**: the place belongs to that browser and survives a reload, and it is written every ten seconds while you watch. **Download** sits beside them: one press saves the film the library holds, under the name the library gave it, and that copy plays with the server stopped - and a title with nothing to serve offers neither button and says where it can be watched instead. A file the browser can play is served straight off the disk with HTTP ranges and no encoder at all; one it cannot is remuxed or transcoded on the fly, up to the simultaneous on-demand streams limit in Settings, and a full limit says why rather than going black. The arrows move a cursor — Up and Down change the rail, Left and Right the tile, and **Up** from the first rail stands on the hero, where Left and Right pick between its two buttons — **Enter** opens, **Esc** goes back a page, then a screen, then to the guide, and a digit is not a channel number while the library is up. A rail is a page rather than a scroll box: it draws as many whole posters as the window holds and turns them with an arrow at each end, so no shelf carries a scrollbar and no poster is ever cut in half. The genre and decade shelves are shuffled once a day — the same shelf all day, a different one tomorrow — while **Continue watching** and the two recently rails keep the order their own names give them. The header beside the player describes the poster under the cursor rather than the program that was on before: title, year, runtime, rating and one line of plot. A film plays with its own transport — **pause**, ten seconds either way, **stop**, and a `12:34 / 1:52:00` bar that stays true for a file the server has to remux. A **CC** button opens the **Subtitles/Audio** menu: the file's sidecar `.srt`/`.vtt` subtitles and embedded text streams, **Off** first, and its audio tracks; choosing a subtitle draws the lines over the picture, **Off** removes them, and choosing another audio track on a remuxed or transcoded stream re-asks the pipe for that track without burning the default subtitle. The transport carries a **speed** button (0.5x, 1x, 1.25x, 1.5x, 2x; `<` / `>` on a keyboard or remote) that keeps its setting through a pause. A partly-watched film or episode opened at the start asks **Resume** or **Play from beginning**, and an episode that reaches its end counts down **Up next in 10s** with **Play now** and **Cancel** — at zero the next episode starts, Cancel keeps the stopped picture and hides the card, and the chosen audio, subtitle and speed carry into the next episode. An episode that reaches its end offers the one after it — a card over the picture naming it **S2E3 · Title** with **Play** and **X** — and it is drawn from the series' own order, so a season boundary is the next season's first episode and a film or a last episode draws nothing. Nothing plays by itself: the offer is a button, not an autoplay.

## Authentic TV presentation

- **"Coming up next" announcements**: after each program a continuity slot plays a clip from inside the next program while a voice reads what's on next and after that, with UP NEXT / AFTER THAT / LATER captions. Uses each program's description, with sensible fallbacks.
  - **Generated locally and offline** with [Piper](https://github.com/rhasspy/piper): free, no AI service, nothing leaves your network.
  - Two British voices built in; **more voices (British and American, including high-quality ones) install with one click** from Setup > Presentation, with a sample button and a volume slider for how loud the announcer sits over the program.
  - **The engine itself installs with one click too.** Setup > Presentation offers it beside the sentence that says announcements are off, and Setup > Diagnostics has the same button on a missing `yt-dlp`, encoder, Piper or Font row: each build is pinned to one immutable release, its digest is checked before it is unpacked, and it lands in the config folder a container recreate keeps. A machine with no pinned build is told what to install with its package manager instead.
  - **Natural speech**: years ("nineteen eighty-nine"), episode codes ("season four, episode ten"), abbreviations, numbers and punctuation pauses are said the way a person would say them.
  - Choose how many programs to mention and how long the slot may run; announcements never hold up a tune-in.
- **Classic ad breaks**: mid-program breaks of a length and frequency you set, on TV and film channels, after each half-hour rotation on a clips channel, and between the programs of a spoken-word station. Every channel has its own switch (Setup > Channels, the **Ads** column), and a channel you made starts with it off.
- **Skip Ads**: while a break is on air the player offers a translucent **Skip Ads** button. It ends the break
  on the channel and pulls the rest of that channel's evening back by the time it saved, so the picture
  resumes at once and the guide still describes what is on screen instead of waiting out the spots. In the
  web player the picture then hops over the part of the break it had already fetched, so a press costs a
  moment of rebuffer rather than the tail of the spots. A channel is one stream every viewer shares, so a
  press skips the break for all of them - and the button is
  drawn only while a break is airing with both advert switches on, the master one and the channel's own.
  - **No repeat inside a rotation window**: adverts are chosen one file at a time, and one that has aired sits out five breaks before it can play again — fewer, when your library is too small to cover five.
  - **Breaks land on the length you set**: the adverts chosen add up to within a second of the break, and every one plays whole so nothing is cut to fit. A library too thin to fill a break plays a shorter one and says so in the log — except in the gap before a program starts, where the last advert is trimmed (never below three seconds) so the program still starts on its grid line.
  - Sources: YouTube, archive.org, direct links (downloaded once with yt-dlp), or **local folders** tagged *TV* or *Movies* so trailers only play on movie channels.
  - **Ad packs**: commercials from archive.org already curated by decade — the 1950s to the 2000s, 962 spots, plus 84 whole recorded breaks — added or removed whole from Setup > Ads. Nothing is downloaded, every pack is opt-in, and each one says which claim it rests on ([ADPACKS.md](ADPACKS.md)).
  - **archive.org items are streamed, not downloaded**: paste a `archive.org/details/...` or `/download/...` address and Videodyne reads its metadata once, then plays the file straight from archive.org as it airs, so nothing is added to `config/ads`. The small h.264 copy is chosen (never the MPEG2 master), and the item's year goes into its title so era-matching works. Everything else is still downloaded once by yt-dlp.
  - **Long ad-break compilations** supported: each break plays a random chunk, like joining a recorded break in progress.
  - **Era-matched adverts**: the year is read from an ad's title or folder name (`1994`, `1990s`, `80s`) and ads from the program's era are preferred. The preference is a ranking rather than a coin toss, so re-planning the same window plans the same order.
  - No pack is added for you and no advert airs until ad breaks are switched on: the catalog is an offer, not a default, and your own folders and links work the same way.
- **Screen a spot while it airs**: Setup > Diagnostics names the advert this window's own picture is on — its channel, how long it has been running and the level it airs at — and a pause keeps it on the spot you stopped on. **Quieter** takes 3 dB off that spot for every future airing, down to −24 dB, and **Remove from the pool** takes it off every channel's breaks and deletes the file, behind a confirm. Both apply from the spot's next airing, so nothing is downloaded or re-made, and both are written to a record that outlives the spot: the title, the source and the channel.

- **Channel logos / name bug** on programs: a network or station wears its own mark, you can upload one to replace it, and a channel with neither shows its name.
- **Station idents**: a short ident before each program: a generated card (big channel number and name), or **your own clips** from a folder added as *Station idents / bumpers* (up to 20 seconds each; the one named for the channel's network plays first, otherwise one at random).
- **Closedown**: an overnight test card ("Off air") in a time window you choose, shown in the guide too.
- All of the above are individually switchable in Settings.

## Languages and subtitles

- **Preferred audio language**: if a file has several audio tracks, the one in your language is used (commentary tracks are avoided), not just the first. A live channel offers every track its file carries: **A** in the web player lists them, the switch is heard on the next segment, and the language is stored on the series, so its next episode starts on it - a film's choice lasts for that viewing, and **U** puts the last switch back.
- **Subtitles burned into the picture** (a live stream has no subtitle menu): *only when there is no audio in your language* (the default), *always*, or *never*. Forced subtitles for foreign dialogue inside an English film are included.
- Subtitles come from a file beside the video (`Movie.en.srt`, `.ass`, `.vtt`) or from a text track inside it. Tracks inside a file are extracted once, in the background, ahead of the program airing, and cached.
- Not yet: bitmap subtitles (PGS/DVD), and choosing a different language per channel.

## Music and radio

- **Music-video channels** playing back to back with an **Artist - Title lower-third**. Uses `<musicvideo>` NFOs, or just name files `Artist - Title.mp4`.
- **Next song**: on a music or radio rotation channel the player offers **Next song** beside **Skip Ads** while a track is airing with at least two seconds left; one press cuts every viewer of that channel to the next track and the guide refreshes.
- **Your own music-video channel from a YouTube playlist**: paste the playlist on the **Channels** tab, pick the genre it airs on, and its videos join that genre's channel with the same **Artist - Title lower-third** - and the same **pop-up facts**, when they are switched on. Read at scan time and played from YouTube, so nothing is downloaded.
- **Radio stations** from audio files (mp3, flac, m4a, ogg, ...): the screen shows **cover art, now-playing text and a live waveform**.
  - **Tidy stations**: a song plays once across different releases, tracks under 45 seconds or over 15 minutes are skipped (both adjustable), and sub-genres fold into one station per family.
  - **Station look** (Setup): classic, a blurred cover-art backdrop, or frequency bars.
  - **Lyrics**: a time-synced `.lrc`, an `.srt`, or a `.txt`/`.lyrics` file next to the track (same name), or lyrics stored in the file's tags. Synced lyrics follow the song with the next line previewed; plain text is paged across the song as an estimate. Switch off in Settings.
  - **Cover art** from `cover.jpg` / `folder.jpg` / `front.jpg` in the folder, or the picture embedded in the files (read once per album and filled in gradually for existing libraries).
  - Tags are read from the files; filenames like `01 - Artist - Title.flac` are understood when tags are missing. Junk dates (e.g. `0001-01-01`) are ignored in favour of the real year or a `[1985]` folder name.
- **Spoken-word stations** (library types *Radio: interviews / podcasts / audiobooks*):
  - **Interviews**: shuffled.
  - **Podcasts**: one channel per show by default, episodes oldest first, looping. Or one station that rotates between shows.
  - **Audiobooks**: one station playing one book at a time, chapters in order, then the next book. Or, with *one channel per show / book* ticked (Setup > Libraries), a channel per book that always plays in order and loops. **`.m4b` supported**, including embedded cover art.
  - Show/book, author, date, track number and description come from the tags, with folder names as the fallback.

## Live TV and IPTV

- Add an **M3U/M3U8 playlist** (URL or file), a **single HLS stream**, a **YouTube live link** or a **Twitch channel URL**; each stream becomes a channel in the same guide, with pause/rewind and the same themes.
- **Local channels by broadcast area**: pick a **country**, a **state or province** or a **city** out of [iptv-org](https://github.com/iptv-org/iptv)'s own index and every free channel listed for that place is installed as one source. They gather under an **Antenna** chip in the guide, all switched on from the start, and the dead ones drop out as they are tested.
- **Health checks** hide dead streams, and ask a hidden one again after six hours, so a feed that comes back returns to the guide on its own; one-click suggestions for public community lists (e.g. iptv-org news) are built in. A Twitch event is the exception: it stays listed and says **Off air** between broadcasts, so a Thursday channel is still there on Friday.
- YouTube live and Twitch are resolved with yt-dlp each time you tune in; Twitch picture and sound arrive in one playlist.
- Large playlists start with the first 80 working channels enabled; enable more in bulk. An **antenna** source is the exception: it is one place rather than a list to prune, so every channel it holds is on.

## Jellyfin, Emby and Plex as a source

- Setup > Libraries > *Read TV, films and music videos from Jellyfin / Emby*: enter the server address and an API key (Jellyfin: Dashboard > API Keys), then add the TV, movie and music-video libraries you want. Works with Jellyfin 12 (which dropped the old `X-Emby-Token` / `api_key`) and with older Jellyfin and Emby.
- Titles, plots, studios, genres, ratings, cast and pictures come from the server, so channels are inferred exactly as from folders (a studio becomes a channel, a genre a themed one). Folder and server libraries can be mixed.
- Playback reads the original files from the server over HTTP; the API key is kept on the Videodyne server, is never put in an item path, and is hidden from logs.
- **Plex** works the same way: choose *Plex* and press **Sign in to Plex** - a code is shown, you authorize it at `app.plex.tv/auth`, and the server stores the token and the server's connections (local, remote, relay) for you. Or enter the address (port 32400) and paste a token - any Plex media URL carries one as `X-Plex-Token` - when plex.tv is unreachable. The token is sent as a header, never in an item path, and it is redacted from logs like the other keys. Film and TV libraries are supported; a music library says so instead of being offered.
- **Plex keeps every address its server lists**: the LAN IP, the `name.plex.direct` host and the relay are one source, walked local first and remembered for ten minutes, so a library added at home is still read when the LAN address is out of reach. Setup shows each Plex source's row - whether it answers, over which link, whether the token still works, when its sections were last read, and how many items and sections it holds - and **Rescan** asks Plex to rescan the sections added here and reads them again, answering before that scan finishes.
- **A Plex collection or playlist becomes a channel** of its own in the numbered block a Plex channel gets; its members are read on every scan, and a collection emptied in Plex keeps its channel at zero rather than vanishing. A **music section becomes radio stations** exactly as a folder of albums does. A film's **trailers and featurettes can be aired as adverts**, streamed from Plex, with nothing downloaded and no file under `config/ads`.
- Stream facts the server reports are stored at scan time and used when a program airs, so an airing does not need an `ffprobe` over the network and a relay hiccup cannot turn its audio into silence.
- If the server is down during a scan, nothing is removed. Pictures are downloaded a few hundred at a time per scan.
- Not yet: audiobooks from a media server, and fetching subtitles through the server's own subtitle endpoint (embedded subtitles are extracted by reading the file).

## Navidrome as a source (music)

- Add a Navidrome (or other Subsonic / OpenSubsonic) server under Setup > Libraries with its address and your login; choose *All music* or a single music folder. Songs become radio stations by genre and decade, exactly as from folders.
- **Cover art** (one picture per album) and **lyrics** (time-synced where the server has them) come from the server, so radio screens look right even when the files carry no embedded art.
- Videodyne stores a login token and salt, not your password, and hides them from logs.
- Not yet: spoken-word libraries from Audiobookshelf. A Plex music section is no longer refused: it becomes radio stations (see above).

## Works with your other apps

- **HDHomeRun emulation**: add Videodyne as a Live TV tuner in **Plex, Jellyfin and Emby**. Plex asks the address for `/discover.json`, `/device.xml` and `/lineup.json` and takes the guide from `/iptv/epg.xml`, so the address is the whole configuration on that side. The MPEG-TS stream is remuxed, not re-encoded. The handshake answers without a key so a tuner can be added by address even with a password set, and the lineup URL it advertises carries the key that the lineup itself wants.
- **M3U playlist** (`/iptv/playlist.m3u`) and **XMLTV guide** (`/iptv/epg.xml`) for TiviMate, VLC, Kodi, Channels and any IPTV app.
- **Documented HTTP API** ([docs/API.md](API.md)): everything the web UI and the Android app do is available to scripts and your own clients.
- `GET /api/status` for monitoring (channels running, viewers, load, memory, voice queue); `GET /healthz` for container health checks.

## Android apps

Two apps from one module, and they install side by side: the **TV** one for a remote and the **phone** one for a thumb. Both are native **Kotlin / Jetpack Compose / Media3**, need Android 7.1+, and read the same API as the web guide. Both ask for the server's name again when the device moves to another network, so a phone that has just joined a Wi-Fi network does not keep the answer it got before it did.

**Android TV / Fire TV** — `com.videodyne.tv`, landscape, offered only to leanback devices

- Built for the remote: opens on your last channel like switching a TV on, surfs with Up/Down, tunes with the number keys, and **Back** leaves the channel for the guide - a stop key does the same where the remote has one - instead of closing the app.
- The same guide, themes, filter chips and pause/rewind as the web UI. Rewind or pause a live channel and it stays where it was put - at 1x, not walked back to live - until you return to live. **Back** in the guide goes straight up to the filter chips however far down the list you are, and one more press from the chips leaves the guide for the picture.
- **On demand**: the toolbar's **On demand** entry turns the guide's own screen into the library - a Home screen of rails with a hero above them, **Movies** and **TV Shows** as tabs stepped with rewind and skip, a **See all** on the info key that opens the grid with its four orders and one **Filters** disclosure, a film's page with **Play from beginning** / **Resume at mm:ss**, and a series with its seasons and episodes. A file the television can play is fetched straight off the disk; one it cannot is remuxed or transcoded by the server, up to the simultaneous on-demand limit. The place you stopped is written every ten seconds, so the same title resumes in the browser, and **Back** goes back one page at a time before it hands the guide back.
- **A held OK** (or the info key) opens the sheet over the guide: poster, `S/E · subtitle`, times, year, certificate, genres, studios, plot, cast, and the actions the server can actually honour - **Play from beginning**, **Resume at 14:02** when a place is stored, **Go to Series** when the item belongs to one, and **Download**, which keeps the film on the device. **On this device** then stands above the library's own shelves: a kept film plays off the disk with the server off, out of on-demand sessions or out of reach, its tile says what it costs and how much of it has been watched, its place is written back as it plays so it resumes where it was left, one still arriving says how much has arrived, and holding OK on a kept tile asks before a second press deletes it. A title with no servable file offers no play button and says where it can be watched instead.
- **Skip Ads**: while an advert break is on air a semi-transparent **Skip ads** pill appears in the banner, and holding **OK** cuts the break - for every television watching that channel, because a channel is one stream. The pill is drawn from the server's own verdict, so it never appears over a program or a switched-off channel.
- A full **settings screen** on the TV: theme, fullscreen behavior, access key, subtitle mode, and the server's own switches (ad breaks, announcements, logos, idents, closedown, dayparting, era-matched ads, stream size, rescans, scan now).
- Crash-recovery relaunch, retries while a channel is starting, a "Tuning..." indicator, and surf debouncing so flipping through channels doesn't flood the server.
- Needs Android 7.1+, and a Fire TV or Google TV stick installs it by sideload (`adb install -r app-tv-debug.apk`) with ADB debugging on; measured on a Fire TV on Android 9 and on a Fire TV Stick 4K on Android 7.1. A signed APK is published on the upstream project's [releases](https://github.com/WB2024/WBTV/releases); the sources are in `android/` and build here.

**Phone** — `com.videodyne.app`, touch, portrait or landscape

- A player pane above a list: **On now** (number, what is on, minutes left, tap to watch) and a **Guide** you open channel by channel, where tapping an airing program tunes it and any other program explains itself. A **long press** - on a guide row or on an On now card - opens the sheet: poster, `S/E · subtitle`, times, year, certificate, genres, studios, plot and cast, with the actions the server can actually honour as chips (**Play from beginning**, **Resume at 14:02** when a place is stored, **Go to Series** for an episode), or one sentence instead of a chip when a channel airs it and there is no file to fetch. A film the sheet starts plays in the same pane, with its own title, clock and progress bar, and **Back** leaves it with its place written.
- **Library**: a fourth tab stacks a screen's rails - Continue watching, Recently added, Recently released, the film and series doorways, the genres - as rows of posters you flick sideways, from `GET /api/ondemand/rows`, with your place in a film drawn along the bottom of its tile. A tap on a film opens the sheet and its chips play it in the pane above; a tap on a series opens its seasons and episodes, and a tap on an episode asks the sheet about that episode. **Back** steps out of a page before it steps out of the tab.
- **Downloads**: a fifth tab of the films this phone keeps. A film's sheet offers **Download** beside its play chips, and the bytes - the server's own `/vod/:id/file` - are written into the app's storage with the poster saved beside them, so the film plays with the server off, out of on-demand sessions or out of reach, and its place is written back as it plays so it resumes where it was left. A row says how big it is and how much has arrived, a file bigger than the free space is refused before it starts, and a transfer a kill cut off picks up where it stopped. **Back** leaves the tab.
- Transport by tap: pause, −30 s, back to live, stop, expand to full screen; a rewind or pause on a live channel stays where it was put until you press back to live. **Back** collapses a fullscreen player, then leaves the channel, then walks out of the library a page at a time, then closes the app. No D-pad, no focus ring anywhere.
- **Skip Ads**: while a break is on air the same semi-transparent **Skip ads** pill sits over the picture, and a tap cuts the break for every viewer of that channel. It is drawn from the server's own verdict, so it is never over a program or a switched-off channel.
- Turned sideways the player is the whole window: a channel started in landscape fills it, the expand control is not offered there because there is no other size to give it, and **Back** returns to the list, the guide and the settings, which are the portrait layout.
- **Settings** for the connection, the themes and the server's own switches — the same ones the TV app has.
- Opening the app starts no stream: it tunes when you pick a channel, so a phone in a pocket never makes the server encode.

## Roku channel

A BrightScript / SceneGraph channel for a Roku, side-loaded in developer mode: `roku/`, packaged and
uploaded with the commands in [CLIENTS.md](CLIENTS.md) and `roku/README.md`. Nothing to build - the
`manifest`, `source/` and `components/` are what the device runs.

- Draws what the TV app draws, from the same `/api/epg` answer: the guide grid with its filter chips and
  their counts, a header with the poster, `S/E`, times, year, certificate, genres and cast, a now marker,
  and the nine themes as palettes. **Back** sends the cursor up to the filters from any row - the rule the
  TV app's guide uses - and one more leaves the guide, so the filters are never more than a press away.
- **A channel plays on the device's own `Video` node** over the server's HLS, with pause, 30-second steps,
  a return to live, channel up and down, the previous channel on **Replay**, and a channel number in a
  dialog - a Roku remote has no digit keys.
- **A held OK** opens the program sheet. A held OK during an advert break cuts the break for every
  television watching that channel, and the pill is drawn from the server's own answer, so it never
  appears over a program.
- **The library**, as on the TV app: rails with a Home billboard, **Movies** and **TV Shows** as tabs, a
  rail's **See all** with its four orders and its filters, a film's page offering **Play from beginning**
  or **Resume at mm:ss**, and a series with its episodes. A film is fetched straight off the disk through
  `GET /vod/:id/file` and reports its place every ten seconds, so it resumes in the browser.
- **Joins with a PIN** - the eight characters from **Setup > Access > Pair a device** - or with the access
  key, and keeps both in its own registry. **Forget this server and its key** is the way out of an address
  that does not work, because a reinstall does not clear them.
- **A settings screen** for the nine themes, fullscreen on select, and the server's own switches: the
  advert, announcements, rescan, the pause buffer, stream size and subtitle mode.
- Run on a Roku as channel 0.2.12 build 24, with the remote in hand.

## Keeping a film on the device

Four of the five clients can keep a film to watch with the server off, and the fifth cannot:

- **Web and desktop** save it with the browser: **Download** on a film's page is a link to
  `GET /vod/:id/file?download=1`, which answers `content-disposition: attachment` with the name the
  library holds the file under, so the browser saves it rather than opening it. The desktop app is that
  same page in an Electron window.
- **Android TV and phone** write `/vod/:id/file` into the app's own storage, with the poster saved beside
  it, and play it off the disk - the TV keeps it on **On this device**, the phone in its **Downloads** tab.
  A film's sheet offers **Download** only when that client can keep the film, so a title the catalog
  stamped `file: false` offers no button and says where it can be watched.
- **Roku** cannot: a side-loaded channel has nowhere to keep a film, so its library page draws no
  download control.

## Performance

- **One shared encode per watched channel**, stopped about 25 seconds after the last viewer leaves.
- **Stream size** setting (1080p / 720p / 576p / 480p); each step down costs less CPU per channel, and 1080p asks for a fast machine (6000 kbit/s per channel). Measured on a 2-minute sample of one 1080p episode (23.976 fps) with a 6-core i5-12400 and ffmpeg 2026-10-04 (gyan.dev, libx264, `veryfast`, CRF 23): 12.9 s of wall clock at 1080p against 7.7 s at 720p — **1.7× in total, 2.0× once the shared 2.7 s decode is taken out** — for 17.1 MB of segments against 10.9 MB per 2 minutes.
- **Hardware encoding**: Intel/AMD VAAPI and NVIDIA NVENC, with a real self-test and automatic CPU fallback.
- **Incremental scans** that lean on NFO data (including `durationinseconds`, so ffprobe is rarely needed), run automatically on a timer, on startup, or on demand.
- Cold-start protection: a cap on simultaneous channel starts and abandoned tune-ins start nothing, so channel-surfing can't swamp the server. Voice generation runs at low priority and skips channels you've left.
- Slow tune-ins are logged with a timing breakdown.

## Reliability and safety

- **Your media is read-only** and is never modified.
- **Offline-share protection**: if a network share or mount disappears, Videodyne will not wipe its library; it waits for a second scan to confirm before removing anything.
- Settings are validated before they are saved; a bad value can't hang the scheduler.
- The server logs and continues on unexpected errors instead of dying; the container has a health check.
- **Optional password and access key** for browsers, apps, IPTV players and tuners, with **Paired devices** on Setup > Access: every client that redeemed a pairing PIN, its kind, when it paired, when it was last seen, the address it asked from and what it is watching, with Rename and a Remove that closes that one device and no other.

## Install and run

- One Docker container (Node 24, ffmpeg, yt-dlp, Piper built in). Images for **amd64** (arm64 built by CI).
- Config and database in a single volume; live segments in a tmpfs.
- Works on Unraid, Synology/QNAP, TrueNAS, Proxmox LXC and plain Linux.
- Free and open source under the **MIT license**.
