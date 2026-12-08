' The guide, drawn. One function rebuilds the whole layer, because a Roku node cannot be styled and
' repositioned as cheaply as a Compose modifier: seven rows of a handful of cells is a few dozen nodes,
' and a viewer changes them once per keypress.
'
' The layout is designed at 1920x1080 and the title-safe box is 1534x866 at 192,106, so nothing a viewer
' must read goes outside x 192..1726, y 106..970. The picture sits in a reserved hole at the top of the
' header, on the right for the two Satellite looks and on the left otherwise, exactly as the TV app does
' (Screens.kt:119-126).

sub renderGuide()
    g = m.guide
    if g = invalid then return
    clearGroup(g)
    t = m.theme
    mkRect(g, 0, 0, 1920, 1080, t.bg)
    drawChips(g, t)
    drawHeader(g, t)
    m.nowX = -1
    drawRuler(g, t)
    drawRows(g, t)
    drawGuideFooter(g, t)
    if m.statusText <> "" then drawStatus(g, t)
end sub

sub drawChips(g as object, t as object)
    chips = m.chips
    if chips.Count() = 0 then return
    x = 96
    y = 24
    w = 1728
    mkRect(g, x, y, w, 46, t.panel)
    ' Every stop on the strip is one cursor (m.stripIdx): the chips, then the two entries the TV app keeps
    ' on the right of them.
    cursor = 96 + 8
    i = 0
    while i < chips.Count() and cursor < 96 + w - 60
        chip = chips[i]
        label = chip.label + "  " + guideCount(chip.id).ToStr()
        cw = Len(label) * 11 + 34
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
    entryX = 96 + w - 420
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

sub drawHeader(g as object, t as object)
    t2 = t
    ch = guideRowChannel(m.selRow)
    p = m.selProg
    y = 84
    h = 196
    previewW = 313
    previewH = 176
    if t.previewRight then
        previewX = 1920 - 96 - previewW
        textX = 96
        textW = previewX - 96 - 24
    else
        previewX = 96
        textX = 96 + previewW + 24
        textW = 1920 - 96 - textX
    end if
    mkRect(g, 96, y, 1728, h, t.top1)
    m.previewRect = [previewX, y + 10, previewW, previewH]
    mkBorder(g, previewX, y + 10, previewW, previewH, t.frame, 2)
    ' A guide with no channels yet has no row to describe - a fresh install, before the address is set.
    ' Reading a field of that row aborts the scene's init on the device, and Roku then holds the splash
    ' screen up for good, so this case is drawn rather than skipped.
    if ch = invalid then
        mkLine(g, textX, y + 20, textW, 44, "No channels yet", 30, t.txt)
        ' Only a channel with no address is told to set one. With an address, the panel over this header says
        ' what the server actually answered, and telling a connected viewer to set the address puts the
        ' instruction in front of the answer.
        if apiBase() = "" then mkLine(g, textX, y + 70, textW, 30, "Set the server's address to load the guide.", 22, t.dim)
        return
    end if
    if p = invalid then
        mkLine(g, textX, y + 20, textW, 44, ch.name, 30, t.txt)
        mkLine(g, textX, y + 70, textW, 30, "No guide for this channel yet.", 22, t.dim)
        return
    end if
    d = m.detail
    title = textOf(fieldOf(p, "title", ""))
    mkLine(g, textX, y + 14, textW, 44, title, 30, t.txt)
    subline = textOf(fieldOf(p, "subtitle", ""))
    season = Int(fieldOf(p, "season", 0))
    episode = Int(fieldOf(p, "episode", 0))
    if subline <> "" then
        if season > 0 and episode > 0 then subline = "S" + season.ToStr() + " E" + episode.ToStr() + " - " + subline
        mkLine(g, textX, y + 58, textW, 28, subline, 22, t.accent)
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
    mkLine(g, textX, y + 92, textW, 26, meta, 20, t.dim)
    plot = textOf(fieldOf(p, "plot", ""))
    if d <> invalid then
        if textOf(fieldOf(d, "plot", "")) <> "" then plot = textOf(fieldOf(d, "plot", ""))
    end if
    mkLabel(g, textX, y + 120, textW, 56, plot, 20, t.txt)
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
    if cast <> "" then mkLine(g, textX, y + 172, textW, 22, "Starring: " + cast, 18, t.dim)
end sub

sub drawRuler(g as object, t as object)
    y = 292
    h = 30
    plateW = 240
    x0 = 96 + plateW
    w = 1728 - plateW
    mkRect(g, 96, y, 1728, h, t.head)
    mkLine(g, 96 + 12, y + 2, plateW - 16, h - 4, "CHANNEL", 18, t.rulerTxt)
    pxPerMin = w / m.spanMin
    tick = Int(m.viewStart / 1800) * 1800
    while tick < m.viewStart + m.spanMin * 60
        if tick >= m.viewStart then
            at = x0 + (tick - m.viewStart) / 60 * pxPerMin
            if at < x0 + w - 60 then mkLine(g, at + 4, y + 2, 96, h - 4, "| " + clockText(tick), 18, t.rulerTxt)
        end if
        tick = tick + 1800
    end while
    nowX = x0 + (guideNow() - m.viewStart) / 60 * pxPerMin
    if nowX >= x0 and nowX <= x0 + w then m.nowX = nowX
end sub

sub drawRows(g as object, t as object)
    rows = m.channels.Count()
    if rows = 0 then return
    rowH = 54
    plateW = 240
    y0 = 322
    visible = 7
    last = rows - visible
    if last < 0 then last = 0
    first = clampInt(m.selRow - 3, 0, last)
    mkRect(g, 96, y0, 1728, rowH * visible, t.bg)
    for i = 0 to visible - 1
        row = first + i
        if row >= rows then exit for
        drawRow(g, t, row, 96, y0 + i * rowH, plateW, rowH)
    end for
    if m.nowX > 0 then mkRect(g, m.nowX, y0, 3, rowH * visible, t.now)
end sub

sub drawRow(g as object, t as object, row as dynamic, x as dynamic, y as dynamic, plateW as dynamic, rowH as dynamic)
    ch = m.channels[row]
    selected = row = m.selRow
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
    mkLine(g, x + 10, y + 2, 62, rowH - 4, ch.number.ToStr(), 22, numberColor)
    nameText = ch.name
    if t.flat then nameText = UCase(nameText)
    mkLine(g, x + 76, y + 2, plateW - 84, rowH - 4, nameText, 20, nameColor)
    drawRowCells(g, t, ch, row, x + plateW, y, 1728 - plateW, rowH)
end sub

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
            mkLine(g, left + pad, y + 5, textW, 26, textOf(fieldOf(p, "title", "")), 20, textColor)
            line = textOf(fieldOf(p, "subtitle", ""))
            season = Int(fieldOf(p, "season", 0))
            episode = Int(fieldOf(p, "episode", 0))
            if line <> "" and season > 0 and episode > 0 then line = "S" + season.ToStr() + "E" + episode.ToStr() + " - " + line
            if line = "" then
                year = Int(fieldOf(p, "year", 0))
                if year > 0 then line = year.ToStr()
            end if
            if line <> "" then mkLine(g, left + pad, y + 28, textW, 22, line, 18, subColor)
        end if
    end for
end sub

sub drawGuideFooter(g as object, t as object)
    y = 322 + 54 * 7
    hint = "Up / Down a channel  -  Left / Right a programme  -  OK watch  -  Hold OK for the sheet  -  Play a number  -  Back"
    mkLine(g, 96, y + 8, 1728, 30, hint, 18, t.dim)
    if m.canSkip and m.playingId > 0 then mkLine(g, 96, y + 38, 1728, 28, "An advert break is on air on the channel you are watching - hold OK over the picture to cut it.", 18, t.accent)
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
        mkLine(g, 400, 600, 1120, 30, "OK opens Settings, where the address and the access key live.", 20, t.dim)
    end if
end sub
