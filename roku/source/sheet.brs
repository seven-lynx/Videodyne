' The sheet over the guide: what a held OK, or the options key, asks about the programme under the cursor.
' Sheet.kt and InfoActions.kt, ported - the poster, the times, the year, the certificate, the genres, the
' studios, the plot and the cast, plus the actions the server has already agreed to.
'
' A button on this sheet is never a button that fails: Play needs a servable rung from
' GET /vod/:id/verdict, Resume needs a place worth resuming, and Go to Series needs an item that belongs
' to a series. A live or closedown row has no item behind it - the sentinel 0 (src/guide.js:83, :92) - so
' nothing opens for one.

sub sheetClose()
    m.sheet = invalid
    render()
end sub

sub sheetOpen(prog as dynamic)
    if prog = invalid then return
    id = guideDetailId(prog)
    if id = 0 then return
    known = m.detail
    ' The item's own page is only fetched when the header has not already loaded it for this id.
    if known <> invalid and Int(fieldOf(known, "id", 0)) = id then
        netFetch([
            { name: "place", method: "GET", path: apiPlaceUrl(apiViewer(), id), body: "" }
            { name: "verdict", method: "GET", path: apiPath("verdict", id), body: "" }
        ], "sheet", { prog: prog, detail: known })
    else
        netFetch([
            { name: "item", method: "GET", path: apiPath("item", id), body: "" }
            { name: "place", method: "GET", path: apiPlaceUrl(apiViewer(), id), body: "" }
            { name: "verdict", method: "GET", path: apiPath("verdict", id), body: "" }
        ], "sheet", { prog: prog, detail: invalid })
    end if
end sub

sub onNetSheet(answers as object, ctx as object)
    prog = fieldOf(ctx, "prog", invalid)
    known = fieldOf(ctx, "detail", invalid)
    itemAnswer = netAnswer(answers, "item")
    if known = invalid and itemAnswer.ok then known = itemAnswer.data
    placeAnswer = netAnswer(answers, "place")
    place = invalid
    if placeAnswer.ok then place = placeAnswer.data
    verdictAnswer = netAnswer(answers, "verdict")
    verdict = invalid
    if verdictAnswer.ok then verdict = verdictAnswer.data
    m.sheet = {
        prog: prog
        detail: known
        place: place
        verdict: verdict
        actions: sheetActions(known, verdict, place)
        sel: 0
    }
    render()
end sub

' The actions the server has already agreed to, in the order the sheet draws them.
function sheetActions(detail as dynamic, verdict as dynamic, place as dynamic) as object
    out = []
    playable = false
    if verdict <> invalid then
        if textOf(fieldOf(verdict, "mode", "")) <> "" then playable = true
    end if
    if playable then
        out.Push("play")
        position = 0
        duration = 0
        if place <> invalid then
            position = Int(fieldOf(place, "position", 0))
            duration = Int(fieldOf(place, "duration", 0))
        end if
        if duration <= 0 and verdict <> invalid then duration = Int(fieldOf(verdict, "duration", 0))
        if vodResumable(position, duration) then out.Push("resume")
    end if
    if detail <> invalid then
        if Int(fieldOf(detail, "showId", 0)) > 0 then out.Push("series")
    end if
    return out
end function

sub sheetKeyAction()
    if m.sheet = invalid then return
    actions = m.sheet.actions
    if m.sheet.sel < 0 or m.sheet.sel >= actions.Count() then return
    action = actions[m.sheet.sel]
    prog = m.sheet.prog
    detail = m.sheet.detail
    place = m.sheet.place
    verdict = m.sheet.verdict
    itemId = Int(fieldOf(prog, "item", 0))
    mode = ""
    container = ""
    duration = 0
    if verdict <> invalid then
        mode = textOf(fieldOf(verdict, "mode", ""))
        container = textOf(fieldOf(verdict, "container", ""))
        duration = Int(fieldOf(verdict, "duration", 0))
    end if
    sheetClose()
    if action = "series" then
        showId = 0
        if detail <> invalid then showId = Int(fieldOf(detail, "showId", 0))
        if showId <= 0 and m.detail <> invalid then showId = Int(fieldOf(m.detail, "showId", 0))
        if showId > 0 then
            m.mode = "library"
            m.guideVisible = true
            libOpenSeries(showId)
        end if
        return
    end if
    position = 0
    if action = "resume" then
        if place <> invalid then position = Int(fieldOf(place, "position", 0))
        position = vodResumeAt(position, duration)
    end if
    title = textOf(fieldOf(prog, "title", ""))
    vodPlay(itemId, position, duration, title, container)
end sub

' The sheet owns Back, OK and the arrows while it is up.
function sheetKey(key as string, press as boolean) as boolean
    if not press then return true
    if m.sheet = invalid then return false
    count = m.sheet.actions.Count()
    if key = "left" or key = "up" then
        m.sheet.sel = clampInt(m.sheet.sel - 1, 0, count - 1)
        render()
        return true
    end if
    if key = "right" or key = "down" then
        m.sheet.sel = clampInt(m.sheet.sel + 1, 0, count - 1)
        render()
        return true
    end if
    if key = "OK" then
        sheetKeyAction()
        return true
    end if
    if key = "back" or key = "options" then
        sheetClose()
        return true
    end if
    return true
end function
