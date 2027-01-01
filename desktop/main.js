// Videodyne desktop client: a window around the server's own web UI. The server address is remembered;
// Ctrl+Shift+S changes it, F11 toggles fullscreen.
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, shell, session, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const os = require('node:os');
const { createEmbedded, resolveRuntime, serverEnv, lanHost, DEFAULT_PORT } = require('./embedded');
const { killTree, createLog } = require('./supervisor');
const { LEAVE_CHANNEL, closeAction, escapeAction } = require('./session');
const { parse: readAddress, tries: addressTries } = require('./address');
const { uiScale, fitOnStart, kioskOnStart, exitPress, EXIT_CONFIRM_MS } = require('./window');
const windowMode = require('./window-mode'); // always on top, and minimal mode: the rules, in a file with no electron
const { CEC_ARGS, parseCecLine, cecPress } = require('./cec');
const { needsWizard, startPlan, applyAnswers, wizardEnv, firewallNote } = require('./wizard/rules');
const { plan: planEncoders, ensure: ensureEncoders } = require('./ffmpeg');
const deps = require('./deps'); // the optional binaries a setup or Diagnostics can install (DEPI)
const tlsDoor = require('./tls'); // the HTTPS listener this window can serve itself (#259)
const { ability, feed, manualUrl, versionNote, panel, SELF, MANUAL, OFF, STORE } = require('./update');
const { checkBuild, installPlan } = require('./localbuild');
const { seedPath, readSeed } = require('./seed'); // a build that already knows the server (desktop/seed.js)


app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const file = () => path.join(app.getPath('userData'), 'settings.json');
// Electron names the profile directory after `productName`, so the rename moved it to a new directory
// and took the remembered address with it. Carry the old file over once, on the first start after the
// upgrade, and never write to it again - a downgrade still finds its own copy untouched.
const oldFile = () => path.join(app.getPath('appData'), 'WBTV', 'settings.json');
function carryOver() {
  try {
    if (fs.existsSync(file())) return;
    if (fs.existsSync(oldFile())) {
      fs.mkdirSync(path.dirname(file()), { recursive: true });
      fs.copyFileSync(oldFile(), file());
      return;
    }
  } catch { /* unreadable profile: the user types the address once, nothing is lost */ }
  // a build that carries a profile seeds an empty one, so its first start opens the library rather than
  // asking for an address; every other build has no file here and takes the first run it always took
  const seed = app.isPackaged ? readSeed(seedPath()) : null;
  if (seed) save(seed);
}
const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
const save = (o) => { try { fs.writeFileSync(file(), JSON.stringify(o)); } catch { /* read-only profile: the address is just not remembered */ } };

// "192.168.1.110:8420?key=ABC" -> { origin, key }. The rule is `desktop/address.js`, which `tries` below
// needs anyway; this keeps every caller's name for it.
const parse = readAddress;

let win;
let current = null; // the address on screen: a remembered server, or this machine's own server
let server = null; // the embedded server, when this window carries one instead of reaching for one
let tray = null;
let log = null;
let quitting = false;
// updates: what this copy can do with a newer release (desktop/update.js), what the last check found,
// and what is waiting for a restart
let updater = null;
let updateState = { mode: OFF, why: '' };
const pending = { available: null, downloaded: null };
// What the last check said, for the screen that has no dialog to answer into: Setup ▸ Access asks the
// same question the menu does, and reads the outcome rather than dismissing a message box.
const asked = { checked: false, checking: false, error: '' };
const showConnect = () => { if (win && !win.isDestroyed()) win.loadFile(path.join(__dirname, 'connect.html')); };

// The display under the window, as a zoom for the page: `desktop/window.js` holds the rule and the reason,
// this is the one place it is applied - on a load, on a display change, and on the menu row that turns it
// off. Off writes `"fit": false`, so a viewer who wants the smaller layout keeps it on the next start.
function applyFit(target = win) {
  if (!target || target.isDestroyed()) return;
  const { width, height } = screen.getDisplayMatching(target.getBounds()).size;
  target.webContents.setZoomFactor(fitOnStart(load()) ? uiScale({ width, height }) : 1);
}

async function go(s) {
  current = s;
  // the server reads the access key from `x-videodyne-key`, with the pre-rename `x-wbtv-key` still
  // accepted; a shell pointed at a server older than the rename only understands the second, so every
  // request (page, API, streams) carries both
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [s.origin + '/*'] }, (d, cb) => {
    if (s.key) { d.requestHeaders['x-videodyne-key'] = s.key; d.requestHeaders['x-wbtv-key'] = s.key; }
    cb({ requestHeaders: d.requestHeaders });
  });
  await win.loadURL(s.origin + '/');
}

// ---- always on top ---------------------------------------------------------------------------------
// A window that stays over others, which is what a viewer wants when the guide is not the only thing on
// the screen. The profile holds the answer (`desktop/window-mode.js`, `alwaysOnTop`) so the next start
// floats before the page loads, and three surfaces offer the switch: the application menu, the tray, and
// the right-click menu of the window's own title bar - the last is the one the owner asked for, because
// it is where every desktop player puts it.
function setAlwaysOnTop(on) {
  if (!win || win.isDestroyed()) return;
  save({ ...load(), aot: !!on });
  win.setAlwaysOnTop(!!on);
  if (log) log.write(`[window] ${on ? 'over other windows' : 'back in the stack'}`);
  buildWindowMenu();
  updateTray();
}

// The right-click menu of the native title bar. Electron raises `system-context-menu` when the system
// would have shown its own menu there (win32 only, Electron 33.4.11 - `electron.d.ts:4720`), and the
// system's own menu is gone while ours is up, so it carries the plain window rows a title bar usually
// has beside the two switches. `event.preventDefault()` is what stops the shell's menu appearing on top.
function buildWindowMenu() {
  if (!win || win.isDestroyed()) return Menu.buildFromTemplate([]);
  return Menu.buildFromTemplate([
    { label: 'Always on top', type: 'checkbox', checked: win.isAlwaysOnTop(), accelerator: MODE_KEYS.alwaysOnTop, click: (item) => setAlwaysOnTop(item.checked) },
    { label: 'Minimal mode', type: 'checkbox', checked: modeOf() === 'minimal', accelerator: MODE_KEYS.minimal, click: (item) => setMinimal(item.checked) },
    { type: 'separator' },
    { label: 'Minimize', click: () => win.minimize() },
    { label: 'Maximize', click: () => (win.isMaximized() ? win.unmaximize() : win.maximize()) },
    { type: 'separator' },
    { label: 'Close', click: () => win.close() }, // the same close the title bar's button takes: a window carrying the server hides
  ]);
}
// A television is the screen this is for and a remote is the only input, so the window can be the whole
// screen: no title bar, no panel, nothing but the guide (`desktop/window.js`, `kioskOnStart`). What that
// takes away is the one control everyone relies on, and on a Pi the tray icon is not guaranteed either -
// so the page carries its own way out (`public/app.js`, the on-screen exit) and this is what answers it.
// The first press arms it and says so; the second quits, which is `app.quit()` and therefore the same
// stop every channel gets from the menu's Quit. `exitPress` holds the rule, this holds the clock.
let quitArmedAt = 0;
let quitTimer = null;
// ---- Window modes: two keys, and no clash -----------------------------------------------------------
// Ctrl+Shift+M is minimal mode and Ctrl+Shift+T always on top. The page's own map (`public/keymap.js`)
// answers a bare key, and its listener returns on every `ctrlKey` press before the map is read
// (`public/app.js`, the keydown guard), so a Ctrl chord never reaches a player action. The shell takes the
// two chords the way it takes F11 and Ctrl+R - a menu accelerator - and the menu bar is hidden
// (`autoHideMenuBar`), so Alt still reaches the page's own menu handling.
const MODE_KEYS = Object.freeze({ minimal: 'CmdOrCtrl+Shift+M', alwaysOnTop: 'CmdOrCtrl+Shift+T' });

const windowSnapshot = () => ({
  kiosk: kioskOnStart(load()),
  fullscreen: !!win && !win.isDestroyed() && win.isFullScreen(),
  minimal: !!win && !win.isDestroyed() && modeOf() === 'minimal', // the page hides its guide on this
  confirm: quitArmedAt > 0,
});

// ---- minimal mode: the picture and the transport, nothing else --------------------------------------
// The small window a desktop media player offers (VLC's, Windows Media Player's): the native frame stays,
// so it can be dragged and closed the way every window is; the app's guide and bars go, which is the
// page's own class (`public/style.css`, `body.minimal`, driven by `windowSnapshot().minimal`); and the
// window is the channel's own shape - 16:9, locked with `setAspectRatio`, so a drag cannot letterbox the
// picture. The normal window's size is written before the small one moves anything, so leaving restores
// it exactly (`desktop/window-mode.js` holds what is saved and what is restored).
const modeOf = () => (win && !win.isDestroyed() && windowMode.minimalOnStart(load()) ? 'minimal' : 'normal');

function setMinimal(on) {
  if (!win || win.isDestroyed()) return;
  const was = modeOf();
  const next = on && was !== 'minimal' ? 'minimal' : 'normal';
  if (next === was) return;
  const st = load();
  let size;
  if (next === 'minimal') {
    // entering: the normal size is written first, and `minSize` is left as it was
    save({ ...windowMode.remember({ ...st, min: true }, 'normal', win.getNormalBounds()), min: true });
    size = windowMode.sizeFor('minimal', load());
    win.setAspectRatio(windowMode.ASPECT.width / windowMode.ASPECT.height);
  } else {
    // leaving: the size the viewer had before the small window, and the aspect lock with it
    const left = windowMode.restoreOnLeave(st);
    save(left.profile);
    size = left.size;
    win.setAspectRatio(0);
  }
  if (win.isMaximized()) win.unmaximize(); // a setSize on a maximized window is a request it ignores
  win.setSize(size.width, size.height, false);
  if (log) log.write(`[window] ${next === 'minimal' ? 'minimal' : 'back'} ${size.width}x${size.height}`);
  tellWindow();
  buildWindowMenu();
  updateTray();
}
const toggleMinimal = () => { try { setMinimal(modeOf() !== 'minimal'); } catch (e) { if (log) log.write(`[window] ${(e && e.message) || e}`); } };

const tellWindow = () => { if (win && !win.isDestroyed()) win.webContents.send('videodyne:window', windowSnapshot()); };
const disarmExit = () => { quitArmedAt = 0; clearTimeout(quitTimer); quitTimer = null; };

/**
 * One press on the way out, from the page or from the television's own power button: `desktop/window.js`
 * decides which press this was, and the second one quits.
 */
function requestQuit() {
  const step = exitPress({ armedAt: quitArmedAt }, Date.now());
  if (step.action === 'quit') {
    disarmExit();
    if (log) log.write('[window] quit from the on-screen control');
    app.quit(); // before-quit stops the embedded server, exactly as the menu's Quit does
    return step;
  }
  quitArmedAt = step.armedAt;
  clearTimeout(quitTimer);
  quitTimer = setTimeout(() => { disarmExit(); tellWindow(); }, EXIT_CONFIRM_MS);
  tellWindow();
  return step;
}

ipcMain.handle('win:state', () => windowSnapshot());
ipcMain.handle('win:quit', () => requestQuit());

// ---- the television's own remote (CEC) ------------------------------------------------------------
// The Pi's HDMI port carries CEC, the kernel exposes it and `cec-client` decodes it into lines like
// `key pressed: up (1)`; `desktop/cec.js` holds the reading and the mapping. Doing it here rather than in
// the page is what gives the remote a UI with no UI: each press becomes a real key event on this window,
// so the key map that answers a keyboard answers a couch too. A machine without `cec-client` logs one line
// and is otherwise unchanged - the same answer the shell gives for an encoder it cannot find.
let cec = null;
let cecBuffer = '';
function injectKey(keyCode) {
  if (!win || win.isDestroyed()) return;
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); // the page acts on keyDown; the pair stays honest
}
function startCec() {
  if (cec) return;
  try {
    cec = spawn('cec-client', CEC_ARGS, { stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    if (log) log.write(`[cec] ${(e && e.message) || e}`);
    return;
  }
  cec.on('error', (e) => {
    if (log) log.write(`[cec] no remote over HDMI: ${(e && e.message) || e}`);
    cec = null;
  });
  cec.on('exit', (code) => { if (log) log.write(`[cec] cec-client stopped (${code})`); cec = null; });
  cec.stdout.on('data', (chunk) => {
    cecBuffer += chunk;
    const lines = cecBuffer.split('\n');
    cecBuffer = lines.pop() || ''; // the last piece is a line still arriving
    for (const line of lines) {
      const press = cecPress(parseCecLine(line));
      if (!press) continue;
      if (press.action === 'quit') requestQuit();
      else injectKey(press.key);
    }
  });
}

function create() {
  const st = load();
  // Which window opens: the profile's own answer, so a viewer who left it small gets it small - and under
  // TV mode it is never small, because a full screen has no guide to hide (`desktop/window-mode.js`).
  const startMode = windowMode.minimalOnStart(st) ? 'minimal' : 'normal';
  const startSize = windowMode.sizeFor(startMode, st);
  win = new BrowserWindow({
    width: startSize.width, height: startSize.height, backgroundColor: '#0b0d12', title: 'Videodyne', autoHideMenuBar: true,
    // the saved window mode decides before the first paint, so a floating window never flashes in the stack
    alwaysOnTop: windowMode.alwaysOnTop(st),
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  if (st.max && startMode === 'normal') win.maximize();
  if (startMode === 'minimal') win.setAspectRatio(windowMode.ASPECT.width / windowMode.ASPECT.height);
  // The right-click menu of the title bar and the tray read `buildWindowMenu`/`updateTray`, and both are
  // built from the window's own state rather than a copy of it - so `setAlwaysOnTop` above is the only
  // writer, and the profile is the only memory.
  // The panel the window is on decides how much layout the page gets (desktop/window.js): a 4K television
  // would otherwise draw the guide at half the size it was designed at. Applied on every load, because a
  // zoom is set per document, and again whenever the display under the window changes.
  win.webContents.on('did-finish-load', () => { applyFit(win); tellWindow(); }); // a reload asks again
  // TV mode: the window is the screen. Escape still leaves it - `escapeAction` answers a window fullscreen
  // at the top of this function, and that is all this is.
  if (kioskOnStart(st)) win.setFullScreen(true);
  // What the page draws - its own way out - follows the window, and an armed exit does not survive leaving.
  for (const ev of ['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) {
    win.on(ev, () => { disarmExit(); tellWindow(); });
  }
  // The television's own remote, once there is a window for its keys to land in (`startCec`, above).
  startCec();
  // The right-click menu of the title bar (`buildWindowMenu`): this is where the window modes are asked for.
  win.on('system-context-menu', (event) => { event.preventDefault(); buildWindowMenu().popup({ window: win }); });
  // A window that floats stops floating when the shell is told from somewhere else - Alt+Space, or the
  // taskbar's own menu - so the profile follows the window as well as the window following the profile.
  win.on('always-on-top-changed', (_e, on) => {
    if (win.isDestroyed() || windowMode.alwaysOnTop(load()) === on) return;
    save({ ...load(), aot: !!on });
    updateTray();
  });
  // A size the viewer gives a small window is the size it comes back at - and never the normal window's,
  // which the `close` handler keeps under its own keys. A minimal window that has never been touched has none.
  const rememberMinSize = () => {
    if (win.isDestroyed() || modeOf() !== 'minimal' || win.isMaximized() || win.isFullScreen()) return;
    save(windowMode.remember(load(), 'minimal', win.getBounds()));
  };
  win.on('resize', rememberMinSize); // while small, live: a size dragged to is the size the next start opens at
  // A normal window remembers where it was, as it always has - and it remembers under the mode's own keys,
  // so a small window can never write its size over the one leaving minimal mode restores.
  win.on('close', () => {
    if (win.isDestroyed()) return;
    if (modeOf() === 'minimal') { rememberMinSize(); return; }
    const b = win.getNormalBounds();
    save({ ...windowMode.remember(load(), 'normal', b), max: win.isMaximized() });
  });
  // a window that carries the server hides instead of closing: the guide keeps airing for the TVs,
  // but this window's own viewer leaves first - hiding alone left the stream playing, sound and all
  win.on('close', (e) => {
    if (closeAction({ embedded: !!server, quitting }) === 'close') return;
    e.preventDefault();
    if (!win.webContents.isDestroyed()) win.webContents.send(LEAVE_CHANNEL);
    win.hide();
  });

  // Fullscreen belongs to the page as much as to F11, and Windows takes the close button and the resize
  // border with it: a channel tuned with fullscreen-on-select on (the default) leaves a screen-filling window
  // with no title bar and nothing on screen saying how to get one back - `G` only ever exits a `#player`
  // fullscreen, never a window one. Chromium answers Escape itself while the page holds fullscreen (measured
  // on Electron 33.4.11: its fullscreen controller takes the key before `before-input-event` sees it, and the
  // window follows the page out), so the state with no exit was F11's window-only fullscreen. That is what
  // the rule below adds, and `leave-html-full-screen` adds the other half: a page that leaves on its own can
  // never strand a borderless window. session.js decides which of the two an Escape is.
  let htmlFullscreen = false;
  win.webContents.on('enter-html-full-screen', () => { htmlFullscreen = true; });
  win.webContents.on('leave-html-full-screen', () => {
    htmlFullscreen = false;
    if (!win.isDestroyed() && win.isFullScreen()) win.setFullScreen(false);
  });
  // the shell never consumes the key, so the page keeps its own Escape (the Setup overlay closes on it)
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown' || input.key !== 'Escape') return;
    const action = escapeAction({ windowFullscreen: win.isFullScreen(), pageFullscreen: htmlFullscreen });
    if (action === 'window') win.setFullScreen(false);
    else if (action === 'page') win.webContents.executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : null').catch(() => {});
  });

  // links to other sites open in the real browser; the window stays on the server (or the connect page)
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    const s = current || parse(load().server || '');
    if (url.startsWith('file:')) return;
    if (!s || new URL(url).origin !== s.origin) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code !== -3 && !url.startsWith('file:')) {
      win.loadFile(path.join(__dirname, 'connect.html'));
    }
  });

  const s = current || parse(st.server);
  // a first run has no address and no profile yet: it asks (desktop/wizard/) instead of guessing one
  if (needsWizard(st)) win.loadFile(path.join(__dirname, 'wizard', 'index.html'));
  else if (s) go(s);
  else showConnect();
}

ipcMain.handle('server:get', () => load().server || '');
ipcMain.handle('server:set', async (_e, address) => {
  const doors = addressTries(address);
  if (!doors.length) return { error: 'That does not look like an address.' };
  // A name typed with no port carries the scheme's default - 443 - which this server does not hold, so every
  // door is tried in order and the first that answers is the one remembered and opened. The first failure is
  // the one reported, because it is the address the owner typed.
  let reached = null;
  let why = 'Could not reach that address.';
  for (const s of doors) {
    try {
      const r = await fetch(s.origin + '/api/status', { signal: AbortSignal.timeout(6000), headers: s.key ? { 'x-videodyne-key': s.key, 'x-wbtv-key': s.key } : {} });
      if (r.status === 401) { reached = s; break; } // a wrong key is still this server answering
      if (r.ok) { reached = s; break; }
      if (why === 'Could not reach that address.') why = `The server answered ${r.status}.`;
    } catch { /* this door did not answer: the next one is the next try */ }
  }
  if (!reached) return { error: why };
  save({ ...load(), server: reached.origin + (reached.key ? `?key=${encodeURIComponent(reached.key)}` : '') });
  await go(reached);
  return {};
});

// ---- the first run (D3) ----------------------------------------------------------------------
// The wizard saves a profile here, and only then does anything start: `wizard:save` is the one place
// the answers, the shell's settings.json and the child's environment are allowed to disagree.
ipcMain.handle('wizard:get', () => {
  const st = load();
  return {
    videos: app.getPath('videos'),
    roots: st.browseRoots || [],
    lan: st.lan === true,
    mode: st.embedded === false ? 'remote' : 'embedded',
    firewall: firewallNote(true), // the copy lives in wizard/rules.js, so the screen and README cannot drift
  };
});
ipcMain.handle('wizard:browse', async () => {
  const opts = { title: 'Add a folder of videos', properties: ['openDirectory'] };
  const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
});
ipcMain.handle('wizard:save', async (_e, answers) => {
  const { profile, error } = applyAnswers(answers, load());
  if (error) return { error };
  save({ ...load(), ...profile });
  if (!profile.embedded) {
    const s = parse(load().server || '');
    if (s) await go(s); else showConnect();
    return {};
  }
  buildTray();
  await startEmbedded();
  // the window is still the wizard, so 'ready' cannot open the guide itself (see onServerState)
  if (server && server.state.state === 'ready') {
    current = { origin: `http://127.0.0.1:${server.state.port}`, key: '' };
    await go(current);
  }
  return {};
});

// ---- the embedded server ---------------------------------------------------------------------
// On by `VIDEODYNE_EMBEDDED=1`, by `{ "embedded": true }` in the profile, or by the wizard answering
// that question - which is what writes it. Without any of them the app is the client it always was.
const embeddedWanted = () => process.env.VIDEODYNE_EMBEDDED === '1' || load().embedded === true;

// ---- reach: can another device find this server? ------------------------------------------------
// The wizard's `lan` answer (wizard/rules.js) is the one thing that binds the child to every interface, and
// until this block it could only be given once, on the very first start - which is how a phone comes to say
// "nothing is listening" about a server that is running perfectly. This is that same value, one click, with
// the answer to the question the click asks: does the address it produced actually answer? The switch is a
// restart, because the bind is read from the child's environment when the child starts (embedded.js
// `serverEnv`), and it is off by default - a desktop that puts itself on the network unasked is a surprise
// on a shared wifi.
const reachOn = () => load().lan === true;

// src/network.js is ESM and this shell is CJS, and `/api/network` needs the key while the embedded window
// holds none - so the addresses are read from the machine, which is where that module reads them too, and
// `/healthz` (the route that never needs a credential) is what proves each one answers.
const lanUrls = (port) => Object.values(os.networkInterfaces())
  .flat().filter((a) => a && !a.internal && (a.family === 'IPv4' || a.family === 4))
  .map((a) => `http://${a.address}:${port}`)
  .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));

// What the last check said, and every field is something the page can print rather than invent: `urls` are
// the addresses this machine holds now, `reachable` the ones that answered, and `checked` false means
// nobody has asked yet - which is not the same sentence as "nothing answered".
let reach = { checked: false, checking: false, port: null, urls: [], reachable: [], error: '' };
const reachSnapshot = () => ({ embedded: embeddedWanted(), on: reachOn(), ...reach });
const tellReach = () => { if (win && !win.isDestroyed()) win.webContents.send('videodyne:reach', reachSnapshot()); };

async function reachCheck() {
  const port = server && server.state.state === 'ready' ? server.state.port : null;
  const urls = port ? lanUrls(port) : [];
  reach = { ...reach, checking: true, error: '' };
  tellReach();
  const reachable = [];
  if (port && reachOn()) {
    for (const url of urls) {
      try {
        // 2.5s apiece: an address this machine holds either answers at once or is being refused by
        // something (Windows Firewall, usually), and a spinner is not worth a minute of it
        const h = await fetch(url + '/healthz', { signal: AbortSignal.timeout(2500) });
        if (h.ok) reachable.push(url);
      } catch { /* refused or filtered: the panel says which of the two that means */ }
    }
  }
  reach = { checked: true, checking: false, port, urls, reachable, error: '' };
  tellReach();
  if (urls.length && reachOn()) {
    log.write(`[reach] ${reachable.length ? `reachable at ${reachable.join(', ')}` : `bound, but nothing answered on ${urls.join(', ')}`}`);
  }
  return reachSnapshot();
}

async function setReach(on) {
  if (reachOn() === on) return reachSnapshot();
  save({ ...load(), lan: on });
  log.write(`[reach] ${on ? 'every interface' : 'loopback only'} on the next start`);
  if (server) {
    // A new supervisor, not `restart()`: the host is read once when the supervisor is built, so a restart
    // inside the old one would bind exactly what it bound before.
    const before = current ? Number((/:(\d+)$/.exec(current.origin) || [])[1]) : null;
    await startEmbedded();
    const ready = server && server.state.state === 'ready';
    const after = ready ? server.state.port : null;
    // Reaching the same port means the page is already where it belongs: only a moved port forces a load,
    // which is why the panel's own vote can wait for the answer instead of the window reloading under it.
    if (after && after !== before) { current = { origin: `http://127.0.0.1:${after}`, key: '' }; await go(current); }
  }
  buildMenu();
  updateTray();
  return reachCheck();
}

ipcMain.handle('reach:get', () => reachSnapshot());
ipcMain.handle('reach:check', () => reachCheck());
ipcMain.handle('reach:set', async (_e, on) => setReach(on === true));

// ---- tls: the second listener, when this window is the server -------------------------------
// `src/tls.js` reads the three names when the child starts, and a pair it cannot read stops that child
// rather than leaving it quietly on cleartext - so the switch hands over only a pair this machine can see,
// and says which file is missing instead of letting the boot fail. The pair's own consistency (a key that
// does not match its certificate) stays the server's check: the shell does not parse certificates, and a
// switch that claimed to would be reporting a check nobody ran.
const tlsProfile = () => tlsDoor.profile(load().tls, app.getPath('userData'));
const tlsSnapshot = () => {
  const p = tlsProfile();
  return { embedded: embeddedWanted(), ...tlsDoor.snapshot(p, tlsDoor.plan(p)) };
};
const tlsPlan = () => tlsDoor.plan(tlsProfile()).pass || {};

async function setTls(want) {
  const keep = tlsProfile();
  const next = tlsDoor.profile({ ...keep, ...(want && typeof want === 'object' ? want : {}) }, app.getPath('userData'));
  // What the child reads is `plan(next).pass` and nothing else, so the restart is earned: a path saved
  // while the pair is still absent changes nothing the child would see, and stopping every channel for ten
  // seconds to change nothing is the cost the old unconditional restart paid per field.
  const before = tlsDoor.plan(keep);
  const planned = tlsDoor.plan(next);
  save({ ...load(), tls: next });
  log.write(`[tls] ${next.on
    ? (planned.pass ? `the server will also answer https on port ${next.port}` : `asked for https, but ${planned.reason}`)
    : 'https off on the next start'}`);
  // A restart, not a new supervisor: makeEnv reads the plan when the child starts, which is the only
  // thing that has to change - the host and the port below it stay exactly what they were.
  if (server && tlsDoor.needsRestart(before, planned)) await server.restart();
  return tlsSnapshot();
}

/**
 * Pick one of the two files with the dialog the rest of the shell already uses.
 *
 * The default is a folder under the profile - `%APPDATA%` on Windows, which Explorer hides - so the dialog
 * is the only way most people will find the pair their certificate client wrote, and `defaultPath` opens it
 * where the field already points. An empty answer is a cancel: the page keeps the path it had.
 */
ipcMain.handle('tls:browse', async (_e, which) => {
  const p = tlsProfile();
  const start = path.dirname(which === 'key' ? p.key : p.cert);
  const made = tlsDoor.prepareFolder(app.getPath('userData'));
  const opts = {
    title: which === 'key' ? 'Choose the private key' : 'Choose the certificate',
    defaultPath: fs.existsSync(start) ? start : made.path,
    properties: ['openFile'],
    filters: [
      { name: 'Certificates and keys', extensions: ['pem', 'crt', 'cer', 'key'] },
      { name: 'All files', extensions: ['*'] },
    ],
  };
  const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
});

// The folder the two defaults live in, made on demand: the page says "put the pair there", and this is what
// turns that into a press. Only the directory is written, and the child is not restarted, because a folder
// is not something it reads.
ipcMain.handle('tls:folder', async () => {
  const made = tlsDoor.prepareFolder(app.getPath('userData'));
  if (made.error) return made;
  const failed = await shell.openPath(made.path);
  if (failed) log.write(`[tls] ${failed}`);
  return { path: made.path, error: failed ? `could not open the folder ${made.path}` : '' };
});

ipcMain.handle('tls:get', () => tlsSnapshot());
ipcMain.handle('tls:set', async (_e, want) => setTls(want));


const label = (st) => ({
  idle: 'Server idle',
  starting: 'Starting the server…',
  ready: `Server running on port ${st.port}`,
  restarting: 'Server restarting…',
  stopped: 'Server stopped',
  'gave-up': 'Server stopped - the log says why',
}[st.state] || st.state);

function showWindow() {
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  if (server && server.state.state === 'ready') create();
}

function showStatus() {
  if (!server) return;
  const st = server.state;
  dialog.showMessageBox({
    type: st.state === 'ready' ? 'info' : 'warning',
    title: 'Server status', message: label(st), buttons: ['OK'],
    detail: `${st.detail || 'no detail'}\n\nPort: ${st.port}\nProcess: ${st.pid || '-'}\n`
      + `Log: ${log ? log.file : '-'}\n\n${log ? log.tail(10) : ''}`,
  });
}

async function restartServer() {
  const { response } = await dialog.showMessageBox({
    type: 'warning', title: 'Restart server', buttons: ['Restart', 'Cancel'], defaultId: 1, cancelId: 1,
    message: 'Restart the server?',
    detail: 'Every channel stops and starts again. Anyone watching reconnects after about ten seconds.',
  });
  if (response === 0 && server) server.restart();
}

function updateTray() {
  if (!tray || !server) return;
  const st = server.state;
  tray.setToolTip(`Videodyne - ${label(st)}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: label(st), enabled: false },
    { type: 'separator' },
    { label: 'Show Videodyne', click: showWindow },
    // The window modes, where a tray-only user looks for them: the same two switches the title bar's own
    // right-click menu carries (`buildWindowMenu`), read from the window so they cannot disagree.
    { label: 'Always on top', type: 'checkbox', checked: !!win && !win.isDestroyed() && win.isAlwaysOnTop(),
      click: (item) => setAlwaysOnTop(item.checked) },
    { label: 'Minimal mode', type: 'checkbox', checked: modeOf() === 'minimal', click: (item) => setMinimal(item.checked) },
    { label: 'Open in browser', click: () => shell.openExternal(`http://127.0.0.1:${st.port}/`) },
    { label: 'Server status…', click: showStatus },
    { label: 'Restart server…', click: restartServer },
    // The same switch the menu carries, where a tray-only user looks for it: on, a phone on the same network
    // can reach this server (a restart applies it), off, only this machine can.
    { type: 'separator' },
    { label: 'Let other devices connect', type: 'checkbox', checked: reachOn(), enabled: !!server,
      click: (item) => { setReach(item.checked).catch((e) => log.write(`[reach] ${(e && e.message) || e}`)); } },
    // the same two things the menu offers, where a tray-only user will look for them
    { label: pending.downloaded ? `Restart to update to ${pending.downloaded.version}` : 'Check for updates…',
      click: () => (pending.downloaded ? installUpdate() : checkForUpdates({ quiet: false })) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

// The tray's own image, in two sizes. `assets/tray.png` is 32x32 and `assets/tray@2x.png` is the same
// drawing at 64, so a 200 percent taskbar asks for the second rather than stretching the first - the
// glyph keeps its shape between the two. Both are part of the package (`files:` in
// packaging/electron-builder.yml), which `build/icon.png` is deliberately not: `build/` is the
// buildResources directory, so the icon there names the .exe's icon and never reaches app.asar. Reading
// them with `fs` rather than nativeImage.createFromPath is what makes it work inside the asar too.
function trayImage() {
  const size = process.platform === 'darwin' ? 22 : 16;
  const scaled = (name, px) => nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, 'assets', name))).resize({ width: px, height: px });
  try {
    const one = scaled('tray.png', size);
    // `addRepresentation` is how one image carries both: the tray then picks the 2x buffer on a display
    // that asks for it, and a display that does not never sees it.
    const pair = nativeImage.createEmpty();
    pair.addRepresentation({ scaleFactor: 1, width: size, height: size, buffer: one.toPNG() });
    try {
      pair.addRepresentation({ scaleFactor: 2, width: size * 2, height: size * 2, buffer: scaled('tray@2x.png', size * 2).toPNG() });
    } catch {
      // a package from before the pair: the 32 px drawing still draws, a little softer on a 200 percent taskbar
    }
    return pair.isEmpty() ? one : pair;
  } catch {
    // a source tree that predates the asset: the big icon still reads once scaled down
    try { return nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: size, height: size }); } catch { return null; }
  }
}

function buildTray() {
  try {
    const image = trayImage();
    if (!image || image.isEmpty()) throw new Error('no tray image');
    tray = new Tray(image);
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
    updateTray();
  } catch { tray = null; /* a desktop with no tray: the app still runs, it just loses the menu */ }
}

function onServerState(st) {
  updateTray();
  // The addresses a phone could use are only knowable once the server answers, so the self-check follows
  // every ready - a couple of requests to this machine, and the panel then states where it can be reached.
  if (st.state === 'ready') reachCheck().catch((e) => log.write(`[reach] ${(e && e.message) || e}`));
  if (st.state === 'ready' && (!win || win.isDestroyed())) {
    current = { origin: `http://127.0.0.1:${st.port}`, key: '' };
    create();
    return;
  }
  if (st.state === 'gave-up') {
    dialog.showErrorBox('Videodyne could not start the server',
      `${st.detail}\n\nLog: ${log ? log.file : ''}\n\n${log ? log.tail(12) : ''}`);
    app.quit();
  }
}

// Ruling 12: the installer carries no encoder, so the pair is the shell's, the profile's, PATH's, or a
// hash-checked download - in that order (desktop/ffmpeg.js). A download that fails is a missing binary the
// Diagnostics tab reports, never a launch that stops: the answer the server already gives for a binary it
// cannot find (docs/ENVIRONMENT.md, "Optional binaries").
async function resolveEncoders(profileDir) {
  try {
    if (planEncoders({ profileDir, resourcesDir: process.resourcesPath }).source === 'fetch') {
      log.write('[ffmpeg] no encoder on this machine: downloading the pinned ffmpeg/ffprobe pair into the profile (once)');
    }
    const step = await ensureEncoders({ profileDir, resourcesDir: process.resourcesPath });
    if (step.source === 'fetched') log.write(`[ffmpeg] the pinned pair is in ${path.join(profileDir, 'ffmpeg')}`);
    return { ffmpeg: step.ffmpeg, ffprobe: step.ffprobe };
  } catch (e) {
    log.write(`[ffmpeg] ${(e && e.message) || e}`);
    return { ffmpeg: process.env.FFMPEG_PATH || '', ffprobe: process.env.FFPROBE_PATH || '' };
  }
}

async function startEmbedded() {
  // One supervisor at a time. The wizard can save twice while the first child is still inside its 30s
  // gate, and a second `createEmbedded` used to leave the first child airing on the reserved port with
  // nothing watching it: server.log, 2026-11-29, has two [starting] lines 3.6s apart and no [stopped].
  if (server) { const old = server; server = null; await old.stop(); }
  const userData = app.getPath('userData');
  // whenReady opens it first, so an update that failed before the server started is already in the
  // same file; a second supervisor start reuses the handle rather than opening a second one to it
  if (!log) { log = createLog(path.join(userData, 'server.log')); log.trim(); }
  const runtime = resolveRuntime({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, env: process.env });
  const st = load();
  // the wizard writes browseRoots; Videos is the fallback for a profile that predates it
  const roots = st.browseRoots && st.browseRoots.length ? st.browseRoots : [app.getPath('videos')];
  const font = [
    path.join(process.resourcesPath, 'fonts', 'DejaVuSans-Bold.ttf'),
    path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arialbd.ttf'),
  ].find((f) => fs.existsSync(f)) || '';
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  // the wizard's LAN answer is the only thing that binds more than loopback (wizard/rules.js), and it
  // reaches the child dual-stack wherever this machine has an IPv6 stack: `0.0.0.0` alone answers IPv4,
  // so a LAN profile could never serve the public IPv6 address a phone outside the house dials (#191)
  const host = await lanHost(wizardEnv(st).host);
  const encoders = await resolveEncoders(userData);
  // the three optional binaries: an absolute path where the profile or the setup's `resources\bin` holds
  // one, and nothing where the server's own default already answers (desktop/deps.js `envFor`)
  const tools = deps.envFor(depsOpts());
  const tmpDir = path.join(app.getPath('temp'), 'videodyne');
  server = createEmbedded({
    root: runtime.root, command: runtime.command, args: runtime.args, cwd: runtime.root, port,
    // The child is told the port the probe actually got, not the one the profile asked for: an env
    // built before the probe left a gate on the fallback port watching a child still on 8420. The TLS
    // plan is read here rather than above for the same reason: a switch flip restarts this child, and
    // the pair it may be handed is whatever the profile says at that start.
    makeEnv: (p) => {
      const tls = tlsPlan();
      return serverEnv(process.env, {
        port: p, host, configDir: userData, tmpDir, browseRoots: roots,
        fontFile: font, ffmpeg: encoders.ffmpeg, ffprobe: encoders.ffprobe, ...tools,
        tlsCert: tls.cert, tlsKey: tls.key, tlsPort: tls.port,
      });
    },
    log,
    kill: (child) => killTree(child),
    onLine: (stream, text) => log.write(`[${stream}] ${text.trimEnd()}`),
    onState: onServerState,
  });
  await server.start();
}

// ---- updates ---------------------------------------------------------------------------------
// An installed copy gets new code from the `desktop-v*` releases. desktop/update.js decides what this
// particular artefact may do with one - an installer and an AppImage replace themselves, a portable exe
// and a .deb cannot, and a Microsoft Store copy is the Store's to replace - and electron-updater does the
// work. Nothing here runs in a checkout or in a Store copy: `ability` answers `off` or `store` before
// electron-updater is loaded.
//
// Electron sets `process.windowsStore` only when the app runs from an MSIX, a sideloaded one included, so
// this is the same signal the Store's own copy reports and a dev MSIX can test the path.
const fromStore = () => process.windowsStore === true;
function setupUpdater() {
  updateState = ability({
    packaged: app.isPackaged, platform: process.platform, env: process.env, windowsStore: fromStore(),
  });
  if (updateState.mode === OFF) return;
  // the Store's copy is signed, packaged and replaced by the Store: a check here would fail on a folder
  // this process may not write, and the answer is the Store's own updates page
  if (updateState.mode === STORE) return;
  const { autoUpdater } = require('electron-updater');
  updater = autoUpdater;
  // the updater's own lines land in the log Server status… already tails, so a failed check is a
  // sentence in a file rather than a mystery
  const say = (m) => log.write(`[update] ${m}`);
  autoUpdater.logger = { info: say, warn: say, error: say, debug: () => { /* tracing nothing here reads */ } };
  // a .deb has nothing to download into, and no installer may run while the server holds its files
  autoUpdater.autoDownload = updateState.mode === SELF;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.disableWebInstaller = true; // the release carries the full installer, never a web one
  Object.assign(autoUpdater, feed());
  autoUpdater.on('update-available', (info) => {
    pending.available = info;
    say(versionNote(app.getVersion(), info.version));
    tellUpdate();
  });
  autoUpdater.on('update-not-available', () => { pending.available = null; tellUpdate(); });
  autoUpdater.on('update-downloaded', (info) => { pending.downloaded = info; updateTray(); promptRestart(info); tellUpdate(); });
  autoUpdater.on('error', (e) => { asked.error = (e && e.message) || String(e); say(asked.error); tellUpdate(); });
  if (process.env.VIDEODYNE_NO_UPDATE_CHECK === '1') {
    say('no check on start (VIDEODYNE_NO_UPDATE_CHECK=1)');
    return;
  }
  // after the guide has had a chance to answer, never in front of the first viewer
  setTimeout(() => checkForUpdates({ quiet: true }), 15000);
}

// Everything the guide's Settings tab draws, in one object: what this copy may do, what the last check
// found, and the sentence and the button that follow from it (desktop/update.js `panel`). The page is
// served without a bundler, so it cannot read that module - it receives the answer instead.
function updateSnapshot() {
  const state = {
    mode: updateState.mode, why: updateState.why, version: app.getVersion(),
    available: pending.available ? pending.available.version : null,
    downloaded: pending.downloaded ? pending.downloaded.version : null,
    checked: asked.checked, checking: asked.checking, error: asked.error,
  };
  return { ...state, panel: panel(state) };
}

const tellUpdate = () => { if (win && !win.isDestroyed()) win.webContents.send('videodyne:update', updateSnapshot()); };

// The check with no dialog in front of it: the menu adds a dialog, the Settings button reads the answer.
// One path, so the two can never disagree about what the last check found.
async function askReleaseLine() {
  if (!updater) return updateSnapshot();
  asked.checking = true; asked.error = ''; tellUpdate();
  try {
    await updater.checkForUpdates();
  } catch (e) {
    asked.error = (e && e.message) || String(e);
    log.write(`[update] ${asked.error}`);
  }
  asked.checking = false; asked.checked = true; tellUpdate();
  return updateSnapshot();
}

async function checkForUpdates({ quiet = false } = {}) {
  if (!updater) { if (!quiet) notUpdatable(); return; }
  await askReleaseLine();
  if (asked.error) {
    if (!quiet) dialog.showErrorBox('Could not check for updates', `${asked.error}\n\nLog: ${log.file}`);
    return;
  }
  if (quiet || pending.downloaded) return; // a download announces itself when it lands
  if (!pending.available) {
    dialog.showMessageBox({
      type: 'info', title: 'Updates', message: 'You have the newest release', detail: `Videodyne ${app.getVersion()}.`,
    });
    return;
  }
  // `self`: autoDownload is already fetching it and `update-downloaded` asks for the restart. Anything
  // else has no copy to replace, so the answer is the page the build came from.
  if (updateState.mode === MANUAL) {
    const { response } = await dialog.showMessageBox({
      type: 'info', title: 'Update available', message: versionNote(app.getVersion(), pending.available.version),
      detail: `${updateState.why}.`,
      buttons: ['Open the download page', 'Later'], defaultId: 0, cancelId: 1,
    });
    if (response === 0) shell.openExternal(manualUrl());
  }
}

function notUpdatable() {
  // A Store copy is told where its updates are, not where the downloads are: the release page would offer
  // it a second installer beside the one Microsoft already deployed.
  const store = updateState.mode === STORE;
  dialog.showMessageBox({
    type: 'info', title: 'Updates', message: `This copy does not update itself (${app.getVersion()})`,
    detail: store ? `${updateState.why}. The Microsoft Store updates it in place.`
      : `${updateState.why}. The newest build is on the release page.`,
    buttons: [store ? 'Open the Microsoft Store' : 'Open the release page', 'Close'], defaultId: 1, cancelId: 1,
  }).then(({ response }) => { if (response === 0) shell.openExternal(manualUrl(updateState.mode)); });
}

async function promptRestart(info) {
  const { response } = await dialog.showMessageBox({
    type: 'info', title: 'Update ready', message: `Videodyne ${info.version} is ready to install`,
    detail: 'Every channel stops for about ten seconds while the new version installs, then it opens again.',
    buttons: ['Restart and update', 'Later'], defaultId: 0, cancelId: 1,
  });
  if (response === 0) await installUpdate();
}

// The installer replaces resources/payload, so the child must be gone first: a running node.exe and the
// ffmpeg processes it started hold files Windows will not replace. `quitting` is what stops the
// before-quit handler below from fighting this quit.
async function installUpdate() {
  if (!updater || !pending.downloaded) return;
  quitting = true;
  if (server) await server.stop();
  log.write(`[update] installing ${pending.downloaded.version}`);
  updater.quitAndInstall(false, true);
}

// The four channels the window's preload bridge exposes (desktop/preload.js). They are registered here,
// beside the state they read, rather than with the server's handlers: each answers with the snapshot
// above instead of a dialog, because it is the guide's Settings tab that asked.
ipcMain.handle('update:get', () => updateSnapshot());
ipcMain.handle('update:check', () => askReleaseLine());
ipcMain.handle('update:install', async () => { await installUpdate(); return updateSnapshot(); });
ipcMain.handle('update:open', async () => { await shell.openExternal(manualUrl(updateState.mode)); return updateSnapshot(); });

// ---- the optional binaries (DEPI/S2) -----------------------------------------------------------
// Desktop/deps.js decides where each one goes and what counts as installed; these two handlers are the
// only way the guide's Diagnostics tab asks, and the answer is a snapshot rather than a dialog for the
// same reason the update pair above is. `local` is false when this window points at another machine: the
// binaries belong to the machine that encodes, so a button here would install something nobody uses.
const depsOpts = () => ({
  platform: process.platform, arch: process.arch,
  profileDir: app.getPath('userData'), resourcesDir: process.resourcesPath,
});
const depsSnapshot = () => ({ ...deps.state(depsOpts()), local: embeddedWanted() });
ipcMain.handle('deps:get', () => depsSnapshot());
ipcMain.handle('deps:install', async (_e, names) => {
  if (!embeddedWanted()) return { ...depsSnapshot(), error: 'The binaries belong to the machine that runs the server.' };
  const done = await deps.install(names, depsOpts());
  log.write(`[deps] ${done.map((d) => `${d.name}: ${d.ok ? (d.skipped ? `already in ${d.where}` : 'installed') : d.error}`).join('; ')}`);
  const error = done.filter((d) => !d.ok).map((d) => `${d.name}: ${d.error}`).join('; ');
  // The server reads its binaries once, at boot (src/server.js:838), so a new one is only visible after a
  // restart - the same stop-and-start an update does, and the page says so while it happens.
  if (done.some((d) => d.ok && !d.skipped)) await startEmbedded();
  return { ...depsSnapshot(), done, error };
});

// A build made a minute ago, from this copy. An update only ever moves forward to a published version,
// so this is the one path that shows an untagged change in the installed app - and the reason
// `npm run dist:win` is worth its two minutes while working on one.
async function installLocalBuild() {
  const opts = {
    title: 'Install a build', properties: ['openFile'],
    filters: [{ name: 'Videodyne build', extensions: ['exe', 'AppImage', 'deb'] }],
  };
  const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled || !r.filePaths.length) return;
  const checked = checkBuild(r.filePaths[0]);
  if (checked.error) { dialog.showErrorBox('Cannot install that build', checked.error); return; }
  const plan = installPlan({ file: checked.file, platform: process.platform, execPath: process.execPath });
  const { response } = await dialog.showMessageBox({
    type: 'warning', title: 'Install a build', message: `Install ${path.basename(checked.file)}?`,
    detail: 'Every channel stops while it replaces this copy, then the window closes.',
    buttons: ['Install', 'Cancel'], defaultId: 1, cancelId: 1,
  });
  if (response !== 0) return;
  log.write(`[build] installing ${checked.file}`);
  quitting = true;
  if (server) await server.stop();
  if (plan.action === 'open') {
    // a .deb belongs to the package manager and an AppImage is just run: the desktop finishes it
    const failed = await shell.openPath(checked.file);
    if (failed) log.write(`[build] ${failed}`);
  } else {
    try {
      // detached, so the installer outlives this process and replaces a folder nothing here holds open
      spawn(plan.command, plan.args, { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {
      quitting = false;
      dialog.showErrorBox('Could not start the installer', String((e && e.message) || e));
      return;
    }
  }
  app.quit();
}
// The application menu, in one function because one of its rows is state: the bind switch shows whether it
// is on, so the menu is rebuilt when that changes rather than being built once at startup.
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Videodyne', submenu: [
      { label: 'Change server…', accelerator: 'CmdOrCtrl+Shift+S', click: showConnect },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => win && !win.isDestroyed() && win.webContents.reload() },
      { label: 'Fullscreen', accelerator: 'F11', click: () => win && !win.isDestroyed() && win.setFullScreen(!win.isFullScreen()) },
      // Always on top, saved in the profile and offered where a window's own right-click menu is too
      // (`buildWindowMenu`, on Windows) - the menu bar and the tray both read the window's state.
      { label: 'Always on top', type: 'checkbox', checked: windowMode.alwaysOnTop(load()), accelerator: MODE_KEYS.alwaysOnTop,
        click: (item) => setAlwaysOnTop(item.checked) },
      // Minimal mode: the picture and the transport, in the native frame (`setMinimal`). The accelerator is
      // on this row and the title bar's copy, because a hidden menu bar shows no key beside a row either.
      { label: 'Minimal mode', type: 'checkbox', checked: windowMode.minimalOnStart(load()), accelerator: MODE_KEYS.minimal,
        click: (item) => setMinimal(item.checked) },
      // The guide, the toolbar and the footer are laid out for 1080p, so a 4K panel draws every one of them
      // at half the size it was designed at. On by default - a television is the screen this is for - and
      // this row is what turns it off (`desktop/window.js`).
      { label: 'Fit the screen (1080p)', type: 'checkbox', checked: fitOnStart(load()),
        click: (item) => { save({ ...load(), fit: item.checked }); applyFit(); buildMenu(); } },
      // TV mode: the window is the whole screen, which is the shape a television wants - and the reason
      // the page carries its own way out, because a screen with nothing around it has no close button.
      // Off by default; the answer is remembered in the profile (`desktop/window.js`, `kioskOnStart`).
      { label: 'TV mode (full screen)', type: 'checkbox', checked: kioskOnStart(load()),
        click: (item) => {
          save({ ...load(), kiosk: item.checked });
          if (win && !win.isDestroyed()) win.setFullScreen(item.checked);
          buildMenu();
        } },
      { type: 'separator' },
      // Only a window that carries the server has a bind to offer: pointed at another machine, this row
      // would change nothing a viewer could reach, and it would be a switch over someone else's setting.
      ...(embeddedWanted() ? [
        { label: 'Let other devices connect', type: 'checkbox', checked: reachOn(),
          click: (item) => { setReach(item.checked).catch((e) => log.write(`[reach] ${(e && e.message) || e}`)); } },
        { type: 'separator' },
      ] : []),
      { label: 'Check for updates…', click: () => checkForUpdates({ quiet: false }) },
      // only an installed copy has a copy to replace: a checkout *is* the code being edited, and a Store
      // copy lives in WindowsApps, where an installer has nothing of its own to replace
      ...(app.isPackaged && !fromStore() ? [{ label: 'Install a local build…', click: installLocalBuild }] : []),
      { type: 'separator' }, { role: 'quit' },
    ] },
  ]));
}

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});
app.whenReady().then(async () => {
  carryOver();
  // opened here rather than in startEmbedded, so an update that fails before the server has ever
  // started still has somewhere to say so (Server status… tails this file)
  log = createLog(path.join(app.getPath('userData'), 'server.log'));
  log.trim();
  buildMenu();
  // One listener for the life of the app, not one per window: a display plugged into a running app, or a
  // television that changes mode under it, re-fits the page it is showing.
  screen.on('display-metrics-changed', () => applyFit());
  setupUpdater();
  // a first run asks what to start before it starts anything: no tray, no child, no address yet (D3).
  // After it, one ask for an address; from the next start a profile with none opens on the server this
  // app carries, so the box is never a launch screen a viewer has to dismiss twice.
  const st = load();
  const plan = embeddedWanted() ? 'local' : startPlan(st, !!parse(st.server || ''));
  if (plan === 'wizard' || plan === 'server') { create(); return; }
  if (plan === 'ask') { save({ ...load(), askedServer: true }); create(); return; }
  if (parse(st.server || '')) { create(); return; }
  log.write('[server] no address remembered: running the copy on this PC');
  buildTray();
  await startEmbedded();
});
app.on('window-all-closed', () => { if (!server) app.quit(); });
// the remote's reader belongs to this process: quitting ends it, whatever stopped the window
app.on('will-quit', () => { try { if (cec) cec.kill(); } catch { /* already gone */ } cec = null; });
// hiding the window is not a request to stop: quitting ends the server and everything it started
app.on('before-quit', (e) => {
  if (!server || quitting) return;
  e.preventDefault();
  quitting = true;
  Promise.race([server.stop(), new Promise((r) => setTimeout(r, 6000))]).finally(() => app.exit(0));
});
