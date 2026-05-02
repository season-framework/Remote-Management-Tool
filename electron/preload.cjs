const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('sshManager', {
  readConfig: () => invoke('ssh:readConfig'),
  saveConfig: (payload) => invoke('ssh:saveConfig', payload),
  getKeyStatus: () => invoke('ssh:getKeyStatus'),
  generateKey: (payload) => invoke('ssh:generateKey', payload),
  deleteKey: () => invoke('ssh:deleteKey'),
  testConnection: (payload) => invoke('ssh:testConnection', payload),
  inspectAuthorizedKeys: (payload) => invoke('ssh:inspectAuthorizedKeys', payload),
  patchAuthorizedKey: (payload) => invoke('ssh:patchAuthorizedKey', payload),
  deleteAuthorizedKey: (payload) => invoke('ssh:deleteAuthorizedKey', payload),
  listMacros: () => invoke('macro:list'),
  saveMacro: (macro) => invoke('macro:save', macro),
  deleteMacro: (macroId) => invoke('macro:delete', macroId),
  runMacro: (payload) => invoke('macro:run', payload),
  selectFiles: () => invoke('dialog:selectFiles'),
  selectDirectories: () => invoke('dialog:selectDirectories'),
  selectUploadPaths: () => invoke('dialog:selectUploadPaths'),
});
