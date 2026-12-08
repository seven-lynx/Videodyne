' Node builders. Every screen is drawn from these functions, so a theme colour is applied in one
' place and a label's wrap behaviour is the same everywhere.
'
' Roku's system fonts are a fixed set with no size axis, so fontFor() maps the design's pixel sizes onto
' the four families - close enough that the guide, the banner and the sheet share a hierarchy.

function fontFor(px as dynamic) as string
    size = Int(px)
    if size >= 34 then return "font:LargeBoldSystemFont"
    if size >= 27 then return "font:MediumBoldSystemFont"
    if size >= 21 then return "font:MediumSystemFont"
    if size >= 18 then return "font:SmallBoldSystemFont"
    return "font:SmallSystemFont"
end function

' The height one line of this text needs. fontFor() snaps a request onto one of Roku's fixed families,
' so the px a caller passes is not the size that is drawn: a 20px request is rendered at
' SmallBoldSystemFont's own size, which is taller. A box sized from the request then clips the top and
' bottom of every glyph - and two of them stacked collide, which is what the guide's cells did. Each
' band is the family the request lands on plus Roku's leading for one line, so a box at least this tall
' cannot clip. The 34 a 20px request gets is the height the strip's chips already give it on the
' device; the rest follow that one.
function lineFor(px as dynamic) as integer
    size = Int(px)
    if size >= 34 then return 52
    if size >= 27 then return 44
    if size >= 21 then return 42
    if size >= 18 then return 34
    return 30
end function

function mkRect(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, color as dynamic) as object
    node = parent.CreateChild("Rectangle")
    node.translation = [Int(x), Int(y)]
    node.width = Int(w)
    node.height = Int(h)
    node.color = color
    return node
end function

' A filled rectangle with one part of it left unpainted. Roku composites a Video node's picture on a plane
' behind every node in the scene graph, whatever the child order, so an overlay here is a stencil: what it
' paints is what a viewer sees, and the picture shows where nothing is drawn at all. One full-screen
' rectangle is therefore the end of the channel, which is what every screen in this channel had - the
' stream played underneath and the view never opened. A hole is the only thing a Roku offers instead, so
' this draws the rectangle as the bands around `hole`, and only the bands that have size.
sub mkRectAround(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, hole as dynamic, color as dynamic)
    if hole = invalid then
        mkRect(parent, x, y, w, h, color)
        return
    end if
    hx = Int(hole[0])
    hy = Int(hole[1])
    hw = Int(hole[2])
    hh = Int(hole[3])
    if hy > y then mkRect(parent, x, y, w, hy - y, color)
    if hy + hh < y + h then mkRect(parent, x, hy + hh, w, (y + h) - (hy + hh), color)
    if hx > x then mkRect(parent, x, hy, hx - x, hh, color)
    if hx + hw < x + w then mkRect(parent, hx + hw, hy, (x + w) - (hx + hw), hh, color)
end sub

function mkLabel(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, text as string, px as dynamic, color as dynamic) as object
    node = parent.CreateChild("Label")
    node.translation = [Int(x), Int(y)]
    node.width = Int(w)
    node.height = Int(h)
    node.text = text
    node.font = fontFor(px)
    node.color = color
    node.wrap = true
    node.vertAlign = "center"
    node.horizAlign = "left"
    return node
end function

' A label that must stay on one line: the guide's cells and the title strip. `wrap = false` makes Roku
' clip at the node's own width instead of growing a second line over the row below.
function mkLine(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, text as string, px as dynamic, color as dynamic) as object
    node = mkLabel(parent, x, y, w, h, text, px, color)
    node.wrap = false
    return node
end function

function mkPoster(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, uri as string) as object
    node = parent.CreateChild("Poster")
    node.translation = [Int(x), Int(y)]
    node.width = Int(w)
    node.height = Int(h)
    node.loadSync = false
    if uri <> "" then node.uri = uri
    return node
end function

' A one-pixel-ish frame, drawn as four rectangles: SceneGraph's Poster and Label have no border field,
' and a theme's `selLine` is the only outline the guide needs.
sub mkBorder(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, color as dynamic, t as dynamic)
    px = Int(t)
    mkRect(parent, x, y, w, px, color)
    mkRect(parent, x, y + h - px, w, px, color)
    mkRect(parent, x, y, px, h, color)
    mkRect(parent, x + w - px, y, px, h, color)
end sub

' A horizontal bar with its filled fraction: the banner's progress, and the resume bar on a library tile.
sub mkBar(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, fraction as dynamic, track as dynamic, fill as dynamic)
    mkRect(parent, x, y, w, h, track)
    f = fraction
    if f < 0 then f = 0
    if f > 1 then f = 1
    if f > 0 then mkRect(parent, x, y, Int(w * f), h, fill)
end sub

sub clearGroup(group as object)
    if group = invalid then return
    n = group.GetChildCount()
    if n > 0 then group.RemoveChildrenIndex(n, 0)
end sub

sub showGroup(group as object, on as boolean)
    if group = invalid then return
    group.visible = on
end sub
