const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('bridge', {
  ask: (name, args) => ipcRenderer.invoke('call', name, args),
  on: (fn) => { const h = (_e, name, data) => fn(name, data); ipcRenderer.on('event', h); return () => ipcRenderer.off('event', h); },
  pathOf: (file) => webUtils.getPathForFile(file),
  platform: process.platform,
});
