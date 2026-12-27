' The guide, drawn. One function rebuilds the whole layer, because a Roku node cannot be styled and
' repositioned as cheaply as a Compose modifier: seven rows of cells, and on a station page one box per
' track, are rebuilt on every key. The perf build prints the node count and the split by drawing pass, so
' the cost is measured rather than assumed.
'
' The layout is designed at 1920x1080 and fills it: the strip at y 24, the grid 322..994, the two hint
' lines under it ending at 1062, and guidePadX() - 48 - at each edge, so the guide spans x 48..1872
' rather than sitting in the middle of the screen with 96 px of nothing on either side. The picture sits
' in a reserved hole at the top of the header, on the right for the two Satellite looks and on the left
' otherwise, exactly as the TV app does (Screens.kt:119-126).

sub renderGuide()
    g = m.guide
    if g = invalid then return
    clearGroup(g)
    t = m.theme
    ' The picture is on a plane behind this layer, so the guide's background is painted around the hole the
    ' picture shows through - and only while it is actually in that hole. A hole with nothing behind it is a
    ' black rectangle where the header's text belongs (draw.brs: mkRectAround).
    hole = invalid
    if m.inHole then hole = guidePreviewRect(t)
    mkRectAround(g, 0, 0, 1920, 1080, hole, t.bg)
    perfDrawBegin()
    drawChips(g, t)
    perfDrawMark("chips")
    drawHeader(g, t, hole)
    perfDrawMark("header")
    m.nowX = -1
    drawRuler(g, t)
    perfDrawMark("ruler")
    drawRows(g, t)
    perfDrawMark("rows")
    drawGuideFooter(g, t)
    perfDrawMark("footer")
    if m.statusText <> "" then drawStatus(g, t)
    perfDrawEnd()
end sub

sub drawChips(g as object, t as object)
    chips = m.chips
    if chips.Count() = 0 then return
    x = guidePadX()
    y = 24
    w = guideWidth()
    mkRect(g, x, y, w, 46, t.panel)
    ' The strip draws itself focused while the arrows are in it (issue #234), so a viewer can see where the
    ' remote is pointing: the panel gets the theme's outline, and the grid drops its row highlight.
    if m.stripFocus then mkBorder(g, x, y, w, 46, t.selLine, 2)
    ' Every stop on the strip is one cursor (m.stripIdx): the chips, then the two entries the TV app keeps
    ' on the right of them. Those two keep their place and the chips take the width that is left of them -
    ' the web toolbar's rule, where a group chip used to push On demand and Settings off the edge - so a
    ' chip that would run under them is not drawn at all, and the bar scrolls to the chip under the cursor
    ' instead (guideChipStart). The old loop stopped on the bar's own edge and painted over the two
    ' entries, and a cursor past its last drawn chip had no highlight anywhere on the screen.
    cursor = x + 8
    room = guideChipRoom()
    limit = cursor + room
    focus = clampInt(m.stripIdx, 0, chips.Count() - 1)
    i = guideChipStart(room, focus)
    while i < chips.Count()
        chip = chips[i]
        label = guideChipLabel(chip)
        cw = guideChipWidth(chip)
        ' Off the bar is left to the scroll - except the chip under the cursor, because a bar whose own
        ' filter is off its edge has stopped saying which filter is showing.
        if cursor + cw > limit and i <> focus then exit while
        on = i = m.stripIdx
        if on then
            mkRect(g, cursor, y + 6, cw, 34, t.sel)
            mkLine(g, cursor + 12, y + 6, cw - 16, 34, label, 20, t.selTxt)
        else
            mkRect(g, cursor, y + 6, cw, 34, t.cell)
            mkLine(g, cursor + 12, y + 6, cw - 16, 34, label, 20, t.txt)
        end if
        cursor = cursor + cw + 8
        i = i + 1
    end while
    ' The two entries the TV app puts on the right of the strip, as the last two stops on the cursor rather
    ' than as labels: Fast-forward past the last chip reaches them, and OK opens them (Screens.kt:231-232).
    entryX = x + w - 420
    stops = chips.Count()
    if stops = m.stripIdx then
        mkRect(g, entryX, y + 6, 200, 34, t.sel)
        mkLine(g, entryX + 12, y + 6, 184, 34, "On demand", 20, t.selTxt)
    else
        mkLine(g, entryX + 12, y + 6, 184, 34, "On demand", 20, t.accent)
    end if
    entryX = entryX + 220
    if stops + 1 = m.stripIdx then
        mkRect(g, entryX, y + 6, 180, 34, t.sel)
        mkLine(g, entryX + 12, y + 6, 164, 34, "Settings", 20, t.selTxt)
    else
        mkLine(g, entryX + 12, y + 6, 164, 34, "Settings", 20, t.accent)
    end if
end sub

' What one chip writes on the bar, and the width it draws for that: one string behind any width the bar
' measures with, so the chip the scroll leaves room for and the chip it paints cannot disagree.
function guideChipLabel(chip as object) as string
    return chip.label + "  " + guideCount(chip.id).ToStr()
end function

function guideChipWidth(chip as object) as integer
    return Len(guideChipLabel(chip)) * 11 + 34
end function

' The width the chips own before the two entries: the bar less their 420 - drawChips paints On demand at
' x + w - 420 - and the 16 that keeps a chip clear of it.
function guideChipRoom() as integer
    return guideWidth() - 436
end function

' The first chip the bar paints. Every chip fits on most guides, so this answers 0; with more chips than
' the bar is wide the run starts later, by as little as it takes to leave the chip under the cursor on the
' bar - the TV app scrolls its chip row for exactly that reason (Screens.kt:217, animateScrollToItem). The
' widths come from guideChipWidth(), the same number the paint advances by, so the two cannot drift.
function guideChipStart(room as integer, focus as integer) as integer
    if m.chips.Count() = 0 then return 0
    start = 0
    while start < focus
        used = 0
        for j = start to focus
            used = used + guideChipWidth(m.chips[j]) + 8
        end for
        if used <= room then exit while
        start = start + 1
    end while
    return start
end function

sub drawHeader(g as object, t as object, hole as dynamic)
    t2 = t
    ch = guideRowChannel(m.selRow)
    p = m.selProg
    y = guideHeaderY()
    h = 204
    r = guidePreviewRect(t)
    pad = guidePadX()
    textX = pad + 16
    textW = guideWidth() - 32
    if hole <> invalid then
        ' The picture has the left or the right of this panel (guidePreviewRect), and the text takes what is
        ' left of it.
        if t.previewRight then
            textX = pad
            textW = r[0] - pad - 24
        else
            textX = pad + r[2] + 24
            textW = 1920 - pad - textX
        end if
    end if
    if hole = invalid then
        mkRect(g, pad, y, guideWidth(), h, t.top1)
    else
        ' The panel is drawn around the hole the picture is placed in, not over it: the border is the only
        ' thing that crosses its edge, and a border is a frame rather than a cover.
        mkRectAround(g, pad, y, guideWidth(), h, hole, t.top1)
        mkBorder(g, r[0], y + 10, r[2], r[3], t.frame, 2)
        ' While the picture is still starting, the hole says what the node is doing. With fullscreen-on-select
        ' off the guide stays up and the hole is the whole of the picture, so this line is the only thing on
        ' the screen that can explain one that never arrives.
        if m.buffering then mkLine(g, r[0] + 8, r[1] + r[3] - 34, r[2] - 16, lineFor(16), playerDebugLine(), 16, t.accent)
    end if
    ' A guide with no channels yet has no row to describe - a fresh install, before the address is set.
    ' Reading a field of that row aborts the scene's init on the device, and Roku then holds the splash
    ' screen up for good, so this case is drawn rather than skipped.
    if ch = invalid then
        mkLine(g, textX, y + 14, textW, lineFor(30), "No channels yet", 30, t.txt)
        ' Only a channel with no address is told to set one. With an address, the panel over this header says
        ' what the server actually answered, and telling a connected viewer to set the address puts the
        ' instruction in front of the answer.
        if apiBase() = "" then mkLine(g, textX, y + 66, textW, lineFor(16), "Set the server's address to load the guide.", 16, t.dim)
        return
    end if
    if p = invalid then
        mkLine(g, textX, y + 14, textW, lineFor(30), ch.name, 30, t.txt)
        mkLine(g, textX, y + 66, textW, lineFor(16), "No guide for this channel yet.", 16, t.dim)
        return
    end if
    d = m.detail
    title = textOf(fieldOf(p, "title", ""))
    mkLine(g, textX, y + 4, textW, lineFor(30), title, 30, t.txt)
    subline = textOf(fieldOf(p, "subtitle", ""))
    season = Int(fieldOf(p, "season", 0))
    episode = Int(fieldOf(p, "episode", 0))
    if subline <> "" then
        if season > 0 and episode > 0 then subline = "S" + season.ToStr() + " E" + episode.ToStr() + " - " + subline
        mkLine(g, textX, y + 48, textW, lineFor(18), subline, 18, t.accent)
    end if
    now = guideNow()
    tag = "NEXT"
    if guideAirsAt(p, now) then
        tag = "NOW"
    else if p.end <= now then
        tag = "EARLIER"
    end if
    genres = textOf(fieldOf(p, "genres", invalid))
    if d <> invalid then genres = textOf(fieldOf(d, "genres", genres))
    year = Int(fieldOf(p, "year", 0))
    if d <> invalid then year = Int(fieldOf(d, "year", year))
    mpaa = textOf(fieldOf(p, "mpaa", ""))
    if d <> invalid then mpaa = textOf(fieldOf(d, "mpaa", mpaa))
    meta = tag + "   " + ch.number.ToStr() + " " + ch.name + "   " + spanText(p.start, p.end)
    if year > 0 then meta = meta + "   " + year.ToStr()
    if mpaa <> "" then meta = meta + "   " + mpaa
    if genres <> "" then meta = meta + "   " + genres
    mkLine(g, textX, y + 82, textW, lineFor(16), meta, 16, t.dim)
    plot = textOf(fieldOf(p, "plot", ""))
    if d <> invalid then
        if textOf(fieldOf(d, "plot", "")) <> "" then plot = textOf(fieldOf(d, "plot", ""))
    end if
    mkLabel(g, textX, y + 112, textW, 60, plot, 18, t.txt)
    cast = ""
    if d <> invalid then
        actors = fieldOf(d, "actors", invalid)
        if type(actors) = "roArray" then
            n = 0
            for each a in actors
                if n < 5 then
                    if cast <> "" then cast = cast + ", "
                    cast = cast + textOf(fieldOf(a, "name", ""))
                    n = n + 1
                end if
            end for
        end if
    end if
    if cast <> "" then mkLine(g, textX, y + 172, textW, lineFor(16), "Starring: " + cast, 16, t.dim)
end sub

sub drawRuler(g as object, t as object)
    y = 292
    h = 30
    plateW = 240
    pad = guidePadX()
    x0 = pad + plateW
    w = guideWidth() - plateW
    mkRect(g, pad, y, guideWidth(), h, t.head)
    corner = "CHANNEL"
    if guideStationPage() then corner = UCase(guideFilterLabel())
    mkLine(g, pad + 12, y, plateW - 16, lineFor(16), corner, 16, t.rulerTxt)
    ' A station page has no grid above its rows, so its axis is the band's: 15-minute ticks from fifteen
    ' minutes back, at 24 pixels a minute. Drawing the grid's half-hour ruler over it would put two scales
    ' on one page, which is the thing this page exists to avoid.
    if guideStationPage() then
        from = guideBandFrom()
        px = guideBandPx()
        tick = Int(from / 900) * 900
        while tick < from + w / px * 60
            at = x0 + (tick - from) / 60 * px
            if at >= x0 and at < x0 + w - 60 then mkLine(g, at + 4, y, 96, lineFor(16), "| " + clockText(tick), 16, t.rulerTxt)
            tick = tick + 900
        end while
        ' one now line for every shown row: the station page's now is always fifteen minutes into its axis
        m.nowX = x0 + guideBandBefore() * px / 60
        return
    end if
    pxPerMin = w / m.spanMin
    tick = Int(m.viewStart / 1800) * 1800
    while tick < m.viewStart + m.spanMin * 60
        if tick >= m.viewStart then
            at = x0 + (tick - m.viewStart) / 60 * pxPerMin
            if at < x0 + w - 60 then mkLine(g, at + 4, y, 96, lineFor(16), "| " + clockText(tick), 16, t.rulerTxt)
        end if
        tick = tick + 1800
    end while
    nowX = x0 + (guideNow() - m.viewStart) / 60 * pxPerMin
    if nowX >= x0 and nowX <= x0 + w then m.nowX = nowX
end sub

' The row's height, and how many of them the grid shows. The grid and the hint under it are both
' placed from these two, so the hint can no longer be drawn at a second copy of the arithmetic that
' moved without it: seven rows of 54 from y0 ended at 700 of 1080 and left the bottom third of a
' television empty. 96 is the TV app's rhythm - 46dp scaled by height/540 is 92 at 1080 - and seven of
' them reach 994, with the two hint lines under them ending at 1062: 18 px of screen left, the same edge
' the strip 24 px from the top answers to.
function guideRowHeight() as integer
    return 96
end function

' The strip's margins, and the width between them: one pair of numbers for the chips, the header, the
' ruler, the grid and both hint lines, because those are one rectangle and each used to carry its own
' copy of 96 and 1824 across the file.
function guidePadX() as integer
    return 48
end function

function guideWidth() as integer
    return 1920 - 2 * guidePadX()
end function

' The header panel's top edge. The hole the picture is previewed in is cut out of that panel, so the panel
' and the hole are placed from this one number rather than from two copies of 84 and 94.
function guideHeaderY() as integer
    return 84
end function

' The rectangle the picture is drawn in: at the top of the header, on the left for most looks and on the
' right for the two Satellite ones, as the TV app reserves it (Screens.kt:119-126). Nothing is drawn inside
' it - the guide's background and the header panel are painted around it (draw.brs) - because a Roku draws
' the picture on a plane behind every node, so a fill here is the only thing a viewer would see.
function guidePreviewRect(t as object) as object
    pad = guidePadX()
    w = 313
    h = 176
    x = pad
    if t.previewRight then x = 1920 - pad - w
    return [x, guideHeaderY() + 10, w, h]
end function

function guideRowsVisible() as integer
    return 7
end function

sub drawRows(g as object, t as object)
    rows = m.channels.Count()
    if rows = 0 then return
    rowH = guideRowHeight()
    plateW = 240
    pad = guidePadX()
    y0 = 322
    visible = guideRowsVisible()
    last = rows - visible
    if last < 0 then last = 0
    first = clampInt(m.selRow - 3, 0, last)
    mkRect(g, pad, y0, guideWidth(), rowH * visible, t.bg)
    for i = 0 to visible - 1
        row = first + i
        if row >= rows then exit for
        drawRow(g, t, row, pad, y0 + i * rowH, plateW, rowH)
    end for
    ' One red line across every shown row. On a station page drawRuler put it at the band's fifteen-minute
    ' mark; on a television page it is the grid's own now. No second line is drawn over a band, because a
    ' page no longer holds both kinds of row.
    if m.nowX > 0 then mkRect(g, m.nowX, y0, 3, rowH * visible, t.now)
end sub

sub drawRow(g as object, t as object, row as dynamic, x as dynamic, y as dynamic, plateW as dynamic, rowH as dynamic)
    ch = m.channels[row]
    ' While the arrows are in the strip the grid has no cursor: two highlights would say two things about
    ' where the remote is pointing.
    selected = row = m.selRow and not m.stripFocus
    playing = ch.id = m.playingId
    plate1 = t.chan1
    plate2 = t.chan2
    if playing then
        plate1 = t.play1
        plate2 = t.play2
    end if
    if selected and t.flat then
        plate1 = t.sel
        plate2 = t.sel
    end if
    mkRect(g, x, y + 2, plateW, rowH - 4, plate1)
    if not t.flat and (selected or playing) then mkRect(g, x, y + 2, plateW, rowH - 4, plate2)
    numberColor = t.sel
    nameColor = t.txt
    if selected and t.flat then
        numberColor = t.selTxt
        nameColor = t.selTxt
    end if
    numW = guideNumberWidth()
    mkLine(g, x + 10, y + 2, numW, rowH - 4, ch.number.ToStr(), 22, numberColor)
    nameText = ch.name
    if t.flat then nameText = UCase(nameText)
    mkLine(g, x + 10 + numW + 6, y + 2, plateW - numW - 26, rowH - 4, nameText, 20, nameColor)
    ' A music or radio row is the band's: its own scale, and one box per track rather than one per
    ' half-hour programme. The plate says which medium the row is on, because the axis under it is no
    ' longer the ruler's.
    if guideBandChannel(ch) then
        drawBandCells(g, t, ch, row, x + plateW, y, guideWidth() - plateW, rowH)
        mkLine(g, x + 10, y + rowH - lineFor(16) - 4, plateW - 20, lineFor(16), UCase(guideMedium(ch)), 16, numberColor)
    else
        drawRowCells(g, t, ch, row, x + plateW, y, guideWidth() - plateW, rowH)
    end if
end sub

' The band's scale, the web's own number (public/guideband.js: MUSIC_PX): 24 pixels a minute, so one
' row holds a little over an hour of tracks across the screen. The grid above stays at the ruler's.
function guideBandPx() as integer
    return 24
end function

' The band's window starts fifteen minutes back - BAND_BEFORE in the web's module - so a viewer sees
' what has been playing as well as what is next and "now" stands at the same place on every band row.
function guideBandBefore() as dynamic
    return 15 * 60
end function

function guideBandFrom() as dynamic
    return guideNow() - guideBandBefore()
end function

' The width the number column keeps for every row. A station's number is four digits (4931), and 22 px
' MediumSystemFont draws a digit at about 15 px, so a fixed 62 px box cut it to "4..." while the name kept
' its own room. The widest number on the page decides the column; the name takes what is left and is the
' only text allowed to truncate.
function guideNumberWidth() as integer
    widest = 1
    for each ch in m.channels
        n = Len(ch.number.ToStr())
        if n > widest then widest = n
    end for
    return 15 * widest + 14
end function

' One band row: the tracks of a music or radio programme, one box per track, clipped to the band's
' window. `trk` is the list the server already answers for these rows - [start, end, title, item]
' (src/guide.js:41) - and a programme with none of it in the window falls back to its own half-hour box,
' exactly as the web's bandCells() does, so a row is never blank.
sub drawBandCells(g as object, t as object, ch as object, row as dynamic, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic)
    from = guideBandFrom()
    bandTo = from + w / guideBandPx() * 60
    now = guideNow()
    for each p in guideProgrammes(ch.id)
        if p.end < from or p.start > bandTo then continue for
        trk = fieldOf(p, "trk", invalid)
        drawn = 0
        if type(trk) = "roArray" and trk.Count() > 0 then
            for each x in trk
                if type(x) = "roArray" and x.Count() > 2 then
                    drawn = drawn + drawBandBox(g, t, row, p, x[0], x[1], textOf(x[2]), x0, y, w, rowH)
                end if
            end for
        end if
        if drawn = 0 then
            drawn = drawBandBox(g, t, row, p, p.start, p.end, textOf(fieldOf(p, "title", "")), x0, y, w, rowH)
        end if
    end for
end sub

' One track on the band: its place from the band's window, its edges clipped to the row, dimmed once it
' has played, and the one on air edged in the theme's accent. The title is drawn only when the box is
' wide enough to carry one legibly, which is the same rule the grid's cells keep.
function drawBandBox(g as object, t as object, row as dynamic, p as dynamic, startS as dynamic, endS as dynamic, title as string, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic) as integer
    from = guideBandFrom()
    bandTo = from + w / guideBandPx() * 60
    now = guideNow()
    at = startS
    done = endS
    if at < from then at = from
    if done > bandTo then done = bandTo
    if done <= at then return 0
    left = x0 + (at - from) / 60 * guideBandPx()
    boxW = (done - at) / 60 * guideBandPx() - 3
    if boxW < 6 then return 0
    if left + boxW > x0 + w then boxW = x0 + w - left
    if boxW < 6 then return 0
    selected = false
    if row = m.selRow and m.selProg <> invalid then selected = p.id = m.selProg.id
    fill = t.cell2
    textColor = t.txt
    if p.end <= now then
        fill = t.past
        textColor = t.dim
    end if
    if selected then
        fill = t.sel
        textColor = t.selTxt
    end if
    mkRect(g, left, y + 4, boxW, rowH - 8, fill)
    if selected then mkBorder(g, left, y + 4, boxW, rowH - 8, t.selLine, 3)
    if not t.flat and startS <= now and endS > now and not selected then mkBorder(g, left, y + 4, boxW, rowH - 8, t.accent, 2)
    if boxW > 40 then mkLine(g, left + 6, y + 8, boxW - 12, lineFor(18), title, 18, textColor)
    return 1
end function

sub drawRowCells(g as object, t as object, ch as object, row as dynamic, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic)
    pxPerMin = w / m.spanMin
    spanSec = m.spanMin * 60
    now = guideNow()
    for each p in guideProgrammes(ch.id)
        if p.end < m.viewStart or p.start > m.viewStart + spanSec then continue for
        cellX = x0 + (p.start - m.viewStart) / 60 * pxPerMin
        cellW = (p.end - p.start) / 60 * pxPerMin - 4
        if cellW < 6 then cellW = 6
        left = cellX
        if left < x0 then
            cellW = cellW - (x0 - left)
            left = x0
        end if
        if left + cellW > x0 + w then cellW = x0 + w - left
        if cellW < 6 then continue for
        selected = false
        if row = m.selRow and m.selProg <> invalid then selected = p.id = m.selProg.id
        fill = t.cell2
        textColor = t.txt
        subColor = t.dim
        if p.end <= now then
            fill = t.past
            textColor = t.dim
            subColor = t.dim
        end if
        if selected then
            fill = t.sel
            textColor = t.selTxt
            subColor = t.selTxt
        end if
        mkRect(g, left, y + 4, cellW, rowH - 8, fill)
        if selected then mkBorder(g, left, y + 4, cellW, rowH - 8, t.selLine, 3)
        if not t.flat and guideAirsAt(p, now) and not selected then mkBorder(g, left, y + 4, cellW, rowH - 8, t.accent, 2)
        pad = 10
        if cellX < x0 then pad = 10 + (x0 - cellX)
        textW = cellW - pad - 6
        if textW > 20 then
            ' Two lines in a cell 88 tall: the title at the top of it, and the subtitle one family
            ' below and clear of it. Both boxes come from lineFor(), because the request is not the
            ' size drawn - at 20 and 18 both lines landed on SmallBoldSystemFont in a 26px and a 22px
            ' box two pixels apart, so each was clipped and the two ran through each other.
            mkLine(g, left + pad, y + 8, textW, lineFor(20), textOf(fieldOf(p, "title", "")), 20, textColor)
            line = textOf(fieldOf(p, "subtitle", ""))
            season = Int(fieldOf(p, "season", 0))
            episode = Int(fieldOf(p, "episode", 0))
            if line <> "" and season > 0 and episode > 0 then line = "S" + season.ToStr() + "E" + episode.ToStr() + " - " + line
            if line = "" then
                year = Int(fieldOf(p, "year", 0))
                if year > 0 then line = year.ToStr()
            end if
            if line <> "" then mkLine(g, left + pad, y + 46, textW, lineFor(16), line, 16, subColor)
        end if
    end for
end sub

sub drawGuideFooter(g as object, t as object)
    y = 322 + guideRowHeight() * guideRowsVisible()
    hint = "Up / Down a channel  -  Left / Right a program  -  OK watch  -  Hold OK for the sheet  -  Back: the filters  -  Play a number"
    ' Up from the first channel is the way into the strip, and Back is the way there from however far down the
    ' list the cursor is (TvNav.guideBack); the strip is also the only way to On Demand and Settings, so the
    ' hint says both where a viewer is looking for them (issue #234). A beta tester read the bar as a label
    ' and nothing on the screen said it could be walked, which is what the old copy left out.
    if m.stripFocus then
        hint = "Left / Right a filter  -  OK opens On demand and Settings on the last two  -  Down back to the channels  -  Back leaves the guide"
    end if
    mkLine(g, guidePadX(), y + 4, guideWidth(), lineFor(16), hint, 16, t.dim)
    if m.canSkip and m.playingId > 0 then mkLine(g, guidePadX(), y + 4 + lineFor(16), guideWidth(), lineFor(16), "An advert break is on air on the channel you are watching - hold OK over the picture to cut it.", 16, t.accent)
end sub

' The one place the reason is drawn. It used to be drawn twice - here and on the scene's own label - and
' the label sat across this panel and across the hint under the sentence, so a viewer read the same words
' over each other and lost the way into Settings underneath them. The box fits the longest sentence this
' channel writes (a refusal naming a file and a line), and the hint lives inside it, under the text.
sub drawStatus(g as object, t as object)
    mkRect(g, 360, 400, 1200, 260, t.panel)
    mkBorder(g, 360, 400, 1200, 260, t.frame, 2)
    mkLabel(g, 400, 430, 1120, 150, m.statusText, 26, t.txt)
    ' "OK opens Settings" is only true when there is no channel row under the cursor: with one, OK tunes it
    ' (keys.brs), and a panel promising the settings screen there would be a second wrong sentence.
    if guideRowChannel(m.selRow) = invalid then
        mkLine(g, 400, 600, 1120, lineFor(18), "OK opens Settings, where the address and the access key live.", 18, t.dim)
    end if
end sub
