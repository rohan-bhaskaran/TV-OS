const { contextBridge, ipcRenderer } = require('electron');

const appVersion = ipcRenderer.sendSync('tvos:get-version') || '1.0.0';

contextBridge.exposeInMainWorld('tvosDesktop', {
  appVersion,
  showMain: () => ipcRenderer.send('tvos:show-main'),
  resizeOverlay: (width, height) => ipcRenderer.send('tvos:resize-overlay', width, height),
  onMainHidden: (callback) => {
    const listener = (_event, hidden) => callback(Boolean(hidden));
    ipcRenderer.on('tvos:main-hidden', listener);
    return () => ipcRenderer.removeListener('tvos:main-hidden', listener);
  },
  openAuthLogin: (provider) => ipcRenderer.send('tvos:auth-login', provider),
  onAuthHandoff: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('tvos:auth-handoff', listener);
    return () => ipcRenderer.removeListener('tvos:auth-handoff', listener);
  },
  checkForUpdates: () => ipcRenderer.send('tvos:update-check'),
  downloadUpdate: () => ipcRenderer.send('tvos:update-download'),
  installUpdate: () => ipcRenderer.send('tvos:update-install'),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('tvos:update-status', listener);
    return () => ipcRenderer.removeListener('tvos:update-status', listener);
  },
});
