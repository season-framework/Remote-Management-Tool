export interface SshHostEntry {
  id: string;
  lineNumber?: number;
  hostPatterns: string;
  alias: string;
  hostName: string;
  user: string;
  port: string;
  identityFile: string;
  proxyJump: string;
  forwardAgent: string;
  serverAliveInterval: string;
  strictHostKeyChecking: string;
  tags: string[];
  optionsText: string;
  leadingText: string;
}

export interface SshConfigState {
  sshDir: string;
  configPath: string;
  rawPreamble: string;
  rawTail: string;
  hosts: SshHostEntry[];
  backupPath?: string | null;
}

export interface RawSshConfig {
  configPath: string;
  content: string;
  backupPath?: string | null;
}

export interface SshKeyStatus {
  sshDir: string;
  privateKeyPath: string;
  publicKeyPath: string;
  privateExists: boolean;
  publicExists: boolean;
  fingerprint: string;
  publicKey: string;
  updatedAt: string;
}

export interface MacroUpload {
  localPath: string;
  remotePath: string;
}

export interface MacroDefinition {
  id: string;
  scope?: 'global' | 'host';
  hostAlias?: string;
  name: string;
  description: string;
  script: string;
  uploads: MacroUpload[];
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppInfo {
  title: string;
  version: string;
  platform: string;
  userDataPath: string;
}

export interface CodexConfigResult {
  ok: boolean;
  changed: boolean;
  configPath: string;
  message: string;
}

export interface CommandStep {
  label: string;
  command: string;
  code: number;
  signal?: string;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface KnownHostIssue {
  kind: 'known-host-changed';
  host: string;
  knownHostsPath: string;
  lineNumber: number;
  keyType: string;
  fingerprint: string;
}

export interface RemoteRunResult {
  ok: boolean;
  hostAlias: string;
  macro?: MacroDefinition;
  steps: CommandStep[];
  knownHostIssue?: KnownHostIssue;
}

export interface KnownHostFixResult {
  ok: boolean;
  knownHostsPath: string;
  lineNumber: number;
  removedLine: string;
  message: string;
}

export interface RemoteRunEvent {
  runId: string;
  hostAlias: string;
  kind?: 'connection-test' | 'macro';
  type: 'start' | 'step-start' | 'stdout' | 'stderr' | 'step-end' | 'done' | 'error';
  title?: string;
  label?: string;
  command?: string;
  data?: string;
  step?: CommandStep;
  result?: RemoteRunResult;
  message?: string;
  at?: string;
}

export interface RemoteRunInputResult {
  ok: boolean;
  runId: string;
  message: string;
}

export interface FileTransferResult {
  ok: boolean;
  canceled?: boolean;
  extension: string;
  path?: string;
  message: string;
  included?: string[];
  restored?: string[];
  macro?: MacroDefinition;
  macros?: MacroDefinition[];
}

export interface HostConnectionStatus {
  id: string;
  alias: string;
  ok: boolean;
  status: 'online' | 'offline' | 'skipped';
  durationMs: number;
  message: string;
  checkedAt: string;
}

export interface RemoteAuthorizedKeyEntry {
  id: string;
  lineNumber: number;
  rawLine: string;
  keyType: string;
  keyBlob: string;
  comment: string;
  fingerprint: string;
  matchesLocal: boolean;
}

export interface RemoteAuthorizedKeysResult extends RemoteRunResult {
  localPublicKey: RemoteAuthorizedKeyEntry | null;
  remoteKeys: RemoteAuthorizedKeyEntry[];
  registered: boolean;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink' | 'other';
  size: number;
  modifiedAt: string;
  mode: number;
}

export interface RemoteFileListResult {
  ok: boolean;
  hostAlias: string;
  path: string;
  parentPath: string;
  entries: RemoteFileEntry[];
  message: string;
}

export interface RemoteFileTransferResult {
  ok: boolean;
  canceled?: boolean;
  hostAlias: string;
  remotePath: string;
  targetPath?: string;
  localPath?: string;
  localPaths?: string[];
  transferred?: string[];
  message: string;
}

export interface RemoteFileTextResult {
  ok: boolean;
  hostAlias: string;
  remotePath: string;
  content: string;
  message: string;
}

export interface RemoteFileDataResult {
  ok: boolean;
  hostAlias: string;
  remotePath: string;
  mimeType: string;
  base64: string;
  message: string;
}

export interface TerminalStartResult {
  sessionId: string;
  hostAlias: string;
}

export interface TerminalEvent {
  sessionId: string;
  data?: string;
  status?: string;
  message?: string;
}

export interface SshManagerApi {
  getAppInfo(): Promise<AppInfo>;
  configureCodexRemoteConnections(): Promise<CodexConfigResult>;
  readConfig(): Promise<SshConfigState>;
  saveConfig(payload: Pick<SshConfigState, 'rawPreamble' | 'rawTail' | 'hosts'>): Promise<SshConfigState>;
  readRawConfig(): Promise<RawSshConfig>;
  saveRawConfig(payload: { content: string }): Promise<RawSshConfig>;
  getKeyStatus(): Promise<SshKeyStatus>;
  generateKey(payload: { overwrite: boolean; bits: number; comment: string }): Promise<SshKeyStatus>;
  deleteKey(): Promise<SshKeyStatus>;
  testConnection(payload: { runId?: string; hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteRunResult>;
  fixKnownHostIssue(payload: { hostAlias?: string; host?: SshHostEntry; knownHostIssue: KnownHostIssue }): Promise<KnownHostFixResult>;
  testHostStatuses(payload: { hosts: SshHostEntry[] }): Promise<HostConnectionStatus[]>;
  inspectAuthorizedKeys(payload: { hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteAuthorizedKeysResult>;
  patchAuthorizedKey(payload: { hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteRunResult>;
  deleteAuthorizedKey(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; keyLine: string }): Promise<RemoteRunResult>;
  listMacros(): Promise<MacroDefinition[]>;
  saveMacro(macro: MacroDefinition): Promise<MacroDefinition[]>;
  saveMacros(macros: MacroDefinition[]): Promise<MacroDefinition[]>;
  deleteMacro(macroId: string): Promise<MacroDefinition[]>;
  runMacro(payload: { runId?: string; hostAlias?: string; host?: SshHostEntry; macroId: string; password?: string }): Promise<RemoteRunResult>;
  sendRunInput(payload: { runId: string; input: string }): Promise<RemoteRunInputResult>;
  exportMacro(macro: MacroDefinition): Promise<FileTransferResult>;
  importMacro(): Promise<FileTransferResult>;
  createBackup(): Promise<FileTransferResult>;
  restoreBackup(): Promise<FileTransferResult>;
  createMacroBackup(): Promise<FileTransferResult>;
  restoreMacroBackup(): Promise<FileTransferResult>;
  listRemoteFiles(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; path: string }): Promise<RemoteFileListResult>;
  downloadRemoteFile(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string }): Promise<RemoteFileTransferResult>;
  downloadRemoteFiles(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePaths: string[] }): Promise<RemoteFileTransferResult>;
  uploadRemoteFiles(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string; localPaths: string[] }): Promise<RemoteFileTransferResult>;
  moveRemoteFile(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; sourcePath: string; targetPath: string }): Promise<RemoteFileTransferResult>;
  moveRemoteFiles(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; sourcePaths: string[]; targetPath: string }): Promise<RemoteFileTransferResult>;
  readRemoteFileText(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string }): Promise<RemoteFileTextResult>;
  writeRemoteFileText(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string; content: string }): Promise<RemoteFileTransferResult>;
  readRemoteFileData(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string }): Promise<RemoteFileDataResult>;
  deleteRemoteFile(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePath: string }): Promise<RemoteFileTransferResult>;
  deleteRemoteFiles(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; remotePaths: string[] }): Promise<RemoteFileTransferResult>;
  getDroppedFilePath(file: File): string;
  startTerminal(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; cols?: number; rows?: number }): Promise<TerminalStartResult>;
  writeTerminal(payload: { sessionId: string; data: string }): Promise<{ ok: boolean }>;
  resizeTerminal(payload: { sessionId: string; cols: number; rows: number }): Promise<{ ok: boolean }>;
  stopTerminal(payload: { sessionId: string }): Promise<{ ok: boolean }>;
  onTerminalData(callback: (event: TerminalEvent) => void): () => void;
  onTerminalStatus(callback: (event: TerminalEvent) => void): () => void;
  onRunEvent(callback: (event: RemoteRunEvent) => void): () => void;
  selectFiles(): Promise<string[]>;
  selectDirectories(): Promise<string[]>;
  selectUploadPaths(): Promise<string[]>;
}
