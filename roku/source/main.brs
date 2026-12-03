' The channel's main thread: one screen, one scene, and then nothing but waiting.
'
' A Roku channel has exactly one roSGScreen. Every other screen is a Scene node under MainScene, which
' is why the player is a component of this same screen and not a second CreateScene() call.

sub Main(args as dynamic)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    screen.CreateScene("MainScene")
    screen.show()
    while true
        msg = wait(0, port)
        if type(msg) = "roSGScreenEvent" and msg.isScreenClosed() then return
    end while
end sub
