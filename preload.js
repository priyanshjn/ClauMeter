const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('claumeter', {
  getUsage: (opts) => ipcRenderer.invoke('usage:get', opts),
  onRefresh: (cb) => ipcRenderer.on('refresh', () => cb()),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  onSettings: (cb) => ipcRenderer.on('settings:changed', (_e, s) => cb(s)),

  fitWindow: (width, height) => ipcRenderer.send('win:fit', { width, height }),
  getBounds: () => ipcRenderer.invoke('win:getBounds'),
  setBounds: (b) => ipcRenderer.send('win:setBounds', b),

  openSettings: () => ipcRenderer.send('app:settings'),
  closeSettings: () => ipcRenderer.send('settings:close'),
  quit: () => ipcRenderer.send('app:quit'),
});
