// Videodyne desktop client: a window around the server's own web UI. The server address is remembered;
// Ctrl+Shift+S changes it, F11 toggles fullscreen.
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, shell, session, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createEmbedded, resolveRuntime, serverEnv, DEFAULT_PORT } = require('./embedded');
const { killTree, createLog } = require('./supervisor');
const { LEAVE_CHANNEL, closeAction, escapeAction } = require('./session');
const { needsWizard, applyAnswers, wizardEnv, firewallNote } = require('./wizard/rules');
const { plan: planEncoders, ensure: ensureEncoders } = require('./ffmpeg');


app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const file = () => path.join(app.getPath('userData'), 'settings.json');
// Electron names the profile directory after `productName`, so the rename moved it to a new directory
// and took the remembered address with it. Carry the old file over once, on the first start after the
// upgrade, and never write to it again - a downgrade still finds its own copy untouched.
const oldFile = () => path.join(app.getPath('appData'), 'WBTV', 'settings.json');
function carryOver() {
  try {
    if (fs.existsSync(file()) || !fs.existsSync(oldFile())) return;
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.copyFileSync(oldFile(), file());
  } catch { /* unreadable profile: the user types the address once, nothing is lost */ }
}
const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
const save = (o) => { try { fs.writeFileSync(file(), JSON.stringify(o)); } catch { /* read-only profile: the address is just not remembered */ } };

// "192.168.1.110:8420?key=ABC" -> { origin, key }
function parse(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try { const u = new URL(s); return { origin: u.origin, key: u.searchParams.get('key') || '' }; } catch { return null; }
}

let win;
let current = null; // the address on screen: a remembered server, or this machine's own server
let server = null; // the embedded server, when this window carries one instead of reaching for one
let tray = null;
let log = null;
let quitting = false;
const showConnect = () => { if (win && !win.isDestroyed()) win.loadFile(path.join(__dirname, 'connect.html')); };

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

function create() {
  const st = load();
  win = new BrowserWindow({
    width: st.w || 1280, height: st.h || 760, backgroundColor: '#0b0d12', title: 'Videodyne', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  if (st.max) win.maximize();
  const remember = () => { if (win.isDestroyed()) return; const b = win.getNormalBounds(); save({ ...load(), w: b.width, h: b.height, max: win.isMaximized() }); };
  win.on('close', remember);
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
  const s = parse(address);
  if (!s) return { error: 'That does not look like an address.' };
  try {
    const r = await fetch(s.origin + '/api/status', { signal: AbortSignal.timeout(6000), headers: s.key ? { 'x-videodyne-key': s.key, 'x-wbtv-key': s.key } : {} });
    if (r.status !== 401 && !r.ok) return { error: `The server answered ${r.status}.` };
  } catch { return { error: 'Could not reach that address.' }; }
  save({ ...load(), server: String(address).trim() });
  await go(s);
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
    { label: 'Open in browser', click: () => shell.openExternal(`http://127.0.0.1:${st.port}/`) },
    { label: 'Server status…', click: showStatus },
    { label: 'Restart server…', click: restartServer },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

// The tray's own image. `assets/tray.png` is 32x32 and part of the package (`files:` in
// packaging/electron-builder.yml), which `build/icon.png` is deliberately not: `build/` is the
// buildResources directory, so the icon there names the .exe's icon and never reaches app.asar. Reading
// it with `fs` rather than nativeImage.createFromPath is what makes it work inside the asar too.
function trayImage() {
  const size = process.platform === 'darwin' ? 22 : 16;
  try {
    return nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, 'assets', 'tray.png'))).resize({ width: size, height: size });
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
    if (planEncoders({ profileDir }).source === 'fetch') {
      log.write('[ffmpeg] no encoder on this machine: downloading the pinned ffmpeg/ffprobe pair into the profile (once)');
    }
    const step = await ensureEncoders({ profileDir });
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
  log = createLog(path.join(userData, 'server.log'));
  log.trim();
  const runtime = resolveRuntime({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, env: process.env });
  const st = load();
  // the wizard writes browseRoots; Videos is the fallback for a profile that predates it
  const roots = st.browseRoots && st.browseRoots.length ? st.browseRoots : [app.getPath('videos')];
  const font = [
    path.join(process.resourcesPath, 'fonts', 'DejaVuSans-Bold.ttf'),
    path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arialbd.ttf'),
  ].find((f) => fs.existsSync(f)) || '';
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  // the wizard's LAN answer is the only thing that binds more than loopback (wizard/rules.js)
  const { host } = wizardEnv(st);
  const encoders = await resolveEncoders(userData);
  const tmpDir = path.join(app.getPath('temp'), 'videodyne');
  server = createEmbedded({
    root: runtime.root, command: runtime.command, args: runtime.args, cwd: runtime.root, port,
    // The child is told the port the probe actually got, not the one the profile asked for: an env
    // built before the probe left a gate on the fallback port watching a child still on 8420.
    makeEnv: (p) => serverEnv(process.env, {
      port: p, host, configDir: userData, tmpDir, browseRoots: roots,
      fontFile: font, ffmpeg: encoders.ffmpeg, ffprobe: encoders.ffprobe,
    }),
    log,
    kill: (child) => killTree(child),
    onLine: (stream, text) => log.write(`[${stream}] ${text.trimEnd()}`),
    onState: onServerState,
  });
  await server.start();
}

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});
app.whenReady().then(async () => {
  carryOver();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Videodyne', submenu: [
      { label: 'Change server…', accelerator: 'CmdOrCtrl+Shift+S', click: showConnect },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => win && !win.isDestroyed() && win.webContents.reload() },
      { label: 'Fullscreen', accelerator: 'F11', click: () => win && !win.isDestroyed() && win.setFullScreen(!win.isFullScreen()) },
      { type: 'separator' }, { role: 'quit' },
    ] },
  ]));
  // a first run asks what to start before it starts anything: no tray, no child, no address yet (D3)
  if (needsWizard(load())) { create(); return; }
  if (!embeddedWanted()) { create(); return; }
  buildTray();
  await startEmbedded();
});
app.on('window-all-closed', () => { if (!server) app.quit(); });
// hiding the window is not a request to stop: quitting ends the server and everything it started
app.on('before-quit', (e) => {
  if (!server || quitting) return;
  e.preventDefault();
  quitting = true;
  Promise.race([server.stop(), new Promise((r) => setTimeout(r, 6000))]).finally(() => app.exit(0));
});
