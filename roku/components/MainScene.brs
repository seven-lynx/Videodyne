' The channel's one screen. A Roku channel has exactly one roSGScreen, so every surface is a layer of this
' scene: the guide, the library, the picture, the banner, the sheet and the settings screen. That is also
' why the picture keeps playing across the switch to the guide - it is never torn down (public/app.js:236).
'
' Only the two handlers a component must own live here. Everything they call is in source/, because a
' component's own script functions are not visible from there.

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
    m.digits = ""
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
    m.top.setFocus(true)
    m.holdTimer.observeField("fire", "onHold")
    m.tick.observeField("fire", "onTick")
    m.airing.observeField("fire", "onAiring")
    m.retryTimer.observeField("fire", "onRetry")
    m.refresh.observeField("fire", "onRefresh")
    m.tick.control = "start"
    m.airing.control = "start"
    m.refresh.control = "start"
    guideLoad()
    if apiBase() = "" then
        m.statusText = "No server yet. Press OK to set the address and the access key."
        render()
        settingsOpen()
        return
    end if
    firstTune()
    render()
end sub

' The remote, through the one dispatcher in keys.brs. Every key is consumed here rather than by a child
' node, which is why nothing in this channel takes focus but the scene.
function onKeyEvent(key as string, press as boolean) as boolean
    return handleKey(key, press)
end function
