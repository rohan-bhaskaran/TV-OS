const { app, ipcMain } = require('electron');

const CHECK_INITIAL_DELAY_MS = 5000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // Every 4 hours

function setupAutoUpdater(getMainWindow) {
  let autoUpdater = null;
  let intervalId = null;

  const sendStatus = (payload) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tvos:update-status', payload);
    }
  };

  const registerNoopHandlers = (statePayload) => {
    ipcMain.on('tvos:update-check', () => sendStatus(statePayload));
    ipcMain.on('tvos:update-download', () => sendStatus(statePayload));
    ipcMain.on('tvos:update-install', () => sendStatus(statePayload));
  };

  if (!app.isPackaged) {
    registerNoopHandlers({ state: 'dev' });
    return () => {};
  }

  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    registerNoopHandlers({ state: 'error', message: 'Updater unavailable' });
    return () => {};
  }

  // Prompt the user before downloading; if downloaded and ignored, finish on app quit
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendStatus({
      state: 'available',
      version: info?.version || 'new',
      releaseDate: info?.releaseDate,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    sendStatus({
      state: 'not-available',
      version: info?.version || app.getVersion(),
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendStatus({
      state: 'downloading',
      percent: typeof progress?.percent === 'number' ? progress.percent : 0,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendStatus({
      state: 'downloaded',
      version: info?.version || 'latest',
    });
  });

  autoUpdater.on('error', (err) => {
    const raw = err instanceof Error ? err.message : String(err || 'Update check failed');
    // Keep UI messages short and clean
    const shortMsg = raw.split('\n')[0].slice(0, 120);
    sendStatus({ state: 'error', message: shortMsg });
  });

  const triggerCheck = () => {
    autoUpdater.checkForUpdates().catch((err) => {
      const msg = err instanceof Error ? err.message : 'Update check failed';
      sendStatus({ state: 'error', message: msg.split('\n')[0].slice(0, 120) });
    });
  };

  ipcMain.on('tvos:update-check', triggerCheck);
  ipcMain.on('tvos:update-download', () => {
    autoUpdater.downloadUpdate().catch((err) => {
      const msg = err instanceof Error ? err.message : 'Download failed';
      sendStatus({ state: 'error', message: msg.split('\n')[0].slice(0, 120) });
    });
  });
  ipcMain.on('tvos:update-install', () => {
    autoUpdater.quitAndInstall(false, true);
  });

  const initialTimer = setTimeout(triggerCheck, CHECK_INITIAL_DELAY_MS);
  intervalId = setInterval(triggerCheck, CHECK_INTERVAL_MS);

  return () => {
    clearTimeout(initialTimer);
    if (intervalId) clearInterval(intervalId);
  };
}

module.exports = { setupAutoUpdater };
