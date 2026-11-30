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
});

