' The library's chips and actions: OdNav.kt's stepping rules, and the four orders plus the filters the TV
' app puts above its grid. Keys live in lib_keys.brs.

function libChipsFor() as object
    out = [
        { kind: "sort", label: "Title", value: "title" }
        { kind: "sort", label: "Newest", value: "newest" }
        { kind: "sort", label: "Year", value: "year" }
        { kind: "sort", label: "Rating", value: "rating" }
        { kind: "type", label: "All", value: "" }
        { kind: "type", label: "Movies", value: "movie" }
        { kind: "type", label: "TV", value: "series" }
    ]
    facets = m.libFacets
    if facets <> invalid then
        genres = fieldOf(facets, "genre", [])
        if type(genres) = "roArray" then
            for each g in genres
                name = textOf(fieldOf(g, "name", ""))
                if name <> "" then out.Push({ kind: "genre", label: name, value: name })
            end for
        end if
    end if
    return out
end function

sub libApplyChip(chip as dynamic)
    if chip = invalid then return
    if chip.kind = "sort" then
        m.libScope.sort = chip.value
        if chip.value = "" then m.libScope.sort = "title"
    else if chip.kind = "type" then
        m.libScope.type = chip.value
    else if chip.kind = "genre" then
        if m.libScope.genre = chip.value then
            m.libScope.genre = ""
        else
            m.libScope.genre = chip.value
        end if
    end if
    libLoadGrid()
end sub

' A rail's See all: the same shelf at its own scope, which is what the web calls See all too.
sub libSeeAll()
    if m.libView = "grid" then
        m.libChipZone = true
        m.libChip = 0
        render()
        return
    end if
    rail = libRail()
    if rail = invalid then return
    if rail.kind = "movie" then
        libOpenScreen("movies")
        return
    end if
    if rail.kind = "series" then
        libOpenScreen("tv")
        return
    end if
    if rail.kind = "continue" then return
    scope = rail.scope
    if scope = invalid then return
    m.libScope = {
        sort: textOf(fieldOf(scope, "sort", m.libScope.sort))
        type: textOf(fieldOf(scope, "type", ""))
        genre: textOf(fieldOf(scope, "genre", ""))
        year: ""
        ' The grid and the strip's search tab read this: a scope built here without it is the paint's
        ' Type Mismatch, and the library stays blank for as long as the app runs.
        q: ""
    }
    if m.libScope.sort = "" then m.libScope.sort = "title"
    libLoadGrid()
end sub

' One library screen: Home, the films or the series - the three tabs the TV app steps with rewind and
' fast-forward.
sub libOpenScreen(id as string)
    m.libScreen = id
    m.libView = "rails"
    m.libCursor = { row: 0, tile: 0 }
    m.libItems = []
    m.libChipZone = false
    libLoadRails()
end sub

function libScreenStep(delta as dynamic) as string
    screens = ["home", "movies", "tv"]
    idx = 0
    for i = 0 to 2
        if screens[i] = m.libScreen then idx = i
    end for
    idx = (idx + Int(delta) + 3) mod 3
    return screens[idx]
end function

' OK on a tile opens it; a series goes to its own page and a film to its detail page.
sub libEnter()
    rail = libRail()
    if rail = invalid then return
    if m.libCursor.tile < 0 or m.libCursor.tile >= rail.items.Count() then return
    libOpenTile(rail.items[m.libCursor.tile])
end sub

' The action under the cursor on a film's page, run: Play, Resume, or Go to Series.
sub libRunAction()
    action = ""
    if m.libAction >= 0 and m.libAction < m.libActions.Count() then action = m.libActions[m.libAction]
    if action = "" then return
    detail = m.libDetail
    if detail = invalid then return
    mode = ""
    container = ""
    duration = 0
    if m.libVerdict <> invalid then
        mode = textOf(fieldOf(m.libVerdict, "mode", ""))
        container = textOf(fieldOf(m.libVerdict, "container", ""))
        duration = Int(fieldOf(m.libVerdict, "duration", 0))
    end if
    if action = "series" then
        libOpenSeries(Int(fieldOf(detail, "showId", 0)))
        return
    end if
    if action = "save" or action = "unsave" then
        libWatchToggle(action = "save")
        return
    end if
    if mode = "" then
        playerToast("A channel airs this one - watch it there.")
        return
    end if
    position = 0
    if m.libPlace <> invalid then position = Int(fieldOf(m.libPlace, "position", 0))
    if action = "resume" then
        position = vodResumeAt(position, duration)
    else
        position = 0
    end if
    vodPlay(detail.id, position, duration, detail.title, container)
    libMarkEpisode(detail)
end sub

' The label an action is drawn with, and whether it is the one under the cursor.
function libActionLabel(index as dynamic) as string
    if index < 0 or index >= m.libActions.Count() then return ""
    action = m.libActions[index]
    if action = "play" then
        if m.libPlace <> invalid and listHas(m.libActions, "resume") then return "Play from beginning"
        return "Play"
    end if
    if action = "resume" then
        position = 0
        duration = 0
        if m.libPlace <> invalid then
            position = Int(fieldOf(m.libPlace, "position", 0))
            duration = Int(fieldOf(m.libPlace, "duration", 0))
        end if
        return vodResumeLabel(position, duration)
    end if
    if action = "save" then return "Add to Watchlist"
    if action = "unsave" then return "Remove from Watchlist"
    return "Go to Series"
end function

' One series' plot and poster, for the page and the header.
function libSeriesPoster() as dynamic
    show = m.libSeries
    if show = invalid then return 0
    return Int(fieldOf(show, "posterId", 0))
end function
