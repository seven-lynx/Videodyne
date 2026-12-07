' The library's keys. Nothing in the library is focusable: the D-pad model is this file's, the way
' AppVm.onKey owns it on the TV app, so the arrows mean the same thing on every page and Back walks one
' page at a time before it returns the guide.

function libRailKey(key as string, press as boolean) as boolean
    if not press then return true
    rail = libRail()
    count = 0
    if rail <> invalid then count = rail.items.Count()
    if count = 0 then
        if key = "back" then
            libLeave()
            return true
        end if
        return false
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
