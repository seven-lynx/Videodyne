' The settings screen, drawn: a title, the rows with the cursor on one, and the sentence that says what
' just happened. A heading is text, not a control, so the cursor walks past it (settings.brs).

sub renderSettings()
    g = m.settingsLayer
    if g = invalid then return
    clearGroup(g)
    t = m.theme
    mkRect(g, 0, 0, 1920, 1080, t.bg)
    mkLine(g, 96, 28, 900, 48, "Settings", 34, t.txt)
    mkLine(g, 96, 76, 1728, 28, "These sit beside the videodyne web UI: the server's own switches are the same ones, for every screen.", 18, t.dim)
    rows = settingsRows()
    if rows.Count() = 0 then return
    visible = 11
    lastRow = rows.Count() - visible
    if lastRow < 0 then lastRow = 0
    first = clampInt(m.setIdx - 4, 0, lastRow)
    y = 128
    for i = 0 to visible - 1
        idx = first + i
        if idx >= rows.Count() then exit for
        row = rows[idx]
        rowY = y + i * 66
        if row.kind = "heading" then
            mkLine(g, 96, rowY + 10, 1728, 34, row.label, 22, t.accent)
        else
            on = idx = m.setIdx
            if on then
                mkRect(g, 88, rowY, 1744, 58, t.cell)
                mkBorder(g, 88, rowY, 1744, 58, t.selLine, 3)
            end if
            nameColor = t.txt
            if on then nameColor = t.selTxt
            mkLine(g, 112, rowY, 1180, 58, row.label, 22, nameColor)
            if row.value <> "" then
                valueColor = t.accent
                if on then valueColor = t.selTxt
                mkLine(g, 1320, rowY, 480, 58, row.value, 22, valueColor)
            end if
        end if
    end for
    hint = "Up / Down a row  -  OK changes it  -  Back leaves"
    if m.settingsNote <> "" then hint = m.settingsNote
    mkLine(g, 96, 930, 1728, 30, hint, 18, t.dim)
    mkLine(g, 96, 966, 1728, 30, "Theme, fullscreen, the server's switches, a rescan, the address, the key and a PIN all live here.", 18, t.dim)
end sub
