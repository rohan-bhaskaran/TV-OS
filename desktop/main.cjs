// TV-OS Windows desktop shell (Electron).
// Hosts the Express BFF in-process, adds borderless overlay + click-through screen rim,
// handles system-browser OAuth handoff, and runs GitHub Releases auto-updates.
const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { setupAutoUpdater } = require('./updater.cjs');

const PORT = Number(process.env.PORT || 4174);
const APP_URL = process.env.TVOS_URL || `http://localhost:${PORT}`;
const APP_ORIGIN = new URL(APP_URL).origin;
const ROOT = path.resolve(__dirname, '..');
const ICON_PATH = path.join(__dirname, 'icon.ico');

let mainWindow = null;
let overlayWindow = null;
let serverHandle = null;
let stopUpdater = null;
let quitting = false;

const serverReady = () =>
  fetch(`${APP_URL}/api/auth/status`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

function loadBuildConfig() {
  const candidates = [
    path.join(__dirname, 'build-config.json'),
    path.join(app.getPath('userData'), 'config.json'),
  ];
  const merged = {};
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim()) merged[k] = v.trim();
        }
      }
    } catch {
      // Ignore malformed optional config
    }
  }
  return merged;
}

async function ensureServer() {
  if (await serverReady()) return;

  const entryPath = path.join(ROOT, 'dist-server', 'desktop-server.cjs');
  if (!fs.existsSync(entryPath)) {
    throw new Error('Built desktop server not found. Run "npm run build" first.');
  }

  const mod = require(entryPath);
  const envOverrides = loadBuildConfig();
  const dataDir = path.join(app.getPath('userData'), 'data');
  const distDir = path.join(ROOT, 'dist');

  serverHandle = await mod.startServer({
    port: PORT,
    appOrigin: APP_ORIGIN,
    dataDir,
    distDir,
    envOverrides,
    onDesktopAuthHandoff: (token, provider) => {
      showMain();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tvos:auth-handoff', { token, provider });
      }
    },
  });
}

const childWebPreferences = { contextIsolation: true, sandbox: true, backgroundThrottling: false };

function childOptions(name) {
  if (name === 'tvos-overlay') {
    return {
      frame: false,
      alwaysOnTop: true,
      minWidth: 260,
      minHeight: 48,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: '#000000',
      title: 'TV-OS overlay',
      webPreferences: childWebPreferences,
    };
  }
  const near = overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : mainWindow;
  return {
    ...screen.getDisplayMatching(near.getBounds()).bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'TV-OS rim',
    webPreferences: childWebPreferences,
  };
}

function reportHidden() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('tvos:main-hidden', !mainWindow.isVisible() || mainWindow.isMinimized());
}

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    title: 'TV-OS',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: { ...childWebPreferences, preload: path.join(__dirname, 'preload.cjs') },
  });
  const { webContents } = mainWindow;

  webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && (frameName === 'tvos-overlay' || frameName === 'tvos-rim')) {
      return { action: 'allow', overrideBrowserWindowOptions: childOptions(frameName) };
    }
    openExternal(url);
    return { action: 'deny' };
  });

  webContents.on('did-create-window', (child, { frameName }) => {
    child.setAlwaysOnTop(true, 'screen-saver');
    if (frameName === 'tvos-rim') {
      child.setIgnoreMouseEvents(true);
      child.setBounds(screen.getDisplayMatching(child.getBounds()).bounds);
      child.showInactive();
      overlayWindow?.moveTop();
      return;
    }
    overlayWindow = child;
    child.on('closed', () => {
      overlayWindow = null;
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible() && !mainWindow.isMinimized()) {
        app.quit();
      }
    });
  });

  for (const event of ['minimize', 'restore', 'show', 'hide']) mainWindow.on(event, reportHidden);
  mainWindow.on('close', (event) => {
    if (quitting || !overlayWindow) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    app.quit();
  });
  return mainWindow.loadURL(APP_URL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMain);
  app.on('before-quit', () => {
    quitting = true;
    stopUpdater?.();
  });
  app.on('quit', () => {
    void serverHandle?.close();
  });
  app.on('window-all-closed', () => app.quit());

  ipcMain.on('tvos:get-version', (event) => {
    event.returnValue = app.getVersion();
  });
  ipcMain.on('tvos:show-main', showMain);
  ipcMain.on('tvos:resize-overlay', (_event, width, height) => {
    if (Number.isInteger(width) && Number.isInteger(height)) overlayWindow?.setSize(width, height);
  });
  ipcMain.on('tvos:auth-login', (_event, provider) => {
    const safeProvider = provider === 'spotify' ? 'spotify' : 'ytmusic';
    const loginUrl = `http://127.0.0.1:${PORT}/api/auth/${safeProvider}/login?desktop=1`;
    void shell.openExternal(loginUrl);
  });

  app
    .whenReady()
    .then(async () => {
      const { defaultSession } = session;
      defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => {
        const own = details.requestingUrl && new URL(details.requestingUrl).origin === APP_ORIGIN;
        done(Boolean(own) && ['fullscreen', 'display-capture'].includes(permission));
      });
      defaultSession.setDisplayMediaRequestHandler(async (request, done) => {
        if (new URL(request.securityOrigin).origin !== APP_ORIGIN) return done({});
        const [source] = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 0, height: 0 },
        });
        done(source ? { video: source, audio: 'loopback' } : {});
      });

      await ensureServer();
      await createMainWindow();
      stopUpdater = setupAutoUpdater(() => mainWindow);
    })
    .catch((error) => {
      const msg = error instanceof Error ? `${error.message}\n${error.stack || ''}` : String(error);
      try {
        fs.mkdirSync(app.getPath('userData'), { recursive: true });
        fs.writeFileSync(path.join(app.getPath('userData'), 'startup.log'), msg, 'utf8');
      } catch {
        // Ignore logging failure
      }
      if (process.env.TVOS_HEADLESS_TEST !== '1') {
        dialog.showErrorBox('TV-OS', error instanceof Error ? error.message : String(error));
      }
      app.exit(1);
    });
}
