' The one key handler. Every surface is driven from here - no node in this channel is focusable - so the
' remote means the same thing wherever the viewer is, and Back unwinds one layer at a time.
'
' Two things about a Roku remote shape this file. There are no digit keys, so a channel number is asked
' for in a dialog (plan D7); and onKeyEvent reports a press and a release with no repeat count, so a held
' OK is timed on the timer rather than counted (plan D8).

function handleKey(key as string, press as boolean) as boolean
    ' One line per press, because a screen that stops updating has to be told from a remote that stopped
    ' arriving: the console is the only instrument that can tell them apart. Nothing here is secret - a
    ' button's name, never a URL or the access key.
    btn = key
    if press then perfPress(btn)
    ' A handler that throws used to take the whole thread with it and leave the last frame up for good, which
    ' reads exactly like a frozen app. The catch says where it happened, on the console, and consumes the
    ' press so the rest of the channel keeps answering.
    try
        return handleKeyInner(btn, press)
    catch e
        print "[videodyne] remote failed: " + textOf(fieldOf(e, "message", "")) + " - " + frameOfKey(e)
        return true
    end try
end function

' Where a caught error was thrown, as "keys.brs(140)": the first frame of the backtrace, or the error's own
' file and line, or nothing at all so a note never ends in a bare \" at \". The name is this file's own
' because `errorFrame()` is util.brs's: every file under source/ compiles into one scope, and two
' definitions of one name stop the package (build 53).
function frameOfKey(e as dynamic) as string
    at = fieldOf(e, "backtrace", invalid)
    if type(at) = "roArray" and at.Count() > 0 then return textOf(at[0])
    file = textOf(fieldOf(e, "file", ""))
    if file = "" then return ""
    return file.Replace("pkg:/source/", "") + "(" + textOf(fieldOf(e, "line", "")) + ")"
end function

function handleKeyInner(key as string, press as boolean) as boolean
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
    ' The track menu answers its own OK wherever it is up - a film's menu and a channel's.
    if m.vodMenu <> invalid and not m.guideVisible then
        vodMenuPress()
        return true
    end if
    if m.playingVod <> invalid and not m.guideVisible then
        ' The card over a picture that ended answers its own OK before the transport sees it.
        if m.upNext <> invalid then
            upNextPress()
            return true
        end if
        playerTogglePause()
        return true
    end if
    ' The Skip ads pill over a live picture is drawn, framed and waiting while a break airs, and OK presses
    ' it here rather than opening the guide - the shape the card above already uses, because no node in this
    ' channel is focusable (MainScene.brs). Back still brings the guide over the channel, so the press that
    ' opened it is one key away, and the held OK cuts the break as it always did (onHold).
    if skipPillUp() then
        playerSkipAds()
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
            ' A chosen program is watched full screen: the guide's preview hole stays dormant until a live
            ' picture is proven on the device (player.brs: playerTune).
            playerTune(ch.id, true)
        else
            playerToast("That program is not on yet. Press Options for what it is.")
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
    ' A press with nothing to spend is not a hold: a box busy starting a stream reports a slow tap as one,
    ' and a hold that did nothing swallowed the OK that would have opened the guide. The flag is set only by
    ' a branch that acts on the press, so that release reaches handleOk() as the tap the viewer meant.
    if m.sheet <> invalid then
        m.okHeld = true
        return
    end if
    if m.guideVisible and m.mode = "guide" then
        m.okHeld = true
        sheetOpen(m.selProg)
        return
    end if
    cut = m.canSkip or m.canNext
    if m.canSkip then playerSkipAds()
    if m.canNext then playerNextTrack()
    if cut then m.okHeld = true
end sub

' The guide's own keys: the arrows move, Rewind and Fast-forward step the chips, Options is the sheet,
' Play asks for a number, and Back goes back to the picture.
function guideKey(key as string, press as boolean) as boolean
    ' The strip owns the arrows while it has the cursor (issue #234). Left and Right walk it - a chip
    ' applies itself as it passes, and the last two stops only park - and Down hands the cursor back to the
    ' grid on the row it left.
    if m.stripFocus then
        if key = "up" then return true
        if key = "down" then
            guideStripExit()
            render()
            return true
        end if
        if key = "left" or key = "rewind" then
            guideStepFilter(-1)
            guideLoadDetail()
            render()
            return true
        end if
        if key = "right" or key = "fastforward" then
            guideStepFilter(1)
            guideLoadDetail()
            render()
            return true
        end if
    end if
    ' an arrow is the viewer back in the grid: the cursor leaves the strip's two entries for the filter
    if key = "left" or key = "right" or key = "up" or key = "down" then guideStripLeave()
    if key = "up" then
        ' Up from the first channel is the way into the strip, which is the only way to On Demand and
        ' Settings: a viewer had no key that reached them.
        if m.selRow = 0 and guideStripEnter() then
            render()
            return true
        end if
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
        ' TvNav.guideBack: a row sends the cursor up to the filters however far down the list it is, because
        ' climbing to them one row at a time is the long way round. The filters are the top of the guide, so
        ' Back there leaves it. A guide with no chips yet (no server, nothing loaded) keeps its old meaning:
        ' Back leaves.
        if not m.stripFocus and guideStripEnter() then
            render()
            return true
        end if
        m.stripFocus = false
        ' A channel playing under this guide is what this Back ends, and the viewer is left on the plain
        ' guide. The picture's own Back is the way into the window (playerBackToGuide), so the two Backs do
        ' two different things rather than toggling one picture on and off.
        if m.playingId > 0 or m.playingVod <> invalid then
            playerStop()
            return true
        end if
        return false
    end if
    return false
end function
