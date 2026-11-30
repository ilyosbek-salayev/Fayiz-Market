const { app, BrowserWindow, shell, ipcMain, Notification, safeStorage, session, Tray, Menu, nativeImage, dialog, powerMonitor } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { trustedSender } = require('./bridge-policy.cjs');
const { readFileSync, writeFileSync, rmSync, existsSync } = require('node:fs');
const apiUrl = JSON.parse(readFileSync(path.join(__dirname, 'api-url.json'), 'utf8')).apiUrl;
if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(apiUrl)) throw new Error('A secure API URL is required');
app.setName('Fayz Market Admin'); // user data folder: …/Fayz Market Admin (not the npm package name)
app.setAppUserModelId('uz.fayzmarket.admin'); // Windows: notifications are attributed to the installed app
// QA runs of the unpackaged app may use a throw-away profile; a packaged app always uses the normal one.
if (!app.isPackaged && process.env.FAYZ_QA_USER_DATA) app.setPath('userData', process.env.FAYZ_QA_USER_DATA);
const qaLog = (...args) => { if (process.env.FAYZ_QA_LOG === '1') console.log('[fayz-qa]', ...args); };
// One running copy: a second launch (or the login item) just brings the existing window forward.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showWindow());

let mainWindow = null;
const expectedURL = pathToFileURL(path.join(__dirname, 'web', 'index.html')).href;
function requireTrusted(event) { if (!trustedSender(event, mainWindow, expectedURL)) throw new Error('Untrusted IPC sender'); }
ipcMain.handle('api-request', async (_event, input) => {
  requireTrusted(_event);
  if (!/^\/(admin|courier|categories|settings|products|orders|images|p)(\/|\?|$)/.test(input.path) || input.path.includes('..') || input.path.includes('//')) throw new Error('Invalid API path');
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(input.method)) throw new Error('Invalid method');
  const headers = {};
  if (typeof input.authorization === 'string' && /^Bearer [a-f0-9]{64}$/.test(input.authorization)) headers.Authorization = input.authorization;
  if (typeof input.contentType === 'string' && /^application\/json$|^image\/(jpeg|png|webp)$/.test(input.contentType)) headers['Content-Type'] = input.contentType;
  const body = input.body ? (typeof input.body === 'string' ? input.body : Uint8Array.from(input.body)) : undefined;
  if (body && body.length > 5_100_000) throw new Error('Request too large');
  const response = await fetch(apiUrl + input.path, { method: input.method, headers, body });
  return { status: response.status, data: await response.json() };
});

// OS notification (macOS Notification Center / Windows toast). Clicking it focuses the app and opens the order.
ipcMain.on('notify', (_event, input) => {
  if (!trustedSender(_event, mainWindow, expectedURL)) return;
  if (!Notification.isSupported() || typeof input?.title !== 'string') return;
  const note = new Notification({ title: input.title.slice(0, 120), body: String(input.body || '').slice(0, 240), silent: false });
  note.on('click', () => {
    showWindow();
    if (Number.isSafeInteger(input.orderId)) mainWindow.webContents.send('open-order', input.orderId);
  });
  note.show();
  qaLog('notify', JSON.stringify({ title: input.title, orderId: input.orderId ?? null, windowVisible: !!mainWindow?.isVisible() }));
});

// ---------- Realtime (1.2.4) ----------
// The dashboard WebSocket lives here, in the main process, so it keeps working while the window is hidden in the
// tray. It carries only a bare "sync" signal; the page then reads /admin/sync through its own session.
const rt = { token: '', ws: null, want: false, retry: 0, timer: null, beat: null, pongWait: null };
const rtSignal = kind => { qaLog('realtime', kind); mainWindow?.webContents.send('realtime-signal', kind); };
function rtOpen() {
  clearTimeout(rt.timer); clearInterval(rt.beat); clearTimeout(rt.pongWait);
  if (!rt.want || !rt.token) return;
  const previous = rt.ws; rt.ws = null; try { previous?.close(); } catch { /* closed */ }
  let ws;
  try { ws = new WebSocket(apiUrl.replace(/^http/, 'ws') + '/admin/realtime', ['fayz.v1', rt.token]); } catch { return rtLater(); }
  rt.ws = ws;
  ws.addEventListener('open', () => {
    if (rt.ws !== ws || !rt.want) return;
    rt.retry = 0; rtSignal('open');
    rt.beat = setInterval(() => { try { ws.send('ping'); } catch { /* closing */ } clearTimeout(rt.pongWait); rt.pongWait = setTimeout(() => { try { ws.close(); } catch { /* */ } }, 10_000); }, 25_000);
  });
  ws.addEventListener('message', event => { if (rt.ws !== ws || !rt.want) return; if (event.data === 'pong') { clearTimeout(rt.pongWait); return; } rtSignal('sync'); });
  ws.addEventListener('close', () => { if (rt.ws === ws) { clearInterval(rt.beat); clearTimeout(rt.pongWait); rt.ws = null; rtSignal('closed'); rtLater(); } });
  ws.addEventListener('error', () => { /* close follows */ });
}
function rtLater() { if (!rt.want) return; clearTimeout(rt.timer); rt.timer = setTimeout(rtOpen, [1, 2, 5, 10, 30][Math.min(rt.retry++, 4)] * 1000); }
ipcMain.on('realtime-start', (event, token) => {
  if (!trustedSender(event, mainWindow, expectedURL) || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return;
  if (rt.want && rt.token === token && rt.ws) { rtSignal(rt.ws.readyState === 1 ? 'open' : 'closed'); return; }
  rt.token = token; rt.want = true; rt.retry = 0; rtOpen();
});
ipcMain.on('realtime-stop', event => {
  if (!trustedSender(event, mainWindow, expectedURL)) return;
  rt.want = false; rt.token = ''; clearTimeout(rt.timer); clearInterval(rt.beat); clearTimeout(rt.pongWait);
  const ws = rt.ws; rt.ws = null; try { ws?.close(); } catch { /* closed */ }
});

// Badge: dock (macOS) / launcher (Linux) number and the tray tooltip; Windows shows it in the window title.
ipcMain.on('badge', (event, count) => {
  if (!trustedSender(event, mainWindow, expectedURL)) return;
  const n = Number.isSafeInteger(count) && count > 0 ? count : 0;
  try { app.setBadgeCount(n); } catch { /* unsupported */ }
  tray?.setToolTip(n ? `Fayz Market Admin — ${n > 99 ? '99+' : n} ta yangi buyurtma` : 'Fayz Market Admin');
});

// ---------- Background (tray) — only with the user's consent ----------
const prefsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');
let prefs = { background: null, openAtLogin: false };
try { prefs = { ...prefs, ...JSON.parse(readFileSync(prefsFile(), 'utf8')) }; } catch { /* first run */ }
const savePrefs = () => { try { writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch { /* read-only profile */ } };
let tray = null, quitting = false;
app.on('before-quit', () => { quitting = true; });
function showWindow() { if (!mainWindow) createWindow(); mainWindow.show(); mainWindow.focus(); }
function setOpenAtLogin(on) {
  prefs.openAtLogin = on; savePrefs();
  try { app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true, args: ['--hidden'] }); } catch { /* unsupported (Linux) */ }
  buildTray();
}
function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 18, height: 18 }));
    tray.setToolTip('Fayz Market Admin');
    tray.on('click', showWindow);
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Fayz Market Admin’ni ochish', click: showWindow },
    { type: 'separator' },
    { label: 'Oyna yopilganda fonda ishlash (bildirishnomalar)', type: 'checkbox', checked: prefs.background === true, click: item => { prefs.background = item.checked; savePrefs(); } },
    { label: 'Kompyuter yoqilganda ishga tushirish', type: 'checkbox', checked: !!prefs.openAtLogin, click: item => setOpenAtLogin(item.checked) },
    { type: 'separator' },
    { label: 'Butunlay chiqish', click: () => { quitting = true; app.quit(); } },
  ]));
}
async function onClose(event) {
  if (quitting) return;
  event.preventDefault();
  if (prefs.background === null) {
    const r = await dialog.showMessageBox(mainWindow, { type: 'question', buttons: ['Ha, fonda ishlasin', 'Yoʻq, dasturdan chiqish'], defaultId: 0, cancelId: 1, noLink: true,
      message: 'Oyna yopilgach ham yangi buyurtmalar haqida xabar berilsinmi?',
      detail: 'Fayz Market Admin fonda (tray / menyu satrida) ishlab turadi. Istalgan vaqt tray menyusidan oʻchirasiz yoki «Butunlay chiqish» ni tanlaysiz.' });
    prefs.background = r.response === 0; savePrefs(); buildTray();
  }
  if (prefs.background) { mainWindow.hide(); qaLog('window', 'hidden-to-tray'); return; }
  quitting = true; app.quit();
}

// The staff session token is encrypted with the OS keychain (macOS Keychain / Windows DPAPI) — never stored in plain text.
const sessionFile = () => path.join(app.getPath('userData'), 'session.bin');
ipcMain.handle('session-save', (_event, token) => {
  requireTrusted(_event);
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !safeStorage.isEncryptionAvailable()) return false;
  writeFileSync(sessionFile(), safeStorage.encryptString(token), { mode: 0o600 }); return true;
});
ipcMain.handle('session-load', event => {
  requireTrusted(event);
  try { if (!existsSync(sessionFile()) || !safeStorage.isEncryptionAvailable()) return ''; const token = safeStorage.decryptString(readFileSync(sessionFile())); return /^[a-f0-9]{64}$/.test(token) ? token : ''; } catch { return ''; }
});
ipcMain.handle('session-clear', event => { requireTrusted(event); try { rmSync(sessionFile(), { force: true }); } catch { /* already gone */ } });

function createWindow(hidden = false) {
  // backgroundThrottling off: a hidden (tray) window must still react to realtime signals right away.
  mainWindow = new BrowserWindow({ width: 1280, height: 820, minWidth: 760, minHeight: 540, show: !hidden, title: 'Fayz Market Admin', backgroundColor: '#FAFAF7', icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs') } });
  mainWindow.on('close', onClose);
  mainWindow.loadFile(path.join(__dirname, 'web', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.on('closed', () => { mainWindow = null; });
}
app.whenReady().then(() => {
  // The page is loaded from file://, which sends no Referer. Google Maps browser keys are restricted by referrer
  // to the API origin, so requests to Google Maps carry that origin (only for maps.googleapis.com / gstatic).
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://maps.googleapis.com/*', 'https://maps.gstatic.com/*'] }, (details, done) => {
    done({ requestHeaders: { ...details.requestHeaders, Referer: apiUrl + '/' } });
  });
  // Started by the login item: stay in the tray until the user opens the window.
  createWindow(process.argv.includes('--hidden') || !!app.getLoginItemSettings().wasOpenedAsHidden);
  buildTray();
  powerMonitor.on('resume', () => { if (rt.want) { rt.retry = 0; rtOpen(); } });
  app.on('activate', () => showWindow());
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || !prefs.background) app.quit(); });
