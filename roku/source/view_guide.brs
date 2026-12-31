' The guide, drawn in sections that persist. Build 38's numbers put 1775 ms of a 1905 ms press in the
' pass that draws seven chip labels, because the whole layer was torn down before the clock and Roku
' disposed the removed children inside the first timed pass. So the layer is now kept: the background,
' the strip, the header, the ruler, the rows, the footer and the status panel are each their own group,
' redrawn only when the thing they hold changes, and a cursor move moves one selection overlay instead of
' rebuilding a hundred and seventy nodes. A press whose section keys are all unchanged writes no field at all.
'
' The layout is designed at 1920x1080 and fills it: the strip at y 24, the grid 322..994, the two hint
' lines under it ending at 1062, and guidePadX() - 48 - at each edge, so the guide spans x 48..1872
' rather than sitting in the middle of the screen with 96 px of nothing on either side. The picture sits
' in a reserved hole at the top of the header, on the right for the two Satellite looks and on the left
' otherwise, exactly as the TV app does (Screens.kt:119-126).

sub renderGuide()
    g = m.guide
    if g = invalid then return
    ' The clear is the pass build 38 could not see: it happened before the clock started, and Roku disposes
    ' the removed children lazily, so its cost surfaced inside the first timed pass - `chips=1775` for a
    ' strip of seven chips. It is timed on its own now, so every pass's number is the work that pass did.
    guideLayers(g)
    t = m.theme
    ' The picture is on a plane behind this layer, so the guide's background is painted around the hole the
    ' picture shows through - and only while it is actually in that hole. A hole with nothing behind it is a
    ' black rectangle where the header's text belongs (draw.brs: mkRectAround).
    hole = invalid
    if m.inHole then hole = guidePreviewRect(t)
    ' The clock starts before the keys, because a key is work: build 40's `guideSectionKeys()` walked every
    ' channel once per chip here, outside every mark, and the draw line said `clear=0` while a press cost a
    ' second. Anything this function does before a mark is either timed here or in `keys`, never in nothing.
    perfDrawBegin()
    ks = guideSectionKeys(t, hole)
    ' Each section keeps its nodes. A key that did not change means the section's own group is already what
    ' this frame would draw, so it is not emptied and no field is written.
    if ks.bg <> m.guideKeys.bg then
        clearGroup(m.guideBg)
        mkRectAround(m.guideBg, 0, 0, 1920, 1080, hole, t.bg)
        m.guideKeys.bg = ks.bg
    end if
    perfDrawMark("clear")
    ' The strip is two sections: the bar the chips and the two entries are painted into, and the overlay
    ' that carries the cursor and the strip's own focus. A press that only moves the highlight - a chip
    ' change, or Up into the strip - writes the overlay and leaves the bar's nodes alone.
    if ks.strip <> m.guideKeys.strip then
        clearGroup(m.guideChips)
        drawChips(m.guideChips, t, guideStripFirst())
        clearGroup(m.guideChipSel)
        drawChipSel(m.guideChipSel, t)
        m.guideKeys.strip = ks.strip
        ' the highlight sits on the bar's geometry, so a bar rebuild always redraws it
        m.guideKeys.stripSel = ks.stripSel
    else if ks.stripSel <> m.guideKeys.stripSel then
        clearGroup(m.guideChipSel)
        drawChipSel(m.guideChipSel, t)
        m.guideKeys.stripSel = ks.stripSel
    end if
    perfDrawMark("chips")
    if ks.header <> m.guideKeys.header then
        clearGroup(m.guideHeader)
        drawHeader(m.guideHeader, t, hole)
        m.guideKeys.header = ks.header
    end if
    perfDrawMark("header")
    if ks.ruler <> m.guideKeys.ruler then
        clearGroup(m.guideRuler)
        m.nowX = -1
        drawRuler(m.guideRuler, t)
        m.guideKeys.ruler = ks.ruler
    end if
    perfDrawMark("ruler")
    if ks.rows <> m.guideKeys.rows then
        clearGroup(m.guideRows)
        drawRows(m.guideRows, t)
        m.guideKeys.rows = ks.rows
        ' the selection sits on a row's geometry, so a row rebuild always redraws it
        m.guideKeys.sel = ""
    end if
    perfDrawMark("rows")
    if ks.footer <> m.guideKeys.footer then
        clearGroup(m.guideFooter)
        drawGuideFooter(m.guideFooter, t)
        m.guideKeys.footer = ks.footer
    end if
    perfDrawMark("footer")
    ' The overlay is the whole of a cursor move: one group emptied and refilled with the cell under the
    ' cursor, drawn above the rows it sits on. Outside the six passes because it is neither a section of
    ' the layer nor the layer's cost - the split above says what a rebuild costs, and this says what a move
    ' costs.
    if ks.sel <> m.guideKeys.sel then
        clearGroup(m.guideSel)
        drawGuideSelection(m.guideSel, t)
        m.guideKeys.sel = ks.sel
    end if
    perfDrawEnd()
    if ks.status <> m.guideKeys.status then
        clearGroup(m.guideStatus)
        if m.statusText <> "" then drawStatus(m.guideStatus, t)
        m.guideKeys.status = ks.status
    end if
end sub

' The groups the guide paints into, created once and kept. Their order is their z-order: the status panel is
' last, the selection overlay sits over the rows and under the panel, and the strip's overlay sits over the
' bar it highlights.
sub guideLayers(g as object)
    if m.guideBg = invalid then
        m.guideBg = g.CreateChild("Group")
        m.guideChips = g.CreateChild("Group")
        m.guideChipSel = g.CreateChild("Group")
        m.guideHeader = g.CreateChild("Group")
        m.guideRuler = g.CreateChild("Group")
        m.guideRows = g.CreateChild("Group")
        m.guideFooter = g.CreateChild("Group")
        m.guideSel = g.CreateChild("Group")
        m.guideStatus = g.CreateChild("Group")
    end if
    if m.guideKeys = invalid then m.guideKeys = {}
end sub

function guideFlag(v as dynamic) as string
    if v = true then return "1"
    return "0"
end function

function guideProgKey(p as dynamic) as string
    if p = invalid then return "-"
    return Int(fieldOf(p, "id", 0)).ToStr()
end function

' The first row the grid paints: the cursor kept three rows from the top, clamped to the page. One number
' for drawRows() and for the selection, so the overlay cannot land on a row the grid did not draw. The
' three arguments are the caller's, so the arithmetic can be tested without a scene.
function guideFirstRow(row as integer, rows as integer, visible as integer) as integer
    if rows = 0 then return 0
    last = rows - visible
    if last < 0 then last = 0
    return clampInt(row - 3, 0, last)
end function

' What each section holds, as one string per section. A section is redrawn when its key moves, so a Down
' press - which changes the header's programme and the selection, and nothing else - leaves the strip, the
' ruler, the rows and the footer exactly as they were. The two revisions are bumped where the data changes
' (onNetGuide, onNetGuideDetail), so a refresh redraws the sections that read it without walking them here.
function guideSectionKeys(t as object, hole as dynamic) as object
    base = t.id
    if hole <> invalid then base = base + "|hole"
    width = guideWidth().ToStr()
    data = m.guideDataRev.ToStr()
    sel = m.selRow.ToStr() + ":" + guideProgKey(m.selProg)
    strip = guideStripKey(base, guideStripText(m.chips), guideWidth(), guideStripFirst())
    stripSel = guideStripSelKey(base, m.stripIdx, m.stripFocus)
    header = base + "|" + data + "|" + sel + "|" + m.detailRev.ToStr() + "|" + guideFlag(m.buffering) + "|" + m.statusText
    ruler = base + "|" + data + "|" + m.viewStart.ToStr() + "|" + m.spanMin.ToStr() + "|" + m.filterId + "|" + guideFlag(guideStationPage()) + "|" + width
    rows = base + "|" + data + "|" + m.viewStart.ToStr() + "|" + m.spanMin.ToStr() + "|" + guideFirstRow(m.selRow, m.channels.Count(), guideRowsVisible()).ToStr() + "|" + m.playingId.ToStr() + "|" + width
    footer = base + "|" + guideFlag(m.stripFocus) + "|" + guideFlag(m.canSkip) + "|" + m.playingId.ToStr()
    overlay = base + "|" + data + "|" + sel + "|" + guideFlag(m.stripFocus) + "|" + m.viewStart.ToStr() + "|" + m.spanMin.ToStr() + "|" + m.playingId.ToStr() + "|" + width
    status = m.statusText + "|" + guideFlag(guideRowChannel(m.selRow) = invalid)
    return { bg: base, strip: strip, stripSel: stripSel, header: header, ruler: ruler, rows: rows, footer: footer, sel: overlay, status: status }
end function

' The bar's key and the key of the overlay that highlights it. Two strings, because the two are two
' sections: the bar is the chips it holds - each label carries that chip's count - the width it has and the
' first chip it draws, and the overlay is the cursor and the strip's own focus. Build 39 paid 2264 ms for a
' press whose only change was the strip an earlier paint had emptied, and 3338 ms for a walk across the
' chips, where only the highlight moved: a bar that is never emptied cannot pay that again.
function guideStripKey(base as string, labels as string, width as integer, start as integer) as string
    return base + "|" + labels + "|" + width.ToStr() + "|" + start.ToStr()
end function

function guideStripSelKey(base as string, stripIdx as integer, stripFocus as boolean) as string
    return base + "|" + stripIdx.ToStr() + "|" + guideFlag(stripFocus)
end function

' Every chip's label in one string, which is the bar's key: the label is what the bar draws, and the count
' the label carries is guideChipLabel()'s to add there. The key once read the label with its count, and a
' count moves whenever the page's list moves - so a chip change with the same chips drew an identical bar by
' emptying and refilling every chip node first, in the paint that build 48's numbers name.
function guideStripText(chips as object) as string
    text = ""
    i = 0
    while i < chips.Count()
        text = text + chips[i].label + ";"
        i = i + 1
    end while
    return text
end function

' The first chip the bar draws for the cursor it is on: the same call drawChips() makes, with the same room
' and the same clamped cursor, so the key that says the bar has not moved and the paint that draws it cannot
' disagree about where it starts.
function guideStripFirst() as integer
    if m.chips.Count() = 0 then return 0
    return guideChipStart(guideChipRoom(), clampInt(m.stripIdx, 0, m.chips.Count() - 1))
end function

sub drawChips(g as object, t as object, start as integer)
    chips = m.chips
    if chips.Count() = 0 then return
    x = guidePadX()
    y = 24
    w = guideWidth()
    mkRect(g, x, y, w, 46, t.panel)
    ' The bar is the stops and nothing about where the remote is: the cursor is drawChipSel()'s, painted over
    ' these nodes. Every chip is drawn in the theme's cell pair here, so a press that moves the highlight does
    ' not have to take the labels away to draw one of them selected.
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
    i = start
    while i < chips.Count()
        chip = chips[i]
        cw = guideChipWidth(chip)
        ' Off the bar is left to the scroll - except the chip under the cursor, because a bar whose own
        ' filter is off its edge has stopped saying which filter is showing.
        if cursor + cw > limit and i <> focus then exit while
        mkRect(g, cursor, y + 6, cw, 34, t.cell)
        mkLine(g, cursor + 12, y + 6, cw - 16, 34, guideChipLabel(chip), 20, t.txt)
        cursor = cursor + cw + 8
        i = i + 1
    end while
    ' The two entries the TV app puts on the right of the strip, as the last two stops on the cursor rather
    ' than as labels: Fast-forward past the last chip reaches them, and OK opens them (Screens.kt:231-232).
    entryX = x + w - 420
    mkLine(g, entryX + 12, y + 6, 184, 34, "On demand", 20, t.accent)
    entryX = entryX + 220
    mkLine(g, entryX + 12, y + 6, 164, 34, "Settings", 20, t.accent)
end sub

' The strip's highlight: the panel's outline while the arrows are in the strip (issue #234, so a viewer can
' see where the remote is pointing), and the stop under the cursor painted over the bar - the chip's own
' cell and label in the theme's selected pair, or one of the two entries. An opaque rectangle covers the
' label the bar drew there, so the two do not show through each other. It is the whole of a press that moves
' the cursor along the strip or sends the focus into it; on the owner's Premiere a press that emptied and
' refilled the bar instead cost 2.2 s, because Roku disposes the children an earlier paint removed in the
' first paint after them.
sub drawChipSel(g as object, t as object)
    chips = m.chips
    if chips.Count() = 0 then return
    x = guidePadX()
    y = 24
    w = guideWidth()
    if m.stripFocus then mkBorder(g, x, y, w, 46, t.selLine, 2)
    room = guideChipRoom()
    limit = x + 8 + room
    focus = clampInt(m.stripIdx, 0, chips.Count() - 1)
    cursor = x + 8
    i = guideChipStart(room, focus)
    at = -1
    while i < chips.Count()
        cw = guideChipWidth(chips[i])
        if cursor + cw > limit and i <> focus then exit while
        if i = m.stripIdx then at = cursor
        cursor = cursor + cw + 8
        i = i + 1
    end while
    if at >= 0 then
        cw = guideChipWidth(chips[m.stripIdx])
        mkRect(g, at, y + 6, cw, 34, t.sel)
        mkLine(g, at + 12, y + 6, cw - 16, 34, guideChipLabel(chips[m.stripIdx]), 20, t.selTxt)
        return
    end if
    entryX = x + w - 420
    if chips.Count() = m.stripIdx then
        mkRect(g, entryX, y + 6, 200, 34, t.sel)
        mkLine(g, entryX + 12, y + 6, 184, 34, "On demand", 20, t.selTxt)
    else if chips.Count() + 1 = m.stripIdx then
        entryX = entryX + 220
        mkRect(g, entryX, y + 6, 180, 34, t.sel)
        mkLine(g, entryX + 12, y + 6, 164, 34, "Settings", 20, t.selTxt)
    end if
end sub

' What one chip writes on the bar, and the width it draws for that: one string behind any width the bar
' measures with, so the chip the scroll leaves room for and the chip it paints cannot disagree.
function guideChipLabel(chip as object) as string
    n = 0
    if m.chipCounts <> invalid then
        if m.chipCounts.DoesExist(chip.id) then n = m.chipCounts[chip.id]
    end if
    return chip.label + "  " + n.ToStr()
end function

function guideChipWidth(chip as object) as integer
    return layoutChipWidth(guideChipLabel(chip))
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
    plateW = plateWidth()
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
            if at >= x0 and at < x0 + w - 60 then mkLine(g, at + 4, y, layoutTickWidth(), lineFor(16), "| " + clockText(tick), 16, t.rulerTxt)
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
            if at < x0 + w - 60 then mkLine(g, at + 4, y, layoutTickWidth(), lineFor(16), "| " + clockText(tick), 16, t.rulerTxt)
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
    plateW = plateWidth()
    pad = guidePadX()
    y0 = 322
    visible = guideRowsVisible()
    first = guideFirstRow(m.selRow, rows, visible)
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

' The row's plate and cells, painted without the cursor. The selection is the one overlay group drawn over
' this layer (drawGuideSelection), so a down or a left press leaves every node this function made in place.
sub drawRow(g as object, t as object, row as dynamic, x as dynamic, y as dynamic, plateW as dynamic, rowH as dynamic)
    ch = m.channels[row]
    playing = ch.id = m.playingId
    plate1 = t.chan1
    plate2 = t.chan2
    if playing then
        plate1 = t.play1
        plate2 = t.play2
    end if
    mkRect(g, x, y + 2, plateW, rowH - 4, plate1)
    if not t.flat and playing then mkRect(g, x, y + 2, plateW, rowH - 4, plate2)
    numberColor = t.sel
    nameColor = t.txt
    numW = plateNumberCol()
    mkLine(g, x + 10, y + 2, numW, rowH - 4, ch.number.ToStr(), 22, numberColor)
    lines = drawPlateName(g, x, y, numW, ch.name, nameColor, t.flat, rowH)
    ' the row this plate belongs to, so the cursor can tell its own row's answer from a row scrolled under it
    m.plateRow = row
    ' A music or radio row is the band's: its own scale, and one box per track rather than one per
    ' half-hour programme. The plate says which medium the row is on, because the axis under it is no
    ' longer the ruler's - unless the name needed its second line and took that room, which is the
    ' smaller loss: the chip row already names the page, and a clipped name is what the owner reported.
    if guideBandChannel(ch) then
        drawBandCells(g, t, ch, row, x + plateW, y, guideWidth() - plateW, rowH)
        if lines = 1 then mkLine(g, x + 10, y + rowH - lineFor(16) - 4, plateW - 20, lineFor(16), UCase(guideMedium(ch)), 16, numberColor)
    else
        drawRowCells(g, t, ch, row, x + plateW, y, guideWidth() - plateW, rowH)
    end if
end sub

' The plate's name column: one centred line when the name fits it, two when it does not, broken at the
' space `layoutPlateNameSplit()` chooses so both halves stay inside the column. The device would clip a
' long name at a word boundary it picked and lose the rest of it; here the second line is placed. Both
' the row's plate and the cursor's call this one function, so a highlighted row cannot show a name the
' row beside it does not, and it answers how many lines it drew so the caller can give the medium line
' up to the second one.
function drawPlateName(g as object, x as dynamic, y as dynamic, numW as dynamic, name as string, color as dynamic, flat as boolean, rowH as dynamic) as integer
    text = name
    if flat then text = UCase(text)
    ' One walk of the name: the split answers whether it needs a second line, and the width the one line is
    ' placed in is walked once here rather than again by the caller. The row keeps both, keyed by the row
    ' it drew, for its cursor - a cursor over any other row reads no match and walks its own name.
    at = layoutTitleSplit(text, plateNameWidth())
    width = layoutTextW(text, 20)
    m.plateY = y
    m.plateName = text
    m.plateSplit = at
    m.plateWidth = width
    m.plateColor = color
    mkPlateLines(g, x + 10 + numW + 6, y, text, at, width, color, rowH)
    return plateLines(at)
end function

' The plate's name at a split the caller already took: one line for 0, two otherwise, each placed inside
' the column. drawPlateName() reads the split for every row's plate, and the cursor's plate is the same name
' at the same x and y - so the row keeps its answer and the cursor reads it instead of walking the name
' a second time for the row it is on.
function placePlateName(g as object, x as dynamic, numW as dynamic, y as dynamic, text as string, at as integer, width as integer, color as dynamic, rowH as dynamic) as integer
    mkPlateLines(g, x + 10 + numW + 6, y, text, at, width, color, rowH)
    return plateLines(at)
end function

' The plate's name placed, given its width: one label for a split of 0, two lines at the split otherwise.
sub mkPlateLines(g as object, nameX as dynamic, y as dynamic, text as string, at as integer, width as integer, color as dynamic, rowH as dynamic)
    if at = 0 then
        mkLabel(g, nameX, y + 2, plateNameWidth(), rowH - 4, text, 20, color)
        return
    end if
    mkLine(g, nameX, y + 12, plateNameWidth(), lineFor(20), Left(text, at - 1), 20, color)
    mkLine(g, nameX, y + 46, plateNameWidth(), lineFor(20), Mid(text, at + 1), 20, color)
end sub

function plateLines(at as integer) as integer
    if at = 0 then return 1
    return 2
end function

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
' only text allowed to truncate. The walk is guideMeasurePlate()'s, where the list arrives: a reader here
' returns the number that walk left, and a page reached without one measures its own rows.
function plateNumberCol() as integer
    if m.plateNumW <> invalid then return m.plateNumW
    return layoutPlateNumberCol(layoutPlateWidestNumber(m.channels))
end function

' The plate's name column and its width, read from the same walk. Every reader asks these three, so the
' ruler's origin, the rows' plates and the cursor's overlay are one number and cannot drift apart.
function plateNameWidth() as integer
    if m.plateNameW <> invalid then return m.plateNameW
    return layoutPlateNameWidth(layoutPlateWidestName(m.channels))
end function

function plateWidth() as integer
    if m.plateW <> invalid then return m.plateW
    return layoutPlateWidth(plateNumberCol(), plateNameWidth())
end function

' The list's plate, measured once, where the list arrives - guideApplyFilter(), not a key press. Build 49
' put Left on All at 136-250 ms against a 200 ms bar, so walking every name on a press is the cost this
' keeps off the remote.
sub guideMeasurePlate()
    m.plateNumW = layoutPlateNumberCol(layoutPlateWidestNumber(m.channels))
    m.plateNameW = layoutPlateNameWidth(layoutPlateWidestName(m.channels))
    m.plateW = layoutPlateWidth(m.plateNumW, m.plateNameW)
end sub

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

' Where one track sits on the band, clipped to the row, or invalid when it has no width left. One function
' for the box the layer paints and the box the selection paints, so a highlighted track cannot land beside
' the track it names.
function guideBandRect(startS as dynamic, endS as dynamic, from as dynamic, bandTo as dynamic, x0 as dynamic, w as dynamic) as dynamic
    at = startS
    done = endS
    if at < from then at = from
    if done > bandTo then done = bandTo
    if done <= at then return invalid
    left = x0 + (at - from) / 60 * guideBandPx()
    boxW = (done - at) / 60 * guideBandPx() - 3
    if boxW < 6 then return invalid
    if left + boxW > x0 + w then boxW = x0 + w - left
    if boxW < 6 then return invalid
    return [left, boxW]
end function

' One track on the band: its place from the band's window, its edges clipped to the row, dimmed once it
' has played, and the one on air edged in the theme's accent. The title is drawn only when the box is
' wide enough to carry one legibly, which is the same rule the grid's cells keep. The cursor is drawn by
' the selection overlay, not here.
function drawBandBox(g as object, t as object, row as dynamic, p as dynamic, startS as dynamic, endS as dynamic, title as string, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic) as integer
    from = guideBandFrom()
    bandTo = from + w / guideBandPx() * 60
    now = guideNow()
    r = guideBandRect(startS, endS, from, bandTo, x0, w)
    if r = invalid then return 0
    left = r[0]
    boxW = r[1]
    fill = t.cell2
    textColor = t.txt
    if p.end <= now then
        fill = t.past
        textColor = t.dim
    end if
    mkRect(g, left, y + 4, boxW, rowH - 8, fill)
    if not t.flat and startS <= now and endS > now then mkBorder(g, left, y + 4, boxW, rowH - 8, t.accent, 2)
    if boxW > 40 then mkLine(g, left + 6, y + 8, boxW - 12, lineFor(18), title, 18, textColor)
    return 1
end function

' Where one programme's cell sits on the grid, or invalid when the window does not show it. One function
' for the cell the layer paints and the cell the selection paints, so the overlay cannot land beside the
' box it highlights. The third answer is the cell's own left edge, unfitted, because the text padding
' moves with how much of a clipped cell is off the left edge.
function guideCellRect(p as dynamic, viewStart as dynamic, spanMin as dynamic, x0 as dynamic, w as dynamic) as dynamic
    spanSec = spanMin * 60
    if p.end < viewStart or p.start > viewStart + spanSec then return invalid
    pxPerMin = w / spanMin
    cellX = x0 + (p.start - viewStart) / 60 * pxPerMin
    cellW = (p.end - p.start) / 60 * pxPerMin - 4
    if cellW < 6 then cellW = 6
    left = cellX
    if left < x0 then
        cellW = cellW - (x0 - left)
        left = x0
    end if
    if left + cellW > x0 + w then cellW = x0 + w - left
    if cellW < 6 then return invalid
    return [left, cellW, cellX]
end function

sub drawRowCells(g as object, t as object, ch as object, row as dynamic, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic)
    now = guideNow()
    for each p in guideProgrammes(ch.id)
        cell = guideCellRect(p, m.viewStart, m.spanMin, x0, w)
        if cell = invalid then continue for
        left = cell[0]
        cellW = cell[1]
        cellX = cell[2]
        fill = t.cell2
        textColor = t.txt
        subColor = t.dim
        if p.end <= now then
            fill = t.past
            textColor = t.dim
            subColor = t.dim
        end if
        mkRect(g, left, y + 4, cellW, rowH - 8, fill)
        if not t.flat and guideAirsAt(p, now) then mkBorder(g, left, y + 4, cellW, rowH - 8, t.accent, 2)
        pad = 10
        if cellX < x0 then pad = 10 + (x0 - cellX)
        textW = cellW - pad - 6
        ' A cell scrolled under the plate used to draw a bare "."; below 96 px of text it draws its
        ' fill and nothing else. A title too wide for one line takes two, and the subtitle is drawn
        ' only when the title is one line - two lines of 34 are 68 of the row's 88.
        if textW >= 96 then
            title = textOf(fieldOf(p, "title", ""))
            ' One walk of the title decides both questions: it fits one line and is placed on it, or it is
            ' wider and takes two. The cell used to walk it here and the split walked it again, on every cell
            ' of every row of every page - the row draw is the pass build 48's numbers name.
            if layoutTextW(title, 20) > textW then
                mkLabel(g, left + pad, y + 6, textW, 68, title, 20, textColor)
            else
                mkLine(g, left + pad, y + 8, textW, lineFor(20), title, 20, textColor)
                line = guideCellSub(p)
                if line <> "" then mkLine(g, left + pad, y + 46, textW, lineFor(16), line, 16, subColor)
            end if
        end if
    end for
end sub

' The second line of a cell: the subtitle, prefixed with its season and episode when it has both, or the
' year when it has no subtitle. The layer and the selection both write it, so the two cannot disagree.
function guideCellSub(p as dynamic) as string
    line = textOf(fieldOf(p, "subtitle", ""))
    season = Int(fieldOf(p, "season", 0))
    episode = Int(fieldOf(p, "episode", 0))
    if line <> "" and season > 0 and episode > 0 then line = "S" + season.ToStr() + "E" + episode.ToStr() + " - " + line
    if line = "" then
        year = Int(fieldOf(p, "year", 0))
        if year > 0 then line = year.ToStr()
    end if
    return line
end function

' The cursor, as one group over the layer: the row's plate, the cell under the programme, and the now
' line across that one row. A key that only moves the cursor empties and refills this group and touches no
' other node, which is the whole of what build 38's 1905 ms press becomes.
sub drawGuideSelection(g as object, t as object)
    row = m.selRow
    ch = guideRowChannel(row)
    if ch = invalid then return
    rowH = guideRowHeight()
    plateW = plateWidth()
    pad = guidePadX()
    y0 = 322
    i = row - guideFirstRow(m.selRow, m.channels.Count(), guideRowsVisible())
    if i < 0 or i >= guideRowsVisible() then return
    y = y0 + i * rowH
    ' While the arrows are in the strip the grid has no cursor: two highlights would say two things about
    ' where the remote is pointing. The cell under the programme keeps its own highlight, as it always has.
    selected = row = m.selRow and not m.stripFocus
    if selected then
        playing = ch.id = m.playingId
        numW = plateNumberCol()
        if t.flat then
            mkRect(g, pad, y + 2, plateW, rowH - 4, t.sel)
            numColor = t.selTxt
            nameColor = t.selTxt
        else
            plate2 = t.chan2
            if playing then plate2 = t.play2
            mkRect(g, pad, y + 2, plateW, rowH - 4, plate2)
            numColor = t.sel
            nameColor = t.txt
        end if
        mkLine(g, pad + 10, y + 2, numW, rowH - 4, ch.number.ToStr(), 22, numColor)
        text = ch.name
        if t.flat then text = UCase(text)
        ' The row draw placed this name a moment ago, in the same clock: its split and its width are kept
        ' with the plate it drew, so the cursor over that row places the same two lines without walking the
        ' name again. The key is the row, so a cursor that moved and left a different name at this y - the
        ' rows scrolled under it - reads no match and takes its own split below.
        if m.plateRow = row and m.plateY = y and m.plateName = text and m.plateColor = nameColor then
            lines = placePlateName(g, pad, numW, y, text, m.plateSplit, m.plateWidth, nameColor, rowH)
        else
            lines = drawPlateName(g, pad, y, numW, ch.name, nameColor, t.flat, rowH)
        end if
        if guideBandChannel(ch) and lines = 1 then mkLine(g, pad + 10, y + rowH - lineFor(16) - 4, plateW - 20, lineFor(16), UCase(guideMedium(ch)), 16, numColor)
    end if
    if m.selProg = invalid then return
    if guideBandChannel(ch) then
        drawSelBand(g, t, ch, pad + plateW, y, guideWidth() - plateW, rowH)
    else
        drawSelGridCell(g, t, m.selProg, pad + plateW, y, guideWidth() - plateW, rowH)
    end if
    if m.nowX > 0 then mkRect(g, m.nowX, y, 3, rowH, t.now)
end sub

' The selected programme's cell on the grid, drawn over the cell the layer already put there.
sub drawSelGridCell(g as object, t as object, p as dynamic, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic)
    cell = guideCellRect(p, m.viewStart, m.spanMin, x0, w)
    if cell = invalid then return
    left = cell[0]
    cellW = cell[1]
    cellX = cell[2]
    mkRect(g, left, y + 4, cellW, rowH - 8, t.sel)
    mkBorder(g, left, y + 4, cellW, rowH - 8, t.selLine, 3)
    pad = 10
    if cellX < x0 then pad = 10 + (x0 - cellX)
    textW = cellW - pad - 6
    if textW > 20 then
        mkLine(g, left + pad, y + 8, textW, lineFor(20), textOf(fieldOf(p, "title", "")), 20, t.selTxt)
        line = guideCellSub(p)
        if line <> "" then mkLine(g, left + pad, y + 46, textW, lineFor(16), line, 16, t.selTxt)
    end if
end sub

' The selected programme on a station page: today every track box of the programme carries the highlight,
' so the overlay draws the same boxes over the ones the band already painted.
sub drawSelBand(g as object, t as object, ch as object, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic)
    from = guideBandFrom()
    bandTo = from + w / guideBandPx() * 60
    for each p in guideProgrammes(ch.id)
        if p.id <> m.selProg.id then continue for
        if p.end < from or p.start > bandTo then continue for
        trk = fieldOf(p, "trk", invalid)
        drawn = 0
        if type(trk) = "roArray" and trk.Count() > 0 then
            for each x in trk
                if type(x) = "roArray" and x.Count() > 2 then
                    drawn = drawn + drawSelBandBox(g, t, x[0], x[1], textOf(x[2]), x0, y, w, rowH)
                end if
            end for
        end if
        if drawn = 0 then drawn = drawSelBandBox(g, t, p.start, p.end, textOf(fieldOf(p, "title", "")), x0, y, w, rowH)
    end for
end sub

function drawSelBandBox(g as object, t as object, startS as dynamic, endS as dynamic, title as string, x0 as dynamic, y as dynamic, w as dynamic, rowH as dynamic) as integer
    from = guideBandFrom()
    bandTo = from + w / guideBandPx() * 60
    r = guideBandRect(startS, endS, from, bandTo, x0, w)
    if r = invalid then return 0
    left = r[0]
    boxW = r[1]
    mkRect(g, left, y + 4, boxW, rowH - 8, t.sel)
    mkBorder(g, left, y + 4, boxW, rowH - 8, t.selLine, 3)
    if boxW > 40 then mkLine(g, left + 6, y + 8, boxW - 12, lineFor(18), title, 18, t.selTxt)
    return 1
end function

sub drawGuideFooter(g as object, t as object)
    y = 322 + guideRowHeight() * guideRowsVisible()
    hint = "Up / Down a channel  -  Left / Right a program  -  OK watch  -  Hold OK for the sheet  -  Back: the filters  -  Play a number"
    ' Up from the first channel is the way into the strip, and Back is the way there from however far down the
    ' list the cursor is (TvNav.guideBack); the strip is also the only way to On Demand and Settings, so the
    ' hint says both where a viewer is looking for them (issue #234). A beta tester read the bar as a label
    ' and nothing on the screen said it could be walked, which is what the old copy left out.
    if m.stripFocus then
        hint = "Left / Right a filter  -  OK opens On demand and Settings  -  Down back to the channels  -  Back leaves the guide"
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
