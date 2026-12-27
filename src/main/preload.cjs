const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('vr', {
  call: async (name, ...args) => {
    const r = await ipcRenderer.invoke('call', name, args);
    if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
    return r.value;
  },
  on: (fn) => { const h = (_e, name, data) => fn(name, data); ipcRenderer.on('event', h); return () => ipcRenderer.off('event', h); },
  pathOf: (file) => webUtils.getPathForFile(file),
  platform: process.platform,
});
