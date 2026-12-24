const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tvosDesktop', {
  showMain: () => ipcRenderer.send('tvos:show-main'),
  resizeOverlay: (width, height) => ipcRenderer.send('tvos:resize-overlay', width, height),
  onMainHidden: (callback) => {
    const listener = (_event, hidden) => callback(Boolean(hidden));
    ipcRenderer.on('tvos:main-hidden', listener);
    return () => ipcRenderer.removeListener('tvos:main-hidden', listener);
  },
});
