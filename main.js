const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { getUsage } = require('./src/usage');
const settings = require('./src/settings');

const APP_NAME = 'ClauMeter';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.claumeter.app'); // = build.appId

let win = null;
let settingsWin = null;
let tray = null;
let positioned = false;

if (!app.requestSingleInstanceLock()) app.quit();

const webPreferences = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
};

function createWindow() {
  // Real size is set by the renderer once it has measured its content (win:fit).
  win = new BrowserWindow({
    width: 340,
    height: 420,
    frame: false,
    transparent: true,
    resizable: false, // resizing is done by our own edge handles (see renderer)
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.get().alwaysOnTop,
    show: false,
    title: APP_NAME,
    webPreferences,
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

function openSettings() {
  if (settingsWin) { settingsWin.show(); settingsWin.focus(); return; }
  const b = win.getBounds();
  const { workArea } = screen.getDisplayMatching(b);
  const width = 330;
  const x = b.x - width - 8 >= workArea.x ? b.x - width - 8 : Math.min(b.x + b.width + 8, workArea.x + workArea.width - width);
  settingsWin = new BrowserWindow({
    width,
    height: 560,
    x,
    y: Math.max(workArea.y, b.y),
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: `${APP_NAME} Settings`,
    webPreferences,
  });
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

function toggleWindow() {
  if (win.isVisible()) win.hide();
  else { win.show(); win.focus(); }
}

function broadcast(channel, payload) {
  for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// Start with Windows. Only in a packaged build: in development it would
// register the bare Electron runtime. The portable build runs from a temp
// folder, so register the original portable .exe instead.
function applyLoginItem(s) {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: s.startWithWindows, path: exe });
}

function applySettings(s) {
  if (win) win.setAlwaysOnTop(s.alwaysOnTop);
  applyLoginItem(s);
  buildTrayMenu();
  broadcast('settings:changed', s);
}

// Builds a small 16x16 tray icon (rounded square with three white bars)
// in memory, so no image asset files are needed.
function createTrayIcon() {
  const s = 16;
  const buf = Buffer.alloc(s * s * 4);
  const bars = [[3, 5, 9], [7, 9, 6], [11, 13, 3]]; // [xStart, xEnd, yTop]
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const corner = (x < 2 || x > 13) && (y < 2 || y > 13) && Math.hypot(x < 2 ? 2 - x : x - 13, y < 2 ? 2 - y : y - 13) > 2;
      if (corner) continue; // transparent
      const isBar = bars.some(([a, b, top]) => x >= a && x < b && y >= top && y < 13);
      buf.set(isBar ? [255, 255, 255, 255] : [87, 119, 217, 255], i); // BGRA
    }
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}

function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show / Hide', click: toggleWindow },
    { label: 'Refresh now', click: () => win && win.webContents.send('refresh') },
    { label: 'Settings…', click: openSettings },
    { type: 'separator' },
    { label: 'Always on top', type: 'checkbox', checked: settings.get().alwaysOnTop,
      click: (i) => applySettings(settings.update({ alwaysOnTop: i.checked })) },
    { type: 'separator' },
    { label: `Quit ${APP_NAME}`, click: () => app.quit() },
  ]));
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip(APP_NAME);
  tray.on('click', toggleWindow);
  buildTrayMenu();
}

const senderWin = (e) => BrowserWindow.fromWebContents(e.sender);

// Only accept IPC from ClauMeter's own local pages (renderer/ folder).
const RENDERER_URL = pathToFileURL(path.join(__dirname, 'renderer') + path.sep).href;
const trusted = (e) => !!(e.senderFrame && e.senderFrame.url.startsWith(RENDERER_URL));
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => (trusted(e) ? fn(e, ...a) : null));
const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (trusted(e)) fn(e, ...a); });

// Window sizes come from the renderer: accept only sane, finite numbers.
const num = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min);

handle('usage:get', (e, opts) => getUsage({ force: !!(opts && opts.force) }));
handle('settings:get', () => settings.get());
handle('app:info', () => ({ packaged: app.isPackaged, version: app.getVersion() }));
handle('settings:set', (e, patch) => {
  const s = settings.update(patch); // sanitized against defaults in src/settings.js
  applySettings(s);
  return s;
});
handle('win:getBounds', (e) => senderWin(e).getBounds());

// Renderer reports its content size; resize the window around it (top-left anchored).
on('win:fit', (e, size) => {
  const w = senderWin(e);
  if (!w || !size) return;
  const { workArea } = screen.getDisplayMatching(w.getBounds());
  const width = Math.ceil(num(size.width, 60, workArea.width));
  const height = Math.ceil(num(size.height, 40, workArea.height - 32));
  if (w === win && !positioned) {
    w.setBounds({ x: workArea.x + workArea.width - width - 16, y: workArea.y + 16, width, height });
    positioned = true;
  } else {
    // keep the window on screen when it grows
    const b = w.getBounds();
    const x = Math.max(workArea.x, Math.min(b.x, workArea.x + workArea.width - width));
    const y = Math.max(workArea.y, Math.min(b.y, workArea.y + workArea.height - height));
    w.setBounds({ x, y, width, height });
  }
  if (!w.isVisible()) w.show();
});

// Used while dragging a resize handle (position can change for left/top edges).
on('win:setBounds', (e, b) => {
  const w = senderWin(e);
  if (!w || !b) return;
  const { workArea } = screen.getDisplayMatching(w.getBounds());
  w.setBounds({
    x: Math.round(num(b.x, -10000, 10000)), y: Math.round(num(b.y, -10000, 10000)),
    width: Math.ceil(num(b.width, 60, workArea.width)), height: Math.ceil(num(b.height, 40, workArea.height)),
  });
});

on('app:settings', openSettings);
on('settings:close', () => settingsWin && settingsWin.close());
on('app:quit', () => app.quit());

// ClauMeter only shows its own local pages: block navigation, pop-ups and webviews.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (ev) => ev.preventDefault());
  contents.on('will-attach-webview', (ev) => ev.preventDefault());
});

app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

app.whenReady().then(() => {
  applyLoginItem(settings.get()); // keep Windows in sync with the saved choice
  createWindow();
  createTray();
});

// Keep running in the tray when windows close; quit only via Quit.
app.on('window-all-closed', (e) => e.preventDefault());
