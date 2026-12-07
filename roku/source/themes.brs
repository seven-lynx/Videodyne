' The nine themes, field for field with the web UI's palettes and android/.../Themes.kt, so a Roku in
' the room matches whatever was picked in the browser. The themes are a client-side table in every
' client - there is no route that serves a palette - which is why this file exists at all (plan D6/Q3).
'
' Colours are 0xRRGGBBAA, the shape a SceneGraph `color` field takes. `flat` is the two Satellite looks:
' square boxes with gaps and the whole channel plate highlighted. `previewRight` puts the picture on the
' right of the header with a title strip above it, as those two themes do on the TV app.

function themeList() as object
    return [
        {
            id: "classic", label: "Classic", flat: false, previewRight: false
            bg: &h050B2AFF, top1: &h10248AFF, top2: &h050B2AFF, frame: &h5F7BDCFF
            cell: &h1A3A9CFF, cell2: &h0F2778FF, past: &h0B1A52FF
            sel: &hFFD400FF, selTxt: &h101A50FF, selLine: &hFFFFFFFF
            txt: &hEAF1FFFF, dim: &h8FA4E0FF, accent: &h3FD0FFFF, head: &h08155EFF
            chan1: &h14308FFF, chan2: &h0D2070FF, play1: &h1D7A3CFF, play2: &h135A2CFF
            now: &hFF4D4DFF, panel: &h0A1856FF, rulerTxt: &h8FA4E0FF
        }
        {
            id: "vintage", label: "Vintage", flat: false, previewRight: false
            bg: &h1B110AFF, top1: &h4A2C14FF, top2: &h1B110AFF, frame: &hB98A4AFF
            cell: &h8A5226FF, cell2: &h64391AFF, past: &h3A2412FF
            sel: &hF3D9A0FF, selTxt: &h3A1F08FF, selLine: &hFFF3D0FF
            txt: &hF6E7C8FF, dim: &hCFAE7CFF, accent: &hE9A64FFF, head: &h2E1C0EFF
            chan1: &h6B3F1CFF, chan2: &h4E2B12FF, play1: &h7D8F3AFF, play2: &h5C6B28FF
            now: &hFF6A3DFF, panel: &h2F1D0EFF, rulerTxt: &hCFAE7CFF
        }
        {
            id: "90s", label: "90s", flat: false, previewRight: false
            bg: &h12082BFF, top1: &h3A0CA3FF, top2: &h12082BFF, frame: &hFF4FD8FF
            cell: &h0AA3B5FF, cell2: &h07707FFF, past: &h1B1A4AFF
            sel: &hFFF200FF, selTxt: &h2B0A5EFF, selLine: &hFF4FD8FF
            txt: &hFFFFFFFF, dim: &hC7B5FFFF, accent: &h00F0FFFF, head: &h230A5AFF
            chan1: &hD4249FFF, chan2: &h8A1A87FF, play1: &h00B36BFF, play2: &h008A52FF
            now: &hFFF200FF, panel: &h220B57FF, rulerTxt: &hC7B5FFFF
        }
        {
            id: "modern", label: "Modern", flat: false, previewRight: false
            bg: &h0E0F13FF, top1: &h14151BFF, top2: &h14151BFF, frame: &h2F3340FF
            cell: &h22252FFF, cell2: &h1D2029FF, past: &h13141AFF
            sel: &h4C8DFFFF, selTxt: &hFFFFFFFF, selLine: &hA8C6FFFF
            txt: &hE8EAF0FF, dim: &h8B90A0FF, accent: &h4C8DFFFF, head: &h14151BFF
            chan1: &h1A1C24FF, chan2: &h1A1C24FF, play1: &h1D3B2BFF, play2: &h1D3B2BFF
            now: &hFF5A5AFF, panel: &h171920FF, rulerTxt: &h8B90A0FF
        }
        {
            id: "aero", label: "Aero", flat: false, previewRight: false
            bg: &h0B3A5EFF, top1: &h8FD3F7FF, top2: &h0E4A78FF, frame: &hD4EEFCFF
            cell: &h63B9ECFF, cell2: &h2A86C1FF, past: &h195079FF
            sel: &hFFF0A0FF, selTxt: &h12354FFF, selLine: &hFFFFFFFF
            txt: &hFFFFFFFF, dim: &hD3EBFAFF, accent: &hB6F3FFFF, head: &h1F70ACFF
            chan1: &h4AA6DDFF, chan2: &h1F73ABFF, play1: &h62C462FF, play2: &h3B8D3BFF
            now: &hFF7043FF, panel: &h12527FFF, rulerTxt: &hD3EBFAFF
        }
        {
            id: "teletext", label: "Teletext", flat: false, previewRight: false
            bg: &h000000FF, top1: &h000000FF, top2: &h000000FF, frame: &hFFFFFFFF
            cell: &h0000C8FF, cell2: &h0000C8FF, past: &h000000FF
            sel: &hFFFF00FF, selTxt: &h000000FF, selLine: &h00FFFFFF
            txt: &hFFFFFFFF, dim: &h00FFFFFF, accent: &h00FF00FF, head: &h000000FF
            chan1: &h000000FF, chan2: &h000000FF, play1: &h008000FF, play2: &h008000FF
            now: &hFF0000FF, panel: &h000000FF, rulerTxt: &h00FFFFFF
        }
        {
            id: "satellite", label: "Satellite (classic)", flat: true, previewRight: true
            bg: &hC4D8F2FF, top1: &h202A85FF, top2: &h141C66FF, frame: &hFFFFFFFF
            cell: &h1C3DB3FF, cell2: &h1C3DB3FF, past: &h14267AFF
            sel: &hFFD90FFF, selTxt: &h000000FF, selLine: &hFFFFFFFF
            txt: &hFFFFFFFF, dim: &hC9D7FBFF, accent: &hFFD90FFF, head: &hD9E6F9FF
            chan1: &h1C3DB3FF, chan2: &h1C3DB3FF, play1: &h12A150FF, play2: &h12A150FF
            now: &hE8262AFF, panel: &h141C66FF, rulerTxt: &h1B2478FF
        }
        {
            id: "satellite-hd", label: "Satellite HD", flat: true, previewRight: true
            bg: &h0C2C70FF, top1: &h143F96FF, top2: &h0C2C70FF, frame: &hCFE2FFFF
            cell: &h3D84D8FF, cell2: &h2A63B6FF, past: &h17428CFF
            sel: &hFFD84AFF, selTxt: &h101A40FF, selLine: &hFFFFFFFF
            txt: &hFFFFFFFF, dim: &hB8D0F5FF, accent: &hFFD84AFF, head: &h0A2158FF
            chan1: &h1F5FBDFF, chan2: &h1A4FA0FF, play1: &h2AA05AFF, play2: &h1D7A43FF
            now: &hFF5A4DFF, panel: &h0F326FFF, rulerTxt: &hB8D0F5FF
        }
        {
            id: "synthwave", label: "Synthwave", flat: false, previewRight: false
            bg: &h0B021DFF, top1: &h34095FFF, top2: &h0B021DFF, frame: &hFF2A6DFF
            cell: &h3A1A7AFF, cell2: &h24104FFF, past: &h150A33FF
            sel: &hFF2A6DFF, selTxt: &hFFFFFFFF, selLine: &h05D9E8FF
            txt: &hF3E9FFFF, dim: &hA98FE0FF, accent: &h05D9E8FF, head: &h1A0B42FF
            chan1: &h4B1A99FF, chan2: &h2D0F66FF, play1: &h0A8F6AFF, play2: &h07684EFF
            now: &h05D9E8FF, panel: &h1A0B42FF, rulerTxt: &hA98FE0FF
        }
    ]
end function

' The theme a stored id names, or the first one - a registry that survived a theme being renamed must
' not leave the channel unable to draw.
function themeById(id as string) as object
    list = themeList()
    for each t in list
        if t.id = id then return t
    end for
    return list[0]
end function

' The next theme in the table's own order, which is the order the settings row cycles.
function themeAfter(id as string) as object
    list = themeList()
    for i = 0 to list.Count() - 1
        if list[i].id = id then return list[(i + 1) mod list.Count()]
    end for
    return list[0]
end function
