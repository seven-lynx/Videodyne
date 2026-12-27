' The picture's keys, a film's keys, and the one dialog a Roku needs because its remote has no digits.

function playerKey(key as string, press as boolean) as boolean
    ' The track menu owns the remote while it is up: Up and Down walk it, OK takes a row, and Back
    ' closes it rather than leaving the channel.
    if m.vodMenu <> invalid then return vodMenuKey(key)
    if key = "up" then
        playerSurf(1)
        return true
    end if
    if key = "down" then
        playerSurf(-1)
        return true
    end if
    if key = "left" or key = "rewind" then
        playerSeek(-30)
        return true
    end if
    if key = "right" or key = "fastforward" then
        playerSeek(30)
        return true
    end if
    if key = "play" then
        playerTogglePause()
        return true
    end if
    if key = "pause" then
        if not m.paused then playerTogglePause()
        return true
    end if
    if key = "playonly" then
        if m.paused then playerTogglePause()
        return true
    end if
    if key = "replay" then
        playerLast()
        return true
    end if
    if key = "options" then
        ' Options on a channel is its own list of tracks, the same list a film's Options opens.
        playerTrackMenu()
        return true
    end if
    if key = "back" then
        ' The guide comes up over the channel rather than the channel going away: this is the viewer's way
        ' from the whole screen into the window (playerBackToGuide, player.brs).
        playerBackToGuide()
        return true
    end if
    return false
end function

' Channel up and down while watching, wrapping the way a television does.
sub playerSurf(delta as dynamic)
    if m.channels.Count() = 0 then return
    idx = 0
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = m.playingId then idx = i
    end for
    idx = (idx + Int(delta) + m.channels.Count()) mod m.channels.Count()
    m.selRow = idx
    guideSelectRow(idx)
    playerTune(m.channels[idx].id, true)
end sub

' A film's own transport: the arrows scrub, OK pauses, Back leaves the film and keeps the place.
function filmKey(key as string, press as boolean) as boolean
    ' A picture that has ended is answered by the card and nothing else: a seek on a file the node has
    ' finished is a press with nothing to move.
    if m.upNext <> invalid then return upNextKey(key)
    ' The track menu owns the arrows while it is up, and Back closes it rather than leaving the film.
    if m.vodMenu <> invalid then return vodMenuKey(key)
    if key = "left" or key = "rewind" then
        playerSeek(-30)
        return true
    end if
    if key = "right" or key = "fastforward" then
        playerSeek(30)
        return true
    end if
    if key = "play" or key = "playonly" or key = "pause" then
        playerTogglePause()
        return true
    end if
    if key = "options" then
        ' Options during a film is the file's tracks, the way the web's CC button is.
        playerTrackMenu()
        return true
    end if
    if key = "back" then
        vodStop()
        m.mode = "library"
        m.guideVisible = true
        render()
        return true
    end if
    return false
end function

' The track menu's keys: Up and Down walk it, and Back closes it without changing anything - the rule
' every dialog in this channel keeps, so a press cannot land on the picture behind it.
function vodMenuKey(key as string) as boolean
    if m.vodMenu = invalid then return false
    if key = "up" then
        m.vodMenu.sel = clampInt(m.vodMenu.sel - 1, 0, m.vodMenu.list.Count() - 1)
        render()
        return true
    end if
    if key = "down" then
        m.vodMenu.sel = clampInt(m.vodMenu.sel + 1, 0, m.vodMenu.list.Count() - 1)
        render()
        return true
    end if
    if key = "back" then
        m.vodMenu = invalid
        render()
        return true
    end if
    return true
end function

' The card's two buttons, chosen with Left and Right. OK is handled by handleOk() (keys.brs) because a
' Roku reports it as a press and a release; Back is the X, which keeps the stopped picture where it is.
function upNextKey(key as string) as boolean
    if m.upNext = invalid then return false
    if key = "left" or key = "right" then
        m.upNext.sel = 1 - m.upNext.sel
        render()
        return true
    end if
    if key = "back" then
        m.upNext = invalid
        render()
        return true
    end if
    return true
end function

sub upNextPress()
    if m.upNext = invalid then return
    if m.upNext.sel = 0 then
        libPlayUpNext()
        return
    end if
    m.upNext = invalid
    render()
end sub

' A channel number asked for in a dialog, because a Roku remote has no digits (plan D7). The dialog is
' closed before the number is used, and its text is read while it is still open - the close is what clears
' the field. A Dialog does not dismiss itself when one of its buttons is selected, and one left up holds
' the focus, so every key of the remote would go to a keyboard nobody can see any more: that is a channel
' that looks frozen, and the same rule settings_conn.brs keeps for the same reason.
sub askNumber()
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = "Channel number"
    dlg.text = ""
    dlg.buttons = ["Go", "Cancel"]
    dlg.observeField("buttonSelected", "onNumberDialog")
    dlg.observeField("wasClosed", "onNumberDialog")
    m.dialog = dlg
    m.top.dialog = dlg
end sub

sub onNumberDialog()
    dlg = m.dialog
    m.dialog = invalid
    if dlg = invalid then return
    value = dlg.text.Trim()
    dlg.close = true
    m.top.dialog = invalid
    ' StrToI() answers invalid for text that is not an integer, and `invalid <= 0` throws the same Type
    ' Mismatch a registry string handed to Int() does - so the empty field Go can be pressed on is checked
    ' before it is compared.
    n = StrToI(value)
    if n = invalid or n <= 0 then return
    enterDigitText(value)
end sub

' The ECP and mobile-app keys arrive as Lit_<char>, and the dialog answers here too, so both paths land
' on the one place a number becomes a row.
sub enterDigitText(text as string)
    n = StrToI(text)
    if n = invalid or n <= 0 then return
    idx = guideRowForNumber(n)
    if idx >= 0 then
        m.selRow = idx
        guideSelectRow(idx)
        guideLoadDetail()
        playerTune(m.channels[idx].id, not m.guideVisible)
        return
    end if
    playerToast("No channel " + n.ToStr())
end sub
