' The sheet, drawn: a dimmed backdrop, the poster, what the item is, and the actions - or the sentence a
' title with no servable file says instead of a button (InfoActions.refusal on the TV app).

sub renderSheet()
    g = m.sheet
    if g = invalid then
        return
    end if
    layer = m.sheetLayer
    if layer = invalid then return
    clearGroup(layer)
    t = m.theme
    mkRect(layer, 0, 0, 1920, 1080, &h00000099)
    x = 260
    y = 220
    w = 1400
    h = 640
    mkRect(layer, x, y, w, h, t.panel)
    mkBorder(layer, x, y, w, h, t.frame, 3)
    prog = g.prog
    detail = g.detail
    posterId = Int(fieldOf(prog, "item", 0))
    if detail <> invalid then
        dId = Int(fieldOf(detail, "id", 0))
        if dId > 0 then posterId = dId
    end if
    if posterId > 0 then
        mkPoster(layer, x + 24, y + 24, 216, 324, apiArtUrl(posterId))
        mkBorder(layer, x + 24, y + 24, 216, 324, t.frame, 2)
    end if
    tx = x + 264
    tw = w - 288
    mkLabel(layer, tx, y + 24, tw, 60, textOf(fieldOf(prog, "title", "")), 30, t.txt)
    subline = textOf(fieldOf(prog, "subtitle", ""))
    season = Int(fieldOf(prog, "season", 0))
    episode = Int(fieldOf(prog, "episode", 0))
    if subline <> "" then
        if season > 0 and episode > 0 then subline = "S" + season.ToStr() + "E" + episode.ToStr() + " - " + subline
        mkLine(layer, tx, y + 88, tw, 28, subline, 22, t.accent)
    end if
    year = Int(fieldOf(prog, "year", 0))
    mpaa = textOf(fieldOf(prog, "mpaa", ""))
    genres = textOf(fieldOf(prog, "genres", ""))
    runtime = 0
    plot = textOf(fieldOf(prog, "plot", ""))
    cast = ""
    studios = ""
    if detail <> invalid then
        if Int(fieldOf(detail, "year", 0)) > 0 then year = Int(fieldOf(detail, "year", 0))
        if textOf(fieldOf(detail, "mpaa", "")) <> "" then mpaa = textOf(fieldOf(detail, "mpaa", ""))
        if textOf(fieldOf(detail, "genres", "")) <> "" then genres = textOf(fieldOf(detail, "genres", ""))
        if textOf(fieldOf(detail, "plot", "")) <> "" then plot = textOf(fieldOf(detail, "plot", ""))
        runtime = Int(fieldOf(detail, "runtime", 0))
        actors = fieldOf(detail, "actors", invalid)
        if type(actors) = "roArray" then
            for each a in actors
                if cast <> "" then cast = cast + ", "
                cast = cast + textOf(fieldOf(a, "name", ""))
            end for
        end if
        studios = textOf(fieldOf(detail, "studios", ""))
    end if
    meta = spanText(prog.start, prog.end)
    if year > 0 then meta = meta + "   " + year.ToStr()
    if mpaa <> "" then meta = meta + "   " + mpaa
    if genres <> "" then meta = meta + "   " + genres
    if runtime > 0 then meta = meta + "   " + Int(runtime / 60).ToStr() + " min"
    mkLine(layer, tx, y + 122, tw, 28, meta, 20, t.dim)
    mkLabel(layer, tx, y + 158, tw, 150, plot, 20, t.txt)
    if cast <> "" then mkLabel(layer, tx, y + 316, tw, 50, "Starring: " + cast, 18, t.dim)
    if studios <> "" then mkLine(layer, tx, y + 370, tw, 26, "Studio: " + studios, 18, t.dim)
    actions = g.actions
    ax = x + 24
    ay = y + h - 96
    if actions.Count() = 0 then
        mkLine(layer, ax, ay, w - 48, 40, "A channel airs this one - watch it there.", 24, t.dim)
    else
        for i = 0 to actions.Count() - 1
            label = sheetActionLabel(i)
            cw = Len(label) * 14 + 52
            on = i = g.sel
            fill = t.cell
            if on then fill = t.sel
            mkRect(layer, ax, ay, cw, 54, fill)
            if on then mkBorder(layer, ax, ay, cw, 54, t.selLine, 3)
            if on then
                mkLine(layer, ax + 20, ay, cw - 28, 54, label, 22, t.selTxt)
            else
                mkLine(layer, ax + 20, ay, cw - 28, 54, label, 22, t.txt)
            end if
            ax = ax + cw + 14
        end for
    end if
    mkLine(layer, x + 24, y + h - 34, w - 48, 26, "Left / Right chooses  -  OK goes  -  Back closes", 18, t.dim)
end sub

function sheetActionLabel(index as dynamic) as string
    actions = []
    if m.sheet <> invalid then actions = m.sheet.actions
    if index < 0 or index >= actions.Count() then return ""
    action = actions[index]
    if action = "play" then
        if actions.IndexOf("resume") >= 0 then return "Play from beginning"
        return "Play"
    end if
    if action = "resume" then
        position = 0
        duration = 0
        if m.sheet <> invalid then
            place = m.sheet.place
            if place <> invalid then
                position = Int(fieldOf(place, "position", 0))
                duration = Int(fieldOf(place, "duration", 0))
            end if
            if duration <= 0 and m.sheet.verdict <> invalid then duration = Int(fieldOf(m.sheet.verdict, "duration", 0))
        end if
        return vodResumeLabel(position, duration)
    end if
    return "Go to Series"
end function
