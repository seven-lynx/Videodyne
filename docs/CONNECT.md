# Watching from anywhere, step by step

This is the short version, written for someone who has never forwarded a port. It ends with your own
channels playing on a phone that is on mobile data.

[REMOTE.md](REMOTE.md) is the reference behind this page: the five routes, what each one exposes, and how
to tune a channel for a phone. [ENVIRONMENT.md](ENVIRONMENT.md) section *Exposure* names the free ways to
get a certificate. Go there when a step here is not enough; nothing is repeated between the two pages.

## What you need

| Thing | Why |
|---|---|
| Videodyne running on something that stays on | [STARTER.md](STARTER.md) has the first run, [OPERATIONS.md](OPERATIONS.md) the everyday one |
| An Android phone or Android TV box | the app is built from this repository, and step 7 installs it |
| A browser on the same network | every setting below is on the Setup pages |
| A router login, or a VPN or tunnel account | step 3 picks one of them; steps 1 and 2 need neither |

Three words come up throughout, and one of them is a trap:

- **LAN** - your own network: the wifi in the house. Its addresses look like `192.168.1.110`.
- **WAN**, "from outside", "over the internet" - everything else, including a phone on mobile data.
- **Port** - a numbered door on a machine. Videodyne's is `8080` on a workstation and `8420` in the
  container, and the number after the colon is the one to type: `192.168.1.110:8420`.

## 1. Prove it at home first

Do not start with the internet. A problem you solve on the sofa is a problem you can see.

1. Find the address. In Videodyne open **Setup > Access**: it lists every address this server answers
   on, with the port already on it. On a workstation that is usually `http://<machine-name>:8080`, in the
   container `http://<machine-name>:8420`.
2. Open that address in a browser **on another device on the same wifi** - a phone is perfect. If the
   guide appears, other devices can already reach the server.
3. If it does not, the server is listening to itself only. Fix it here, once:
   - **Container**: nothing to do. The image already listens on every interface.
   - **`npm start` on a workstation**:
     ```powershell
     $env:VIDEODYNE_HOST = '0.0.0.0'
     npm start
     ```
   - **The desktop app**: open the **Videodyne** menu and tick **Let other devices connect** (the first-run
     wizard asks the same question, and the tray carries it too), then allow the Windows firewall prompt
     **on private networks**. Setup > Access then says which address answered, or that the firewall is
     what is blocking it.
4. Write down the address that worked. Step 8 types it again.

## 2. Give it a password

A server on the open internet with no password is a public server. Do this before the internet can reach
it, not after.

**Setup > Access**: set a password (four characters is the minimum, and not a target). The
page then shows an **access key** - the long string an app uses instead of logging in. You will not have to
type it: step 8 pairs the app with eight characters from the Access screen instead.

## 3. Decide how the internet reaches it

There is no single way, because homes differ. Two questions decide it:

| Question | Where the answer is | If the answer is... |
|---|---|---|
| Does your provider give you a real address you can open a door on? | **Setup > Access**, the public address row, and whether it says carrier-grade | carrier-grade, or you cannot open a port: take **B** or **A** |
| Will the people watching install an app once? | your household | yes: **A** is the least work; no: **B** |

| Door | What you do | What it costs | What breaks |
|---|---|---|---|
| **A - a VPN** (Tailscale, WireGuard) | install the VPN on the machine running the server and on every phone, and sign both in to the same network | everyone watching installs an app | the VPN is down, or someone is not signed in |
| **B - a tunnel** (Cloudflare Tunnel, ngrok) | run the tunnel with `http://127.0.0.1:8080` as its target on a workstation (`http://127.0.0.1:8420` for the container) - whatever address and port the server bound in step 1 - and take the hostname it hands back | every byte passes through a third party, and the hostname is public to anyone who learns it | a provider outage is your outage |
| **C - a port forward** | forward one port at the router to this machine, and put a certificate in front of it (step 4) | a port open to the internet, so the password is doing real work | your address changes, or the certificate is not renewed |
| **E - a relay you rent** | give the name an `A` record beside its `AAAA` one, and forward the relay's `8443` to this machine over a tunnel this machine dials out - [REMOTE.md](REMOTE.md) *Route E* has the two config files | a small monthly bill, one more machine to keep alive, and a client on the machine at home | the relay or its tunnel is down, and every viewer whose network has no IPv6 goes with it |

**A** needs no certificate: the tunnel or the VPN already encrypts the connection, and the app accepts
plain `http` on an address it recognizes as your own network - including a VPN address such as
`100.x.y.z`. **B** gives you `https` because the provider terminates it. **C** and **E** are the doors
where you own the certificate, and **E** is the one that leaves the address a tester already holds alone.

**B**, **C** and **E** all look "outside your network" to the phone app, so all three are `https`, and
each needs step 8's address typed exactly as the provider or your router shows it.

## 4. Get a certificate (door C)

A tunnel hands you one: nothing to do, go to step 5.

For a port forward, the certificate has to name **the address the phone will type**. The three that cost
nothing are in [ENVIRONMENT.md](ENVIRONMENT.md) section *Exposure*: a name renewed over `dns-01`, an IP
certificate (short-lived, so its renewal must be scheduled), or a tunnel instead. Pick one there and end
up with two files:

- `cert.pem` - the certificate, with any chain it came with
- `key.pem` - its private key

Where those come from is the provider's or the certificate client's business, so this page does not invent
a command for it. What matters is that the certificate names the address the phone types, and that the
server can read both files.

On a desktop install, **Open the tls folder** on **Setup ▸ Access** makes that folder and reveals it in
Explorer, so the pair can be dropped where the switch already looks; **Choose…** beside each path points the
app at a pair kept somewhere else.

## 5. Hand the two files to the server

Set two paths and restart it:

| Where it runs | How |
|---|---|
| Container | in your `.env`, or however you pass variables to the container: `VIDEODYNE_TLS_CERT=/config/tls/cert.pem` and `VIDEODYNE_TLS_KEY=/config/tls/key.pem`, both pointing inside the `/config` volume you mounted |
| `npm start` on a workstation | the same two lines in `.env`, then `node --env-file=.env src/server.js` |
| The desktop app | **Setup ▸ Access**: tick **Serve HTTPS too**, pick the two files with **Choose…** (they default to `cert.pem` and `key.pem` in the profile's `tls` folder - on Windows `%APPDATA%\videodyne-desktop\tls`), and the app restarts the server it supervises so the second listener is its own |

The server then answers HTTPS on `VIDEODYNE_TLS_PORT` (8443 unless you set another) **beside** the plain
port - it does not replace it, because the TVs, the desktop window and the web guide keep using plain
`http` on your own network. A pair that is missing, unreadable or does not match its certificate stops the
boot with the file's path in the message, rather than leaving you quietly on cleartext.

Look at **Setup > Access** again: it now says whether TLS is on, the name the certificate is for, and how
many days it has left. Fix a negative day count here; a phone will refuse a certificate that a browser
might let you click past.

## 6. Open the door

- **Door C, TLS in the server**: forward `8443` (or your `VIDEODYNE_TLS_PORT`) at the router to this
  machine. The phone reaches it at `<your-name>:8443`, and step 8 is where that gets typed.
- **Door C, behind a proxy** (Caddy, Nginx Proxy Manager): forward `443` to the proxy, and let the proxy
  answer for `<your-name>` while passing `X-Forwarded-Proto` and `X-Forwarded-Host` through.
  [REMOTE.md](REMOTE.md) section 3 *Route C* has the three-line Caddy config and why those two headers
  matter.
- **Door B**: nothing to forward. The tunnel dials out from the machine.
- **Door A**: nothing to forward either.

Do not also open `8080` or `8420` to the internet. That is the plaintext door, and the point of this step
is that the internet only ever meets the encrypted one.

## 7. Put the app on the phone

This repository publishes desktop installers, not APKs, so build it once - one command, and it needs the
Android SDK - or ask whoever runs the server for the file.

```powershell
cd android
.\gradlew.bat :app:assemblePhoneDebug
```

That writes `android/app/build/outputs/apk/phone/debug/app-phone-debug.apk`. Copy it to the phone (a USB
cable, or any file-transfer app), tap it, and allow "install unknown apps" for the app you opened it with
when Android asks. It needs Android 7.1 or newer.

The TV build is the same source with a remote-first guide: `:app:assembleTvDebug`. It installs on an
Android TV or Fire TV box, not on a phone, so use the phone build for this page.

## 8. Pair the app

Open the app. With no server remembered, the first start opens its settings screen; a viewer who leaves it
without an address is not asked again, and the next start opens the guide. **Settings** in the bar (phone)
or the toolbar's settings row (TV) opens the same screen deliberately.

1. On the server: **Setup > Access > Pair a device**. It shows the address to use and eight characters,
   and counts down the five minutes they are good for.
2. In the app: put the address in **Server address**, the eight characters in **PIN from the server's
   screen**, and press **Pair this device**.

Case, spaces and the dash do not matter: `k7m3-qr9x` and `K7M3QR9X` are the same PIN. The characters come
from `2`-`9` and the letters other than `I`, `O`, `L` and `U`, so no glyph can be misread as another, and
one outside that set is refused by name rather than guessed at. The PIN is spent by the first device that
types it.

What the app ends up holding is a key of its own, and the pairing is a row in **Setup > Access > Paired
devices** - named, dated, and removed on its own. **Make a new access key** still un-pairs every device,
because it closes every row at once.

What can go wrong says which it was:

| What the screen says | What it means |
|---|---|
| "Type the PIN the server is showing" / "A PIN is 8 characters" | the field is empty or short |
| "\"0\" cannot be in a PIN..." | a character the alphabet does not contain: `0`, `1`, `I`, `O`, `L`, `U` |
| "No pairing is open, or that PIN is not the one on the screen" | the app read `401`: the five minutes ran out, the PIN was already spent, or a glyph was misread - press **Pair a device** again |
| "This server has no password..." | the app read `409`: pairing hands out the access key, and there is none yet - step 2 |
| "Too many attempts from this device..." | the app read `429`: eleven tries in a minute, so wait one out |

The address is still typed by hand, and the five ways it goes wrong are the same five the app names:

The port is part of the address, and the card above hands you an address that already carries it. Type that
one. A name typed without a port - `videodyne.example.com` on its own - is tried at the encrypted door
`8443` and then the plain `8420`, so it reaches a server that holds either, at the price of one connection
that is refused first; a port you type is the only one tried, because you have already said which door it is.

| What the screen says | What it means |
|---|---|
| "...won't stream to it unencrypted..." | you typed `http://` in front of an internet address: drop the scheme and let the app choose `https` |
| "The certificate at ... isn't one this device trusts" | the certificate is for another name, is self-signed, or has expired: step 4 |
| "...answered, but not with Videodyne's API" | something else answered - a router page, or the wrong port |
| "The name ... couldn't be looked up on this network" | the name has no address this network can resolve: check the spelling, or step 3, Route E |
| "...didn't answer" | no route: the bind (step 1), the door (step 6), or a VPN that is not connected |

One more sentence exists for an address that is neither: `ftp://` or `rtsp://` is refused rather than
guessed at, because the key would travel to something that is not Videodyne.

An access key pasted by hand still works - it is behind **Or enter an access key by hand** on the app's
settings screen, along with the old "This server is password protected..." sentence when it is wrong.

## 9. Make it comfortable on mobile data

Away from home the limit is usually your **upload**, and one setting decides what a channel costs.

| `streamHeight` | Ceiling | Roughly, per hour |
|---|---|---|
| 480 | 1500 kbit/s | 0.7 GB |
| 576 | 2000 kbit/s | 0.9 GB |
| 720 | 3000 kbit/s | 1.35 GB |
| 1080 | 6000 kbit/s | 2.7 GB |

Three things look like faults and are not:

- **Viewers share one encoder.** Everyone watching a channel pulls the same stream, so a second viewer
  costs upload and no extra processor. Two people on *different* channels cost two encoders and twice the
  upload.
- **A change waits for the channel.** `streamHeight` applies the next time a channel starts; one that
  already has a viewer keeps its encoder until the last viewer leaves.
- **You will be a few seconds behind live.** Segments are four seconds and the playlist advertises six, so
  a tune-in takes a moment. That is the pause window doing its job, and a picture that drifts - a slow
  minute on the upload, a phone paused for a while - is pulled back to within 24 seconds of the edge. A
  pause is held for you by the server, which keeps the channel for your pause buffer (ten minutes by
  default), so the pause is still there when you come back even if the phone sleeps in between.

## 10. When it does not work

| What happens | Most likely cause | Where |
|---|---|---|
| the phone cannot connect at all, even at home | the bind is still loopback | step 1, and `host` in `GET /api/status` |
| the page loads but every panel is empty | no access key in this client, so the API answered `401` | step 2's key, step 8 |
| it works on wifi and not on mobile data | no route from the internet | step 3 |
| it plays, then stalls or drops every few seconds | upload is below the bitrate ceiling | lower `streamHeight`, step 9 |
| the certificate error names a different name | the certificate is for the public name, and the phone typed the LAN address | type the public name, or use the LAN address on plain `http` while you are at home |
| the address was typed with no port and nothing answered | this server holds `8420` and `8443`, never `443` or `80` | type the address the pairing card shows, port and all, or set your proxy to `8443` - the app tries both doors before it gives up |
| a channel stops a few seconds after the last viewer leaves | that is the server shutting the encoder down, not an error | step 9, the third bullet |

## Handing a tester a build

A build made for someone testing for you arrives already knowing the server: it carries the address and the
access key, so the tester installs it and the guide is on the screen with nothing typed.

| What to hand over | Where it comes from |
|---|---|
| `app-phone-beta.apk` | `cd android; .\gradlew.bat :app:assemblePhoneBeta`, with the four keystore properties - [CLIENTS.md](CLIENTS.md) has the row |
| `app-tv-beta.apk` | `:app:assembleTvBeta`, the same four properties |
| `roku-beta.zip` | a staging copy of `roku/` - [roku/README.md](../roku/README.md), *Handing a tester a build* |

Two properties fill the build's pair, `-PvideodyneServer=https://<your-name>:8443` and
`-PvideodyneKey=<the access key>`, and two more sign it with your keystore. With none of the four the
build still runs and holds nothing; with the pair and no keystore the APK comes out unsigned, which a device
refuses to install - so all four are what make a build a tester can hold. The first two alone are enough to
follow what the build does, and the next beta signed with the same keystore updates over the one already on
the device.

Three rules the build follows, and each one is something to tell the tester:

- **Only the `beta` type holds the pair.** A `debug` or `release` build holds two empty strings, so the
  beta build is the one to hand out and the one to rebuild when the address changes.
- **What the tester stores wins, even when they store nothing.** An address typed on the settings screen
  replaces the baked one, and clearing it leaves it empty on purpose: the baked address does not come back,
  because a server somebody forgot has to stay forgotten. The Roku's **Settings ▸ Forget this server and
  its key** follows the same rule.
- **The package is not a secret.** The address and the key sit in the APK as strings, and on every URL the
  Roku asks for as `?key=`, so anyone holding the file can read them. Hand it to testers you can name, keep
  it off a public link, and **Setup > Access > Paired devices** removes a tester's own row when they are done
  - or **Make a new access key** closes every row at once.

Then there is nothing to talk them through: the channel or the app opens on the guide. A guide that does
not appear is step 10's table, or a build made with the wrong address.

### Does their network carry IPv6?

The address the build carries is the encrypted door of step 6, `<your-name>:8443`, and that door answers over
IPv6 as well as over IPv4: where the IPv4 side sits behind carrier-grade NAT or a port the provider will not
open, the IPv6 path is the one that still reaches it. So a single question - does their network carry IPv6 -
decides whether the build works where the tester actually is, before anything is installed.

Ask them to run it in PowerShell on Windows 10 or 11, or in `cmd`, Linux or macOS. The `.exe` matters on
Windows, because `curl` alone in PowerShell 5.1 is a different command (`Invoke-WebRequest`); on `cmd`,
Linux and macOS, drop it and the rest is the same line.

```powershell
curl.exe -6 -s -I https://ipv6.google.com
```

`HTTP/1.1 200 OK` (or `HTTP/2 200`) is a yes. A `(6)` or `(7)` line from `curl` is a no, and `-6` is what
makes the question about IPv6 rather than about the internet.

**When the answer is no**, there are two doors, and they differ in what has to be rebuilt.

- **Door B, a tunnel** (step 3): the provider terminates TLS and the name the tester types is the
  provider's own, so the beta has to be built again with that name, because a beta is made per address.
  Pick a provider that will carry video - the most common one refuses it, as [REMOTE.md](REMOTE.md)
  *Route B* says.
- **Door E, a relay you own** (step 3): the name gains an `A` record beside its `AAAA`, a small rented
  server forwards `8443` to this machine over a tunnel it dials out, and the certificate stays where it
  already is. The address in the APK does not change, so the build the tester already holds keeps
  working.

Door E costs a small monthly bill for a machine that does nothing but forward bytes;
[REMOTE.md](REMOTE.md) *Route E* has the arithmetic, the two config files, and the one step that undoes it.

## Where the depth lives

| Want to know | Read |
|---|---|
| the five routes, what each exposes, and the Caddy config | [REMOTE.md](REMOTE.md) |
| which variables exist, and the three free certificates | [ENVIRONMENT.md](ENVIRONMENT.md) |
| every setting and its default | [SETTINGS.md](SETTINGS.md) |
| what each client calls on the server | [CLIENTS.md](CLIENTS.md) |
| the routes themselves, for a script or an IPTV player | [API.md](API.md) |



