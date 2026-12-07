' The channel's one screen. A Roku channel has exactly one roSGScreen, so every surface is a layer of this
' scene: the guide, the library, the picture, the banner, the sheet and the settings screen. That is also
' why the picture keeps playing across the switch to the guide - it is never torn down (public/app.js:236).
'
' Only what a component must own itself lives here: the two handlers, and the boot's three helpers, which
' exist for the case where that boot throws. Everything they call is in source/, because a component's own
' script functions are not visible from there.

sub init()
    m.guide = m.top.findNode("guide")
    m.library = m.top.findNode("library")
    m.settingsLayer = m.top.findNode("settings")
    m.sheetLayer = m.top.findNode("sheetLayer")
    m.osd = m.top.findNode("osd")
    m.status = m.top.findNode("status")
    m.toast = m.top.findNode("toast")
    m.holdTimer = m.top.findNode("hold")
    m.tick = m.top.findNode("tick")
    m.airing = m.top.findNode("airing")
    m.retryTimer = m.top.findNode("retry")
    m.refresh = m.top.findNode("refresh")
    m.themeId = apiSetting("theme")
    if m.themeId = "" then m.themeId = "classic"
    m.theme = themeById(m.themeId)
    m.autoFullscreen = apiSetting("fullscreen") = "1"
    m.mode = "guide"
    m.guideVisible = true
    m.spanMin = 180
    m.previewRect = invalid
    m.nowX = -1
    m.statusText = ""
    m.toastText = ""
    m.toastUntil = 0
    m.clockTick = 0
    m.okHeld = false
    m.dialogWhat = ""
    m.dialog = invalid
    m.sheet = invalid
    playerInit()
    vodInit()
    libInit()
    settingsInit()
    guideReset()
    ' A boot that throws must not leave the splash screen up for good - Roku holds it up while a scene has
    ' never painted a frame - so the failure is caught and said on the nodes MainScene.xml itself declares.
    try
        boot()
    catch e
        bootFail(e)
    end try
end sub

' The way up: the remote's timers, the first frame, then the guide. The order is the point - the scene
' paints before it asks the server for anything, so a slow or a dead address can hold a request but never
' the picture.
sub boot()
    m.top.setFocus(true)
    m.holdTimer.observeField("fire", "onHold")
    m.tick.observeField("fire", "onTick")
    m.airing.observeField("fire", "onAiring")
    m.retryTimer.observeField("fire", "onRetry")
    m.refresh.observeField("fire", "onRefresh")
    m.tick.control = "start"
    m.airing.control = "start"
    m.refresh.control = "start"
    if apiBase() = "" then
        m.statusText = "No server yet. Press OK to set the address and the access key."
        render()
        settingsOpen()
        return
    end if
    render()
    guideLoad()
    firstTune()
    render()
end sub

' The last line of defence: no theme, no group and no request - only the label the XML declares, so a
' failure inside render() still reaches the viewer instead of the splash screen.
sub bootFail(e as dynamic)
    m.statusText = "Videodyne could not start: " + bootFailText(e)
    if m.status = invalid then return
    m.status.text = m.statusText
    m.status.visible = true
end sub

' What the caught error says, as one sentence: BrightScript hands the catch an associative array whose
' `message` is the reason and whose `backtrace` is where it happened.
function bootFailText(e as dynamic) as string
    msg = textOf(fieldOf(e, "message", ""))
    if msg = "" then return "the scene stopped before it drew."
    return msg
end function

' The remote, through the one dispatcher in keys.brs. Every key is consumed here rather than by a child
' node, which is why nothing in this channel takes focus but the scene.
function onKeyEvent(key as string, press as boolean) as boolean
    return handleKey(key, press)
end function
