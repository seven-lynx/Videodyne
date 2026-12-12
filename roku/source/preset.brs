' ---- what a build already knows ---------------------------------------------
'
' A channel is handed to a tester with the server in it (plan `90-beta`, D2/D5). apiSetting() asks this
' file before it answers empty, so a fresh install opens on the guide with nothing typed - and because the
' registry is asked first, an address a viewer typed still wins, and an address a viewer forgot stays
' forgotten (apiForget() writes an empty value rather than deleting the name).
'
' The copy in this tree answers empty on purpose: the address and the key belong to the owner and to a
' tester group, and a repository is not where they live. A staging copy of `roku/` fills the two returns
' before the zip is built, which is the only difference between the channel here and the one handed over.

function presetServer() as string
    return ""
end function

function presetKey() as string
    return ""
end function
