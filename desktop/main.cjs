// Optional desktop shell. It hosts the same web app, and adds the two things a browser
// cannot do: an overlay without a title bar, and a click-through rim over the whole screen.
const { app, BrowserWindow, desktopCapturer, ipcMain, screen, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');

const APP_URL = process.env.TVOS_URL || 'http://localhost:4174';
const APP_ORIGIN = new URL(APP_URL).origin;
const ROOT = path.resolve(__dirname, '..');

let mainWindow = null;
let overlayWindow = null;
let server = null;
let quitting = false;

const serverReady = () =>
  fetch(`${APP_URL}/api/auth/status`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

async function ensureServer() {
  if (await serverReady()) return;
  server = spawn(process.execPath, [path.join(ROOT, 'dist-server', 'index.js')], {
    cwd: ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
    windowsHide: true,
  });
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (await serverReady()) return;
  }
  throw new Error(`The TV-OS server did not respond at ${APP_URL}. Run "npm run build" first.`);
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
      // Windows limits a new window to the work area; set the bounds again to cover the taskbar.
      child.setBounds(screen.getDisplayMatching(child.getBounds()).bounds);
      child.showInactive();
      overlayWindow?.moveTop();
      return;
    }
    overlayWindow = child;
    child.on('closed', () => {
      overlayWindow = null;
      // The main window was closed earlier and only kept alive for the overlay.
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible() && !mainWindow.isMinimized()) app.quit();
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
  app.on('before-quit', () => { quitting = true; });
  app.on('quit', () => server?.kill());
  app.on('window-all-closed', () => app.quit());
  ipcMain.on('tvos:show-main', showMain);
  ipcMain.on('tvos:resize-overlay', (_event, width, height) => {
    if (Number.isInteger(width) && Number.isInteger(height)) overlayWindow?.setSize(width, height);
  });

  app.whenReady().then(async () => {
    const { defaultSession } = session;
    defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => {
      const own = details.requestingUrl && new URL(details.requestingUrl).origin === APP_ORIGIN;
      done(Boolean(own) && ['fullscreen', 'display-capture'].includes(permission));
    });
    // Beat sync listens to system audio; the page discards the video track.
    defaultSession.setDisplayMediaRequestHandler(async (request, done) => {
      if (new URL(request.securityOrigin).origin !== APP_ORIGIN) return done({});
      const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      done(source ? { video: source, audio: 'loopback' } : {});
    });
    await ensureServer();
    await createMainWindow();
  }).catch((error) => {
    require('electron').dialog.showErrorBox('TV-OS', error.message);
    app.quit();
  });
}
