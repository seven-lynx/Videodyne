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
    if m.digits <> "" then
        o.visible = true
        drawDigits(o, m.theme)
        return
    end if
    if m.playingVod = invalid and m.playingId = 0 and m.statusText = "" then
        o.visible = false
        return
    end if
    if m.osdUntil <= localSeconds() and not m.paused then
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
    mkLine(o, x, y, 140, 46, number, 34, t.sel)
    mkLine(o, x + 150, y, w - 420, 46, name, 30, t.txt)
    state = ""
    if m.paused then
        state = "PAUSED"
    else if m.behindSec > 20 then
        state = durText(m.behindSec) + " behind live"
    end if
    if state <> "" then mkLine(o, x + w - 300, y, 300, 46, state, 24, t.sel)
    now = guideNow()
    at = now - m.behindSec
    cur = guideProgrammeAt(m.playingId, at)
    nxt = guideProgrammeNext(m.playingId, at)
    if cur = invalid then
        mkLine(o, x, y + 52, w, 32, "Adverts and announcements", 22, t.txt)
    else
        line = textOf(fieldOf(cur, "title", ""))
        subline = textOf(fieldOf(cur, "subtitle", ""))
        if subline <> "" then line = line + " - " + subline
        mkLine(o, x, y + 52, w, 32, line, 22, t.txt)
        left = minsLeft(cur.end, at)
        span = cur.end - cur.start
        if span < 1 then span = 1
        fraction = (at - cur.start) / span
        mkBar(o, x, y + 94, w - 260, 10, fraction, t.dim, t.accent)
        mkLine(o, x + w - 250, y + 84, 250, 30, left.ToStr() + " min left   until " + clockText(cur.end), 20, t.txt)
    end if
    if nxt <> invalid then mkLine(o, x, y + 116, w, 30, "Next: " + textOf(fieldOf(nxt, "title", "")) + "   (" + clockText(nxt.start) + ")", 20, t.dim)
    hint = "Up / Down a channel  -  Left / Right 30 seconds  -  Play pauses  -  Replay the last channel  -  OK the guide  -  Back leaves"
    if m.paused then hint = "Play resumes  -  Fast-forward returns to live  -  Back leaves the channel"
    mkLine(o, x, y + 152, w, 28, hint, 18, t.dim)
    if m.canSkip then
        pillW = 300
        mkRect(o, x, y + 186, pillW, 44, t.sel)
        mkLine(o, x + 18, y + 186, pillW - 30, 44, "Skip ads   hold OK", 22, t.selTxt)
        mkLine(o, x + pillW + 20, y + 186, w - pillW - 20, 44, "An advert break is on air on this channel.", 18, t.accent)
    end if
end sub

sub drawVodBanner(o as object, t as object, x as dynamic, y as dynamic, w as dynamic)
    v = m.playingVod
    mkLine(o, x, y, w, 46, v.title, 30, t.txt)
    at = vodPosition()
    dur = vodDuration()
    mkBar(o, x, y + 60, w, 12, vodFraction(at, dur), t.dim, t.accent)
    mkLine(o, x, y + 78, w, 30, durText(at) + " / " + durText(dur), 20, t.txt)
    if m.paused then mkLine(o, x, y + 112, w, 30, "PAUSED", 22, t.sel)
    hint = "Left / Right 30 seconds  -  OK pauses  -  Back leaves the film and keeps the place"
    if m.paused then hint = "OK resumes  -  Left / Right 30 seconds  -  Back leaves the film"
    mkLine(o, x, y + 150, w, 28, hint, 18, t.dim)
end sub

' Number entry (plan D7): a Roku remote has no digit keys, so the guide's play key opens a dialog and the
' typed number is shown here while it is open.
sub drawDigits(o as object, t as object)
    x = 720
    y = 420
    w = 480
    h = 200
    mkRect(o, x, y, w, h, t.panel)
    mkBorder(o, x, y, w, h, t.frame, 3)
    mkLine(o, x, y + 24, w, 40, "Channel number", 20, t.dim)
    mkLine(o, x, y + 70, w, 90, m.digits + "_", 60, t.sel)
end sub
