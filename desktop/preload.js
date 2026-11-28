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
});

