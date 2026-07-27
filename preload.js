const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getScreenSources: () => ipcRenderer.invoke('get-screen-sources'),
  notify: (title, body) => ipcRenderer.send('notify', { title, body }),
  showPopup: (text) => ipcRenderer.send('show-popup', text),
  closePopup: () => ipcRenderer.send('close-popup'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  focusMain: () => ipcRenderer.send('focus-main'),
  onTriggerCheck: (cb) => ipcRenderer.on('trigger-check', () => cb()),
  onTriggerCheckWithQuestion: (cb) => ipcRenderer.on('trigger-check-with-question', (e, text) => cb(text)),
  onPopupText: (cb) => ipcRenderer.on('popup-text', (e, text) => cb(text)),
  submitInstruction: (text) => ipcRenderer.send('instruction-submit', text),
  cancelInstruction: () => ipcRenderer.send('instruction-cancel'),
  onResetInstruction: (cb) => ipcRenderer.on('reset-instruction', () => cb())
});
