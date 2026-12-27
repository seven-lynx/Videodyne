' The banner over the picture: what is on, how long is left, what is next, how far behind live the
' viewer is, and the Skip Ads pill. Screens.kt:376-448 in the TV app, drawn here from the same answers -
' the programme under the play head comes from the guide the server already sent, and the pill from
' `canSkip`, never from a clock of this channel's own.

sub renderOsd()
    o = m.osd
    if o = invalid then return
    clearGroup(o)
    if m.guideVisible and m.mode = "guide" then
        o.visible = false
        return
    end if
    if m.playingVod = invalid and m.playingId = 0 and m.statusText = "" then
        o.visible = false
        return
    end if
    ' The card at the end of an episode is not a banner: it stands until it is answered, so it is drawn
    ' before the five-second window below can take it down, and nothing else is drawn under it.
    if m.vodMenu <> invalid then
        o.visible = true
        drawTrackMenu(o, m.theme)
        return
    end if
    if m.upNext <> invalid then
        o.visible = true
        drawUpNext(o, m.theme)
        return
    end if
    ' The banner is up for a few seconds after a key or a tune, while the picture is starting, and while it
    ' is paused; onTick() calls this once more when that window closes, which is what hides it (a banner left
    ' on screen is a picture a viewer cannot see). Nothing of the node's own state is drawn here any more:
    ' that is the dev console's `[videodyne] live` line, not the television.
    if m.osdUntil <= localSeconds() and not m.paused and not m.buffering then
        o.visible = false
        return
    end if
    o.visible = true
    t = m.theme
    x = 48
    y = 744
    w = 1824
    h = 260
    mkRect(o, x, y, w, h, t.panel)
    mkBorder(o, x, y, w, h, t.frame, 2)
    if m.playingVod <> invalid then
        drawVodBanner(o, t, x + 24, y + 18, w - 48)
    else
        drawLiveBanner(o, t, x + 24, y + 18, w - 48)
    end if
end sub

sub drawLiveBanner(o as object, t as object, x as dynamic, y as dynamic, w as dynamic)
    ch = invalid
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = m.playingId then ch = m.channels[i]
    end for
    number = ""
    name = m.playingName
    if ch <> invalid then
        number = ch.number.ToStr()
        name = ch.name
    end if
    mkLine(o, x, y, 140, lineFor(34), number, 34, t.sel)
    mkLine(o, x + 150, y, w - 420, lineFor(30), name, 30, t.txt)
    state = ""
    if m.paused then
        state = "PAUSED"
    else if m.behindSec > 20 then
        state = durText(m.behindSec) + " behind live"
    end if
    if state <> "" then mkLine(o, x + w - 300, y, 300, lineFor(24), state, 24, t.sel)
    now = guideNow()
    at = now - m.behindSec
    cur = guideProgrammeAt(m.playingId, at)
    nxt = guideProgrammeNext(m.playingId, at)
    if cur = invalid then
        mkLine(o, x, y + 54, w, lineFor(18), "Adverts and announcements", 18, t.txt)
    else
        line = textOf(fieldOf(cur, "title", ""))
        subline = textOf(fieldOf(cur, "subtitle", ""))
        if subline <> "" then line = line + " - " + subline
        mkLine(o, x, y + 54, w, lineFor(18), line, 18, t.txt)
        left = minsLeft(cur.end, at)
        span = cur.end - cur.start
        if span < 1 then span = 1
        fraction = (at - cur.start) / span
        mkBar(o, x, y + 96, w - 260, 10, fraction, t.dim, t.accent)
        mkLine(o, x + w - 250, y + 86, 250, lineFor(16), left.ToStr() + " min left   until " + clockText(cur.end), 16, t.txt)
    end if
    if nxt <> invalid then mkLine(o, x, y + 110, w, lineFor(16), "Next: " + textOf(fieldOf(nxt, "title", "")) + "   (" + clockText(nxt.start) + ")", 16, t.dim)
    hint = "Up / Down a channel  -  Left / Right 30 seconds  -  Play pauses  -  Replay the last channel  -  OK the guide  -  Back leaves"
    if m.paused then hint = "Play resumes  -  Fast-forward returns to live  -  Back leaves the channel"
    if m.buffering then
        mkLine(o, x, y + 144, w, lineFor(16), "Starting...", 16, t.accent)
    else
        mkLine(o, x, y + 144, w, lineFor(16), hint, 16, t.dim)
    end if
    ' The two cuts a held OK makes, each drawn only from the server's own answer: the advert break, then a
    ' rotation's next track. They stand beside each other rather than over each other, and the sentence
    ' after them describes whichever is up.
    pillW = 300
    pillX = x
    said = ""
    if m.canSkip then
        mkRect(o, pillX, y + 182, pillW, 44, t.sel)
        mkLine(o, pillX + 18, y + 182, pillW - 30, 44, "Skip ads   hold OK", 22, t.selTxt)
        pillX = pillX + pillW + 12
        said = "An advert break is on air on this channel."
    end if
    if m.canNext then
        mkRect(o, pillX, y + 182, pillW, 44, t.sel)
        mkLine(o, pillX + 18, y + 182, pillW - 30, 44, "Next song   hold OK", 22, t.selTxt)
        pillX = pillX + pillW + 12
        if said = "" then said = "A track is on air with time left."
    end if
    if said <> "" then mkLine(o, pillX, y + 182, w - (pillX - x), 44, said, 18, t.accent)
end sub

sub drawVodBanner(o as object, t as object, x as dynamic, y as dynamic, w as dynamic)
    v = m.playingVod
    mkLine(o, x, y, w, lineFor(30), v.title, 30, t.txt)
    at = vodPosition()
    dur = vodDuration()
    mkBar(o, x, y + 52, w, 12, vodFraction(at, dur), t.dim, t.accent)
    mkLine(o, x, y + 70, w, lineFor(16), durText(at) + " / " + durText(dur), 16, t.txt)
    if m.paused then mkLine(o, x, y + 106, w, lineFor(24), "PAUSED", 24, t.sel)
    hint = "Left / Right 30 seconds  -  OK pauses  -  Back leaves the film and keeps the place"
    if m.paused then hint = "OK resumes  -  Left / Right 30 seconds  -  Back leaves the film"
    mkLine(o, x, y + 154, w, lineFor(16), hint, 16, t.dim)
end sub

' The card over a picture that has ended: the next episode by its own tag and title, and the two
' buttons the web player calls Play now and Cancel - Play and X here, because the labels are drawn
' rather than typed and a Roku remote carries no letters. Left and Right choose, OK presses, and Back
' is the X (keys_player.brs: upNextKey, upNextPress).
sub drawUpNext(o as object, t as object)
    up = m.upNext
    if up = invalid then return
    w = 1100
    h = 250
    x = (1920 - w) / 2
    y = 620
    mkRect(o, x, y, w, h, t.panel)
    mkBorder(o, x, y, w, h, t.frame, 2)
    mkLine(o, x + 32, y + 22, w - 64, lineFor(22), "Up next", 22, t.accent)
    line = textOf(fieldOf(up, "title", ""))
    tag = libEpisodeTag(Int(fieldOf(up, "season", 0)), Int(fieldOf(up, "episode", 0)))
    if tag <> "" then line = tag + " - " + line
    mkLine(o, x + 32, y + 72, w - 64, lineFor(30), line, 30, t.txt)
    labels = ["Play", "X"]
    bx = x + 32
    for i = 0 to 1
        on = i = Int(fieldOf(up, "sel", 0))
        fill = t.cell
        if on then fill = t.sel
        mkRect(o, bx, y + 158, 180, 50, fill)
        if on then mkBorder(o, bx, y + 158, 180, 50, t.selLine, 3)
        color = t.txt
        if on then color = t.selTxt
        mkLine(o, bx + 18, y + 158, 154, 50, labels[i], 22, color)
        bx = bx + 196
    end for
end sub

' A picture's tracks, listed the way Options asks for them: Off first, then every subtitle and every
' audio stream, the row in force marked ON and the cursor on the row a press would take. A film's list
' is the file's routes (player.brs: onNetVodTracks) and a channel's is the master's renditions the
' Video node reports (playerLiveTrackMenu); the screen draws both the same way. Nine lines at a time,
' so a picture with more keeps the cursor's own line on the screen.
sub drawTrackMenu(o as object, t as object)
    menu = m.vodMenu
    if menu = invalid then return
    w = 900
    h = 540
    x = (1920 - w) / 2
    y = 290
    mkRect(o, x, y, w, h, t.panel)
    mkBorder(o, x, y, w, h, t.frame, 2)
    mkLine(o, x + 32, y + 20, w - 64, lineFor(22), "Subtitles and audio", 22, t.accent)
    rows = 9
    last = menu.list.Count() - rows
    if last < 0 then last = 0
    first = clampInt(menu.sel - 4, 0, last)
    for i = 0 to rows - 1
        idx = first + i
        if idx >= menu.list.Count() then exit for
        rowY = y + 76 + i * 44
        on = idx = menu.sel
        if on then mkRect(o, x + 16, rowY, w - 32, 44, t.sel)
        color = t.txt
        if on then color = t.selTxt
        mkLine(o, x + 32, rowY, w - 220, 44, menu.list[idx].label, 20, color)
        ' The choice in force is a mark of its own, so moving the cursor never moves it.
        if menu.list[idx].on then
            markColor = t.accent
            if on then markColor = t.selTxt
            mkLine(o, x + w - 172, rowY, 140, 44, "ON", 16, markColor)
        end if
    end for
    mkLine(o, x + 32, y + h - 48, w - 64, lineFor(16), "Up / Down choose  -  OK applies  -  Back closes", 16, t.dim)
end sub

