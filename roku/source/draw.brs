' Node builders. Every screen is drawn from these six functions, so a theme colour is applied in one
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

function mkRect(parent as object, x as dynamic, y as dynamic, w as dynamic, h as dynamic, color as dynamic) as object
    node = parent.CreateChild("Rectangle")
    node.translation = [Int(x), Int(y)]
    node.width = Int(w)
    node.height = Int(h)
    node.color = color
    return node
end function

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
