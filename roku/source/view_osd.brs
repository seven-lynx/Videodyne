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
        ' The banner is down, and a break may still be on air: the pill is not part of the banner, so it is
        ' drawn here too, from the server's `canSkip` alone. Without this branch the control existed for five
        ' seconds after a key and then not at all, which is what a viewer looking at a break never forgave.
        if skipPillUp() then
            o.visible = true
            drawSkipPill(o, m.theme)
        else
            o.visible = false
        end if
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
    drawSkipPill(o, t)
end sub

' The Skip Ads pill, on its own: top right, where the phone puts it, for as long as the server says the
' break on air may be cut. It reads no banner window in either direction - a pill a timeout can take down
' is a pill a viewer cannot look for - and the frame around it is the focus a short OK presses. On this
' channel that is the shape the up-next card already uses (handleOk answers a drawn control before the
' transport), because no node here is focusable: MainScene.brs hands every key to one dispatcher.
sub drawSkipPill(o as object, t as object)
    if not skipPillUp() then return
    w = 320
    h = 56
    x = 1920 - 48 - w
    mkRect(o, x, 48, w, h, t.sel)
    mkBorder(o, x, 48, w, h, t.frame, 4)
    mkLine(o, x + 18, 48, w - 36, h, "Skip ads   OK", 24, t.selTxt)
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
    ' The name stops 20 px short of the state slot: the number box takes 150 px of the row's left end, and the
    ' state starts at `w - 420`, so the name's own width is that offset less the 150 and the 20.
    mkLine(o, x + 150, y, w - 590, lineFor(30), name, 30, t.txt)
    state = ""
    if m.paused then
        state = "PAUSED"
    else if m.behindSec > 20 then
        state = durText(m.behindSec) + " behind live"
    end if
    if state <> "" then mkLine(o, x + w - 420, y, 420, lineFor(24), state, 24, t.sel)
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
        mkBar(o, x, y + 96, w - 450, 10, fraction, t.dim, t.accent)
        mkLine(o, x + w - 440, y + 86, 440, lineFor(16), left.ToStr() + " min left   until " + clockText(cur.end), 16, t.txt)
    end if
    if nxt <> invalid then mkLine(o, x, y + 110, w, lineFor(16), "Next: " + textOf(fieldOf(nxt, "title", "")) + "   (" + clockText(nxt.start) + ")", 16, t.dim)
    hint = "Up / Down a channel  -  Left / Right 30 seconds  -  Play pauses  -  Replay the last channel  -  OK the guide  -  Back leaves"
    if m.paused then hint = "Play resumes  -  Fast-forward returns to live  -  Back leaves the channel"
    if m.buffering then
        mkLine(o, x, y + 144, w, lineFor(16), "Starting...", 16, t.accent)
    else
        mkLine(o, x, y + 144, w, lineFor(16), hint, 16, t.dim)
    end if
    ' The next cut a held OK makes, drawn from the server's own answer: a rotation's next track. The break's
    ' pill is not drawn here - it stands over the picture for as long as the break airs (drawSkipPill),
    ' because the banner is up for five seconds and a break is not.
    if m.canNext then
        mkRect(o, x, y + 182, 300, 44, t.sel)
        mkLine(o, x + 18, y + 182, 270, 44, "Next song   hold OK", 22, t.selTxt)
        mkLine(o, x + 312, y + 182, w - 312, 44, "A track is on air with time left.", 18, t.accent)
    end if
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

