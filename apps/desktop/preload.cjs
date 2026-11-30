const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fayzDesktop', {
  request: input => ipcRenderer.invoke('api-request', input),
  notify: input => ipcRenderer.send('notify', { title: String(input?.title || ''), body: String(input?.body || ''), orderId: Number.isSafeInteger(input?.orderId) ? input.orderId : undefined }),
  saveSession: token => ipcRenderer.invoke('session-save', token),
  loadSession: () => ipcRenderer.invoke('session-load'),
  clearSession: () => ipcRenderer.invoke('session-clear'),
  onOpenOrder: callback => { ipcRenderer.removeAllListeners('open-order'); ipcRenderer.on('open-order', (_event, id) => callback(id)); },
  setBadge: count => ipcRenderer.send('badge', Number.isSafeInteger(count) ? count : 0),
  realtime: {
    start: token => ipcRenderer.send('realtime-start', String(token || '')),
    stop: () => ipcRenderer.send('realtime-stop'),
    onSignal: callback => { ipcRenderer.removeAllListeners('realtime-signal'); ipcRenderer.on('realtime-signal', (_event, kind) => callback(['sync', 'open', 'closed'].includes(kind) ? kind : 'sync')); },
  },
});
