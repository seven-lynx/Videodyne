' Small helpers the whole channel shares: clock text, durations, and the one place a number becomes a
' string. BrightScript has no string interpolation and Str() puts a leading space on a positive number,
' so every label would otherwise carry its own copy of that bug.

function pad2(n as dynamic) as string
    v = Int(n)
    if v < 10 then return "0" + v.ToStr()
    return v.ToStr()
end function

' An hour and a minute -> "h:mm AM/PM", the pattern every clock on this channel draws. The device's own
' 24-hour setting is not read anywhere: a television set to it drew "17:30" on the guide's ruler, in its
' header and on the banner (build 39), and a viewer reads the clock the channel shows, not the one the box
' was set to. The hour has no leading zero, the minute always does, and the suffix comes from the hour itself
' so that 12 is noon and midnight rather than 0.
function clockLabel(hour24 as dynamic, minute as dynamic) as string
    h = Int(hour24)
    m = Int(minute)
    if h < 0 then h = 0
    if h > 23 then h = 23
    if m < 0 then m = 0
    if m > 59 then m = 59
    suffix = "AM"
    if h >= 12 then suffix = "PM"
    if h > 12 then h = h - 12
    if h = 0 then h = 12
    return h.ToStr() + ":" + pad2(m) + " " + suffix
end function

' Epoch seconds -> "h:mm AM/PM" in the device's own zone.
function clockText(sec as dynamic) as string
    dt = CreateObject("roDateTime")
    dt.FromSeconds(Int(sec))
    dt.ToLocalTime()
    return clockLabel(dt.GetHours(), dt.GetMinutes())
end function

' Epoch seconds -> "h:mm AM/PM-h:mm AM/PM".
function spanText(startSec as dynamic, endSec as dynamic) as string
    return clockText(startSec) + "-" + clockText(endSec)
end function

' Seconds -> "2:05", or "1:02:03" past the hour.
function durText(sec as dynamic) as string
    t = Int(sec)
    if t < 0 then t = 0
    h = Int(t / 3600)
    m = Int((t - h * 3600) / 60)
    s = t - h * 3600 - m * 60
    if h > 0 then return h.ToStr() + ":" + pad2(m) + ":" + pad2(s)
    return m.ToStr() + ":" + pad2(s)
end function

' A double as text with no leading space and no trailing zeroes: 8.7 -> "8.7", 8 -> "8".
function numText(n as dynamic) as string
    v = n
    if v = 0 then return "0"
    whole = Int(v)
    part = Int((v - whole) * 10 + 0.5)
    if part >= 10 then return (whole + 1).ToStr()
    if part = 0 then return whole.ToStr()
    return whole.ToStr() + "." + part.ToStr()
end function

' Whole minutes left in a programme, never less than one while it is still on: "3 min left" beats
' "0 min left" for the viewer, and the banner says the same thing every client says.
function minsLeft(endSec as dynamic, atSec as dynamic) as dynamic
    left = Int((endSec - atSec) / 60.0 + 0.9999)
    if left < 1 then left = 1
    return left
end function

' The device's own seconds. The guide runs on the server's clock (guide.brs syncs it); this one is only
' for a banner deadline, where a second of drift changes nothing.
function localSeconds() as dynamic
    return CreateObject("roDateTime").AsSeconds()
end function

' Anything the server may send as null, absent or a number, as a string a label can take.
function textOf(v as dynamic) as string
    if v = invalid then return ""
    t = type(v)
    if t = "String" or t = "roString" then return v.Trim()
    if t = "Integer" or t = "LongInteger" then return v.ToStr()
    if t = "Float" or t = "Double" then return numText(v)
    if t = "roArray" then
        out = ""
        for each item in v
            s = textOf(item)
            if s <> "" then
                if out <> "" then out = out + ", "
                out = out + s
            end if
        end for
        return out
    end if
    return ""
end function

function clampInt(v as dynamic, lo as dynamic, hi as dynamic) as dynamic
    if v < lo then return lo
    if v > hi then return hi
    return v
end function

' A field of an associative array, or a default when the key is absent - the shape every JSON read uses.
function fieldOf(obj as dynamic, name as string, fallback as dynamic) as dynamic
    if obj = invalid then return fallback
    if type(obj) <> "roAssociativeArray" then return fallback
    if obj.DoesExist(name) = false then return fallback
    v = obj[name]
    if v = invalid then return fallback
    return v
end function

' Whether a list holds a value. roArray has no IndexOf - ifArray is Peek, Pop, Push, Shift, Unshift,
' Delete, Count, Clear, Append, and the join, size, sort and slice interfaces it also implements add no
' membership call - so a member the component does not have is a runtime throw no compiler sees, on a
' screen that then shows nothing and says nothing about why. This is the one place that asks the
' question, and it answers false for what is not a list at all rather than throwing on it.
function listHas(list as dynamic, want as string) as boolean
    if type(list) <> "roArray" then return false
    for each item in list
        if textOf(item) = want then return true
    end for
    return false
end function

' Where a caught BrightScript error was thrown, as "view_library.brs(212)" a label can carry.
'
' A catch on the device is not the associative array this file used to read: its members are `number`,
' `message`, `backtrace`, `rethrown`, `severity`, `internal`, `calledFunction` and `rethrow`, and the
' backtrace is an roArray of frames - `filename`, `function` and `line_number` - the frame that caught the
' error first and the line that threw last. The error's own `file` and `line` are kept as the fallback for a
' shape that carries them. Empty when it names neither, so a note never ends in a bare "at ".
function errorWhere(e as dynamic) as string
    frame = errorFrame(fieldOf(e, "backtrace", ""))
    if frame <> "" then return frame
    file = textOf(fieldOf(e, "file", ""))
    if file = "" then return ""
    return file.Replace("pkg:/source/", "") + "(" + textOf(fieldOf(e, "line", "")) + ")"
end function

' The frame a backtrace names, as a path a person can open. On the device it is an roArray ordered
' outermost first, so the INNERMOST one - the last entry, the line that threw - is the one answered, as
' `layout.brs(140)`: `pkg:/source/` dropped, and a `components/` frame kept whole because that is a path in
' the package. A string backtrace is still read the way this file first read it - the first `pkg:/` up to
' the `)` that closes the line number - so a shape from an older build or a test answers as it did.
function errorFrame(backtrace as dynamic) as string
    if type(backtrace) = "roArray" then
        if backtrace.Count() = 0 then return ""
        innermost = backtrace[backtrace.Count() - 1]
        return utilFrame(textOf(fieldOf(innermost, "filename", "")), textOf(fieldOf(innermost, "line_number", "")))
    end if
    bt = textOf(backtrace)
    at = Instr(1, bt, "pkg:/")
    if at = 0 then return ""
    rest = Mid(bt, at + 5)
    cut = Instr(1, rest, ")")
    if cut = 0 then return ""
    frame = Left(rest, cut)
    if Len(frame) = 0 or Len(frame) > 60 then return ""
    return frame.Replace("source/", "")
end function

' One frame as "layout.brs(140)" from the two members the box puts on it, or "" when it names no file - so a
' sentence never ends in a bare " at ". `pkg:/source/` is what a viewer cannot open and what every reader of
' this line drops, so it is dropped here once rather than in each caller.
function utilFrame(file as string, line as string) as string
    ' `filename` is an roString on the box, and `Replace()` is a string function a plain `String()` does not
    ' carry, so the value is read once and replaced once.
    path = textOf(file)
    if path = "" then return ""
    path = path.Replace("pkg:/source/", "")
    if path = "" then return ""
    return path + "(" + textOf(line) + ")"
end function

' The text a caught error carries, from whichever key holds it: `message` on the device, and the same
' reason under the older `err`/`text` names a test or a different shape may hand over. A member read of a
' key a catch does not have answers invalid, so each read is safe and the first non-empty one wins.
function errorOf(e as dynamic) as string
    said = textOf(fieldOf(e, "message", ""))
    if said <> "" then return said
    said = textOf(fieldOf(e, "err", ""))
    if said <> "" then return said
    return textOf(fieldOf(e, "text", ""))
end function

' What a caught error says, and where it was thrown, on one line a note can carry: "Member function not
' found in BrightScript Component or interface. (RuntimeError) at api.brs(207)". Empty when the error
' names neither, so a caller never ends its sentence on a bare " at ".
function errorText(e as dynamic) as string
    said = errorOf(e).Trim()
    where = errorWhere(e)
    if said = "" then return where
    if where = "" then return said
    return said + " at " + where
end function

