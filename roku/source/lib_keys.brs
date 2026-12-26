' The library's keys. Nothing in the library is focusable: the D-pad model is this file's, the way
' AppVm.onKey owns it on the TV app, so the arrows mean the same thing on every page and Back walks one
' page at a time before it returns the guide.

function libRailKey(key as string, press as boolean) as boolean
    if not press then return true
    if m.libStrip then return libStripKey(key, press)
    rail = libRail()
    count = 0
    if rail <> invalid then count = rail.items.Count()
    if count = 0 then
        if key = "up" then
            libStripEnter()
            return true
        end if
        if key = "back" then
            libLeave()
            return true
        end if
        return false
    end if
    if key = "up" and m.libCursor.row = 0 then
        ' The tabs were reached with Rewind and Fast-forward and nothing else, so a search had no door at
        ' all. Up from the first rail puts the cursor on the strip, the way Up from the guide's first
        ' channel does, and Down comes back to the shelf it left.
        libStripEnter()
        return true
    end if
    if key = "left" then
        m.libCursor.tile = clampInt(m.libCursor.tile - 1, 0, count - 1)
    else if key = "right" then
        m.libCursor.tile = clampInt(m.libCursor.tile + 1, 0, count - 1)
    else if key = "up" then
        m.libCursor.row = clampInt(m.libCursor.row - 1, 0, m.libRows.Count() - 1)
        m.libCursor.tile = 0
    else if key = "down" then
        m.libCursor.row = clampInt(m.libCursor.row + 1, 0, m.libRows.Count() - 1)
        m.libCursor.tile = 0
    else if key = "OK" then
        libEnter()
        return true
    else if key = "options" then
        libSeeAll()
        return true
    else if key = "rewind" then
        libOpenScreen(libScreenStep(-1))
        return true
    else if key = "fastforward" then
        libOpenScreen(libScreenStep(1))
        return true
    else if key = "back" then
        libLeave()
        return true
    else
        return false
    end if
    render()
    return true
end function

' The grid: five columns, its chips above its tiles, and Up from the top line reaching them.
function libGridKey(key as string, press as boolean) as boolean
    if not press then return true
    chips = libChipsFor()
    cols = 5
    if m.libChipZone then
        if key = "left" then
            m.libChip = clampInt(m.libChip - 1, 0, chips.Count() - 1)
        else if key = "right" then
            m.libChip = clampInt(m.libChip + 1, 0, chips.Count() - 1)
        else if key = "down" or key = "up" then
            m.libChipZone = false
        else if key = "OK" then
            if m.libChip < chips.Count() then libApplyChip(chips[m.libChip])
            return true
        else if key = "back" then
            m.libChipZone = false
        else
            return false
        end if
        render()
        return true
    end if
    total = m.libItems.Count()
    if total = 0 then
        if key = "back" then
            libBack()
            return true
        end if
        return false
    end if
    if key = "left" then
        m.libCursor.tile = clampInt(m.libCursor.tile - 1, 0, total - 1)
    else if key = "right" then
        m.libCursor.tile = clampInt(m.libCursor.tile + 1, 0, total - 1)
    else if key = "down" then
        m.libCursor.tile = clampInt(m.libCursor.tile + cols, 0, total - 1)
    else if key = "up" then
        if m.libCursor.tile < cols then
            m.libChipZone = true
            m.libChip = 0
        else
            m.libCursor.tile = clampInt(m.libCursor.tile - cols, 0, total - 1)
        end if
    else if key = "OK" then
        libOpenTile(m.libItems[m.libCursor.tile])
        return true
    else if key = "options" then
        m.libChipZone = true
        m.libChip = 0
    else if key = "rewind" then
        libOpenScreen(libScreenStep(-1))
        return true
    else if key = "fastforward" then
        libOpenScreen(libScreenStep(1))
        return true
    else if key = "back" then
        libBack()
        return true
    else
        return false
    end if
    render()
    return true
end function

' A film's page: the arrows choose an action, OK runs it.
function libDetailKey(key as string, press as boolean) as boolean
    if not press then return true
    if key = "left" or key = "up" then
        m.libAction = clampInt(m.libAction - 1, 0, m.libActions.Count() - 1)
        render()
        return true
    end if
    if key = "right" or key = "down" then
        m.libAction = clampInt(m.libAction + 1, 0, m.libActions.Count() - 1)
        render()
        return true
    end if
    if key = "OK" then
        libRunAction()
        return true
    end if
    if key = "back" then
        libBack()
        return true
    end if
    return false
end function

' A series: Up and Down one episode, Left and Right five, OK plays the one under the cursor.
function libSeriesKey(key as string, press as boolean) as boolean
    if not press then return true
    eps = libEpisodes()
    last = eps.Count() - 1
    if last < 0 then last = 0
    if key = "up" then
        m.libEp = clampInt(m.libEp - 1, 0, last)
    else if key = "down" then
        m.libEp = clampInt(m.libEp + 1, 0, last)
    else if key = "left" or key = "rewind" then
        m.libEp = clampInt(m.libEp - 5, 0, last)
    else if key = "right" or key = "fastforward" then
        m.libEp = clampInt(m.libEp + 5, 0, last)
    else if key = "OK" then
        if m.libEp < eps.Count() then libOpenEpisode(eps[m.libEp])
        return true
    else if key = "back" then
        libBack()
        return true
    else
        return false
    end if
    render()
    return true
end function

' The library's strip: Home, Movies, TV Shows and Search, with the cursor on it for as long as a viewer
' keeps it there. The three screens are the stops the tabs always were; Search is the fourth.
function libStripKey(key as string, press as boolean) as boolean
    if not press then return true
    if key = "left" then
        m.libStripIdx = clampInt(m.libStripIdx - 1, 0, 3)
    else if key = "right" then
        m.libStripIdx = clampInt(m.libStripIdx + 1, 0, 3)
    else if key = "down" then
        libStripExit()
        return true
    else if key = "OK" then
        libStripOpen()
        return true
    else if key = "back" then
        libStripExit()
        return true
    else if key = "rewind" then
        m.libStripIdx = clampInt(m.libStripIdx - 1, 0, 3)
    else if key = "fastforward" then
        m.libStripIdx = clampInt(m.libStripIdx + 1, 0, 3)
    else
        return false
    end if
    render()
    return true
end function

' Enter the strip on the tab this library is showing, so a left or right press moves from where the
' viewer already is instead of from Home.
sub libStripEnter()
    m.libStrip = true
    m.libStripIdx = libScreenIndex()
    render()
end sub

sub libStripExit()
    m.libStrip = false
    render()
end sub

' The stop under the cursor: one of the three screens, or the search that is read over all of them.
sub libStripOpen()
    if m.libStripIdx = 3 then
        askLibSearch()
        return
    end if
    ' A screen chosen from the strip hands the cursor back to the shelf it opens, or the arrows keep
    ' walking the strip on a page whose rails nothing can reach.
    m.libStrip = false
    libOpenScreen(libScreenFor(m.libStripIdx))
end sub

function libScreenIndex() as integer
    return libScreenForIndex(m.libScreen)
end function

function libScreenFor(index as dynamic) as string
    screens = ["home", "movies", "tv"]
    i = Int(index)
    if i < 0 or i > 2 then return "home"
    return screens[i]
end function

function libScreenForIndex(id as string) as integer
    screens = ["home", "movies", "tv"]
    for i = 0 to 2
        if screens[i] = id then return i
    end for
    return 0
end function

' A search on a Roku is a Dialog: there is no text field on a scene. Its text is read while it is open,
' because the close is what clears the field, and a close with no button chosen is the Cancel that
' keeps the grid as it stands.
sub askLibSearch()
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = "Search the library"
    dlg.text = m.libScope.q
    dlg.buttons = ["Search", "Clear"]
    dlg.observeField("buttonSelected", "onLibSearchDialog")
    dlg.observeField("wasClosed", "onLibSearchDialog")
    m.dialog = dlg
    m.top.dialog = dlg
end sub

sub onLibSearchDialog()
    dlg = m.dialog
    m.dialog = invalid
    if dlg = invalid then return
    picked = -1
    term = ""
    try
        picked = dlg.buttonSelected
        if picked = 0 then term = dlg.text.Trim()
    catch e
        ' A keyboard this firmware closes without a selection answers nothing, and the grid keeps what it
        ' holds - the same Cancel the Back key is.
        picked = -1
    end try
    dlg.close = true
    m.top.dialog = invalid
    if picked <> 0 and picked <> 1 then return
    ' Search reads the field, Clear empties it, and an empty field is the whole catalogue again.
    m.libScope.q = term
    m.libStrip = false
    libLoadGrid()
end sub
