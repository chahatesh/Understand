const { app, BrowserWindow, ipcMain, desktopCapturer, globalShortcut, Notification, Tray, Menu, shell, screen, nativeImage } = require('electron');
const path = require('path');

let mainWindow = null;
let popupWindow = null;
let instructionWindow = null;
let tray = null;
let isQuitting = false;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    show: true,
    backgroundColor: '#efe9dc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // needed so getUserMedia({video:{mandatory:{chromeMediaSource:'desktop', ...}}}) works
      sandbox: false,
      // the window stays alive but hidden in the background (tray-only) so the global
      // shortcut keeps working — without this, Chromium throttles timers/rendering on
      // hidden windows and screen captures can silently stop updating
      backgroundThrottling: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Grant desktop capture requests silently — the renderer already asks the
  // user via our own picker UI, so this just lets Chromium's internal check pass.
  mainWindow.webContents.session.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      callback({ video: sources[0], audio: 'loopback' });
    });
  }, { useSystemPicker: false });

  // The renderer calls getUserMedia with a chromeMediaSourceId directly (not
  // getDisplayMedia), which still needs the 'media' permission granted or Chromium
  // silently blocks it — this is very likely why sharing looked like it "started"
  // but nothing actually came through.
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === 'media');
  });

  // Don't actually quit when the window is closed — keep running so the
  // global Shift+Enter shortcut keeps working from any app. Quit via the
  // tray menu or Cmd/Ctrl+Q instead.
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  // 16x16 transparent-ish dot icon built inline so we don't need an asset file.
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAiUlEQVR4Ae3XsQmAMBCF4WdhYWFhYWFhYSGCq7iCK7iAM1jZuoAgKFhY2AoKgpX' +
    '4hxAIB0kO7uD/4CDcJblcAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4CkyIB/2fD3IaAAAAAElFTkSuQmCC'
  );
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Understand — running in the background');
  const menu = Menu.buildFromTemplate([
    { label: 'Open Understand', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { label: 'Check Screen Now (Shift+Enter)', click: () => triggerCheck() },
    { type: 'separator' },
    { label: 'Quit Understand', click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => { mainWindow.show(); mainWindow.focus(); });
}

/* ---------- Global shortcuts, usable from any application ---------- */
function triggerCheck() {
  notify('Understand', 'Checking your screen…');
  if (mainWindow) mainWindow.webContents.send('trigger-check');
}
function triggerInstruction() {
  showInstructionWindow();
}

/* Small always-on-top prompt that floats over whatever app is focused (e.g. Chrome) —
   it does NOT show or focus the main window, so the app you were looking at stays visible
   and focused underneath it. Enter submits and triggers the screen check; Esc cancels. */
function showInstructionWindow() {
  if (instructionWindow && !instructionWindow.isDestroyed()) {
    instructionWindow.webContents.send('reset-instruction');
    positionPopup(instructionWindow);
    instructionWindow.show();
    instructionWindow.focus();
    instructionWindow.moveTop();
    return;
  }
  instructionWindow = new BrowserWindow({
    width: 380,
    height: 150,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#15181a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  instructionWindow.setAlwaysOnTop(true, 'screen-saver');
  instructionWindow.loadFile(path.join(__dirname, 'renderer', 'instruction.html'));
  instructionWindow.once('ready-to-show', () => {
    positionPopup(instructionWindow);
    instructionWindow.show();
    instructionWindow.focus();
    instructionWindow.moveTop();
  });
}
function closeInstructionWindow() {
  if (instructionWindow && !instructionWindow.isDestroyed()) instructionWindow.hide();
}

function registerShortcuts() {
  // Quick check, no question asked
  const okShift = globalShortcut.register('Shift+Enter', () => triggerCheck());
  // "What happened?" instruction box first
  const okCtrlShift = globalShortcut.register('CommandOrControl+Shift+Enter', () => triggerInstruction());
  if (!okShift) console.warn('Could not register Shift+Enter — another app may already own it.');
  if (!okCtrlShift) console.warn('Could not register Ctrl/Cmd+Shift+Enter — another app may already own it.');
}

function notify(title, body) {
  if (Notification.isSupported()) {
    new Notification({ title, body, silent: false }).show();
  }
}

/* ---------- Response popup: small always-on-top window that appears in front ---------- */
function showResponsePopup(text) {
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.webContents.send('popup-text', text);
    positionPopup(popupWindow);
    popupWindow.show();
    popupWindow.moveTop();
    return;
  }
  popupWindow = new BrowserWindow({
    width: 380,
    height: 220,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#15181a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  popupWindow.setAlwaysOnTop(true, 'screen-saver');
  popupWindow.loadFile(path.join(__dirname, 'renderer', 'popup.html'));
  popupWindow.webContents.once('did-finish-load', () => {
    popupWindow.webContents.send('popup-text', text);
    positionPopup(popupWindow);
    popupWindow.show();
    popupWindow.moveTop();
  });
}

function positionPopup(win) {
  const display = screen.getPrimaryDisplay();
  const { width } = display.workAreaSize;
  const bounds = win.getBounds();
  win.setPosition(display.workArea.x + width - bounds.width - 20, display.workArea.y + 20);
}

/* ---------- IPC ---------- */
ipcMain.handle('get-screen-sources', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 200, height: 120 } });
  return sources.map(s => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() }));
});
ipcMain.on('notify', (e, { title, body }) => notify(title || 'Understand', body || ''));
ipcMain.on('show-popup', (e, text) => showResponsePopup(text));
ipcMain.on('close-popup', () => { if (popupWindow && !popupWindow.isDestroyed()) popupWindow.hide(); });
ipcMain.on('open-external', (e, url) => shell.openExternal(url));
ipcMain.on('focus-main', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });
ipcMain.on('instruction-submit', (e, text) => {
  closeInstructionWindow();
  if (mainWindow) mainWindow.webContents.send('trigger-check-with-question', text);
});
ipcMain.on('instruction-cancel', () => { closeInstructionWindow(); });

app.whenReady().then(() => {
  createMainWindow();
  createTray();
  registerShortcuts();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    else mainWindow.show();
  });
});

app.on('window-all-closed', (e) => {
  // keep the app (and its global shortcut) alive in the background
  e.preventDefault?.();
});

app.on('before-quit', () => { isQuitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); });
