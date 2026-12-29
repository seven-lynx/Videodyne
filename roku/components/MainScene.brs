' The channel's one screen. A Roku channel has exactly one roSGScreen, so every surface is a layer of this
' scene: the guide, the library, the picture, the banner, the sheet and the settings screen. That is also
' why the picture keeps playing across the switch to the guide - it is never torn down (public/app.js:241).
'
' Only what a component must own itself lives here: the two handlers, and the boot's three helpers, which
' exist for the case where that boot throws. Everything they call is in source/, because a component's own
' script functions are not visible from there.

sub init()
    print "[videodyne] boot: scene"
    perfBootBegin()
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
    m.netWatch = m.top.findNode("netWatch")
    m.libRetryTimer = m.top.findNode("libRetry")
    m.themeId = apiSetting("theme")
    if m.themeId = "" then m.themeId = "classic"
    m.theme = themeById(m.themeId)
    m.mode = "guide"
    m.guideVisible = true
    m.spanMin = layoutSpanMin()
    m.nowX = -1
    m.statusText = ""
    m.toastText = ""
    m.toastUntil = 0
    m.clockTick = 0
    m.okHeld = false
    m.okDown = false
    ' The first-run screen is a state of the boot, not a state of "no address": the flag lives in the
    ' registry (api.brs firstRunAsk), so a viewer who skipped the address sees a plain Settings screen
    ' when they open it later.
    m.firstRun = false
    m.dialogWhat = ""
    m.dialog = invalid
    m.sheet = invalid
    m.paintFail = ""
    m.timerFail = ""
    ' The console's own trail up the scene, so a television that shows nothing says where it stopped: the
    ' beacon alone ("Pended without Render") cannot tell a scene that never started from one that painted
    ' into a surface nobody can see.
    print "[videodyne] boot start"
    playerInit()
    vodInit()
    libInit()
    settingsInit()
    netInit()
    guideReset()
    m.bootPhase = "start"
    ' A boot that throws must not leave the splash screen up for good - Roku holds it up while a scene has
    ' never painted a frame - so the failure is caught and said on the nodes MainScene.xml itself declares.
    try
        boot()
    catch e
        bootFail(e)
    end try
    perfBootEnd()
end sub

' The way up: the remote's timers, the first frame, then the guide. The order is the point - the scene
' paints before it asks the server for anything, so a slow or a dead address can hold a request but never
' the picture - and the ask is caught on its own, so a guide that cannot finish loading leaves that guide
' painted with the reason on it, and Settings a keypress away, instead of a sentence over black.
sub boot()
    m.top.setFocus(true)
    m.holdTimer.observeField("fire", "onHold")
    m.tick.observeField("fire", "onTick")
    m.airing.observeField("fire", "onAiring")
    m.retryTimer.observeField("fire", "onRetry")
    m.refresh.observeField("fire", "onRefresh")
    m.netWatch.observeField("fire", "onNetWatch")
    m.libRetryTimer.observeField("fire", "onLibRetry")
    m.tick.control = "start"
    m.airing.control = "start"
    m.refresh.control = "start"
    ask = firstRunAsk()
    if apiSetting("firstRunSeen") = "" then apiSave("firstRunSeen", "1")
    if apiBase() = "" then
        m.statusText = guideNoServerText()
    end if
    if ask then
        m.bootPhase = "settings"
        m.firstRun = true
        print "[videodyne] first frame"
        ' The one decision a channel with no address makes, on the console: a television that shows the wrong
        ' screen is then told apart from one that never reached this branch. The flag is kept before the
        ' screen opens, so a viewer who backs out is not asked on the next start.
        print "[videodyne] first run: no server"
        render()
        settingsOpen()
        return
    end if
    if apiBase() = "" then print "[videodyne] no server: setup was asked before"
    m.bootPhase = "paint"
    print "[videodyne] boot: first screen"
    print "[videodyne] first frame"
    render()
    m.bootPhase = "guide"
    m.startPending = true
    ' The guide is read on a task thread (source/net.brs), so this returns before the channels are in; the
    ' cursor is placed on the last channel watched once they arrive, and nothing plays until a viewer asks
    ' for a channel. The catch stays for the enqueue itself, so a scene that cannot even queue the read
    ' still leaves its reason on the paint.
    try
        guideLoad()
    catch e
        m.statusText = "The guide could not finish loading (" + m.bootPhase + "): " + bootFailText(e)
        bootReport(m.bootPhase, e)
    end try
    m.bootPhase = "paint"
    render()
end sub

' The last line of defence: no theme, no group and no request - only the label the XML declares, so a
' failure inside render() still reaches the viewer instead of the splash screen. The step it stopped in and
' the file the catch names travel with the reason, so a start-up that fails names its own line instead of
' costing a rebuild to find.
sub bootFail(e as dynamic)
    m.statusText = "Videodyne could not start (" + m.bootPhase + "): " + bootFailText(e)
    bootReport(m.bootPhase, e)
    if m.status = invalid then return
    m.status.text = m.statusText
    m.status.visible = true
end sub

' What the caught error says, as one sentence: BrightScript hands the catch an associative array whose
' `message` is the reason and whose `backtrace` is where it happened.
function bootFailText(e as dynamic) as string
    msg = textOf(fieldOf(e, "message", ""))
    if msg = "" then return "the scene stopped before it drew."
    frame = bootFrame(e)
    if frame = "" then return msg
    return msg + " - " + frame
end function

' Where it happened, out of the first frame the backtrace names: `pkg:/source/view_guide.brs(94)` becomes
' `source/view_guide.brs(94)`, short enough for the label and exact enough to open.
function bootFrame(e as dynamic) as string
    bt = textOf(fieldOf(e, "backtrace", ""))
    at = Instr(1, bt, "pkg:/")
    if at = 0 then return ""
    rest = Mid(bt, at + 5)
    cut = Instr(1, rest, ")")
    if cut = 0 then return ""
    frame = Left(rest, cut)
    if Len(frame) = 0 or Len(frame) > 60 then return ""
    return frame
end function

' The same catch on the dev console, whole: the step, the reason, and every entry of what BrightScript
' threw, which is where the complete stack is. A request path and the access key are built in api.brs and
' never travel through here, so this reads nothing a viewer could not see on the screen.
sub bootReport(phase as string, e as dynamic)
    print "VIDEODYNE start failed in " + phase + ": " + textOf(fieldOf(e, "message", ""))
    if type(e) <> "roAssociativeArray" then return
    for each part in e
        print "  " + part + ": " + textOf(e[part])
    end for
end sub

' The remote, through the one dispatcher in keys.brs. Every key is consumed here rather than by a child
' node, which is why nothing in this channel takes focus but the scene.
function onKeyEvent(key as string, press as boolean) as boolean
    return perfKey(key, press)
end function
