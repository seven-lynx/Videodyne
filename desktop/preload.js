const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('videodyneDesktop', {
  current: () => ipcRenderer.invoke('server:get'),
  connect: (address) => ipcRenderer.invoke('server:set', address),
  // the first run: what to pre-fill, the native folder picker, and the answer to save
  wizard: {
    current: () => ipcRenderer.invoke('wizard:get'),
    browse: () => ipcRenderer.invoke('wizard:browse'),
    finish: (answers) => ipcRenderer.invoke('wizard:save', answers),
  },
  // The window is being closed down to the tray: main.js sends this before it hides, so the page can
  // stop its own stream first (desktop/session.js explains why hiding alone is not enough).
  onLeave: (cb) => { if (typeof cb === 'function') ipcRenderer.on('videodyne:leave', () => cb()); },
  // Updates: Setup ▸ Settings shows what the last check found and offers the one action that follows from
  // it. main.js pushes the same snapshot whenever a check or a download changes it, so a download that
  // lands in the background is a sentence on screen rather than a dialog nobody is looking at.
  updates: {
    state: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    open: () => ipcRenderer.invoke('update:open'),
    onChange: (cb) => { if (typeof cb === 'function') ipcRenderer.on('videodyne:update', (_e, snap) => cb(snap)); },
  },
  // The optional binaries (desktop/deps.js): what this machine is missing, and the one action that adds
  // it. Absent in a browser tab, where nothing on this list could be installed at all.
  deps: {
    state: () => ipcRenderer.invoke('deps:get'),
    install: (names) => ipcRenderer.invoke('deps:install', names),
  },
  // Whether this machine's server can be reached from another device (desktop/main.js `reachCheck`), and
  // the switch that binds it to the network. Absent in a browser tab, where the answer is the `.env` line.
  reach: {
    state: () => ipcRenderer.invoke('reach:get'),
    check: () => ipcRenderer.invoke('reach:check'),
    set: (on) => ipcRenderer.invoke('reach:set', on),
    onChange: (cb) => { if (typeof cb === 'function') ipcRenderer.on('videodyne:reach', (_e, snap) => cb(snap)); },
  },
});

