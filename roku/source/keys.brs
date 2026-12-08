' The one key handler. Every surface is driven from here - no node in this channel is focusable - so the
' remote means the same thing wherever the viewer is, and Back unwinds one layer at a time.
'
' Two things about a Roku remote shape this file. There are no digit keys, so a channel number is asked
' for in a dialog (plan D7); and onKeyEvent reports a press and a release with no repeat count, so a held
' OK is timed on the timer rather than counted (plan D8).

function handleKey(key as string, press as boolean) as boolean
    if m.dialog <> invalid then return false
    if key = "OK" then
        if press then
            m.okDown = true
            m.okHeld = false
            m.holdTimer.control = "stop"
            m.holdTimer.duration = 0.7
            m.holdTimer.control = "start"
            return true
        end if
        m.holdTimer.control = "stop"
        ' A release with no press before it is the OK that dismissed a dialog: the press went to the
        ' keyboard, the focus came back to the scene for the release, and read as a tap it only re-opens
        ' the row that was just answered - a blank keyboard replacing the one that was already filled in.
        ' A real tap always sends both, so this never swallows one.
        if not m.okDown then return true
        m.okDown = false
        if m.okHeld then
            m.okHeld = false
            return true
        end if
        return handleOk()
    end if
    if not press then return true
    if Left(key, 4) = "Lit_" then
        enterDigitText(Mid(key, 5))
        return true
    end if
    if m.sheet <> invalid then return sheetKey(key, press)
    if m.mode = "settings" then return settingsKey(key, press)
    if m.playingVod <> invalid and not m.guideVisible then return filmKey(key, press)
    if m.mode = "library" then
        if m.libView = "grid" then return libGridKey(key, press)
        if m.libView = "detail" then return libDetailKey(key, press)
        if m.libView = "series" then return libSeriesKey(key, press)
        return libRailKey(key, press)
    end if
    if m.guideVisible then return guideKey(key, press)
    return playerKey(key, press)
end function

' A short OK: tune what is under the cursor, run what a page offers, or bring the guide back.
function handleOk() as boolean
    if m.sheet <> invalid then
        sheetKeyAction()
        return true
    end if
    if m.mode = "settings" then
        settingsActivate(settingsRow())
        return true
    end if
    if m.playingVod <> invalid and not m.guideVisible then
        playerTogglePause()
        return true
    end if
    if m.mode = "library" then
        if m.libView = "grid" then
            if m.libCursor.tile < m.libItems.Count() then libOpenTile(m.libItems[m.libCursor.tile])
            return true
        end if
        if m.libView = "detail" then
            libRunAction()
            return true
        end if
        if m.libView = "series" then
            eps = libEpisodes()
            if m.libEp < eps.Count() then libOpenEpisode(eps[m.libEp])
            return true
        end if
        libEnter()
        return true
    end if
    if m.guideVisible then
        ' The strip's two right-hand stops, On demand and Settings (Screens.kt:231-232). Only while the
        ' guide holds chips: a channel that has never been pointed at a server has an empty strip, and OK
        ' there is the row's own sentence - the way into Settings (see below).
        if m.chips.Count() > 0 and m.stripIdx >= m.chips.Count() then
            if m.stripIdx = m.chips.Count() then
                libOpen()
            else
                settingsOpen()
            end if
            return true
        end if
        ch = guideRowChannel(m.selRow)
        ' No server, or none on it with channels: the row that would be tuned is the sentence saying to
        ' press OK, so OK is the way into the screen where the address and the key are typed. That screen
        ' is otherwise reachable only from init, so without this a viewer who presses Back out of it on
        ' the first run has no way back in.
        if ch = invalid then
            settingsOpen()
            return true
        end if
        if guideTuneable(m.selRow) then
            playerTune(ch.id, m.autoFullscreen)
        else
            playerToast("That programme is not on yet. Press Options for what it is.")
        end if
        return true
    end if
    m.guideVisible = true
    m.mode = "guide"
    guideSelectRow(m.selRow)
    render()
    return true
end function

' A held OK: the sheet over the guide, and the Skip Ads cut over the picture. Nothing else, because a
' short OK has to stay "tune" and "open the guide".
sub onHold()
    m.okHeld = true
    if m.sheet <> invalid then return
    if m.guideVisible and m.mode = "guide" then
        sheetOpen(m.selProg)
        return
    end if
    if m.canSkip then playerSkipAds()
end sub

' The guide's own keys: the arrows move, Rewind and Fast-forward step the chips, Options is the sheet,
' Play asks for a number, and Back goes back to the picture.
function guideKey(key as string, press as boolean) as boolean
    ' an arrow is the viewer back in the grid: the cursor leaves the strip's two entries for the filter
    if key = "left" or key = "right" or key = "up" or key = "down" then guideStripLeave()
    if key = "left" then
        guideStepProgramme(-1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "right" then
        guideStepProgramme(1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "up" then
        guideStepRow(-1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "down" then
        guideStepRow(1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "rewind" then
        guideStepFilter(-1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "fastforward" then
        guideStepFilter(1)
        guideLoadDetail()
        render()
        return true
    end if
    if key = "options" then
        sheetOpen(m.selProg)
        return true
    end if
    if key = "play" then
        askNumber()
        return true
    end if
    if key = "replay" then
        guideSetFilter("all")
        guideLoadDetail()
        render()
        return true
    end if
    if key = "back" then
        if m.playingId > 0 or m.playingVod <> invalid then
            m.guideVisible = false
            playerPlace()
            render()
            return true
        end if
        return false
    end if
    return false
end function
