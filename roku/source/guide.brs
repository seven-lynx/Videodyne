' The guide's data: the channels, the window of programmes the server just answered, the filter chips,
' and the selection. Ported from android/app/src/main/java/com/videodyne/GuideNav.kt and Filters.kt so
' a Roku browses the way the Fire TV does, and from AppVm.refresh() for the payload: the same
' /api/epg?slim=1 window (two hours back, fourteen forward), asked in the server's own time so a box
' with no RTC cannot pull the grid off what is actually airing.
'
' Nothing here draws. view_guide.brs reads it.

sub guideReset()
    m.allCh = []
    ' The counts belong to that list, so they go with it.
    m.chipCounts = {}
    m.channels = []
    ' The plate the rows draw over is measured from the list, so it is cleared with it and guideMeasurePlate()
    ' fills it where the filter's rows arrive.
    m.plateNumW = invalid
    m.plateNameW = invalid
    m.plateW = invalid
    m.epg = invalid
    m.epgFrom = 0
    m.clockOffset = 0
    m.filterId = apiSetting("filter")
    if m.filterId = "" then m.filterId = "all"
    m.stripIdx = 0
    ' The strip is a place the cursor can be in and out of (issue #234): Up from the first row puts it
    ' there, Down brings it back to the grid.
    m.stripFocus = false
    m.selRow = 0
    m.selProg = invalid
    m.viewStart = 0
    m.detail = invalid
    m.chips = []
    ' The guide's layer is kept between presses, so a reset is what tells the next paint to rebuild every
    ' section and then move the selection overlay instead of rebuilding on every key.
    m.guideDataRev = 0
    m.detailRev = 0
    m.guideKeys = invalid
end sub

' The server's clock, from the one field the guide answer carries for exactly this purpose.
function guideNow() as dynamic
    return localSeconds() + m.clockOffset
end function

' The one sentence for a channel with no address, so the boot's copy and the one the settings screen would
' otherwise leave behind cannot drift apart. It is true the moment it is written and stale the moment an
' address answers, which is why nothing else keeps a copy of it.
function guideNoServerText() as string
    return "No server yet. Press OK to set the address and the access key."
end function

sub guideLoad()
    if apiBase() = "" then
        m.statusText = guideNoServerText()
        return
    end if
    now = guideNow()
    from = Int(now / 1800) * 1800 - 2 * 3600
    ' One batch on the task thread: the guide needs all three answers, and the epg window is fixed before
    ' the round trip so a request per key never happens.
    netFetch([
        { name: "status", method: "GET", path: apiPath("status", 0), body: "" }
        { name: "channels", method: "GET", path: apiPath("channels", 0), body: "" }
        { name: "epg", method: "GET", path: apiEpgUrl(from, from + 14 * 3600), body: "" }
    ], "guide", { from: from })
end sub

' The guide's answers, parsed on the render thread - the task only carried the bytes. The cursor is placed
' on the channel watched last (m.startPending) once there is a list to look in, and that is all the start
' does: a channel is played when a viewer picks one.
sub onNetGuide(answers as object, ctx as object)
    status = netAnswer(answers, "status")
    if not status.ok then
        m.statusText = "No answer from " + apiBase() + " (" + status.error + "). Check the server's IP - 8420 can be left off."
        render()
        return
    end if
    list = netAnswer(answers, "channels")
    if not list.ok then
        m.statusText = "The server answered, but its channels did not (" + list.error + ")."
        render()
        return
    end if
    all = []
    if type(list.data) = "roArray" then
        for each row in list.data
            all.Push(guideChannel(row))
        end for
    end if
    m.allCh = all
    if all.Count() = 0 then
        m.statusText = "The server has no channels yet. Add a library in the Videodyne web UI."
        render()
        return
    end if
    from = 0
    if ctx <> invalid then from = Int(fieldOf(ctx, "from", 0))
    epg = netAnswer(answers, "epg")
    if epg.ok and epg.data <> invalid then
        m.epg = epg.data
        m.epgFrom = from
        serverNow = fieldOf(epg.data, "now", 0)
        if serverNow > 0 then m.clockOffset = Int(serverNow) - localSeconds()
    end if
    m.chips = guideChips()
    guideApplyFilter()
    guideStripSync()
    m.statusText = ""
    if m.startPending = true then
        m.startPending = false
        m.bootPhase = "start"
        guideStart()
        m.bootPhase = "paint"
    end if
    render()
end sub

function guideChannel(row as dynamic) as object
    return {
        id: Int(fieldOf(row, "id", 0))
        name: textOf(fieldOf(row, "name", ""))
        number: Int(fieldOf(row, "number", 0))
        kind: textOf(fieldOf(row, "kind", "tv"))
        key: textOf(fieldOf(row, "key", ""))
        grp: textOf(fieldOf(row, "grp", ""))
        medium: textOf(fieldOf(row, "medium", ""))
    }
end function

' What a channel carries, when its `kind` cannot say it (Filters.kt, CHIP): a live stream is one kind and
' either a music-video channel or a radio station, so the server names the medium beside the kind. A row
' from before the column carries none, and answers its kind - which is what the chips asked before.
function guideMedium(ch as object) as string
    med = textOf(fieldOf(ch, "medium", ""))
    if med <> "" then return med
    return textOf(fieldOf(ch, "kind", "tv"))
end function

' The two media whose schedules are tracks rather than programmes, and so the two the guide draws on the
' band's own scale instead of the grid's (view_guide.brs: drawBandCells). One question, asked by the row
' order here and by the paint there, so a channel cannot sit in the grid while being drawn as a band row.
function guideBandChannel(ch as object) as boolean
    if guideMedium(ch) = "music" or guideMedium(ch) = "radio" then return true
    return false
end function

' The fixed chips of Filters.kt plus one per channel group the owner set, in the order the toolbar
' draws them. A chip the server has no channel for is dropped, except the one the guide is filtered by.
function guideChips() as object
    out = [
        { id: "all", label: "All" }
        { id: "tv", label: "TV" }
        { id: "movie", label: "Movies" }
        { id: "music", label: "Music Videos" }
        { id: "radio", label: "Radio" }
        { id: "live", label: "Live" }
        { id: "network", label: "Networks" }
        { id: "genre", label: "Genres" }
    ]
    groups = []
    for each ch in m.allCh
        if ch.grp <> "" and not listHas(groups, ch.grp) then groups.Push(ch.grp)
    end for
    groups.Sort()
    for each name in groups
        out.Push({ id: "g:" + name, label: name })
    end for
    keep = []
    ' The count every label draws is taken here, once per chip when the list arrives, and kept: the bar's
    ' key asks each chip for its label on every press, and a label that walked `m.allCh` for its number put
    ' ten walks of every channel in front of the clock (build 40, ~1050 ms a press). The map is filled for
    ' every candidate before the keep test, so a chip that is drawn always has its entry and the label
    ' never has to ask.
    m.chipCounts = {}
    for each chip in out
        n = guideCount(chip.id)
        m.chipCounts[chip.id] = n
        if chip.id = m.filterId or n > 0 then keep.Push(chip)
    end for
    return keep
end function

function guideCount(chipId as string) as dynamic
    n = 0
    for each ch in m.allCh
        if guideMatches(chipId, ch) then n = n + 1
    end for
    return n
end function

' Filters.kt, predicate for predicate. `clips` and interviews sit with TV; a live stream is one kind and
' either medium, so the chips that decide a medium ask `guideMedium` and Radio keeps its own chip.
function guideMatches(chipId as string, ch as object) as boolean
    ' A station answers Music Videos and Radio and nothing else: not All, not Live, not a group. The rule
    ' is one expression, so a chip cannot forget it and put a station back on the television page.
    if chipId = "all" then return not guideBandChannel(ch)
    if chipId = "tv" then return not guideBandChannel(ch) and (ch.kind = "tv" or ch.kind = "clips")
    if chipId = "movie" then return not guideBandChannel(ch) and ch.kind = "movie"
    if chipId = "music" then return guideMedium(ch) = "music"
    if chipId = "radio" then return guideMedium(ch) = "radio"
    if chipId = "live" then return not guideBandChannel(ch) and ch.kind = "live"
    if chipId = "network" then return not guideBandChannel(ch) and Left(ch.key, 10) = "tv:studio:"
    if chipId = "genre" then
        if guideBandChannel(ch) then return false
        return Instr(1, ch.key, ":genre:") > 0
    end if
    if Left(chipId, 2) = "g:" then return not guideBandChannel(ch) and ch.grp = Mid(chipId, 3)
    return true
end function

' Does the guide draw the station page? The two station chips do; every other chip draws the grid.
function guideStationPage() as boolean
    return m.filterId = "music" or m.filterId = "radio"
end function

' The name of the chip the guide is filtered by, for the axis corner.
function guideFilterLabel() as string
    for each chip in m.chips
        if chip.id = m.filterId then return chip.label
    end for
    return "Stations"
end function

' Apply the chip to the full list, and fall back to a page that holds a channel when it would empty the
' guide: All first, then a station page. The old fallback put the unfiltered list back, which would now
' put the stations back under All.
sub guideApplyFilter()
    list = guideOrdered(m.filterId)
    if list.Count() = 0 and m.filterId <> "all" then
        nextId = "all"
        if guideOrdered("all").Count() = 0 then
            if guideOrdered("music").Count() > 0 then
                nextId = "music"
            else if guideOrdered("radio").Count() > 0 then
                nextId = "radio"
            end if
        end if
        m.filterId = nextId
        apiSave("filter", nextId)
        list = guideOrdered(nextId)
    end if
    m.channels = list
    m.selRow = clampInt(m.selRow, 0, list.Count() - 1)
    guideMeasurePlate()
    guideSelectRow(m.selRow)
    m.guideDataRev = m.guideDataRev + 1
end sub

' The channels a chip keeps, in the order the server sent them. A station page holds stations only, and a
' television page holds no station, so there is no band to move to the bottom of the list.
function guideOrdered(chipId as string) as object
    list = []
    for each ch in m.allCh
        if guideMatches(chipId, ch) then list.Push(ch)
    end for
    return list
end function

sub guideSetFilter(chipId as string)
    ' A chip the guide already shows is a press it cannot apply: nothing is written, no list is rebuilt and
    ' no data revision is bumped for the next paint to pay. The arrow that wrapped onto this chip has
    ' already put the cursor on it.
    if chipId = m.filterId then return
    m.filterId = chipId
    apiSave("filter", chipId)
    ' The bar's chips are the same candidates, each with the count the channel list gave it when the list
    ' arrived: a chip is kept by its id, its label or its count, never by the page under it. Rebuilding them
    ' on every chip change walked every channel once per chip inside the key press - ten walks on build 46,
    ' ~1.2 s of handle_ms on a strip move - for a bar that would draw the same chips it already held. They
    ' are built on the list's arrival and on a reload, which is where guideReset() puts them.
    ' the grid follows the chip, which is what a viewer pressing Fast-forward is asking for. Without this
    ' the strip moved its highlight and its counts over a list that never changed.
    guideApplyFilter()
    guideStripSync()
end sub
