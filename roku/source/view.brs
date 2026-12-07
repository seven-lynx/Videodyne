' The one redraw, and the two things a scene does on a timer. They live in source/ rather than in the
' component because a Roku component's own script functions are not visible to the helpers in source/,
' and every view calls render().

' Which layer is up, then only that layer is rebuilt.
sub render()
    ' A paint that throws used to leave the last frame up for good with nothing said about it - the frozen
    ' screen a viewer reports and cannot describe. The catch prints the reason and the line, and the channel
    ' keeps answering keys, so the next key paints again.
    try
        renderNow()
    catch e
        print "[videodyne] paint failed: " + textOf(fieldOf(e, "message", "")) + " - " + errorFrame(e)
    end try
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
    guideLoad()
    render()
end sub
