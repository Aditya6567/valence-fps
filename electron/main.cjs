// Cross-platform Electron Desktop Shell for Windows & macOS
const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const PORT = 3000;
const URL = `http://localhost:${PORT}`;
let serverProc = null;
let mainWin = null;

async function isServerAlive() {
  try {
    const res = await fetch(`${URL}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isServerAlive()) return;
  const appRoot = path.join(__dirname, '..');
  const entry = path.join(appRoot, 'dist-server', 'server', 'index.js');
  if (!fs.existsSync(entry)) return;
  serverProc = spawn(process.execPath, [entry], {
    cwd: appRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      VALENCE_DIST_DIR: path.join(appRoot, 'dist'),
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 40; i++) {
    if (await isServerAlive()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  mainWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: 'VALENCE',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0f1923',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWin.webContents.on('before-input-event', (_event, input) => {
    if (input.key === 'F11' && input.type === 'keyDown') {
      mainWin.setFullScreen(!mainWin.isFullScreen());
    }
  });

  mainWin.loadURL(URL);
  mainWin.on('closed', () => {
    mainWin = null;
  });
}

app.whenReady().then(async () => {
  await ensureServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
