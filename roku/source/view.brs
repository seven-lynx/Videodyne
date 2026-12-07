' The one redraw, and the two things a scene does on a timer. They live in source/ rather than in the
' component because a Roku component's own script functions are not visible to the helpers in source/,
' and every view calls render().

' Which layer is up, then only that layer is rebuilt.
sub render()
    if m.theme = invalid then m.theme = themeById(m.themeId)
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
    playerPlace()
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

' A television starts on the channel it was last left on, not on the guide (AppVm:58-63, :289). Nothing
' saved yet means the guide, because guessing a channel is worse than showing what is on.
sub firstTune()
    if m.channels.Count() = 0 then return
    ' The registry holds text - apiSetting() returns the string a section stored - and Int() takes a number:
    ' Int("12") is a Type Mismatch on the device, thrown inside the guide handler that calls this, which is
    ' the sentence a viewer read over a drawn guide: "The guide answer could not be shown: Type Mismatch",
    ' with the first tune never run. Val() reads the digits, and answers 0 for an empty or absent register,
    ' which is no channel either way.
    saved = apiSetting("lastChannel")
    want = 0
    if saved <> "" then want = Int(Val(saved))
    row = -1
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = want then row = i
    end for
    if row < 0 then
        guideSelectRow(0)
        guideLoadDetail()
        return
    end if
    m.selRow = row
    guideSelectRow(row)
    guideLoadDetail()
    playerTune(m.channels[row].id, true)
end sub

' The guide is re-read every five minutes, which is what keeps "now" moving without a request per key.
sub onRefresh()
    if apiBase() = "" then return
    guideLoad()
    render()
end sub
