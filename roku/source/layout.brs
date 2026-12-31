' The one rule set for a box width on a Roku.
'
' The design review of 2026-12-28 measured the drawn advance of every family the channel uses and found
' the view files sizing boxes from `Len(x) * k`, where k was 11, 13 or 14 against 17-22 px per character
' drawn. Roku clips at a word boundary and keeps room for an ellipsis, so a box a third short loses whole
' words: `Go to Series` read `Go to Seri.` and every chip lost its count. Every width in a view now comes
' from here, and no view multiplies a character count by a pixel guess.
'
' The table is px per drawn character by family and character class, rounded up 5-10 % from the pixels
' measured on build 39 (reports/2026-12-28-roku-label-fit-design.md, section 2).

function layoutAdvance(px as integer, kind as string) as integer
    if px = 16 then
        if kind = "caps" then return 22
        if kind = "lower" then return 17
        if kind = "digit" then return 17
        if kind = "space" then return 8
        return 9
    else if px = 20 then
        if kind = "caps" then return 20
        if kind = "lower" then return 19
        if kind = "digit" then return 17
        if kind = "space" then return 8
        return 9
    else if px = 22 then
        if kind = "caps" then return 26
        if kind = "lower" then return 20
        if kind = "digit" then return 22
        if kind = "space" then return 9
        return 10
    else if px = 30 then
        if kind = "caps" then return 25
        if kind = "lower" then return 20
        if kind = "digit" then return 21
        if kind = "space" then return 11
        return 12
    else if px = 34 then
        if kind = "caps" then return 34
        if kind = "lower" then return 26
        if kind = "digit" then return 28
        if kind = "space" then return 12
        return 13
    end if
    return 20
end function

function layoutClass(ch as string) as string
    a = Asc(ch)
    if a = 32 then return "space"
    if a >= 48 and a <= 57 then return "digit"
    if a >= 65 and a <= 90 then return "caps"
    if a >= 97 and a <= 122 then return "lower"
    if a > 127 then return "lower"
    return "punct"
end function

function layoutTextW(s as string, px as integer) as integer
    w = 0
    i = 1
    while i <= Len(s)
        w = w + layoutAdvance(px, layoutClass(Mid(s, i, 1)))
        i = i + 1
    end while
    return w
end function

function layoutBoxW(s as string, px as integer, inset as integer) as integer
    return layoutTextW(s, px) + 2 * inset
end function

' A chip carries its label and its count in one line; the row scrolls when the widths outgrow the bar.
function layoutChipWidth(label as string) as integer
    return layoutBoxW(label, 20, 16)
end function

' The channel number is the one label allowed to set its own column: one line, never wrapped, never
' ellipsized, and sized from the digit's advance rather than a 15 px guess.
function layoutPlateNumberWidth(widest as integer) as integer
    w = 22 * widest + 16
    if w < 76 then w = 76
    return w
end function

' The plate is measured from the rows it draws, not chosen. 480 held a 4-digit number and a 30-character
' name in two lines and was 240 before that, but the real list is not that wide: most names end well short
' of the name column, and the owner saw a fifth of every plate empty beside its text.
'
' The name column the rows draw in caps at 320 (the owner's ruling of 2026-12-30, against the priced table the
' analysis note carries): on the real list the 65th percentile answers 344, and a
' 348 cap leaves it there, while 320 halves the names that ellipsize and frees 76 px of program cell. The
' plate cap is what two name lines hold above the widest real number (104 px) and the gap: 104 + 6 + 320
' plus the 40 px the plate kept over its text, so no plate the name column can ask for is cut here.
function layoutPlateNameCap() as integer
    return 320
end function

function layoutPlateCap() as integer
    return layoutPlateNumberWidth(4) + layoutPlateGap() + layoutPlateNameCap() + 40
end function

' The gap the plate draws between the number's column and the name's, and the floor under the name
' column: a page of three-letter names still reads as a column rather than a ragged edge.
function layoutPlateGap() as integer
    return 6
end function

function layoutPlateNameFloor() as integer
    return 180
end function

' The widest number the list carries, in characters. One walk of the rows, and the column it sizes is the
' The column that widest number asks for.
function layoutPlateNumberCol(widest as integer) as integer
    return layoutPlateNumberWidth(widest)
end function

' The list's widths and its number column, in one walk: every name measured at 20 px, and the column the
' widest number asks for, so both are sized from the rows that are really there. The walk is where the list
' arrives and not on a press: build 49 priced Left on All at 136-250 ms against a 200 ms bar.
function layoutPlateWalk(channels as object) as object
    widths = []
    widest = 1
    if channels <> invalid then
        for each ch in channels
            widths.Push(layoutTextW(ch.name, 20))
            n = Len(ch.number.ToStr())
            if n > widest then widest = n
        end for
    end if
    return { widths: widths, num: layoutPlateNumberCol(widest) }
end function

' The name at the 65th percentile of the measured widths, found by one rank selection rather than a sort:
' the rank is Int(Count * 65 / 100), and the answer is the smallest width at or under which that many
' widths sit. On the owner's real list (2004 channels with items) p50 is 296, p65 is 344 and p67 is 351, so
' the 65th is the highest whole percentile still under the 320 cap - every percentile above it answers the
' cap, which is why the rule is written where the cap stops binding, and why the pick walks toward 320
' rather than the plate's own cap. Names past it take the plate's second line.
function layoutPlatePickWidth(widths as object) as integer
    ' `widths` is an roArray and `Len()` reads a string, so both counts are the array's own: `Len(widths)`
    ' threw Type Mismatch on every guide paint from build 51 until build 57.
    if widths.Count() = 0 then return layoutPlateNameFloor()
    n = widths.Count()
    rank = Int(n * 65 / 100)
    if rank < 1 then rank = 1
    if rank > n then rank = n
    seen = 0
    i = 0
    while i < n
        w = widths[i]
        if w < layoutPlateNameFloor() then seen = seen + 1
        i = i + 1
    end while
    if seen >= rank then return layoutPlateNameFloor()
    w = layoutPlateNameFloor()
    while w < layoutPlateNameCap()
        i = 0
        while i < n
            if widths[i] = w then seen = seen + 1
            i = i + 1
        end while
        if seen >= rank then return w
        w = w + 1
    end while
    return layoutPlateNameCap()
end function

' The name column the whole list draws in, capped at the 320 the owner priced and floored at 180. Capped
' rather than grown, because a name past the cap already takes the plate's second line and a name past two
' lines ellipsizes.
function layoutPlateNameWidth(widest as integer) as integer
    if widest > layoutPlateNameCap() then widest = layoutPlateNameCap()
    if widest < layoutPlateNameFloor() then widest = layoutPlateNameFloor()
    return widest
end function

' The plate the rows draw over: the number column, the gap, and the name column, inside the 480 it
' replaced. A list is the rows the filter left, so the plate is one number per page and not one per
' press - guideMeasurePlate() reads it where the list arrives.
function layoutPlateWidth(numberCol as integer, nameCol as integer) as integer
    w = numberCol + layoutPlateGap() + nameCol
    if w > layoutPlateCap() then w = layoutPlateCap()
    return w
end function

' Where a title too long for its box breaks, against the room the caller draws in. The space whose
' two halves are the most even, both inside that room, or 0 when the title fits one line or carries no space
' that leaves both halves there. One split for the plate's name column and the grid's cells, so a
' highlighted row cannot break its name where the row beside it would not.
function layoutTitleSplit(text as string, room as integer) as integer
    if layoutTextW(text, 20) <= room then return 0
    best = 0
    bestLong = 0
    i = 1
    while i <= Len(text)
        if Mid(text, i, 1) = " " then
            first = Left(text, i - 1)
            rest = Mid(text, i + 1)
            if first <> "" and rest <> "" then
                if layoutTextW(first, 20) <= room and layoutTextW(rest, 20) <= room then
                    longest = layoutTextW(first, 20)
                    if layoutTextW(rest, 20) > longest then longest = layoutTextW(rest, 20)
                    if best = 0 or longest < bestLong then
                        best = i
                        bestLong = longest
                    end if
                end if
            end if
        end if
        i = i + 1
    end while
    return best
end function

' Where a channel name too long for the name column breaks, against the column the plate draws in. No
' list is in hand when the split is read, so the measure is the floor every list is measured up from: a
' name that fits 180 fits every column, and one that does not takes its lines the same way.
function layoutPlateNameSplit(name as string) as integer
    return layoutTitleSplit(name, layoutPlateNameWidth(0))
end function

' A sheet or library button: 22 px, 20 px inset each side (the review's 22*Len + 40).
function layoutButtonWidth(label as string) as integer
    return layoutBoxW(label, 22, 20)
end function

' The ruler tick: `| 12:30 PM` measures 146 in the table, so the 96 px box the review found is not the
' only one short; 150 holds the 12-hour form with the pipe.
function layoutTickWidth() as integer
    return 150
end function

' The guide's visible span follows the grid the plate leaves: 1824 - 480 = 1344 px at 8.8 px a minute.
function layoutSpanMin() as integer
    return 152
end function

' The library's rail pitch is derived, never chosen: a 300 px poster, a 34 px heading, a 6 px gap, a
' 68 px two-line caption and an 8 px gap to the next heading.
function layoutRailsPitch() as integer
    return 420
end function

function layoutCaptionWidth() as integer
    return 208
end function

function layoutCaptionHeight() as integer
    return 68
end function
