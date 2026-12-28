' The library: films and series browsed beside the schedule, in the guide's own screen rather than in
' it. Ported from android/.../Library.kt and OdNav.kt - a screen of rails with a hero above them, a
' grid behind a rail's See all with its orders and filters, a film's page, and a series with its seasons.
'
' Nothing here tunes a channel and no channel appears in any list. A file plays through the verdict's
' own rung (src/vod.js:52-57), reports its place every ten seconds, and leaves with /live/:id/stop first
' when a channel was playing - so a film watched on the Roku resumes in the browser.

sub libInit()
    m.libView = "rails"
    m.libScreen = "home"
    m.libRows = []
    m.libCursor = { row: 0, tile: 0 }
    m.libItems = []
    ' `q` is the search the catalogue route narrows by (src/ondemand.js:browse), so the term the keyboard
    ' holds travels with the rest of the grid's scope and nowhere else.
    m.libScope = { sort: "title", type: "", genre: "", year: "", q: "" }
    m.libStrip = false
    m.libStripIdx = 0
    m.libFacets = invalid
    m.libDetail = invalid
    m.libPlace = invalid
    m.libVerdict = invalid
    m.libActions = []
    m.libAction = 0
    m.libSeries = invalid
    m.libEp = 0
    m.libChips = []
    m.libChip = 0
    m.libChipZone = false
    m.libError = ""
    m.libLoading = false
    m.libRetry = 0
    m.libFrom = "rails"
    m.libSavedDirty = false
end sub

' Enter the library, or come back to the page it was left on: leaving keeps the screen and its cursor.
sub libOpen()
    statusClear()
    m.mode = "library"
    m.guideVisible = true
    m.sheet = invalid
    m.libError = ""
    if apiBase() = "" then
        ' On demand from a guide that has never been pointed at a server: the sentence sits where the
        ' rails would be (view_library.brs:22), and Back returns to the guide.
        m.libView = "rails"
        m.libRows = []
        m.libError = "No server yet. Set the address and the access key in Settings."
        render()
        return
    end if
    if m.libView = "rails" then
        libLoadRails()
    else if m.libView = "grid" and m.libItems.Count() = 0 then
        libLoadGrid()
    end if
    render()
end sub

sub libLeave()
    m.mode = "guide"
    m.guideVisible = true
    guideSelectRow(m.selRow)
    render()
end sub

' One screen of rails, plus the facet counts a grid behind it will draw (GET /api/ondemand/rows).
sub libLoadRails()
    if apiBase() = "" then return
    m.libLoading = true
    netGet("rows", apiPath("rows", 0) + "?screen=" + m.libScreen + "&viewer=" + apiViewer(), "rails", invalid)
end sub

sub onNetRails(answers as object, ctx as object)
    answer = netAnswer(answers, "rows")
    if not answer.ok then
        libRetryOr("The library did not answer (" + answer.error + ").")
        return
    end if
    m.libRows = []
    rows = fieldOf(answer.data, "rows", [])
    if type(rows) = "roArray" then
        for each rail in rows
            m.libRows.Push({
                id: textOf(fieldOf(rail, "id", ""))
                title: textOf(fieldOf(rail, "title", ""))
                kind: textOf(fieldOf(rail, "kind", ""))
                scope: fieldOf(rail, "scope", invalid)
                items: fieldOf(rail, "items", [])
            })
        end for
    end if
    ' A page with no rails on a fresh install is a startup scan still publishing the library, not an empty
    ' one: the second open a viewer had to do by hand is this retry.
    if m.libRows.Count() = 0 and m.libRetry < 2 then
        libRetryOr("")
        return
    end if
    m.libFacets = fieldOf(answer.data, "facets", invalid)
    m.libCursor = { row: 0, tile: 0 }
    m.libLoading = false
    m.libRetry = 0
    m.libError = ""
    render()
end sub

' One page of the catalogue at a scope: a rail's See all, or the whole shelf with a chip applied.
sub libLoadGrid()
    if apiBase() = "" then return
    scope = m.libScope
    url = apiPath("catalogue", 0) + "?sort=" + scope.sort + "&offset=0&limit=200"
    if scope.type <> "" then url = url + "&type=" + scope.type
    if scope.genre <> "" then url = url + "&genre=" + libEncode(scope.genre)
    if scope.year <> "" then url = url + "&year=" + scope.year
    if scope.q <> "" then url = url + "&q=" + libEncode(scope.q)
    m.libView = "grid"
    m.libCursor = { row: 0, tile: 0 }
    m.libChipZone = false
    m.libLoading = true
    netGet("catalogue", url, "grid", invalid)
end sub

sub onNetGrid(answers as object, ctx as object)
    answer = netAnswer(answers, "catalogue")
    if not answer.ok then
        libRetryOr("The library did not answer (" + answer.error + ").")
        return
    end if
    m.libItems = fieldOf(answer.data, "items", [])
    m.libFacets = fieldOf(answer.data, "facets", m.libFacets)
    m.libLoading = false
    m.libRetry = 0
    m.libError = ""
    render()
end sub

' A request that failed - or a screen of rails with nothing on it, which on a fresh install is a startup
' scan still publishing the library - is asked again twice, three seconds apart, before the screen says
' anything. Backing out of On Demand and opening it again was the manual version of this retry: by the second
' open the scan had finished and the rails filled. The last attempt is what the sentence describes, so a
' server that is really down still ends on its own reason instead of a spinner.
sub libRetryOr(message as string)
    if m.libRetry < 2 then
        m.libRetry = m.libRetry + 1
        m.libLoading = true
        m.libError = ""
        render()
        if m.libRetryTimer <> invalid then
            m.libRetryTimer.control = "stop"
            m.libRetryTimer.control = "start"
        end if
        return
    end if
    m.libLoading = false
    m.libError = message
    render()
end sub

' The retry timer's one job: ask again for the page still on screen, and only that page.
sub onLibRetry()
    if m.mode <> "library" then return
    if m.libView = "grid" then
        libLoadGrid()
    else if m.libView = "rails" then
        libLoadRails()
    end if
end sub

' A space in a genre is the one character that has to be escaped for the catalogue's own query.
function libEncode(s as string) as string
    out = s.Replace(" ", "%20")
    return out.Replace("&", "%26")
end function

' One tile: a series opens its own page, a film (or an episode row) its detail page.
sub libOpenTile(row as dynamic)
    if row = invalid then return
    m.libFrom = m.libView
    if textOf(fieldOf(row, "kind", "")) = "series" then
        libOpenSeries(Int(fieldOf(row, "id", 0)))
        return
    end if
    libOpenDetail(Int(fieldOf(row, "id", 0)), row)
end sub

' The rail the cursor is in, or invalid on the hero line.
function libRail() as dynamic
    if m.libCursor.row < 0 or m.libCursor.row >= m.libRows.Count() then return invalid
    return m.libRows[m.libCursor.row]
end function

' The tile under the cursor.
function libTile() as dynamic
    rail = libRail()
    if rail = invalid then return invalid
    if m.libCursor.tile < 0 or m.libCursor.tile >= rail.items.Count() then return invalid
    return rail.items[m.libCursor.tile]
end function

' A film's page: what the item is, where the viewer stopped, and which rung the server will serve.
sub libOpenDetail(itemId as dynamic, row as dynamic)
    id = Int(itemId)
    if id <= 0 then return
    m.libDetail = {
        id: id
        kind: textOf(fieldOf(row, "kind", "movie"))
        title: textOf(fieldOf(row, "title", ""))
        year: Int(fieldOf(row, "year", 0))
        posterId: Int(fieldOf(row, "posterId", 0))
        season: Int(fieldOf(row, "season", 0))
        episode: Int(fieldOf(row, "episode", 0))
        runtime: Int(fieldOf(row, "runtime", 0))
        plot: ""
        mpaa: ""
        genres: ""
        cast: ""
        studios: ""
        showId: 0
        showTitle: textOf(fieldOf(row, "showTitle", ""))
    }
    m.libView = "detail"
    m.libError = ""
    render()
    netFetch([
        { name: "item", method: "GET", path: apiPath("item", id), body: "" }
        { name: "place", method: "GET", path: apiPlaceUrl(apiViewer(), id), body: "" }
        { name: "verdict", method: "GET", path: apiPath("verdict", id), body: "" }
        { name: "watchlist", method: "GET", path: apiPath("watchlist", 0), body: "" }
    ], "detail", { id: id })
end sub

sub onNetDetail(answers as object, ctx as object)
    id = Int(fieldOf(ctx, "id", 0))
    ' Another page may have opened while these were in flight; only fill the one on screen.
    if m.libDetail = invalid or Int(fieldOf(m.libDetail, "id", 0)) <> id then return
    detailAnswer = netAnswer(answers, "item")
    if detailAnswer.ok and detailAnswer.data <> invalid then
        d = detailAnswer.data
        m.libDetail.plot = textOf(fieldOf(d, "plot", ""))
        m.libDetail.mpaa = textOf(fieldOf(d, "mpaa", ""))
        m.libDetail.year = Int(fieldOf(d, "year", m.libDetail.year))
        m.libDetail.runtime = Int(fieldOf(d, "runtime", m.libDetail.runtime))
        m.libDetail.showId = Int(fieldOf(d, "showId", 0))
        m.libDetail.genres = textOf(fieldOf(d, "genres", ""))
        m.libDetail.studios = textOf(fieldOf(d, "studios", ""))
        actors = fieldOf(d, "actors", invalid)
        bar = ""
        if type(actors) = "roArray" then
            for each a in actors
                if bar <> "" then bar = bar + ", "
                bar = bar + textOf(fieldOf(a, "name", ""))
            end for
        end if
        m.libDetail.cast = bar
    end if
    placeAnswer = netAnswer(answers, "place")
    m.libPlace = invalid
    if placeAnswer.ok then m.libPlace = placeAnswer.data
    verdictAnswer = netAnswer(answers, "verdict")
    m.libVerdict = invalid
    if verdictAnswer.ok then m.libVerdict = verdictAnswer.data
    ' Whether this title is saved comes from the server's own list - the household's, the one the web
    ' reads and writes - rather than from anything this channel remembered.
    m.libDetail.saved = false
    savedAnswer = netAnswer(answers, "watchlist")
    if savedAnswer.ok then m.libDetail.saved = libSavedIn(fieldOf(savedAnswer.data, "items", []), id)
    m.libActions = libActionsFor(m.libVerdict, m.libPlace)
    m.libAction = 0
    render()
end sub

' Whether the server's watchlist holds this id: one scan of the list it answered, and false for anything
' that is not a list, because a page that throws here paints nothing at all.
function libSavedIn(items as dynamic, itemId as dynamic) as boolean
    if type(items) <> "roArray" then return false
    id = Int(itemId)
    if id <= 0 then return false
    for each row in items
        if type(row) = "roAssociativeArray" then
            if Int(fieldOf(row, "id", 0)) = id then return true
        end if
    end for
    return false
end function

' Add this title to the household's watchlist, or take it off: the same two calls the web page makes,
' POST to add and DELETE to remove, so both clients read one list.
sub libWatchToggle(save as boolean)
    if m.libDetail = invalid then return
    id = Int(fieldOf(m.libDetail, "id", 0))
    if id <= 0 then return
    if save then
        netPost("watchSave", apiPath("watchlist", 0), libWatchBody(id), "watchSave", { saved: true })
    else
        netFetch([
            { name: "watchSave", method: "DELETE", path: apiPath("watchlist", 0) + "?item=" + id.ToStr(), body: "" }
        ], "watchSave", { saved: false })
    end if
end sub

' The one field the write carries, in the shape apiSavePlace() builds its body with.
function libWatchBody(itemId as dynamic) as string
    return "{" + Chr(34) + "item" + Chr(34) + ":" + Int(itemId).ToStr() + "}"
end function

' What the player is holding, in the words the series page uses: vodPlay() is handed a file, a container
' and a start offset (vod.brs), so the series an episode belongs to is stamped here, on the record the
' player keeps, and only while the file on screen is the one this page started.
sub libMarkEpisode(detail as dynamic)
    if detail = invalid or m.playingVod = invalid then return
    if Int(fieldOf(m.playingVod, "item", 0)) <> Int(fieldOf(detail, "id", 0)) then return
    m.playingVod.showId = Int(fieldOf(detail, "showId", 0))
    m.playingVod.season = Int(fieldOf(detail, "season", 0))
    m.playingVod.episode = Int(fieldOf(detail, "episode", 0))
end sub

' The episode after the one that just ended, from the series page it was opened on: the first one whose
' season and number come after its own, which is the order /api/shows/:id answers in
' (src/ondemand.js:series). A film and the last episode of a series answer invalid, and so does an
' episode whose series page is no longer in hand - no card, rather than one naming a guess.
function libUpNext() as dynamic
    v = m.playingVod
    if v = invalid then return invalid
    if Int(fieldOf(m.playingVod, "showId", 0)) <= 0 then return invalid
    show = m.libSeries
    if show = invalid then return invalid
    if Int(fieldOf(show, "id", 0)) <> Int(fieldOf(m.playingVod, "showId", 0)) then return invalid
    wasSeason = Int(fieldOf(v, "season", 0))
    wasNumber = Int(fieldOf(v, "episode", 0))
    best = invalid
    for each ep in libEpisodes()
        season = Int(fieldOf(ep, "season", 0))
        number = Int(fieldOf(ep, "episode", 0))
        if season > wasSeason or (season = wasSeason and number > wasNumber) then
            if best = invalid then
                best = ep
            else
                bs = Int(fieldOf(best, "season", 0))
                bn = Int(fieldOf(best, "episode", 0))
                if season < bs or (season = bs and number < bn) then best = ep
            end if
        end if
    end for
    if best = invalid then return invalid
    return {
        id: Int(fieldOf(best, "id", 0))
        title: textOf(fieldOf(best, "title", ""))
        season: Int(fieldOf(best, "season", 0))
        episode: Int(fieldOf(best, "episode", 0))
        showId: Int(fieldOf(v, "showId", 0))
        sel: 0
    }
end function

' S2E3, the tag the series page and the card both name an episode by, and nothing at all for an item
' that carries no season or number.
function libEpisodeTag(season as dynamic, number as dynamic) as string
    if Int(season) <= 0 or Int(number) <= 0 then return ""
    return "S" + Int(season).ToStr() + "E" + Int(number).ToStr()
end function

' Play on the card: the verdict says what the file is, exactly as a page's Play asks it, and the answer
' opens it from the beginning - a next episode is not a resume.
sub libPlayUpNext()
    up = m.upNext
    if up = invalid then return
    m.upNext = invalid
    netGet("upNextPlay", apiPath("verdict", up.id), "upNextPlay", {
        id: up.id
        title: up.title
        season: up.season
        episode: up.episode
        showId: up.showId
    })
end sub

sub onNetUpNextPlay(answers as object, ctx as object)
    answer = netAnswer(answers, "upNextPlay")
    id = Int(fieldOf(ctx, "id", 0))
    if not answer.ok or answer.data = invalid then
        playerToast("Cannot start the next episode.")
        render()
        return
    end if
    if textOf(fieldOf(answer.data, "mode", "")) = "" then
        playerToast("That episode is not playable.")
        render()
        return
    end if
    container = textOf(fieldOf(answer.data, "container", ""))
    duration = Int(fieldOf(answer.data, "duration", 0))
    vodPlay(id, 0, duration, textOf(fieldOf(ctx, "title", "")), container)
    libMarkEpisode(ctx)
    render()
end sub

sub onNetWatchSave(answers as object, ctx as object)
    answer = netAnswer(answers, "watchSave")
    if not answer.ok then
        playerToast("Cannot update the watchlist (" + answer.error + ").")
        return
    end if
    if m.libDetail = invalid then return
    m.libDetail.saved = fieldOf(ctx, "saved", false) = true
    ' The rail behind this page is the server's answer, so it is read again on the way back rather than
    ' patched here: a list the server drew is not a list the client edits.
    m.libSavedDirty = true
    m.libActions = libActionsFor(m.libVerdict, m.libPlace)
    m.libAction = clampInt(m.libAction, 0, m.libActions.Count() - 1)
    render()
end sub

' One series: its poster, its plot and its seasons, from GET /api/shows/:id.
sub libOpenSeries(showId as dynamic)
    id = Int(showId)
    if id <= 0 then return
    netGet("show", apiPath("show", id), "series", { id: id })
end sub

sub onNetSeries(answers as object, ctx as object)
    answer = netAnswer(answers, "show")
    if not answer.ok then
        m.libError = "Cannot open that series."
        render()
        return
    end if
    m.libSeries = answer.data
    m.libEp = 0
    m.libView = "series"
    m.libError = ""
    render()
end sub

' One episode of the series on screen: its own page, with the way back to its series.
sub libOpenEpisode(ep as dynamic)
    show = m.libSeries
    if show = invalid then return
    id = Int(fieldOf(ep, "id", 0))
    if id <= 0 then return
    row = {
        kind: "episode"
        id: id
        title: textOf(fieldOf(ep, "title", ""))
        year: Int(fieldOf(ep, "year", 0))
        posterId: Int(fieldOf(show, "posterId", 0))
        season: Int(fieldOf(ep, "season", 0))
        episode: Int(fieldOf(ep, "episode", 0))
        runtime: Int(fieldOf(ep, "runtime", 0))
        showTitle: textOf(fieldOf(show, "title", ""))
    }
    m.libFrom = "series"
    libOpenDetail(id, row)
end sub

' The series' episodes as one flat list, in the order the page draws them.
function libEpisodes() as object
    out = []
    show = m.libSeries
    if show = invalid then return out
    seasons = fieldOf(show, "seasons", [])
    if type(seasons) <> "roArray" then return out
    for each season in seasons
        eps = fieldOf(season, "episodes", [])
        if type(eps) = "roArray" then
            for each ep in eps
                out.Push(ep)
            end for
        end if
    end for
    return out
end function

' Back, one page at a time: an episode to its series, a page to whatever opened it, the grid to the rails.
sub libBack()
    if m.libView = "detail" then
        if m.libFrom = "series" and m.libSeries <> invalid then
            m.libView = "series"
        else
            m.libView = m.libFrom
        end if
        if m.libSavedDirty and m.libView = "rails" then
            m.libSavedDirty = false
            libLoadRails()
            return
        end if
        render()
        return
    end if
    if m.libView = "series" then
        m.libView = "rails"
        m.libCursor = { row: 0, tile: 0 }
        render()
        return
    end if
    if m.libView = "grid" then
        m.libView = "rails"
        m.libCursor = { row: 0, tile: 0 }
        render()
        return
    end if
    libLeave()
end sub

' What a page may offer, and only what the server has already agreed to: Play needs a servable rung,
' Resume needs a place worth resuming, and Go to Series needs an item that belongs to one.
function libActionsFor(verdict as dynamic, place as dynamic) as object
    out = []
    playable = false
    if verdict <> invalid then
        if textOf(fieldOf(verdict, "mode", "")) <> "" then playable = true
    end if
    if playable then
        out.Push("play")
        duration = 0
        if place <> invalid then duration = Int(fieldOf(place, "duration", 0))
        if verdict <> invalid and duration <= 0 then duration = Int(fieldOf(verdict, "duration", 0))
        position = 0
        if place <> invalid then position = Int(fieldOf(place, "position", 0))
        if vodResumable(position, duration) then out.Push("resume")
        if m.libDetail <> invalid and Int(fieldOf(m.libDetail, "showId", 0)) > 0 then out.Push("series")
    end if
    ' Saving is not a servable rung: a title the server cannot play yet can still be kept for later, which
    ' is the whole point of a list the household keeps.
    if m.libDetail <> invalid then
        if fieldOf(m.libDetail, "saved", false) = true then
            out.Push("unsave")
        else
            out.Push("save")
        end if
    end if
    return out
end function
