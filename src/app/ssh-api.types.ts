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
  name: string;
  description: string;
  script: string;
  uploads: MacroUpload[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CommandStep {
  label: string;
  command: string;
  code: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface RemoteRunResult {
  ok: boolean;
  hostAlias: string;
  macro?: MacroDefinition;
  steps: CommandStep[];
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

export interface SshManagerApi {
  readConfig(): Promise<SshConfigState>;
  saveConfig(payload: Pick<SshConfigState, 'rawPreamble' | 'rawTail' | 'hosts'>): Promise<SshConfigState>;
  getKeyStatus(): Promise<SshKeyStatus>;
  generateKey(payload: { overwrite: boolean; bits: number; comment: string }): Promise<SshKeyStatus>;
  deleteKey(): Promise<SshKeyStatus>;
  testConnection(payload: { hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteRunResult>;
  inspectAuthorizedKeys(payload: { hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteAuthorizedKeysResult>;
  patchAuthorizedKey(payload: { hostAlias?: string; host?: SshHostEntry; password?: string }): Promise<RemoteRunResult>;
  deleteAuthorizedKey(payload: { hostAlias?: string; host?: SshHostEntry; password?: string; keyLine: string }): Promise<RemoteRunResult>;
  listMacros(): Promise<MacroDefinition[]>;
  saveMacro(macro: MacroDefinition): Promise<MacroDefinition[]>;
  deleteMacro(macroId: string): Promise<MacroDefinition[]>;
  runMacro(payload: { hostAlias?: string; host?: SshHostEntry; macroId: string; password?: string }): Promise<RemoteRunResult>;
  selectFiles(): Promise<string[]>;
  selectDirectories(): Promise<string[]>;
  selectUploadPaths(): Promise<string[]>;
}
