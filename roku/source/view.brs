' The one redraw, and the two things a scene does on a timer. They live in source/ rather than in the
' component because a Roku component's own script functions are not visible to the helpers in source/,
' and every view calls render().

' Which layer is up, then only that layer is rebuilt.
sub render()
    perfRenderBegin()
    ' A paint that throws used to leave the last frame up for good with nothing said about it. It is caught
    ' here, printed with the line it came from, and put on the scene's own plain label. The line is printed
    ' on every failure, not once per distinct message: build 52's first run said Type Mismatch once and the
    ' second throw on the same screen was silent, and a console that goes quiet after the first frame is a
    ' television nobody can diagnose.
    try
        renderNow()
        m.paintFail = ""
    catch e
        msg = errorText(e)
        print paintFailureLine(msg)
        m.paintFail = msg
        if m.status <> invalid then
            m.status.text = "Videodyne could not draw a frame: " + msg
            m.status.visible = true
        end if
    end try
    perfRenderEnd()
end sub

' The one line a paint failure says on the console, built here rather than inline so it can be run
' without a scene: `[videodyne] paint failed: Type Mismatch. at view_library.brs(212)`. Build 52 said
' `[videodyne] paint failed: Type Mismatch.` and nothing else, and the line that threw was a rebuild away.
function paintFailureLine(msg as string) as string
    return "[videodyne] paint failed: " + msg
end function

' A sentence about a tune that failed belongs to the row that failed, and to nothing the viewer looks at
' after leaving it: over the library's tiles `Could not start Dragnet. Press OK to try it again.` read as
' if the tiles had failed, and nothing there could dismiss it (build 39,
' Roku overlap finding, section 1). This is the one writer that dismisses the
' status line, and it is called where a screen or a section changes. OK on the failed row is not one of
' those: it tunes the channel again, and a second 25-second failure says the same sentence again.
sub statusClear()
    m.statusText = ""
end sub

sub renderNow()
    if m.theme = invalid then m.theme = themeById(m.themeId)
    ' One picture at a time is settled here, before any layer is drawn: the guide cuts its hole only while
    ' the preview node is holding the picture, so the two decisions have to be the same one.
    playerRegroup()
    inGuide = m.mode = "guide"
    ' A film is watched on its own. Roku draws the picture on a plane behind every node of the scene, so the
    ' library screen that opened the film is not painted over it: a shelf over a playing file is a film that
    ' is heard and not seen, and its own banner is all that belongs on the picture.
    film = m.playingVod <> invalid and not m.guideVisible
    showGroup(m.guide, inGuide and m.guideVisible)
    showGroup(m.library, m.mode = "library" and not film)
    showGroup(m.settingsLayer, m.mode = "settings")
    showGroup(m.sheetLayer, m.sheet <> invalid)
    if inGuide and m.guideVisible then renderGuide()
    if m.mode = "library" and not film then renderLibrary()
    if m.mode = "settings" then renderSettings()
    if m.sheet <> invalid then renderSheet() else clearGroup(m.sheetLayer)
    renderOsd()
    layoutToast()
    if m.status = invalid then return
    m.status.text = m.statusText
    ' The status sentence is the guide's and the picture's: it says why the guide is empty, or that a
    ' channel is reconnecting. On the settings screen it would sit across the rows a viewer is walking,
    ' which is exactly the screen a fresh install opens on, so it is not drawn there. And the guide draws
    ' it in its own panel: this label is centered over that panel and over the way into Settings under it,
    ' so showing both put the same words through each other. The label is for the surfaces with no panel
    ' of their own - the library, the picture - and for bootFail(), which writes it directly.
    guideDraws = inGuide and m.guideVisible
    m.status.visible = m.statusText <> "" and m.mode <> "settings" and not guideDraws
end sub

' The guide is where a channel starts: the cursor lands on the one watched last, and nothing is played
' until a viewer asks for it. A television that tunes by itself has taken the remote away - and the picture
' it opened onto was something a viewer had to Back out of before they could look at anything.
sub guideStart()
    if m.channels.Count() = 0 then return
    ' The registry holds text, and Int() takes a number: Int("12") is a Type Mismatch on the device, thrown
    ' inside the guide handler that reads this - the sentence a viewer read over a drawn guide ("The guide
    ' answer could not be shown: Type Mismatch"), with the picture never started. Val() reads the digits and
    ' answers 0 for an empty or absent register, which is no channel.
    saved = apiSetting("lastChannel")
    want = 0
    if saved <> "" then want = Int(Val(saved))
    row = 0
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = want then row = i
    end for
    m.selRow = row
    guideSelectRow(row)
    guideLoadDetail()
end sub

' The guide is re-read every five minutes, which is what keeps "now" moving without a request per key.
sub onRefresh()
    if apiBase() = "" then return
    try
        guideLoad()
        render()
    catch e
        timerFailed("refresh", e)
    end try
end sub

' A timer or an observer is the framework calling in, and an uncaught throw there stops the render thread that
' reads the remote: the picture keeps playing its audio and nothing answers a key again - the freeze a viewer
' reports as "the app has to be closed". It is the same catch render() and netDispatch() already carry, on the
' entry points that had none, so one stray throw costs a sentence and a second rather than the remote.
sub timerFailed(name as string, e as dynamic)
    msg = errorText(e)
    print "[videodyne] " + name + " failed: " + msg
    if msg = m.timerFail then return
    m.timerFail = msg
    m.statusText = "Videodyne could not keep up: " + msg
    render()
end sub
