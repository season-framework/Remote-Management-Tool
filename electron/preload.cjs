const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const subscribe = (channel, callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('sshManager', {
  getAppInfo: () => invoke('app:getInfo'),
  readConfig: () => invoke('ssh:readConfig'),
  saveConfig: (payload) => invoke('ssh:saveConfig', payload),
  readRawConfig: () => invoke('ssh:readRawConfig'),
  saveRawConfig: (payload) => invoke('ssh:saveRawConfig', payload),
  getKeyStatus: () => invoke('ssh:getKeyStatus'),
  generateKey: (payload) => invoke('ssh:generateKey', payload),
  deleteKey: () => invoke('ssh:deleteKey'),
  testConnection: (payload) => invoke('ssh:testConnection', payload),
  fixKnownHostIssue: (payload) => invoke('ssh:fixKnownHostIssue', payload),
  testHostStatuses: (payload) => invoke('ssh:testHostStatuses', payload),
  inspectAuthorizedKeys: (payload) => invoke('ssh:inspectAuthorizedKeys', payload),
  patchAuthorizedKey: (payload) => invoke('ssh:patchAuthorizedKey', payload),
  deleteAuthorizedKey: (payload) => invoke('ssh:deleteAuthorizedKey', payload),
  listMacros: () => invoke('macro:list'),
  saveMacro: (macro) => invoke('macro:save', macro),
  saveMacros: (macros) => invoke('macro:saveAll', macros),
  deleteMacro: (macroId) => invoke('macro:delete', macroId),
  runMacro: (payload) => invoke('macro:run', payload),
  sendRunInput: (payload) => invoke('run:input', payload),
  exportMacro: (macro) => invoke('macro:export', macro),
  importMacro: () => invoke('macro:import'),
  createBackup: () => invoke('backup:create'),
  restoreBackup: () => invoke('backup:restore'),
  createMacroBackup: () => invoke('backup:createMacros'),
  restoreMacroBackup: () => invoke('backup:restoreMacros'),
  listRemoteFiles: (payload) => invoke('file:list', payload),
  downloadRemoteFile: (payload) => invoke('file:download', payload),
  downloadRemoteFiles: (payload) => invoke('file:downloadMany', payload),
  uploadRemoteFiles: (payload) => invoke('file:upload', payload),
  moveRemoteFile: (payload) => invoke('file:move', payload),
  moveRemoteFiles: (payload) => invoke('file:moveMany', payload),
  readRemoteFileText: (payload) => invoke('file:readText', payload),
  writeRemoteFileText: (payload) => invoke('file:writeText', payload),
  readRemoteFileData: (payload) => invoke('file:readData', payload),
  deleteRemoteFile: (payload) => invoke('file:delete', payload),
  deleteRemoteFiles: (payload) => invoke('file:deleteMany', payload),
  getDroppedFilePath: (file) => webUtils?.getPathForFile?.(file) || file?.path || '',
  startTerminal: (payload) => invoke('terminal:start', payload),
  writeTerminal: (payload) => invoke('terminal:write', payload),
  resizeTerminal: (payload) => invoke('terminal:resize', payload),
  stopTerminal: (payload) => invoke('terminal:stop', payload),
  onTerminalData: (callback) => subscribe('terminal:data', callback),
  onTerminalStatus: (callback) => subscribe('terminal:status', callback),
  onRunEvent: (callback) => subscribe('run:event', callback),
  selectFiles: () => invoke('dialog:selectFiles'),
  selectDirectories: () => invoke('dialog:selectDirectories'),
  selectUploadPaths: () => invoke('dialog:selectUploadPaths'),
});
