' The library, drawn - Library.kt's four pages in one layer: a screen of rails, the grid behind a rail's
' See all, a film's page and a series. The owning scene decides which layer is visible; this file decides
' what is on it.

sub renderLibrary()
    g = m.library
    if g = invalid then return
    clearGroup(g)
    t = m.theme
    mkRect(g, 0, 0, 1920, 1080, t.bg)
    drawLibTabs(g, t)
    drawLibHeader(g, t)
    if m.libView = "grid" then
        drawLibGrid(g, t)
    else if m.libView = "detail" then
        drawLibDetail(g, t)
    else if m.libView = "series" then
        drawLibSeries(g, t)
    else
        drawLibRails(g, t)
    end if
    if m.libError <> "" then
        mkRect(g, 560, 440, 800, 120, t.panel)
        mkBorder(g, 560, 440, 800, 120, t.frame, 2)
        mkLabel(g, 590, 466, 740, 70, m.libError, 24, t.txt)
    end if
end sub

sub drawLibTabs(g as object, t as object)
    names = ["Home", "Movies", "TV Shows", "Search"]
    ids = ["home", "movies", "tv", "search"]
    x = 96
    for i = 0 to 3
        w = 190
        label = names[i]
        if i = 3 then
            w = 380
            label = libSearchLabel(m.libScope)
        end if
        ' With the cursor on the strip, the highlight is where the cursor is; with it off, it is the
        ' screen the library is showing. Search has no screen of its own to stand on.
        on = false
        if m.libStrip then
            on = i = m.libStripIdx
        else if i < 3 then
            on = m.libScreen = ids[i]
        end if
        fill = t.panel
        if on then fill = t.sel
        mkRect(g, x, 24, w, 44, fill)
        if on then
            mkLine(g, x + 16, 24, w - 24, 44, label, 22, t.selTxt)
        else
            mkLine(g, x + 16, 24, w - 24, 44, label, 22, t.txt)
        end if
        x = x + w + 10
    end for
    mkLine(g, 1520, 24, 304, 44, "Up reaches the strip", 18, t.dim)
end sub

' The strip's fourth stop, and what the grid is narrowed to: a term is shown beside the word, clipped by
' the box rather than wrapped over the row below it. The term is read off the scope it is given, through
' the default fieldOf() already uses: a scope a rail's See all builds arrived without `q`, and adding an
' absent key to a string is the Type Mismatch that ended the library's paint on every frame after it
' (build 39, `.videodyne-local/evidence/roku-overlap/findings.md` section 4 error 1).
function libSearchLabel(scope as dynamic) as string
    q = fieldOf(scope, "q", "")
    if q = "" then return "Search"
    return "Search: " + q
end function

' The header describes the tile or the page under the cursor, never a title the viewer is not looking at
' (the TV app's LibraryHeader does the same).
sub drawLibHeader(g as object, t as object)
    id = 0
    title = ""
    meta = ""
    plot = ""
    if m.libView = "detail" and m.libDetail <> invalid then
        id = Int(fieldOf(m.libDetail, "posterId", 0))
        title = m.libDetail.title
        meta = libMetaLine(m.libDetail)
        plot = m.libDetail.plot
    else if m.libView = "series" and m.libSeries <> invalid then
        id = libSeriesPoster()
        title = textOf(fieldOf(m.libSeries, "title", ""))
        year = Int(fieldOf(m.libSeries, "year", 0))
        meta = "Series"
        if year > 0 then meta = meta + "   " + year.ToStr()
        plot = textOf(fieldOf(m.libSeries, "plot", ""))
    else
        if m.libView = "grid" then
            if m.libCursor.tile < m.libItems.Count() then tile = m.libItems[m.libCursor.tile] else tile = invalid
        else
            tile = libTile()
        end if
        if tile <> invalid then
            id = Int(fieldOf(tile, "posterId", 0))
            title = textOf(fieldOf(tile, "title", ""))
            year = Int(fieldOf(tile, "year", 0))
            meta = ""
            if year > 0 then meta = year.ToStr()
            if Int(fieldOf(tile, "episodes", 0)) > 0 then meta = meta + "   " + fieldOf(tile, "episodes", 0).ToStr() + " episodes"
        end if
    end if
    y = 84
    h = 196
    mkRect(g, 96, y, 1728, h, t.top1)
    if id > 0 then mkPoster(g, 96, y, 313, 176, apiArtUrl(id))
    textX = 96 + 313 + 24
    if title = "" then
        mkLine(g, textX, y + 20, 1728 - 313 - 40, 44, "Nothing here yet", 30, t.txt)
        return
    end if
    mkLine(g, textX, y + 14, 1728 - 313 - 40, 44, title, 30, t.txt)
    mkLine(g, textX, y + 60, 1728 - 313 - 40, 34, meta, 20, t.accent)
    mkLabel(g, textX, y + 96, 1728 - 313 - 40, 80, plot, 20, t.txt)
end sub

function libMetaLine(detail as object) as string
    bits = ""
    season = Int(fieldOf(detail, "season", 0))
    episode = Int(fieldOf(detail, "episode", 0))
    if season > 0 and episode > 0 then bits = "S" + season.ToStr() + "E" + episode.ToStr()
    if bits = "" then bits = textOf(fieldOf(detail, "kind", ""))
    year = Int(fieldOf(detail, "year", 0))
    if year > 0 then bits = bits + "   " + year.ToStr()
    mpaa = textOf(fieldOf(detail, "mpaa", ""))
    if mpaa <> "" then bits = bits + "   " + mpaa
    genres = textOf(fieldOf(detail, "genres", ""))
    if genres <> "" then bits = bits + "   " + genres
    runtime = Int(fieldOf(detail, "runtime", 0))
    if runtime > 0 then bits = bits + "   " + Int(runtime / 60).ToStr() + " min"
    return bits
end function

' A screen of rails: three at a time, each with its own title and a row of posters.
sub drawLibRails(g as object, t as object)
    if m.libRows.Count() = 0 then
        if m.libLoading then
            mkLine(g, 96, 330, 1728, 42, "Loading the library...", 22, t.dim)
        else
            mkLine(g, 96, 330, 1728, 42, "The library is empty. Add a library in the Videodyne web UI, or pick another tab.", 22, t.dim)
        end if
        return
    end if
    lastRow = m.libRows.Count() - 2
    if lastRow < 0 then lastRow = 0
    y = 300
    first = clampInt(m.libCursor.row, 0, lastRow)
    for i = 0 to 2
        row = first + i
        if row >= m.libRows.Count() then exit for
        rail = m.libRows[row]
        mkLine(g, 96, y, 1728, 34, UCase(rail.title), 20, t.accent)
        x = 96
        for j = 0 to rail.items.Count() - 1
            if j >= 6 then exit for
            tile = rail.items[j]
            selected = row = m.libCursor.row and j = m.libCursor.tile
            drawLibTile(g, t, tile, x, y + 34, 200, 300, selected)
            x = x + 216
        end for
        y = y + layoutRailsPitch()
    end for
    mkLine(g, 96, 1010, 1728, 34, "Left / Right a title  -  Up / Down a shelf  -  OK opens  -  Options sees all  -  Back", 18, t.dim)
end sub

sub drawLibTile(g as object, t as object, tile as dynamic, x as dynamic, y as dynamic, w as dynamic, h as dynamic, selected as boolean)
    id = Int(fieldOf(tile, "posterId", 0))
    if id > 0 then
        mkPoster(g, x, y, w, h, apiArtUrl(id))
    else
        mkRect(g, x, y, w, h, t.cell)
    end if
    if selected then mkBorder(g, x - 3, y - 3, w + 6, h + 6, t.selLine, 4)
    title = textOf(fieldOf(tile, "title", ""))
    mkLabel(g, x, y + h + 6, layoutCaptionWidth(), layoutCaptionHeight(), title, 20, t.txt)
    position = Int(fieldOf(tile, "position", 0))
    duration = Int(fieldOf(tile, "duration", 0))
    if position > 0 and duration > 0 then
        mkBar(g, x, y + h + 6 + layoutCaptionHeight(), w, 8, vodFraction(position, duration), t.dim, t.accent)
    end if
end sub

' The grid behind a rail's See all: five columns, the chips above it, and the order the chips ask for.
sub drawLibGrid(g as object, t as object)
    chips = libChipsFor()
    x = 96
    y = 300
    cap = 0
    for i = 0 to chips.Count() - 1
        chip = chips[i]
        label = chip.label
        if chip.kind = "sort" and chip.value = m.libScope.sort then label = "[" + label + "]"
        if chip.kind = "type" and chip.value = m.libScope.type then label = "[" + label + "]"
        if chip.kind = "genre" and chip.value = m.libScope.genre then label = "[" + label + "]"
        w = layoutChipWidth(label)
        if x + w > 1824 then exit for
        if m.libChipZone and i = m.libChip then
            mkRect(g, x, y, w, 40, t.sel)
            mkLine(g, x + 12, y, w - 16, 40, label, 20, t.selTxt)
        else
            mkRect(g, x, y, w, 40, t.cell)
            mkLine(g, x + 12, y, w - 16, 40, label, 20, t.txt)
        end if
        x = x + w + 8
        cap = i
    end for
    if chips.Count() > 0 and m.libChip > cap then m.libChip = cap
    y = 360
    if m.libItems.Count() = 0 then
        message = "Nothing matches that chip."
        if m.libScope.q <> "" then message = "Nothing matches"
        if m.libLoading then message = "Loading the library..."
        mkLine(g, 96, y + 40, 1728, 42, message, 22, t.dim)
        return
    end if
    cols = 5
    for i = 0 to m.libItems.Count() - 1
        if i >= 15 then exit for
        col = i mod cols
        line = Int(i / cols)
        selected = m.libCursor.tile = i and not m.libChipZone
        drawLibTile(g, t, m.libItems[i], 96 + col * 340, y + line * 210, 180, 150, selected)
    end for
    mkLine(g, 96, 1010, 1728, 34, "Arrows move  -  Up from the top line reaches the chips  -  OK opens  -  Back to the rails", 18, t.dim)
end sub

' A film or one episode: its poster, what it is, and the actions the server has already agreed to.
sub drawLibDetail(g as object, t as object)
    d = m.libDetail
    if d = invalid then return
    id = Int(fieldOf(d, "posterId", 0))
    if id > 0 then
        mkPoster(g, 96, 300, 300, 450, apiArtUrl(id))
    else
        mkRect(g, 96, 300, 300, 450, t.cell)
    end if
    mkBorder(g, 96, 300, 300, 450, t.frame, 2)
    x = 96 + 300 + 32
    w = 1824 - x
    mkLine(g, x, 300, w, 52, d.title, 34, t.txt)
    if d.showTitle <> "" then mkLine(g, x, 354, w, 42, d.showTitle, 22, t.accent)
    mkLine(g, x, 398, w, 34, libMetaLine(d), 20, t.dim)
    mkLabel(g, x, 436, w, 200, d.plot, 20, t.txt)
    if d.cast <> "" then mkLine(g, x, 640, w, 34, "Starring: " + d.cast, 18, t.dim)
    if d.studios <> "" then mkLine(g, x, 676, w, 34, "Studio: " + d.studios, 18, t.dim)
    if m.libActions.Count() = 0 then
        mkLine(g, x, 718, w, 42, "A channel airs this one - watch it there.", 22, t.dim)
    else
        ax = x
        for i = 0 to m.libActions.Count() - 1
            label = libActionLabel(i)
            cw = layoutButtonWidth(label)
            on = i = m.libAction
            fill = t.cell
            if on then fill = t.sel
            mkRect(g, ax, 718, cw, 50, fill)
            if on then mkBorder(g, ax, 718, cw, 50, t.selLine, 3)
            if on then
                mkLine(g, ax + 18, 718, cw - 26, 50, label, 22, t.selTxt)
            else
                mkLine(g, ax + 18, 718, cw - 26, 50, label, 22, t.txt)
            end if
            ax = ax + cw + 12
        end for
    end if
    mkLine(g, x, 780, w, 34, "Left / Right chooses  -  OK goes  -  Back returns", 18, t.dim)
end sub

' One series: its seasons' episodes as one list, the cursor on the one OK will play.
sub drawLibSeries(g as object, t as object)
    show = m.libSeries
    if show = invalid then return
    eps = libEpisodes()
    y = 300
    mkLine(g, 96, y, 1728, 34, "Seasons and episodes", 20, t.accent)
    if eps.Count() = 0 then
        mkLine(g, 96, y + 40, 1728, 42, "No episodes for this series yet.", 22, t.dim)
        return
    end if
    first = clampInt(m.libEp - 3, 0, eps.Count() - 1)
    for i = 0 to 7
        idx = first + i
        if idx >= eps.Count() then exit for
        ep = eps[idx]
        on = idx = m.libEp
        rowY = y + 40 + i * 80
        if on then mkRect(g, 96, rowY, 1728, 80, t.sel)
        season = Int(fieldOf(ep, "season", 0))
        number = Int(fieldOf(ep, "episode", 0))
        tag = ""
        if season > 0 and number > 0 then tag = "S" + season.ToStr() + "E" + number.ToStr() + "   "
        textColor = t.txt
        if on then textColor = t.selTxt
        mkLine(g, 112, rowY + 2, 1728 - 40, 42, tag + textOf(fieldOf(ep, "title", "")), 22, textColor)
        runtime = Int(fieldOf(ep, "runtime", 0))
        meta = textOf(fieldOf(ep, "aired", ""))
        if runtime > 0 then meta = meta + "   " + Int(runtime / 60).ToStr() + " min"
        mkLine(g, 112, rowY + 44, 1728 - 40, 34, meta, 18, t.dim)
    end for
    mkLine(g, 96, 1010, 1728, 34, "Up / Down an episode  -  Left / Right five  -  OK plays  -  Back", 18, t.dim)
end sub
