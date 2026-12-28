' Key-press and draw timing, for measuring a television rather than guessing at one.
'
' The owner reports that every button press is slow on an old Roku Premiere. The guide's render clears the
' whole layer and rebuilds it on each key, and a station page draws one box per track, so the count of nodes
' is the number worth having beside the clock. Everything here is behind the `perf` build constant: the
' release manifest does not define it, and every sub below compiles to nothing then. A perf package carries
' `bs_const=perf=true` and prints one line per key press to the developer console. To take the instrument
' out: delete this file, its includes and call sites, and the manifest constant.
'
' BrighterScript reads an undefined #const as an error where Roku reads it as false, so bsconfig.json
' filters that one code for this file only; the channel's release manifest still names no constant.

' One line per key press. `nodes` is the whole tree under the guide group after the render, so a station
' page's box-per-track cost is a number on the console and not an estimate in a comment.
function perfLine(key as string, view as string, chip as string, handleMs as integer, renderMs as integer, nodes as integer, totalMs as integer) as string
    return "[perf] key=" + key + " view=" + view + " chip=" + chip + " handle_ms=" + handleMs.ToStr() + " render_ms=" + renderMs.ToStr() + " nodes=" + nodes.ToStr() + " total_ms=" + totalMs.ToStr()
end function

' A label reads as one token on the console line: "Music Videos" is `Music_Videos`, so the fields split on
' the space between them and on nothing else.
function perfToken(text as string) as string
    if text = "" then return "-"
    return text.Replace(" ", "_")
end function

' How many nodes the layer carries below it, the guide group included. Roku rebuilds every one of them per
' key, so the count is the size of the work the press bought.
function perfNodes(node as dynamic) as integer
    if node = invalid then return 0
    n = node.GetChildCount()
    count = n
    i = 0
    while i < n
        count = count + perfNodes(node.GetChild(i))
        i = i + 1
    end while
    return count
end function

' Which surface the remote is on, as the line names it. The station page is its own word because that is
' the page whose cost the owner feels, and `film` is a library picture watched full screen.
function perfView() as string
    if m.sheet <> invalid then return "sheet"
    if m.mode = "settings" then return "settings"
    if m.mode = "library" then return "library"
    if m.guideVisible then
        if guideStationPage() then return "station"
        return "guide"
    end if
    if m.playingVod <> invalid then return "film"
    if m.playingId > 0 then return "player"
    return "guide"
end function

' The chip under the cursor, or the strip's two right-hand stops by their own names.
function perfChip() as string
    if m.chips = invalid then return "-"
    n = m.chips.Count()
    if n = 0 then return "-"
    if m.stripIdx >= 0 and m.stripIdx < n then return perfToken(m.chips[m.stripIdx].label)
    if m.stripIdx = n then return "on-demand"
    return "settings"
end function

' The one entry point the scene's onKeyEvent calls. A release build is a straight pass to handleKey; a perf
' build times the handler and the render it triggers, then prints the line. A held key repeats its presses,
' and each one is timed and printed on its own.
function perfKey(btn as string, press as boolean) as boolean
#if perf
    total = CreateObject("roTimespan")
    total.Mark()
    began = CreateObject("roTimespan")
    began.Mark()
    m.perfRenderMs = 0
    m.perfDrawing = true
    ok = handleKey(btn, press)
    m.perfDrawing = false
    handleMs = began.TotalMilliseconds()
    totalMs = total.TotalMilliseconds()
    ' A press always logs. A release logs when it drew: OK acts on the release, and a tap that tunes a
    ' channel is the press whose cost a viewer actually sees.
    if press or m.perfRenderMs > 0 then
        print perfLine(btn, perfView(), perfChip(), handleMs, m.perfRenderMs, perfNodes(m.guide), totalMs)
    end if
    return ok
#else
    return handleKey(btn, press)
#end if
end function

' render() brackets its own paint with these two, so render_ms is the paint the key caused and not the
' scene's other redraws. A timer's render happens with perfDrawing false and is not printed.
sub perfRenderBegin()
#if perf
    if m.perfDrawing <> true then return
    m.perfRenderStart = CreateObject("roTimespan")
    m.perfRenderStart.Mark()
#end if
end sub

sub perfRenderEnd()
#if perf
    if m.perfRenderStart = invalid then return
    ms = m.perfRenderStart.TotalMilliseconds()
    m.perfRenderStart = invalid
    if m.perfRenderMs = invalid then m.perfRenderMs = 0
    m.perfRenderMs = m.perfRenderMs + ms
#end if
end sub

' The guide's five drawing passes, each timed so the expensive one is named. The marks land in the same
' press window as the key line above.
sub perfDrawBegin()
#if perf
    if m.perfDrawing <> true then return
    m.perfClear = 0
    m.perfChips = 0
    m.perfHeader = 0
    m.perfRuler = 0
    m.perfRows = 0
    m.perfFooter = 0
    m.perfDrawStart = CreateObject("roTimespan")
    m.perfDrawStart.Mark()
#end if
end sub

sub perfDrawMark(part as string)
#if perf
    if m.perfDrawStart = invalid then return
    ms = m.perfDrawStart.TotalMilliseconds()
    m.perfDrawStart.Mark()
    if part = "clear" then m.perfClear = m.perfClear + ms
    if part = "chips" then m.perfChips = m.perfChips + ms
    if part = "header" then m.perfHeader = m.perfHeader + ms
    if part = "ruler" then m.perfRuler = m.perfRuler + ms
    if part = "rows" then m.perfRows = m.perfRows + ms
    if part = "footer" then m.perfFooter = m.perfFooter + ms
#end if
end sub

sub perfDrawEnd()
#if perf
    if m.perfDrawStart = invalid then return
    m.perfDrawStart = invalid
    print "[perf] draw clear=" + m.perfClear.ToStr() + " chips=" + m.perfChips.ToStr() + " header=" + m.perfHeader.ToStr() + " ruler=" + m.perfRuler.ToStr() + " rows=" + m.perfRows.ToStr() + " footer=" + m.perfFooter.ToStr()
#end if
end sub

' One line for the start: how long the scene took to reach its first screen, and how many nodes the first
' guide carried. Read beside the first key's line, it separates a slow boot from a slow press.
sub perfBootBegin()
#if perf
    m.perfBootStart = CreateObject("roTimespan")
    m.perfBootStart.Mark()
#end if
end sub

sub perfBootEnd()
#if perf
    if m.perfBootStart = invalid then return
    ms = m.perfBootStart.TotalMilliseconds()
    print "[perf] boot ms=" + ms.ToStr() + " view=" + perfView() + " nodes=" + perfNodes(m.guide).ToStr()
#end if
end sub

' The channel's own diagnostics, one line per press and one per second of picture. They are not the
' instrument: they are what a session on the box reads when something stops answering. A measurement
' package packed with `bs_const=nodbg=true` compiles both out, so one press's cost can be read with and
' without the console write on top of it. BrighterScript reads an undefined #const as an error rather than
' as false, and its #if takes a name and not an expression, so the branch is an #if/#else pair.
sub perfPress(btn as string)
#if nodbg
    ' A quiet package: a line per press is the cost this package exists to measure past.
#else
    print "[videodyne] pressed "; btn
#end if
end sub

' From the one-second tick. The description is built either way, because it is the player's answer about
' the node rather than a cost of the console.
sub perfLive(ticks as integer, line as string)
#if nodbg
#else
    print "[videodyne] live "; ticks; " "; line
#end if
end sub
