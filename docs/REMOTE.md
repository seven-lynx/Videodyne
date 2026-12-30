# Watching away from home

The server is designed for a home network, and two of its defaults say so: it binds loopback only, and
it has no login. Both are right for a television in the next room and both are wrong for a phone on a
train, so getting it out of the house means changing two things and choosing a third.

This page covers the three layers, five routes, and what each route exposes. It is about **reaching**
the server; where the media comes from is a different question, answered in
[FEATURES.md](FEATURES.md) and the README's *Folders or a media server?* section.

For a first time through, [CONNECT.md](CONNECT.md) is the numbered beginner version of this page: ten
steps from the sofa to a phone on mobile data. This page is the reference it points back to.

## 1. The three layers

All three have to be right, and they fail differently, so it helps to know which one is wrong.

| Layer | What it decides | Where it is set |
|---|---|---|
| **Bind** | whether the server can be reached from another machine at all | `VIDEODYNE_HOST` (`src/config.js:100`), loopback by default |
| **Reach** | whether that machine is your home network or the internet | your router, a VPN, or a tunnel - nothing in this repository |
| **Lock** | who may read the guide and watch a channel | Setup > Access (`src/auth.js:128-137`) |

The first one is a knob, the second is your network, and the third is the only one this program owns.
A phone that cannot see the server on the same wifi has a bind problem. A phone that sees it on the
same wifi and not on mobile data has a reach problem. A phone that gets `401` has a lock problem.

## 2. Open the bind

Loopback is the default, so a phone cannot reach the server even on the same network until you say so.
On a workstation:

```powershell
$env:VIDEODYNE_HOST = '0.0.0.0'
npm start
```

or, keeping it in the file `.env.example` describes:

```powershell
node --env-file=.env src/server.js
```

The container needs nothing: the image already sets `VIDEODYNE_HOST=0.0.0.0` (`Dockerfile:42`) and
publishes 8420 -> 8080, which is why `http://<your-server>:8420` works from the LAN on a first run. The
desktop app opens it too, when the first-run wizard is answered "let other devices on my network
connect" (`desktop/wizard/rules.js:44-50`) and Windows then asks once about the firewall - **allow it on
private networks**, or the TVs cannot reach it.

Check what actually bound rather than what you meant to bind: `GET /api/status` answers `host` and
`port`, and `host` is the address to type into a phone.

## 3. Choose a route

Once the server answers on the LAN, the remaining problem is distance. Five routes, and the first
column is the one people under-rate.

| Route | Each viewer installs | Opens a port | TLS | Works behind carrier-grade NAT |
|---|---|---|---|---|
| **A** Mesh VPN (Tailscale, WireGuard) | an app, on every device | no | the VPN's own | yes |
| **B** Tunnel (Cloudflare Tunnel, ngrok) | nothing | no | at the tunnel | yes |
| **C** Port forward + reverse proxy | nothing | **yes** | at the proxy | no |
| **D** Port forward, TLS in Videodyne | nothing | **yes** | in the server | no |
| **E** A relay you own | nothing | no - the relay's does | in the server, through the relay | yes |

"A" is the one to use if the people watching will install something once. "B" is the one to use if they
will not, because a tunnel gives them a URL and nothing else. "C" is the traditional answer and the one
the README's security note describes; "D" is "C" without the second program to run. "E" is "D" with a
name that also answers on IPv4, and it is the one to pick when a viewer's network carries no IPv6 and the
address they already typed has to keep working.

### Route A - a mesh VPN

Install the VPN on the machine running the server and on the phone, sign both in to the same network,
and then treat the VPN address exactly like the LAN address: the phone app's Server address field takes
`100.x.y.z:8420` or the machine name, and nothing else changes. The server does not know the difference.

The traffic is already encrypted by the VPN, so plain `http` inside it is not the risk it would be on
the open internet, and the Android app permits it (`android/app/src/main/res/xml/network_security_config.xml`).
The cost is honest and social rather than technical: every person who wants to watch installs an app
and joins your network, which is a bigger ask than a URL.

### Route B - a tunnel

A tunnel is an outbound connection from the server to a relay, and the relay answers on a public
hostname. Nothing is forwarded at the router, so it works behind carrier-grade NAT, and a viewer needs
no software: they get `https://<name>.<their-domain>` and open it.

Give the tunnel `http://127.0.0.1:8420` as its local target - the address the server bound - and take
the hostname it hands back. Both of the tools named above document a throwaway tunnel for a test and a
named one on your own domain for anything you intend to keep; use their documentation for the exact
form, because the syntax belongs to them and changes.

Two things make a tunnel different from a VPN:

- **The URL is public.** Anyone who learns the hostname reaches the login gate, so the password in step
  4 is not optional here. If the tunnel provider offers its own access policy (Cloudflare Access is the
  common one), put it in front as well: that gives you a real login page, per person, with no second app
  to install - the closest thing to "just a URL" that is also secure.
- **`GET /api/*` and `GET /live/*` answer `Access-Control-Allow-Origin: *`** (`src/server.js:70`). That
  is deliberate - it lets an IPTV web player on another origin read your guide - and it means a page on
  any website can read the guide and pull a stream if it knows the hostname. Treat the hostname as a
  secret, or put the provider's access policy in front, and do not publish it.

Two arrangements get proposed for this problem and are worth ruling out by name. **Cloudflare Tunnel**
is above because it is the common one, and it is the wrong tool for a program that sends video: its
self-serve terms do not allow a video stream through the proxy, so a beta carried that way is a beta the
provider can switch off. A **public IPv4 from a satellite provider** is the other: it is sold on a
business plan and the address is dynamic, so it is a plan upgrade rather than a route. Route E below is
the shape that keeps the bytes on a machine you rent and control.

### Route C - port forward and a reverse proxy

Forward one port at the router to the machine, and put Caddy, Nginx Proxy Manager or the equivalent in
front of it so the connection is `https`. This is the route the README's security note describes, and it
is the one to pick when the box serves other things too, or when you want one place that owns every
certificate on it. Route D below is the same forward with the server doing its own TLS.

The proxy must pass `X-Forwarded-Proto` and `X-Forwarded-Host`. The server reads them when it builds
every URL it advertises (`src/iptvout.js:18-20`), so with them set the M3U playlist, the XMLTV guide, the
channel logos and the tuner lineup all come out as `https://` instead of `http://` - without them a
remote IPTV player is handed addresses it cannot use. Caddy sets both by default:

```text
videodyne.example.com {
    reverse_proxy 127.0.0.1:8420
}
```

Two details worth getting right:

- **Do not log the query string**, or at least not for `/iptv/`: when a password is set, the access key
  travels in `?key=` on those URLs, because that is the only form a player that cannot log in can
  present, and a proxy log is a file that outlives the intent.
- The session cookie is `HttpOnly; SameSite=Lax` and **not** `Secure` (`src/auth.js:125`), so it will
  travel over a plain-http request if one is made. Terminating TLS at the proxy is what keeps it on
  https in practice; do not answer on port 80 as well.

### Route D - port forward with TLS in the server

If you would rather not run a proxy, the server can terminate TLS itself: point `VIDEODYNE_TLS_CERT` and
`VIDEODYNE_TLS_KEY` at a certificate and its key and it answers `https://` on `VIDEODYNE_TLS_PORT` (8443 by
default) beside the plain port, with the same routes on both doors
([ENVIRONMENT.md](ENVIRONMENT.md) has all three names). Forward that port instead of 8420, and the phone
types `https://<your-address>:8443`.

It is deliberately **not** a replacement for the plain port: a certificate names the address the internet
dials, so `https://192.168.1.42:8443` fails the phone's check when the certificate is for a public name,
while the TVs, the desktop window and the web UI keep using plain http on the LAN. Nothing is fetched or
renewed by the server - you get the certificate with whatever ACME client you run, and point the two knobs
at the files. [ENVIRONMENT.md](ENVIRONMENT.md) §*Exposure* compares the three ways to get one for nothing: a
name renewed over `dns-01`, an IP certificate when the address never changes, or a tunnel that needs
neither. `GET /api/status` says whether TLS is on, for what name, and how many days it has left, and a pair
that is missing or does not match its certificate stops the boot rather than leaving you quietly on
cleartext.

Choose D when you want one program and one port. Choose C when the certificate and the exposure should be
managed in one place for everything the machine serves.

#### A worked example: your own name over IPv6

A home connection behind carrier-grade NAT has no IPv4 port worth forwarding, but most of them still
delegate a public IPv6 prefix, and the server answers on it the moment `VIDEODYNE_HOST=::` and the
machine holds a global IPv6 address - **Setup > Access** lists every address it answers on. That
address is the door: name it in DNS with an `AAAA` record, get a certificate for that name over
`dns-01` (Door A in [ENVIRONMENT.md](ENVIRONMENT.md) section *Exposure* proves the name without an
inbound connection or port 80), and point the two knobs at the files. Then forward `8443` - or set
`VIDEODYNE_TLS_PORT` - exactly as Route D above says.

Two parts drift, and both drift quietly, so both are scheduled rather than remembered:

| What drifts | What keeps it right |
|---|---|
| the machine's global IPv6, when the provider renumbers | a job every few minutes that reads the address with `RouterAdvertisement` origin and `Link` suffix - not one of Windows' rotating privacy addresses - compares it with the `AAAA` record, and updates that record only when it has actually changed |
| the certificate, at its renewal birthday | the ACME client on a daily schedule: it reads the certificate on disk and does nothing while it is still fresh, so a daily run is safe, and the running server keeps the old one in memory until it restarts |

`GET /api/status` answers `tls.expiresInDays`, so a renewal that failed is visible before the door
closes - a phone refuses an expired certificate that a browser might let you click past.

**The desktop app serves `8443` too.** Its window supervises its own server, so **Setup ▸ Access** carries
the switch, the two paths (defaulting to the profile's `tls` folder) and the port, and the app hands the pair
to that server and restarts it. Nothing has to be quit, and no second process competes for `8420`; the
container, `npm start` and the packaged server stay the routes for a setup that does not use the desktop app
([CONNECT.md](CONNECT.md) step 5 owns the table).

### Route E - a relay you own

The worked example above has a sharp edge worth naming. An `AAAA` record answers only on networks that
carry IPv6, and a phone whose network does not gets an `UnknownHostException` (`No address associated with
hostname`), which the app now reports as a name it could not look up on this network: the name never
became an address, so nothing reached the server and nothing in its log explains it. The fix is a second
record rather than a second certificate.

| Record | Points at | Answers to |
|---|---|---|
| `AAAA` | the address at home | networks with IPv6 - the direct door, exactly as it was |
| `A` | a small server you rent | the IPv4 internet, which is most of it |

That rented server holds `8443` open and forwards it to your house over a tunnel the house **dials out**,
so nothing is forwarded at the router and carrier-grade NAT stops mattering. TLS still terminates at
home: the same certificate and the same two files answer both paths, the relay carries ciphertext and
holds no key, and a viewer types the name they were already given. A beta build that carries that name
keeps working, with nothing rebuilt and nothing re-paired.

**Two firewalls stand in front of the relay's ports, and either one alone is a connection that never
opens:** the provider's security list and the rules the image boots with. `8443` inbound and `51820`
UDP need a rule in each, and SSH - if it is open at all - belongs on your own address rather than the
world's. A default cloud image ends its list with a `REJECT`, so an `ACCEPT` appended under it changes
nothing and the rule has to go at the top. Then reach the port from outside the provider's network: a
`curl` run on the box itself proves the service and says nothing about the list.

Almost nothing in the server changes, which is the point of the shape: the TLS door is
`VIDEODYNE_TLS_CERT`, `VIDEODYNE_TLS_KEY` and `VIDEODYNE_TLS_PORT` (`src/config.js:149-151`) and all three
keep their values, and the playlist advertises its segments by bare file name
(`src/broadcaster.js:289`), so there is no address in the output for a relay to rewrite. What you add at
home is a firewall rule that admits `8443` from the tunnel's address - after reading what is already
admitted, because a rule scoped wider than the tunnel covers it and a narrower one beside it changes
nothing.

A rule at home is half of that end. Something has to be holding the port, and a rule that admits
nothing looks exactly like a tunnel that carries nothing until you look. The TLS door listens on the
same host as the plaintext one (`src/server.js:954`), so a server left on its default `127.0.0.1`
(`src/config.js:127`) answers no tunnel address at all; `VIDEODYNE_HOST=::` gives one dual-stack
socket, and `Get-NetTCPConnection -LocalPort 8443 -State Listen` names the address it bound and the
process holding it. In the container the port is the one published rather than the one inside, and the
image exposes only `8080` (`Dockerfile:48`), so `8443` has to be published beside `8420` or the relay
dials a port nothing holds.

The relay's address does not appear on **Setup > Access**, and should not: `GET /api/network` lists the
addresses the server bound (`src/network.js`), and a relay is a DNS arrangement in front of them rather
than a socket. Keep its address somewhere else.

Two consequences belong to this route rather than to the software:

- **Every relayed viewer arrives from one address.** The login and pairing gates count attempts per peer
  (`src/auth.js:168`), so people behind the relay share one allowance and the log names the relay for all
  of them. That is left alone on purpose: believing an address a client asserts is how a stranger picks
  their own, and the apps send their key in a header rather than logging in, so a paired device never
  notices.
- **There is one path and nothing behind it.** When the tunnel drops, IPv6 viewers keep watching and
  IPv4 viewers get a connection that never opens.

#### What it costs

The relay proxies and never encodes, so one core and half a gigabyte of memory will do. The bill is a
monthly plan plus the traffic it forwards, and every provider worth using counts **outbound only**, so
the bytes your house uploads to the relay are free. One number sizes the whole thing:

```text
GB forwarded a month  =  viewer-hours a month  x  1.35 GB
```

1.35 GB is an hour at the 720p ceiling of 3000 kbit/s (`src/hw.js:20`), so it is the most an hour can
cost and a real source usually lands under it; section 6 has the other heights. Four kinds of plan, all
priced in December 2026:

| Kind of plan | Each month | Included traffic | Beyond it |
|---|---|---|---|
| a small instance on a bundled tier | $4 to $7 | 500 GiB to 2 TB | $0.01 to $0.09 per GiB |
| the cheapest European cloud tier | about EUR 6, plus about EUR 0.50 for the address | 20 TB | billed per 100 MB |
| a large provider's always-free tier | nothing | 10 TB outbound | nothing at this size |
| per-resource compute, priced by the vCPU and the GiB | $17 and up for the smallest | varies | varies |

Concretely, that was DigitalOcean's bundled Basic tier at $4 and $6, Lightsail's Nano at $5, and Hetzner's
CX23 at EUR 5.49 plus the address. Three testers watching two hours a day is 180 viewer-hours, about
243 GB for the month, which fits inside every row but the last. Divide a plan's included traffic by
1.35 GB to see the viewer-hours it buys, and remember that only viewers without IPv6 travel this path at
all. One viewer who never stops watching is about 1,000 GB for the month at that ceiling, which is the
whole allowance of a $6 droplet and a tenth of a 10 TB free tier. Past the allowance, `streamHeight` 480
halves the cost before a bigger plan does (section 6).

Measured 2026-12-16, on the route this section builds: a $6 Basic droplet, 1 GiB of memory and 1,000 GiB
of traffic included, carried a phone whose network has no IPv6 for fourteen minutes of playback, and the
tunnel's own meter read 340,248,524 bytes received - 0.34 GB of the allowance, at the 1.35 GB a
viewer-hour predicted above. Until the allowance is passed the bill is the plan and not the traffic, and
the one figure that passes it is a single viewer who never stops watching.

Two traps, both met while pricing this:

- **"Starting at" is not what the size picker offers.** The bundled tiers are the cheap ones. The same
  provider's newer per-resource compute prices the vCPU, the memory and the disk separately with no
  monthly cap, and its smallest configuration lands at roughly three times the bundled price - so read
  the card you are about to click rather than the headline on the page before it.
- **A free tier is a proof, not a home.** The allowance is genuinely enough for a beta, and at least one
  large provider's always-free tier - Oracle's - reclaims instances it judges idle, which is what a relay
  forwarding 3 Mbit/s looks like on CPU and memory. Confirm that rule on the account you open, build the
  route on the free instance, measure it, and move to a paid one if it is stopped.

Read the plan's own rate card when you order it, because these figures move - Hetzner repriced twice in
2026 alone - and the two numbers that decide the bill are the included traffic and the price of a
gigabyte beyond it. A provider that bills public IPv4 separately charges for the very address this route
depends on, so check that line too.

#### Getting the box

The console has one trap worth naming, because it stops a first attempt cold: **the *Assign a public
IPv4 address* field stays disabled until a public subnet already exists**, and choosing to create one in
that same form creates nothing until the form is submitted, which is the step after the field. Build
the network first - Networking, Virtual Cloud Networks, **Start VCN Wizard**, *Create VCN with Internet
Connectivity* - and then create the instance against the public subnet it made. The field is live.

[`docs/relay/`](relay/README.md) is the same arrangement as a stack rather than a tour. One apply
creates the network, the two rules that matter, an Ubuntu instance, the tunnel and the forwarder, and
then prints the address the house's config wants. Resource Manager runs it inside the account, so
there is no field to leave blank, no rule table to read, and a **Destroy** that removes all of it. What
it cannot do is carry a certificate: TLS still terminates at home, and the relay holds ciphertext only.

#### Putting it together

Two config files, and neither carries a Videodyne key - the only secrets in them are the tunnel's own
keypairs, which never leave the two machines. On the rented server, a WireGuard peer that listens:

```text
# /etc/wireguard/wg0.conf on the relay
[Interface]
Address = 10.9.0.1/24
ListenPort = 51820
PrivateKey = <the relay's private key>

[Peer]
PublicKey = <the house's public key>
AllowedIPs = 10.9.0.2/32
```

On the machine at home, the peer that dials out - which is what makes this work with no port forwarded:

```text
# the house, added as a tunnel in the WireGuard client
[Interface]
Address = 10.9.0.2/24
PrivateKey = <the house's private key>

[Peer]
PublicKey = <the relay's public key>
Endpoint = <the relay's public address>:51820
AllowedIPs = 10.9.0.1/32
PersistentKeepalive = 25
```

That file is not the tunnel. The house needs the client installed and the tunnel activated, and it has to
come back by itself after a restart - on Windows an activated tunnel is a service the client starts with
the machine, on Linux it is `wg-quick@wg0` enabled. `10.9.0.2` exists only while that tunnel is up, so with
it down the relay's `8443` dials a port nothing holds, which from outside looks exactly like a relay that
is down. Installing it on Windows takes an elevated prompt, and the installer reports success even when it
did nothing at all: check for the tunnel's own service, never the exit code.

The relay's own block hands `8443` to the tunnel address:

```text
# /etc/nginx/nginx.conf, top level - a sibling of http {}, not inside it
stream {
    server {
        listen 8443;
        listen [::]:8443;
        proxy_pass 10.9.0.2:8443;
        proxy_connect_timeout 5s;
        proxy_timeout 1h;
    }
}
```

Debian and Ubuntu ship the stream module in its own package, `libnginx-mod-stream`, and enabling it is a
file in `modules-enabled/` that the main config already includes. `proxy_timeout` is raised on purpose: a
paused player holds its connection open without sending a byte, and a five-second timeout would cut it on
every pause. MTU is the one thing that bites a tunnel - 1420 is right for most connections, and 1380 is
the number to try if a large segment starts to stall. A machine already on another VPN nests this tunnel
inside that one, and the smaller number applies from the first byte rather than after something stalls. A
TCP reverse tunnel such as `rathole` does the same job as those three files without a kernel module, at the
cost of one more program to keep running.

**Prove the path before the record goes in, in two halves.** The first needs no relay at all: from the
machine that serves the stream, ask the name for that machine's own address on the local network, and a
`200` says the certificate matches the name over IPv4 and the socket answers it. Everything still able to
fail after that belongs to the relay.

```powershell
curl.exe --resolve your-name.example:8443:192.168.1.110 https://your-name.example:8443/healthz
```

Then, from any machine, ask the relay for the name while DNS still knows nothing about it:

```powershell
curl.exe --resolve your-name.example:8443:<the relay's address> https://your-name.example:8443/healthz
```

`{"ok":true}` means the three things that fail separately all held: the relay answered, the tunnel carried
the connection to the house, and the certificate matched the name. A `curl` error names which one did not.

Then add the `A` record, give it a short TTL while you watch it, and leave the `AAAA` record exactly as
it is.

Ask the zone's own nameserver before you ask a resolver, and ask it a second time before you believe a
refusal:

```powershell
nslookup -type=A your-name.example <the first nameserver the zone's Overview page shows>
```

A record saved in a control panel can take a few minutes to appear even there, so one NODATA read is not
a save that failed - ask twice, minutes apart. The zone also remembers a name that answered *no such
record* for its own negative cache - the `SOA` default, half an hour on the zone this was written against
- so a viewer who tried during the change keeps failing for up to that long after the record answers, and
a phone's resolver may hold its own copy on top. Both Android apps ask for the name again when the device's
network changes - joining another Wi-Fi network, or moving to mobile data - and **Try again** asks again on
the network it is on, so a name that has just started answering is picked up without restarting the app. If it
still cannot be resolved, the app now says which name it could not look up on this network.

Undoing it is deleting the `A` record. Nothing else in the arrangement has to be taken down, and the
direct IPv6 path was never part of it.

## 4. Lock it

Setup > Access. Set a password (four characters is the minimum, and not a target), and the
page then shows the **access key** an app or a script uses instead of logging in.

| Caller | Presents | Notes |
|---|---|---|
| A browser | the session cookie from `POST /api/auth/login` | 30 days, `HttpOnly; SameSite=Lax`; ten attempts a minute per address, then `429` |
| The Android apps | the access key | stored on the device, sent as a header |
| An IPTV player, a tuner, a script | `?key=`, `x-videodyne-key:`, or `Authorization: Bearer` | `?key=` is the only one a URL can carry |

What the password covers (`src/auth.js:14`): everything under `/api/`, `/live/`, `/iptv/`, `/auto/`,
`/lineup*`, `/discover.json` and `/device.xml`. What it does not cover: the web UI's own files, served
from `public/` at `/` (`src/server.js:879`), and `/healthz`. A stranger who reaches the port therefore
gets the shell of the page and a `401` on the data behind it - the password protects the library and the
streams, not the fact that a server is there. A wrong password costs the next attempt 0.6 s, capped at
3 s, and the delay decays after a quiet minute (`src/auth.js:24-28`): a speed bump, not a defence, which
is the practical reason a tunnel wants the provider's access policy in front of it.

Change or withdraw the key on the same page. Withdrawing it is how a lost phone stops watching.

## 5. Point the phone

The phone app opens on its settings screen on the first start of an install. A viewer who leaves it without
an address is not asked again - the next start opens the guide, and the **Settings** tab opens the screen
deliberately. Two fields (`PhoneScreens.kt`), and the
second one is eight characters rather than a key:

| Field | What to type |
|---|---|
| **Server address** | `192.168.1.110:8420`, a VPN address such as `100.x.y.z:8420`, or a tunnel hostname. Leave the scheme off: an address on your own network is reached as `http://`, anything else as `https://` - and a typed `http://` address on the internet is refused, because the access key would travel in clear text (`Api.kt`) |
| **PIN from the server's screen** | the eight characters **Setup > Access > Pair a device** shows, good once and for five minutes. Then **Pair this device** |

The PIN is spent by the first device that types it, and what the app receives is the same access key the
Access screen lists - so the two are interchangeable, and a new key un-pairs every device at once. The
alphabet leaves out `0`, `1`, `I`, `O`, `L` and `U`, so a glyph cannot be misread as another, and a character
outside it is refused by name rather than guessed at (`src/auth.js`, `Pairing.kt`). The key can still be
pasted by hand, behind **Or enter an access key by hand**.

Which address to type is on **Setup > Access**, beside Diagnostics: every address this server answers on
with the port already on it, the public address the internet sees (asked only when you press the button, as
one configured echo URL - `VIDEODYNE_ECHO_URL` - reports it), whether that address is carrier-grade NAT, and
whether it has changed since the last look (`src/network.js`). A carrier-grade verdict is the panel telling
you to take Route B rather than Route C.

The same address works in the phone's browser, which gets the full web guide and the setup screens. An
IPTV player that takes a playlist wants the M3U, which is the one place a key goes in the URL:

```text
http://<your-server>:8420/iptv/playlist.m3u?key=<access key>
http://<your-server>:8420/iptv/epg.xml?key=<access key>
```

A build made for a tester is the fourth way in: it arrives holding the address and the key, so nothing is
typed on the device at all. [CONNECT.md](CONNECT.md) section *Handing a tester a build* is the list of what
to give them, the warning about what such a package holds, and the one command that says whether their
network carries IPv6 - which is the question that decides whether Route D's door reaches them.

## 6. Tune it for a mobile link

Away from home the limit is usually your **upload**, not the phone's download, and one setting decides
how much of it a channel costs.

| Setting | Value | What it does over a mobile link |
|---|---|---|
| `streamHeight` | 480 / 576 / 720 / 1080 | sets the encoded height and its bitrate ceiling: 1500 / 2000 / 3000 / 6000 kbit/s (`src/hw.js:20`) |
| `pauseBufferMinutes` | 10 by default, 0-30 | how far back a viewer may rewind; the window lives on the server, so rewinding costs no extra upstream |
| `uploadMbps` | 10 by default, 2-1000 | the upload budget for remote on-demand HLS; the ladder uses 80% of it and picks the highest rung under that, while a LAN client keeps the original file |

| Height | Ceiling | Throughput per hour, at the ceiling |
|---|---|---|
| 480 | 1500 kbit/s | about 0.7 GB |
| 576 | 2000 kbit/s | about 0.9 GB |
| 720 | 3000 kbit/s | about 1.35 GB |
| 1080 | 6000 kbit/s | about 2.7 GB |

A real source usually lands below its ceiling - the ceiling is the most it may cost - so treat these as
the worst case and watch the first hour of a new setup. Four things follow from how the server works:

- **Viewers share one encoder.** Everyone watching a channel pulls the same stream, so a second remote
  viewer costs upload and no CPU. One channel at 720p needs roughly 3 Mbit/s of upstream, two remote
  viewers of *different* channels need twice that, and the CPU cost is one core per channel being watched.
- **Changing `streamHeight` waits for the channel.** It applies the next time a channel starts, and a
  channel that already has a viewer keeps its encoder until the last one leaves.
- **Expect to be seconds behind live.** Segments are four seconds and the playlist advertises six
  (`src/broadcaster.js:30,56`), so a tune-in takes a moment and the picture sits roughly 10-20 seconds
  behind the channel's clock. That is the pause window doing its job, not a fault.
- **Leaving the app stops your encoder.** The phone calls `/live/:id/stop` on the way out, and the server
  stops encoding about 50 s after the last viewer leaves. Closing a browser tab hard may not send it, so a
  channel can linger until the timeout.

## 7. Plex and Jellyfin: a source, not a route

A media server and remote access are unrelated questions, and they are easy to confuse because both are
called "server". Both of these are worth knowing about and **neither gets a phone onto your server**:

| Direction | Set up as | What it actually does |
|---|---|---|
| A media server as a **source** | Setup > Libraries > *Read TV, films and music videos from...* | The library lives in Plex / Jellyfin / Emby / Navidrome and the files are read from it over HTTP, at the original quality, only when ffmpeg needs them (`src/mediaserver.js:84-92`, `src/plex.js:150-151`). It changes where a file comes from, not how a phone reaches the server |
| Videodyne as a **tuner** | Add an HDHomeRun tuner in Plex, Jellyfin or Emby at `http://<your-server>:8420` | Those apps gain the channels as Live TV. Plex needs Plex Pass for that, and **while a password is set the tuner cannot pair, so the device reports offline** - see [API.md](API.md) section *Tuner*, issue #33 |

So the tuner is a fine way to watch the channels in an app you already own *on the LAN*, and a media
server is the right choice when the machine running this program cannot see the files. For a phone on
mobile data, use one of the routes above - the simplest one for someone who already has Plex is Plex's
own remote access carrying a tuner, once pairing works with a password.

## 8. When it does not work

| What happens | Most likely cause | Where to look |
|---|---|---|
| the phone cannot connect at all, even on the same wifi | the bind is still loopback | `host` in `/api/status`; step 2 |
| the page loads but every panel is empty | the API answered `401`: no access key in this client | the key in the app's settings; `videodyne_session` in a browser |
| it works on wifi and not on mobile data | no route: the LAN is not the internet | step 3 |
| it starts and then stalls or drops every few seconds | upstream is below the bitrate ceiling | lower `streamHeight`; step 6 |
| `401` only from an IPTV player or a tuner | the key is missing from the URL, or the tuner cannot send one | `?key=`; step 5, and #33 for tuners |
| the login page appears but the password is rejected, or the app answers `429` | a throttle from earlier wrong attempts, or a stale cookie | wait the seconds `Retry-After` names (a minute at most); clear the site's cookies |
| a proxy serves `http://` URLs to a remote player | `X-Forwarded-Proto` is not being passed | step 3, Route C |
| the app says the name could not be looked up on this network | the name has an `AAAA` record and no `A`, and this network carries no IPv6 | step 3, Route E; `nslookup -type=A <your-name>` answering nothing is the proof |
| the name resolves from everywhere and one kind of network still gets nothing | the record for that family points at something that is not listening | step 3, Route E - the relay's `8443`, then its tunnel |

