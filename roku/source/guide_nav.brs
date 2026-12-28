' The guide's selection: the programmes of a row, what is on now, and the four arrows. The rules are
' GuideNav.kt's - left and right step through a row, up and down change row landing on whatever airs at
' the same time, and a row between programmes lands on the next one rather than the oldest.

function guideProgrammes(channelId as dynamic) as object
    if m.epg = invalid then return []
    map = fieldOf(m.epg, "programmes", invalid)
    if map = invalid then return []
    key = Int(channelId).ToStr()
    if map.DoesExist(key) = false then return []
    rows = map[key]
    if type(rows) <> "roArray" then return []
    return rows
end function

function guideAirsAt(p as dynamic, at as dynamic) as boolean
    if p = invalid then return false
    return p.start <= at and p.end > at
end function

function guideProgrammeAt(channelId as dynamic, at as dynamic) as dynamic
    list = guideProgrammes(channelId)
    for each p in list
        if guideAirsAt(p, at) then return p
    end for
    for each p in list
        if p.start > at then return p
    end for
    if list.Count() > 0 then return list[list.Count() - 1]
    return invalid
end function

function guideProgrammeNext(channelId as dynamic, at as dynamic) as dynamic
    for each p in guideProgrammes(channelId)
        if p.start > at then return p
    end for
    return invalid
end function

' What airs on this channel at this instant, or invalid when it is between two programmes - GuideNav's
' `current`, which is the strict one. guideProgrammeAt() answers the other question ("where does a viewer
' land in this row"), and it answers the *next* programme when nothing airs; asking it whether a channel
' can be tuned is what refused every channel during an advert break, when the cursor sits on the
' programme that follows the break.
function guideProgrammeNow(channelId as dynamic, at as dynamic) as dynamic
    for each p in guideProgrammes(channelId)
        if guideAirsAt(p, at) then return p
    end for
    return invalid
end function

function guideRowChannel(row as dynamic) as dynamic
    if row < 0 or row >= m.channels.Count() then return invalid
    return m.channels[row]
end function

sub guideSelectRow(row as dynamic)
    m.selRow = clampInt(row, 0, m.channels.Count() - 1)
    ch = guideRowChannel(m.selRow)
    if ch = invalid then
        m.selProg = invalid
        return
    end if
    m.selProg = guideProgrammeAt(ch.id, guideNow())
    m.detail = invalid
    guideKeepVisible()
end sub

' Left and right step through the row and stop at either end: a viewer stepping off tonight's schedule
' is not asking for tomorrow's first programme.
sub guideStepProgramme(delta as dynamic)
    ch = guideRowChannel(m.selRow)
    if ch = invalid then return
    list = guideProgrammes(ch.id)
    if list.Count() = 0 then return
    idx = -1
    if m.selProg <> invalid then
        for i = 0 to list.Count() - 1
            if list[i].id = m.selProg.id then idx = i
        end for
    end if
    target = guideStepLanding(idx, list.Count(), delta)
    ' A step off either end of a row is a press the guide cannot apply: it writes nothing, and the item the
    ' header draws stays where it is. Clearing the detail here spent the press asking again for the item
    ' the cursor never left, and the answer's revision rebuilt the header on the next key.
    if target = idx then return
    m.selProg = list[target]
    m.detail = invalid
    guideKeepVisible()
end sub

' Where a step lands on a row: the index moved by delta and clamped to the row, or the index itself when
' the row holds nothing. A landing equal to the index is a press the guide cannot apply. The three
' arguments are the caller's, so the arithmetic can be tested without a scene, as guideFirstRow() is.
function guideStepLanding(idx as integer, count as integer, delta as integer) as integer
    if count = 0 then return idx
    return clampInt(idx + delta, 0, count - 1)
end function

' Up and down keep the time column: now on a live programme, otherwise the start of the programme the
' cursor was on (GuideNav.vertical).
sub guideStepRow(delta as dynamic)
    if m.channels.Count() = 0 then return
    row = clampInt(m.selRow + delta, 0, m.channels.Count() - 1)
    if row = m.selRow then return
    now = guideNow()
    anchor = now
    if m.selProg <> invalid then
        if not guideAirsAt(m.selProg, now) then anchor = m.selProg.start + 1
    end if
    m.selRow = row
    ch = guideRowChannel(row)
    m.selProg = guideProgrammeAt(ch.id, anchor)
    m.detail = invalid
    guideKeepVisible()
end sub

' The window keeps the selected programme on screen (GuideNav.scrollTo).
sub guideKeepVisible()
    p = m.selProg
    spanSec = m.spanMin * 60
    if m.viewStart = 0 then m.viewStart = guideNow() - 600
    if p = invalid then return
    if p.start < m.viewStart then
        m.viewStart = p.start
    else if p.end > m.viewStart + spanSec - 120 then
        if p.end - p.start >= spanSec - 120 then
            m.viewStart = p.start
        else
            m.viewStart = p.end - spanSec + 120
        end if
    end if
end sub

' The strip is one cursor over two kinds of stop: the filter chips, then the two entries the TV app puts
' on the right of them - On demand at filters.size and Settings at filters.size+1
' (android/.../Screens.kt:231-232). The cursor is m.stripIdx; m.filterId stays the filter the guide is
' showing, because a viewer parked on Settings has changed nothing.
function guideStripSize() as integer
    return m.chips.Count() + 2
end function

' Where the applied filter sits on the strip, read rather than remembered: a chip the channel list no
' longer justifies is gone, and the cursor belongs on the neighbour that took its place.
function guideStripIndex() as integer
    for i = 0 to m.chips.Count() - 1
        if m.chips[i].id = m.filterId then return i
    end for
    return 0
end function

' The filter moved without the strip - a load, the replay key, a number that needed All - so the cursor
' follows it.
sub guideStripSync()
    if m.chips.Count() = 0 then
        m.stripIdx = 0
        return
    end if
    m.stripIdx = guideStripIndex()
end sub

' Rewind and Fast-forward walk the strip and wrap: past the last chip is On demand, then Settings, then
' All again. A chip applies; an entry only moves the cursor, because OK is what opens it.
sub guideStepFilter(delta as dynamic)
    if m.chips.Count() = 0 then return
    n = guideStripSize()
    i = ((m.stripIdx + delta) mod n + n) mod n
    ' The cursor lands on the stop it stepped to. A chip that is already the guide's filter lands without
    ' being applied again, so the wrap back onto it writes no setting and arms no rebuild.
    m.stripIdx = i
    ' Another section is another thing to look at, and the sentence the last row said is about a tune this
    ' stop cannot retry.
    statusClear()
    if i < m.chips.Count() then guideSetFilter(m.chips[i].id)
end sub

' Any arrow pressed while the cursor sits on one of the two entries is a viewer back in the grid: the
' cursor returns to the filter the guide is showing, so OK tunes rather than reopening a screen.
sub guideStripLeave()
    m.stripFocus = false
    if m.chips.Count() = 0 then return
    if m.stripIdx >= m.chips.Count() then guideStripSync()
end sub

' Up from the first channel puts the cursor in the strip, on the chip the guide is filtered by. False when
' there is no strip to enter, so the caller can fall through to moving the row. Issue #234: without this the
' chips - and the two stops after them, On Demand and Settings - could only be reached with Rewind and
' Fast-forward, and the next arrow threw the cursor back out.
function guideStripEnter() as boolean
    if m.chips.Count() = 0 then return false
    m.stripFocus = true
    m.stripIdx = guideStripIndex()
    return true
end function

' Down from the strip: the cursor goes back to the row it left, and the highlight returns to the grid.
sub guideStripExit()
    m.stripFocus = false
    guideStripSync()
end sub

' A row tunes when the programme under the cursor is the one on air, or when nothing airs at all - a
' channel is always on air, even while it shows adverts between two programmes (GuideNav.tunable asks
' `current`, not `atNow`, for exactly this). The other half is the cursor: a viewer who stepped onto the
' next programme and pressed OK is told what it is, because that press was not a request for the channel.
function guideTuneable(row as dynamic) as boolean
    ch = guideRowChannel(row)
    if ch = invalid then return false
    if m.selProg = invalid then return true
    if guideAirsAt(m.selProg, guideNow()) then return true
    return guideProgrammeNow(ch.id, guideNow()) = invalid
end function

' The item behind the programme under the cursor, or 0 when there is none: a live channel and a
' closedown slot are rows with no item (src/guide.js:83, :92) and GET /api/items/0 answers 404.
function guideDetailId(p as dynamic) as dynamic
    if p = invalid then return 0
    id = Int(fieldOf(p, "item", 0))
    if id > 0 then return id
    return 0
end function

' One /api/items/:id for the header and the sheet, kept until the cursor moves. The answer arrives on the
' scene a moment later, so it is only applied while the cursor is still on the item that asked for it.
sub guideLoadDetail()
    id = guideDetailId(m.selProg)
    if id = 0 then
        m.detail = invalid
        return
    end if
    if m.detail <> invalid and Int(fieldOf(m.detail, "id", 0)) = id then return
    netGet("item", apiPath("item", id), "guideDetail", { id: id })
end sub

sub onNetGuideDetail(answers as object, ctx as object)
    answer = netAnswer(answers, "item")
    if not answer.ok then return
    id = Int(fieldOf(ctx, "id", 0))
    if guideDetailId(m.selProg) <> id then return
    m.detail = answer.data
    m.detailRev = m.detailRev + 1
    render()
end sub

' The channel with this number, or -1. Number entry is a dialog on a Roku (plan D7), so this is the one
' place a typed number becomes a row.
function guideRowForNumber(n as dynamic) as dynamic
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].number = Int(n) then return i
    end for
    for i = 0 to m.allCh.Count() - 1
        if m.allCh[i].number = Int(n) then
            guideSetFilter("all")
            for j = 0 to m.channels.Count() - 1
                if m.channels[j].number = Int(n) then return j
            end for
        end if
    end for
    return -1
end function
