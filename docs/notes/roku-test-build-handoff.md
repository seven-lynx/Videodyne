# Side-load build 33 to a Roku

The package this branch builds for the owner's Roku, what the suite and the package check prove about it,
and the behavior only the television can answer. Read this before side-loading; nothing here is uploaded
to a Roku and nothing here is published.

## Package

`C:\Users\Seito\Github\vd-roku-setup\roku\roku.zip` - `roku\` in the worktree that carries this change,
beside the source it is made of.

sha256 `5A01E9A8F40BF4729D8B33F40D1DDE031C5DAC1A56D5069F461D70A601515E8C`

The check reads the version out of the `manifest` inside the zip, which is the copy the installer compares:

```
roku 0.2 build 33
```

`node scripts\roku-package-check.mjs` prints that line and exits 0. Every entry was also compared byte for
byte against the file in this worktree - 35 files, 38 entries with the four folders, no difference - so the
package is the tree and not a build of an earlier one.

The television holds build 31, the last package this tree shipped; the beta's staging copy is build 32, and
33 is above both, so the installer takes either.

## What changed

**A channel with no server opens on the address, and says so.** Build 31 sent a fresh channel to Settings
(`components/MainScene.brs`, `boot()`), and the screen opened with the cursor on **Theme** while **Server
address**, **Access key** and the PIN row sat eighteen rows below the eleven the screen draws
(`source/settings.brs`, `source/view_settings.brs`). What the owner saw was a list of switches for a server
nobody had: the first OK changed the theme, nothing asked for an address, and no row that said a device
could pair. Now:

- the connection rows lead the list, under their own heading, and the screen opens on **Server address**;
- the screen says in words that this is a first run: press OK on Server address - `192.168.1.110` is enough -
  then pair this device or type the access key;
- the bottom line names the PIN's own door: **Setup > Access > Pair a device**, eight characters;
- the PIN row with no address says "Enter the server address first, then come back to the PIN", and names
  that door as well.

Nothing else about the address or the PIN changed: the address is still proven against `/healthz` before it
is kept, the PIN is still checked against `/api/pair/status` before it is redeemed, and both still land in
the channel's own registry. Up from the address parks on it rather than on the section heading above it,
because a heading is text and OK does nothing on one.

**The path is on the dev console, step by step.** Four lines, and none of them carries the key or a URL:

- `[videodyne] first run: no server` - `boot()` took the branch that opens Settings;
- `[videodyne] settings opened: no server yet` or `[videodyne] settings opened: server <host>`;
- `[videodyne] server saved <host>` - the probe answered and the address was written and flushed;
- `[videodyne] pair status <code> open=yes|no` - what `/api/pair/status` answered before the PIN was sent.

## What the owner presses

1. Open the channel with nothing set. The screen is **Settings**, the cursor is on **Server address**, and
   the top line says "First run: no server yet".
2. OK on **Server address**, type `192.168.1.110` (or the address the server shows), Save. The note reads
   "Checking http://192.168.1.110:8420...", then either "Connected to ..." and the guide, or "It wants the
   access key" if the server has a password on.
3. If it wants a key: on the server open **Setup > Access > Pair a device**. Back on the Roku, Down to
   **Pair this device with the PIN on the server's screen**, OK, type the eight characters, Save. The note
   reads "Paired" and the guide loads. **Access key** two rows up takes the key itself, if that is easier.
4. Stop the channel and open it again. It goes straight to the guide: the address and the key are in the
   channel's registry, which outlives the package.

## Proven

`node --test test\roku-first-run.test.js` passes 5 cases, and all 5 fail on build 31's source. The red run,
quoted from the same file against `origin/main` before the fix:

```
✖ a fresh channel opens Settings on the address, and the PIN row is on the screen
  AssertionError: the settings screen opens on the theme row, not the address: a fresh channel's first OK changes the theme
✖ the first-run screen says to type the address, and names the way to the PIN
  AssertionError: the settings screen does not say it is a first run, so the list reads as switches for a server nobody has
✖ a first run with no server says so on the console before it opens Settings
  AssertionError: the boot reaches Settings without a console line that says it was a first run
✖ the address a viewer types is resolved, kept, and read back by the next launch
  AssertionError: source/api.brs has no function apiHost()
✖ the first-run console lines name the step and never the key
  AssertionError: Settings opens with no console line, so a screen that never drew cannot be told from one never opened
```

`test/roku-brs.mjs` now executes more than a numeric guard: `else if`, `while`, a single statement after
`then`, member calls, and the scope's own string functions. That is what lets the fourth case run the
channel's own `apiSetting()`, `apiNormalise()` and `apiBase()` against a registry stub: an empty one answers
empty, an address is resolved to `http://192.168.1.110:8420`, and a second `roRegistrySection` over the same
store reads it back, which is all a restart is. `apiSave()` is a sub and cannot be evaluated, so its `Write`
then `Flush` are held as source in the same case.

`npm test` passes 1168 cases in 98 files (Node 24.24.0), and `node scripts\roku-package-check.mjs` prints
`roku 0.2 build 33` and exits 0.

## Not proven

- **Nothing ran on a television.** No key was pressed on a Roku, no package was installed, and the screens
  above are described from the source and from cases that read it.
- **That the box draws the first-run line where it is written.** It is one `mkLine` at y=80, the shape the
  screen already draws the subtitle in; a box with a different font metric could wrap it.
- **That `apiHost()` reads every address a viewer types.** It answers the host for the shapes
  `apiNormalise()` produces, which is a scheme, a host, an optional port and no path.

## What to watch on the dev console

- `[videodyne] first run: no server` - the branch that opens Settings at start. Its absence on a fresh
  channel means the registry already holds an address, or the boot never reached it.
- `[videodyne] settings opened: ...` - the screen was drawn, and with which state.
- `[videodyne] server saved <host>` - the probe answered and the address was kept. A note on the screen and
  no such line is a save that never got past the request.
- `[videodyne] pair status <code> open=no` - the server has no pairing armed: press **Pair a device** on the
  server first. `open=yes` and a refusal after it is a PIN typed wrong or already spent.
- `[videodyne] remote failed: ...` - a key handler threw; the line names the file and line.

## Going back

Keep this zip until the next build is proven. The installer declines a lower `build_version`, so going back
to an older tree is not a side-load of an old zip: it needs a new build of that tree, with a number above
the one installed.
