const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { Client, utils: sshUtils } = require('ssh2');

let mainWindow;
const terminalSessions = new Map();
const activeRunInputs = new Map();
const APP_TITLE = 'SEASON Remote Management Tool';
const APP_ICON_PATH = path.join(__dirname, 'assets', 'icon.png');

const MANAGED_OPTION_KEYS = new Set([
  'hostname',
  'user',
  'port',
  'identityfile',
  'proxyjump',
  'forwardagent',
  'serveraliveinterval',
  'stricthostkeychecking',
]);
const OPENSSH_NON_INTERACTIVE_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=1'];
const HOST_STATUS_OPTIONS = [
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'ConnectionAttempts=1',
  '-o',
  'NumberOfPasswordPrompts=0',
  '-o',
  'ServerAliveInterval=5',
  '-o',
  'ServerAliveCountMax=1',
];
const TAG_COMMENT_PATTERN = /^\s*#\s*remote-mgmt-tags\s*:\s*(.*)$/i;
const FULL_BACKUP_EXTENSION = 'rmgbackup';
const MACRO_BACKUP_EXTENSION = 'rmgmacros';
const MACRO_FILE_EXTENSION = 'rmgmacro';
const FULL_BACKUP_MAGIC = 'remote-mgmt.full-backup';
const MACRO_BACKUP_MAGIC = 'remote-mgmt.macro-backup';
const MACRO_FILE_MAGIC = 'remote-mgmt.macro';

function getHomeDir() {
  if (process.platform === 'win32' && process.env.USERPROFILE) {
    return path.resolve(process.env.USERPROFILE);
  }
  return os.homedir();
}

function getSshDir() {
  return path.join(getHomeDir(), '.ssh');
}

function getConfigPath() {
  return path.join(getSshDir(), 'config');
}

function getPrivateKeyPath() {
  return path.join(getSshDir(), 'id_rsa');
}

function getPublicKeyPath() {
  return `${getPrivateKeyPath()}.pub`;
}

function getMacroStorePath() {
  return path.join(app.getPath('userData'), 'macros.json');
}

function getCodexConfigPath() {
  return path.join(getHomeDir(), '.codex', 'config.toml');
}

function getAppInfo() {
  return {
    title: APP_TITLE,
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
  };
}

function ensureCodexRemoteConnectionsConfig(content) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const headerPattern = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/;
  let featuresStart = -1;
  let featuresEnd = lines.length;

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(headerPattern);
    if (!match) {
      continue;
    }
    const section = match[1].trim();
    if (section === 'features') {
      featuresStart = index;
      featuresEnd = lines.length;
      for (let nextIndex = index + 1; nextIndex < lines.length; nextIndex += 1) {
        if (headerPattern.test(lines[nextIndex])) {
          featuresEnd = nextIndex;
          break;
        }
      }
      break;
    }
  }

  if (featuresStart === -1) {
    const nextLines = [...lines];
    while (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
      nextLines.pop();
    }
    if (nextLines.length > 0) {
      nextLines.push('');
    }
    nextLines.push('[features]', 'remote_connections = true');
    return { changed: true, content: `${nextLines.join(eol)}${eol}` };
  }

  for (let index = featuresStart + 1; index < featuresEnd; index += 1) {
    if (!/^\s*remote_connections\s*=/.test(lines[index])) {
      continue;
    }
    if (/^\s*remote_connections\s*=\s*true\s*(?:#.*)?$/i.test(lines[index])) {
      return { changed: false, content };
    }
    const nextLines = [...lines];
    nextLines[index] = 'remote_connections = true';
    return { changed: true, content: nextLines.join(eol) };
  }

  const nextLines = [...lines];
  nextLines.splice(featuresStart + 1, 0, 'remote_connections = true');
  return { changed: true, content: nextLines.join(eol) };
}

async function configureCodexRemoteConnections() {
  const configPath = getCodexConfigPath();
  await fsp.mkdir(path.dirname(configPath), { recursive: true });
  const currentContent = (await exists(configPath)) ? await fsp.readFile(configPath, 'utf8') : '';
  const result = ensureCodexRemoteConnectionsConfig(currentContent);
  if (result.changed) {
    await fsp.writeFile(configPath, result.content);
  }

  return {
    ok: true,
    changed: result.changed,
    configPath,
    message: result.changed
      ? 'Codex Remote connections 설정을 적용했습니다.'
      : 'Codex Remote connections 설정이 이미 적용되어 있습니다.',
  };
}

function toOpenSshPath(filePath) {
  const normalized = path.resolve(filePath);
  return process.platform === 'win32' ? normalized.replace(/\\/g, '/') : normalized;
}

function getOpenSshConfigPath() {
  return toOpenSshPath(getConfigPath());
}

function timestamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
}

async function exists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function ensureSshDir() {
  const sshDir = getSshDir();
  await fsp.mkdir(sshDir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    await fsp.chmod(sshDir, 0o700).catch(() => undefined);
  }
  return sshDir;
}

async function backupFile(filePath) {
  if (!(await exists(filePath))) {
    return null;
  }
  const backupPath = path.join(path.dirname(filePath), `${path.basename(filePath)}.backup-${timestamp()}`);
  await fsp.copyFile(filePath, backupPath);
  return backupPath;
}

function splitLines(value) {
  const normalized = String(value || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function parseOptionLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }

  const equalsMatch = trimmed.match(/^([^=\s]+)\s*=\s*(.*)$/);
  if (equalsMatch) {
    return { key: equalsMatch[1], value: equalsMatch[2] };
  }

  const whitespaceMatch = trimmed.match(/^(\S+)\s+(.*)$/);
  if (whitespaceMatch) {
    return { key: whitespaceMatch[1], value: whitespaceMatch[2] };
  }

  return null;
}

function firstOptionValue(bodyLines, key) {
  const target = key.toLowerCase();
  for (const line of bodyLines) {
    const option = parseOptionLine(line);
    if (option && option.key.toLowerCase() === target) {
      return option.value;
    }
  }
  return '';
}

function isTagCommentLine(line) {
  return TAG_COMMENT_PATTERN.test(line);
}

function normalizeTags(tags) {
  const values = Array.isArray(tags) ? tags : String(tags || '').split(/[,\n]/);
  return [...new Set(values.map((tag) => String(tag || '').trim()).filter(Boolean))];
}

function parseHostTags(bodyLines) {
  const tags = [];
  for (const line of bodyLines) {
    const match = line.match(TAG_COMMENT_PATTERN);
    if (match) {
      tags.push(...normalizeTags(match[1]));
    }
  }
  return normalizeTags(tags);
}

function parseSshConfig(content) {
  const lines = splitLines(content);
  const hosts = [];
  let rawPreamble = [];
  let leadingLines = [];
  let current = null;

  const pushCurrent = () => {
    if (!current) {
      return;
    }

    const patterns = current.headerLine
      .trim()
      .replace(/^host\s+/i, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const digest = crypto
      .createHash('sha1')
      .update(`${current.startLine}:${current.headerLine}:${current.bodyLines.join('\n')}`)
      .digest('hex')
      .slice(0, 12);

    hosts.push({
      id: `host-${current.startLine}-${digest}`,
      lineNumber: current.startLine + 1,
      hostPatterns: patterns.join(' '),
      alias: patterns[0] || '',
      hostName: firstOptionValue(current.bodyLines, 'HostName'),
      user: firstOptionValue(current.bodyLines, 'User'),
      port: firstOptionValue(current.bodyLines, 'Port'),
      identityFile: firstOptionValue(current.bodyLines, 'IdentityFile'),
      proxyJump: firstOptionValue(current.bodyLines, 'ProxyJump'),
      forwardAgent: firstOptionValue(current.bodyLines, 'ForwardAgent'),
      serverAliveInterval: firstOptionValue(current.bodyLines, 'ServerAliveInterval'),
      strictHostKeyChecking: firstOptionValue(current.bodyLines, 'StrictHostKeyChecking'),
      tags: parseHostTags(current.bodyLines),
      optionsText: current.bodyLines.join('\n'),
      leadingText: current.leadingLines.join('\n'),
    });

    current = null;
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const startsHost = /^host\s+/i.test(trimmed);
    const startsMatch = /^match\s+/i.test(trimmed);

    if (startsHost) {
      pushCurrent();
      current = {
        headerLine: line,
        bodyLines: [],
        leadingLines,
        startLine: index,
      };
      leadingLines = [];
      return;
    }

    if (startsMatch) {
      pushCurrent();
      leadingLines.push(line);
      return;
    }

    if (current) {
      current.bodyLines.push(line);
      return;
    }

    if (hosts.length === 0) {
      rawPreamble.push(line);
    } else {
      leadingLines.push(line);
    }
  });

  pushCurrent();

  return {
    rawPreamble: rawPreamble.join('\n'),
    rawTail: leadingLines.join('\n'),
    hosts,
  };
}

function normalizeHostDraft(host) {
  return {
    id: host.id || crypto.randomUUID(),
    hostPatterns: String(host.hostPatterns || host.alias || '').trim(),
    alias: String(host.alias || '').trim(),
    hostName: String(host.hostName || '').trim(),
    user: String(host.user || '').trim(),
    port: String(host.port || '').trim(),
    identityFile: String(host.identityFile || '').trim(),
    proxyJump: String(host.proxyJump || '').trim(),
    forwardAgent: String(host.forwardAgent || '').trim(),
    serverAliveInterval: String(host.serverAliveInterval || '').trim(),
    strictHostKeyChecking: String(host.strictHostKeyChecking || '').trim(),
    tags: normalizeTags(host.tags),
    optionsText: String(host.optionsText || '').replace(/\r\n/g, '\n'),
    leadingText: String(host.leadingText || '').replace(/\r\n/g, '\n'),
  };
}

function serializeSshConfig(rawPreamble, hosts, rawTail = '') {
  const output = [];
  const preambleLines = splitLines(rawPreamble);

  if (preambleLines.length > 0) {
    output.push(...preambleLines);
    if (output[output.length - 1] !== '') {
      output.push('');
    }
  }

  hosts.map(normalizeHostDraft).forEach((host) => {
    const patterns = host.hostPatterns || host.alias;
    if (!patterns) {
      throw new Error('Host 패턴은 비워둘 수 없습니다.');
    }

    const leadingLines = splitLines(host.leadingText);
    if (leadingLines.length > 0) {
      output.push(...leadingLines);
    }

    output.push(`Host ${patterns}`);
    if (host.tags.length > 0) {
      output.push(`  # remote-mgmt-tags: ${host.tags.join(', ')}`);
    }

    [
      ['HostName', host.hostName],
      ['User', host.user],
      ['Port', host.port],
      ['IdentityFile', host.identityFile],
      ['ProxyJump', host.proxyJump],
      ['ForwardAgent', host.forwardAgent],
      ['ServerAliveInterval', host.serverAliveInterval],
      ['StrictHostKeyChecking', host.strictHostKeyChecking],
    ].forEach(([key, value]) => {
      if (value) {
        output.push(`  ${key} ${value}`);
      }
    });

    splitLines(host.optionsText).forEach((line) => {
      if (isTagCommentLine(line)) {
        return;
      }

      const option = parseOptionLine(line);
      if (option && MANAGED_OPTION_KEYS.has(option.key.toLowerCase())) {
        return;
      }

      if (!line.trim() || line.trim().startsWith('#') || /^\s/.test(line)) {
        output.push(line);
        return;
      }

      output.push(`  ${line}`);
    });

    output.push('');
  });

  const tailLines = splitLines(rawTail);
  if (tailLines.length > 0) {
    if (output.length > 0 && output[output.length - 1] !== '') {
      output.push('');
    }
    output.push(...tailLines);
  }

  while (output.length > 0 && output[output.length - 1] === '') {
    output.pop();
  }

  return `${output.join('\n')}\n`;
}

function sanitizeHostAlias(hostAlias) {
  const alias = String(hostAlias || '').trim();
  if (!alias) {
    throw new Error('실행할 Host alias가 필요합니다.');
  }
  if (/\s/.test(alias) || /[*?]/.test(alias)) {
    throw new Error('와일드카드나 공백이 포함된 Host 패턴은 원격 실행 대상이 될 수 없습니다.');
  }
  return alias;
}

function aliasFromHost(host) {
  return String(host?.alias || host?.hostPatterns?.split(/\s+/)[0] || '').trim();
}

function normalizeRuntimeHost(host) {
  const normalized = normalizeHostDraft(host || {});
  normalized.alias = aliasFromHost(normalized);
  return normalized;
}

async function findHostByAlias(alias) {
  const state = await readConfig();
  return state.hosts.find((host) => host.alias === alias || host.hostPatterns.split(/\s+/).includes(alias)) || null;
}

async function resolveRuntimeTarget(payload = {}) {
  const rawAlias = typeof payload === 'string' ? payload : payload.hostAlias || aliasFromHost(payload.host);
  const alias = sanitizeHostAlias(rawAlias);
  const host = payload.host ? normalizeRuntimeHost(payload.host) : normalizeRuntimeHost(await findHostByAlias(alias));
  if (!host.hostPatterns) {
    host.hostPatterns = alias;
  }
  if (!host.alias) {
    host.alias = alias;
  }
  return {
    alias,
    host,
    password: typeof payload === 'string' ? '' : String(payload.password || ''),
  };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function formatCommand(command, args) {
  return [command, ...args.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg))].join(' ');
}

function describeSsh2Command(label, host) {
  const target = getSsh2Target(host);
  const identity = expandIdentityFilePath(host.identityFile) || identityFileCandidates(host).find((candidate) => fs.existsSync(candidate)) || '';
  return [
    label,
    `${target.username}@${target.hostName}:${target.port}`,
    identity ? `IdentityFile=${toOpenSshPath(identity)}` : 'IdentityFile=<default-or-agent>',
    host.proxyJump ? `ProxyJump=${host.proxyJump}` : '',
  ].filter(Boolean).join(' ');
}

function sendRunEvent(webContents, event) {
  if (!event?.runId || !webContents || webContents.isDestroyed?.()) {
    return;
  }
  webContents.send('run:event', {
    ...event,
    at: event.at || new Date().toISOString(),
  });
}

function createRunEmitter(webContents, runId, hostAlias, kind) {
  return (event) => sendRunEvent(webContents, { runId, hostAlias, kind, ...event });
}

function registerRunInput(runId, writer) {
  if (!runId || typeof writer !== 'function') {
    return () => undefined;
  }

  activeRunInputs.set(runId, writer);
  return () => {
    if (activeRunInputs.get(runId) === writer) {
      activeRunInputs.delete(runId);
    }
  };
}

function sendRunInput(payload = {}) {
  const runId = String(payload.runId || '').trim();
  const input = String(payload.input || '');
  if (!runId) {
    throw new Error('입력을 보낼 실행 ID가 없습니다.');
  }

  const writer = activeRunInputs.get(runId);
  if (!writer) {
    throw new Error('입력을 받을 실행 중인 작업을 찾을 수 없습니다.');
  }

  writer(input);
  return {
    ok: true,
    runId,
    message: '입력을 전송했습니다.',
  };
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(command, args, {
      cwd: options.cwd || getHomeDir(),
      env: { ...process.env, ...(options.env || {}) },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let unregisterInput = () => undefined;

    child.stdout.on('data', (chunk) => {
      const data = chunk.toString();
      stdout += data;
      options.onStdout?.(data);
    });
    child.stderr.on('data', (chunk) => {
      const data = chunk.toString();
      stderr += data;
      options.onStderr?.(data);
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      unregisterInput();
      resolve({
        command: formatCommand(command, args),
        code: code ?? (signal ? 255 : 0),
        signal: signal || '',
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });

    if (options.interactiveInput && options.runId) {
      unregisterInput = registerRunInput(options.runId, (input) => {
        if (!child.killed && child.stdin.writable) {
          child.stdin.write(input);
        }
      });
    }

    if (options.stdin !== undefined) {
      child.stdin.write(options.stdin);
      if (options.endStdin !== false) {
        child.stdin.end();
      }
    }
  });
}

function parseProxyJump(proxyJump) {
  const value = String(proxyJump || '').trim();
  if (!value || value.toLowerCase() === 'none') {
    return null;
  }

  const hops = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (hops.length > 1) {
    throw new Error('비밀번호 실행 경로는 현재 1단계 ProxyJump만 지원합니다.');
  }

  const raw = hops[0];
  const atIndex = raw.lastIndexOf('@');
  const user = atIndex >= 0 ? raw.slice(0, atIndex).trim() : '';
  const hostPart = atIndex >= 0 ? raw.slice(atIndex + 1).trim() : raw;
  const bracketMatch = hostPart.match(/^\[([^\]]+)\](?::(\d+))?$/);
  let hostName = hostPart;
  let port = '';

  if (bracketMatch) {
    hostName = bracketMatch[1];
    port = bracketMatch[2] || '';
  } else {
    const portMatch = hostPart.match(/^([^:]+):(\d+)$/);
    if (portMatch) {
      hostName = portMatch[1];
      port = portMatch[2];
    }
  }

  if (!hostName) {
    throw new Error('ProxyJump 대상 Host를 확인할 수 없습니다.');
  }

  return {
    raw,
    alias: hostName,
    hostName,
    user,
    port,
  };
}

function getSsh2Target(host) {
  const hostName = String(host.hostName || host.alias || '').trim();
  const username = String(host.user || os.userInfo().username).trim();
  const port = Number(host.port || 22);

  if (!hostName) {
    throw new Error('HostName 또는 실행 가능한 Host alias가 필요합니다.');
  }

  return {
    hostName,
    username,
    port: Number.isFinite(port) && port > 0 ? port : 22,
  };
}

function expandIdentityFilePath(filePath) {
  const homeDir = getHomeDir();
  const userName = os.userInfo().username;
  let expanded = String(filePath || '').trim();

  if (!expanded) {
    return '';
  }

  expanded = expanded.replace(/^['"]|['"]$/g, '');
  expanded = expanded
    .replace(/%USERPROFILE%/gi, homeDir)
    .replace(/%HOME%/gi, homeDir)
    .replace(/\$HOME\b/g, homeDir)
    .replace(/\$\{HOME\}/g, homeDir)
    .replace(/%d/g, homeDir)
    .replace(/%u/g, userName);

  if (expanded === '~') {
    return homeDir;
  }
  if (expanded.startsWith('~/') || expanded.startsWith('~\\')) {
    return path.join(homeDir, expanded.slice(2));
  }
  return expanded;
}

function identityFileCandidates(host) {
  const candidates = [];
  const configured = expandIdentityFilePath(host.identityFile);
  if (configured) {
    candidates.push(configured);
  }

  ['id_rsa', 'id_ed25519', 'id_ecdsa'].forEach((fileName) => {
    candidates.push(path.join(getSshDir(), fileName));
  });

  return [...new Set(candidates.filter(Boolean))];
}

function isUsablePrivateKey(privateKey, passphrase) {
  try {
    const parsed = sshUtils.parseKey(privateKey, passphrase);
    if (parsed instanceof Error) {
      return false;
    }
    const key = Array.isArray(parsed) ? parsed[0] : parsed;
    return Boolean(key?.getPrivatePEM?.());
  } catch {
    return false;
  }
}

async function readPrivateKeyForHost(host, password) {
  const passphrases = password ? [undefined, password] : [undefined];

  for (const filePath of identityFileCandidates(host)) {
    if (!(await exists(filePath))) {
      continue;
    }

    const privateKey = await fsp.readFile(filePath);
    for (const passphrase of passphrases) {
      if (isUsablePrivateKey(privateKey, passphrase)) {
        return {
          privateKey,
          passphrase,
        };
      }
    }
  }

  return null;
}

async function canUseSsh2Auth(host, password = '') {
  if (password) {
    return true;
  }

  if (await readPrivateKeyForHost(host, '')) {
    return true;
  }

  return false;
}

async function getSsh2AuthOptions(host, password) {
  const privateKey = await readPrivateKeyForHost(host, password);
  const agent = process.env.SSH_AUTH_SOCK || '';
  const authHandler = [];
  const authOptions = {};

  if (privateKey) {
    authOptions.privateKey = privateKey.privateKey;
    authHandler.push('publickey');
    if (privateKey.passphrase) {
      authOptions.passphrase = privateKey.passphrase;
    }
  }

  if (agent) {
    authOptions.agent = agent;
    authHandler.push('agent');
    if (/^yes$/i.test(String(host.forwardAgent || '').trim())) {
      authOptions.agentForward = true;
    }
  }

  if (password) {
    authOptions.password = password;
    authOptions.tryKeyboard = true;
    authHandler.push('password', 'keyboard-interactive');
  }

  authHandler.push('none');

  return {
    ...authOptions,
    authHandler,
  };
}

async function resolveProxyJumpHost(proxyJump) {
  const jump = parseProxyJump(proxyJump);
  if (!jump) {
    return null;
  }

  const configuredHost = await findHostByAlias(jump.alias);
  const host = configuredHost
    ? normalizeRuntimeHost(configuredHost)
    : normalizeRuntimeHost({
        hostPatterns: jump.alias,
        alias: jump.alias,
        hostName: jump.hostName,
      });

  host.hostPatterns = host.hostPatterns || jump.alias;
  host.alias = host.alias || jump.alias;
  host.hostName = host.hostName || jump.hostName;
  if (jump.user) {
    host.user = jump.user;
  }
  if (jump.port) {
    host.port = jump.port;
  }

  return host;
}

async function connectSsh2Host(host, password, sock) {
  const authOptions = await getSsh2AuthOptions(host, password);

  return new Promise((resolve, reject) => {
    const conn = new Client();
    let target;
    let settled = false;

    try {
      target = getSsh2Target(host);
    } catch (error) {
      reject(error);
      return;
    }

    conn
      .on('ready', () => {
        settled = true;
        resolve(conn);
      })
      .on('keyboard-interactive', (_name, _instructions, _language, prompts, finish) => {
        finish(prompts.map(() => password));
      })
      .on('error', (error) => {
        if (!settled) {
          reject(error);
        }
      })
      .connect({
        host: target.hostName,
        username: target.username,
        port: target.port,
        readyTimeout: 15000,
        ...authOptions,
        ...(sock ? { sock } : {}),
      });
  });
}

function forwardSsh2Connection(jumpConn, host) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = getSsh2Target(host);
    } catch (error) {
      reject(error);
      return;
    }

    jumpConn.forwardOut('127.0.0.1', 0, target.hostName, target.port, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(stream);
    });
  });
}

function closeSsh2Connection(conn) {
  if (!conn) {
    return;
  }
  const jumpConn = conn.__jumpConn;
  try {
    conn.end();
  } catch {
    // ssh2 may already be closed; cleanup should stay best-effort.
  }
  if (jumpConn) {
    closeSsh2Connection(jumpConn);
  }
}

async function connectWithSsh2(host, password, depth = 0) {
  if (depth > 4) {
    throw new Error('ProxyJump 연결 단계가 너무 많습니다.');
  }

  const jumpHost = await resolveProxyJumpHost(host.proxyJump);
  if (!jumpHost) {
    return connectSsh2Host(host, password);
  }

  const jumpConn = await connectWithSsh2(jumpHost, password, depth + 1);
  let targetConn;
  try {
    const stream = await forwardSsh2Connection(jumpConn, host);
    targetConn = await connectSsh2Host(host, password, stream);
  } catch (error) {
    closeSsh2Connection(jumpConn);
    throw error;
  }

  targetConn.__jumpConn = jumpConn;
  targetConn.once('close', () => closeSsh2Connection(jumpConn));
  return targetConn;
}

function execWithSsh2(conn, label, command, stdin = '', options = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    conn.exec(command, (error, stream) => {
      if (error) {
        options.onStderr?.(error.message);
        resolve({
          label,
          command,
          code: 1,
          stdout: '',
          stderr: error.message,
          durationMs: Date.now() - startedAt,
        });
        return;
      }

      let stdout = '';
      let stderr = '';
      let exitCode = 0;
      let unregisterInput = () => undefined;

      stream
        .on('close', (code) => {
          unregisterInput();
          resolve({
            label,
            command,
            code: code ?? exitCode,
            stdout,
            stderr,
            durationMs: Date.now() - startedAt,
          });
        })
        .on('data', (chunk) => {
          const data = chunk.toString();
          stdout += data;
          options.onStdout?.(data);
        });

      stream.stderr.on('data', (chunk) => {
        const data = chunk.toString();
        stderr += data;
        options.onStderr?.(data);
      });
      stream.on('exit', (code) => {
        exitCode = code ?? 0;
      });

      if (options.interactiveInput && options.runId) {
        unregisterInput = registerRunInput(options.runId, (input) => {
          if (stream.writable) {
            stream.write(input);
          }
        });
      }

      if (stdin) {
        stream.write(stdin);
      }
      if (!options.interactiveInput) {
        stream.end();
      }
    });
  });
}

function fastPutWithSsh2(conn, localPath, remotePath) {
  return new Promise((resolve) => {
    conn.sftp((error, sftp) => {
      if (error) {
        resolve({ ok: false, stderr: error.message });
        return;
      }
      sftp.fastPut(localPath, remotePath, (putError) => {
        sftp.end();
        resolve({ ok: !putError, stderr: putError?.message || '' });
      });
    });
  });
}

function sftpMkdir(sftp, remotePath) {
  return new Promise((resolve) => {
    sftp.mkdir(remotePath, (error) => {
      if (!error || error.code === 4) {
        resolve({ ok: true, stderr: '' });
        return;
      }
      resolve({ ok: false, stderr: error.message });
    });
  });
}

async function ensureRemoteDirectory(sftp, remoteDir) {
  const normalized = path.posix.normalize(remoteDir);
  if (!normalized || normalized === '.' || normalized === '/') {
    return { ok: true, stderr: '' };
  }

  const segments = normalized.split('/').filter(Boolean);
  let current = normalized.startsWith('/') ? '/' : '';
  for (const segment of segments) {
    current = current === '/' ? path.posix.join(current, segment) : path.posix.join(current || '.', segment);
    const result = await sftpMkdir(sftp, current);
    if (!result.ok) {
      return result;
    }
  }

  return { ok: true, stderr: '' };
}

function remoteStat(sftp, remotePath) {
  return new Promise((resolve) => {
    sftp.stat(remotePath, (error, stats) => {
      if (error) {
        resolve(null);
        return;
      }
      resolve(stats);
    });
  });
}

function remoteLstat(sftp, remotePath) {
  return new Promise((resolve) => {
    sftp.lstat(remotePath, (error, stats) => {
      if (error) {
        resolve(null);
        return;
      }
      resolve(stats);
    });
  });
}

function sftpFastPut(sftp, localPath, remotePath) {
  return new Promise((resolve) => {
    sftp.fastPut(localPath, remotePath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
    });
  });
}

function sftpFastGet(sftp, remotePath, localPath) {
  return new Promise((resolve) => {
    sftp.fastGet(remotePath, localPath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
    });
  });
}

function sftpRename(sftp, sourcePath, targetPath) {
  return new Promise((resolve) => {
    sftp.rename(sourcePath, targetPath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
    });
  });
}

function sftpUnlink(sftp, remotePath) {
  return new Promise((resolve) => {
    sftp.unlink(remotePath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
    });
  });
}

function sftpRmdir(sftp, remotePath) {
  return new Promise((resolve) => {
    sftp.rmdir(remotePath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
    });
  });
}

function sftpReadText(sftp, remotePath, maxBytes = 1024 * 1024 * 5) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const stream = sftp.createReadStream(remotePath);

    stream.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        stream.destroy(new Error('텍스트 파일이 너무 큽니다. 5MB 이하 파일만 뷰어를 지원합니다.'));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function sftpReadBuffer(sftp, remotePath, maxBytes = 1024 * 1024 * 20) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const stream = sftp.createReadStream(remotePath);

    stream.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        stream.destroy(new Error('이미지 파일이 너무 큽니다. 20MB 이하 파일만 미리보기를 지원합니다.'));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function sftpWriteText(sftp, remotePath, content) {
  return new Promise((resolve) => {
    const stream = sftp.createWriteStream(remotePath, { encoding: 'utf8' });
    let settled = false;
    const settle = (ok, stderr = '') => {
      if (settled) {
        return;
      }
      settled = true;
      resolve({ ok, stderr });
    };

    stream.on('error', (error) => settle(false, error.message));
    stream.on('close', () => settle(true, ''));
    stream.end(String(content ?? ''));
  });
}

function sftpReadDir(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.readdir(remotePath, (error, entries) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(Array.isArray(entries) ? entries : []);
    });
  });
}

async function getLocalUploadKind(localPath) {
  const stats = await fsp.stat(localPath);
  return stats.isDirectory() ? 'directory' : 'file';
}

async function uploadPathWithSsh2(conn, localPath, remotePath, uploadKind, options = {}) {
  return new Promise((resolve) => {
    conn.sftp(async (error, sftp) => {
      if (error) {
        options.onStderr?.(error.message);
        resolve({ ok: false, stdout: '', stderr: error.message });
        return;
      }

      try {
        const isDirectory = uploadKind === 'directory';
        if (!isDirectory) {
          options.onStdout?.(`uploading ${localPath} -> ${remotePath}\n`);
          const parentResult = await ensureRemoteDirectory(sftp, path.posix.dirname(remotePath));
          if (!parentResult.ok) {
            options.onStderr?.(`${parentResult.stderr}\n`);
            resolve({ ok: false, stdout: '', stderr: parentResult.stderr });
            return;
          }
          const putResult = await sftpFastPut(sftp, localPath, remotePath);
          if (putResult.ok) {
            options.onStdout?.(`uploaded ${remotePath}\n`);
          } else {
            options.onStderr?.(`${putResult.stderr}\n`);
          }
          resolve({ ...putResult, stdout: putResult.ok ? remotePath : '' });
          return;
        }

        const remoteStats = await remoteStat(sftp, remotePath);
        const targetRoot =
          remotePath.endsWith('/') || remoteStats?.isDirectory?.()
            ? path.posix.join(remotePath, path.basename(localPath))
            : remotePath;
        const created = [];
        const uploaded = [];

        const uploadDirectory = async (sourceDir, targetDir) => {
          const mkdirResult = await ensureRemoteDirectory(sftp, targetDir);
          if (!mkdirResult.ok) {
            options.onStderr?.(`${mkdirResult.stderr}\n`);
            throw new Error(mkdirResult.stderr);
          }
          created.push(targetDir);
          options.onStdout?.(`created directory ${targetDir}\n`);

          const entries = await fsp.readdir(sourceDir, { withFileTypes: true });
          for (const entry of entries) {
            const sourcePath = path.join(sourceDir, entry.name);
            const targetPath = path.posix.join(targetDir, entry.name);
            if (entry.isDirectory()) {
              await uploadDirectory(sourcePath, targetPath);
            } else if (entry.isFile()) {
              const parentResult = await ensureRemoteDirectory(sftp, path.posix.dirname(targetPath));
              if (!parentResult.ok) {
                options.onStderr?.(`${parentResult.stderr}\n`);
                throw new Error(parentResult.stderr);
              }
              options.onStdout?.(`uploading ${sourcePath} -> ${targetPath}\n`);
              const putResult = await sftpFastPut(sftp, sourcePath, targetPath);
              if (!putResult.ok) {
                options.onStderr?.(`${putResult.stderr}\n`);
                throw new Error(putResult.stderr);
              }
              uploaded.push(targetPath);
              options.onStdout?.(`uploaded ${targetPath}\n`);
            }
          }
        };

        await uploadDirectory(localPath, targetRoot);
        resolve({
          ok: true,
          stdout: [`created ${created.length} directories`, `uploaded ${uploaded.length} files`, targetRoot].join('\n'),
          stderr: '',
        });
      } catch (uploadError) {
        options.onStderr?.(`${uploadError.message}\n`);
        resolve({ ok: false, stdout: '', stderr: uploadError.message });
      } finally {
        sftp.end();
      }
    });
  });
}

async function normalizeRemotePath(conn, remotePath) {
  const target = String(remotePath || '').trim();
  if (target.startsWith('~/')) {
    const homeStep = await execWithSsh2(conn, 'Resolve remote home', 'printf %s "$HOME"');
    if (homeStep.code !== 0 || !homeStep.stdout.trim()) {
      throw new Error('원격 HOME 경로를 확인하지 못했습니다.');
    }
    return path.posix.join(homeStep.stdout.trim(), target.slice(2));
  }
  return target;
}

function normalizeAbsoluteRemotePath(remotePath) {
  const raw = String(remotePath || '/').trim() || '/';
  const absolute = raw.startsWith('/') ? raw : `/${raw}`;
  const normalized = path.posix.normalize(absolute);
  return normalized === '.' ? '/' : normalized;
}

function remoteParentPath(remotePath) {
  const normalized = normalizeAbsoluteRemotePath(remotePath);
  return normalized === '/' ? '/' : path.posix.dirname(normalized);
}

function remoteBaseName(remotePath) {
  const normalized = normalizeAbsoluteRemotePath(remotePath);
  return normalized === '/' ? 'root' : path.posix.basename(normalized);
}

function imageMimeType(remotePath) {
  const ext = path.posix.extname(String(remotePath || '')).toLowerCase();
  return {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.avif': 'image/avif',
  }[ext] || 'application/octet-stream';
}

function remoteEntryType(attrs) {
  if (attrs?.isDirectory?.()) {
    return 'directory';
  }
  if (attrs?.isSymbolicLink?.()) {
    return 'symlink';
  }
  if (attrs?.isFile?.()) {
    return 'file';
  }
  return 'other';
}

function isRemoteDirectoryLikeType(type) {
  return type === 'directory' || type === 'symlink';
}

function mapRemoteFileEntry(parentPath, entry) {
  const type = remoteEntryType(entry.attrs);
  return {
    name: entry.filename,
    path: normalizeAbsoluteRemotePath(path.posix.join(parentPath, entry.filename)),
    type,
    size: Number(entry.attrs?.size || 0),
    modifiedAt: entry.attrs?.mtime ? new Date(Number(entry.attrs.mtime) * 1000).toISOString() : '',
    mode: Number(entry.attrs?.mode || 0),
  };
}

function sortRemoteFileEntries(entries) {
  return [...entries].sort((left, right) => {
    const leftDir = isRemoteDirectoryLikeType(left.type) ? 0 : 1;
    const rightDir = isRemoteDirectoryLikeType(right.type) ? 0 : 1;
    if (leftDir !== rightDir) {
      return leftDir - rightDir;
    }
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

async function downloadRemoteDirectory(sftp, remoteDir, localDir, transferred) {
  await fsp.mkdir(localDir, { recursive: true });
  transferred.push(localDir);
  const entries = await sftpReadDir(sftp, remoteDir);
  for (const entry of entries) {
    if (entry.filename === '.' || entry.filename === '..') {
      continue;
    }
    const remoteChild = normalizeAbsoluteRemotePath(path.posix.join(remoteDir, entry.filename));
    const localChild = path.join(localDir, entry.filename);
    if (entry.attrs?.isDirectory?.()) {
      await downloadRemoteDirectory(sftp, remoteChild, localChild, transferred);
    } else if (entry.attrs?.isFile?.()) {
      await fsp.mkdir(path.dirname(localChild), { recursive: true });
      const result = await sftpFastGet(sftp, remoteChild, localChild);
      if (!result.ok) {
        throw new Error(result.stderr || `${remoteChild} 다운로드에 실패했습니다.`);
      }
      transferred.push(localChild);
    }
  }
}

async function deleteRemotePathRecursive(sftp, remotePath, deleted) {
  const stats = await remoteLstat(sftp, remotePath);
  if (!stats) {
    throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
  }

  if (stats.isDirectory?.() && !stats.isSymbolicLink?.()) {
    const entries = await sftpReadDir(sftp, remotePath);
    for (const entry of entries) {
      if (entry.filename === '.' || entry.filename === '..') {
        continue;
      }
      await deleteRemotePathRecursive(sftp, normalizeAbsoluteRemotePath(path.posix.join(remotePath, entry.filename)), deleted);
    }
    const result = await sftpRmdir(sftp, remotePath);
    if (!result.ok) {
      throw new Error(result.stderr || `${remotePath} 폴더 삭제에 실패했습니다.`);
    }
    deleted.push(remotePath);
    return;
  }

  const result = await sftpUnlink(sftp, remotePath);
  if (!result.ok) {
    throw new Error(result.stderr || `${remotePath} 파일 삭제에 실패했습니다.`);
  }
  deleted.push(remotePath);
}

async function runSsh2Session(host, password, runner) {
  const conn = await connectWithSsh2(host, password);
  try {
    return await runner(conn);
  } finally {
    closeSsh2Connection(conn);
  }
}

async function readConfig() {
  await ensureSshDir();
  const configPath = getConfigPath();
  const content = (await exists(configPath)) ? await fsp.readFile(configPath, 'utf8') : '';
  const parsed = parseSshConfig(content);
  return {
    sshDir: getSshDir(),
    configPath,
    rawPreamble: parsed.rawPreamble,
    rawTail: parsed.rawTail,
    hosts: parsed.hosts,
  };
}

async function saveConfig(payload) {
  await ensureSshDir();
  const configPath = getConfigPath();
  const hosts = Array.isArray(payload?.hosts) ? payload.hosts : [];
  const content = serializeSshConfig(payload?.rawPreamble || '', hosts, payload?.rawTail || '');

  await fsp.writeFile(configPath, content, { mode: 0o600 });
  if (process.platform !== 'win32') {
    await fsp.chmod(configPath, 0o600).catch(() => undefined);
  }

  const state = await readConfig();
  return {
    ...state,
    backupPath: null,
  };
}

async function readRawConfig() {
  await ensureSshDir();
  const configPath = getConfigPath();
  return {
    configPath,
    content: (await exists(configPath)) ? await fsp.readFile(configPath, 'utf8') : '',
  };
}

async function saveRawConfig(payload = {}) {
  await ensureSshDir();
  const configPath = getConfigPath();
  const content = String(payload.content || '').replace(/\r\n/g, '\n');

  await fsp.writeFile(configPath, content.endsWith('\n') || !content ? content : `${content}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') {
    await fsp.chmod(configPath, 0o600).catch(() => undefined);
  }

  return {
    ...(await readRawConfig()),
    backupPath: null,
  };
}

async function getKeyStatus() {
  await ensureSshDir();
  const privateKeyPath = getPrivateKeyPath();
  const publicKeyPath = getPublicKeyPath();
  const [privateExists, publicExists] = await Promise.all([exists(privateKeyPath), exists(publicKeyPath)]);
  const status = {
    sshDir: getSshDir(),
    privateKeyPath,
    publicKeyPath,
    privateExists,
    publicExists,
    fingerprint: '',
    publicKey: '',
    updatedAt: '',
  };

  if (publicExists) {
    status.publicKey = (await fsp.readFile(publicKeyPath, 'utf8')).trim();
    const fingerprint = await runCommand('ssh-keygen', ['-lf', publicKeyPath]).catch(() => null);
    status.fingerprint = fingerprint && fingerprint.code === 0 ? fingerprint.stdout.trim() : '';
  }

  if (privateExists || publicExists) {
    const stats = await fsp.stat(publicExists ? publicKeyPath : privateKeyPath);
    status.updatedAt = stats.mtime.toISOString();
  }

  return status;
}

async function generateKey(payload = {}) {
  await ensureSshDir();
  const privateKeyPath = getPrivateKeyPath();
  const publicKeyPath = getPublicKeyPath();
  const overwrite = Boolean(payload.overwrite);
  const bits = Number(payload.bits || 4096);
  const comment = String(payload.comment || `remote-mgmt@${os.hostname()}`).trim();

  if ((await exists(privateKeyPath)) || (await exists(publicKeyPath))) {
    if (!overwrite) {
      throw new Error('이미 id_rsa 키가 있습니다. 재발급을 선택하면 기존 키는 백업 후 새로 생성됩니다.');
    }
    await backupFile(privateKeyPath);
    await backupFile(publicKeyPath);
    await fsp.rm(privateKeyPath, { force: true });
    await fsp.rm(publicKeyPath, { force: true });
  }

  const result = await runCommand('ssh-keygen', ['-t', 'rsa', '-b', String(bits), '-f', privateKeyPath, '-N', '', '-C', comment]);
  if (result.code !== 0) {
    throw new Error(result.stderr || 'ssh-keygen 실행에 실패했습니다.');
  }

  if (process.platform !== 'win32') {
    await fsp.chmod(privateKeyPath, 0o600).catch(() => undefined);
    await fsp.chmod(publicKeyPath, 0o644).catch(() => undefined);
  }

  return getKeyStatus();
}

async function deleteKey() {
  await fsp.rm(getPrivateKeyPath(), { force: true });
  await fsp.rm(getPublicKeyPath(), { force: true });
  return getKeyStatus();
}

function isPublicKeyType(value) {
  return /^(ssh-(rsa|ed25519|dss)|ecdsa-sha2-|sk-ssh-|sk-ecdsa-|rsa-sha2-)/.test(value);
}

function publicKeyIdentity(key) {
  return key ? `${key.keyType} ${key.keyBlob}` : '';
}

function fingerprintPublicKey(keyBlob) {
  try {
    const digest = crypto.createHash('sha256').update(Buffer.from(keyBlob, 'base64')).digest('base64').replace(/=+$/, '');
    return `SHA256:${digest}`;
  } catch {
    return '';
  }
}

function parseAuthorizedKeyLine(rawLine, lineNumber, localIdentity = '') {
  const line = String(rawLine || '').trim();
  if (!line || line.startsWith('#')) {
    return null;
  }

  const parts = line.split(/\s+/);
  const keyIndex = parts.findIndex((part, index) => isPublicKeyType(part) && Boolean(parts[index + 1]));
  if (keyIndex < 0) {
    return null;
  }

  const keyType = parts[keyIndex];
  const keyBlob = parts[keyIndex + 1];
  const comment = parts.slice(keyIndex + 2).join(' ');
  const identity = `${keyType} ${keyBlob}`;

  return {
    id: `remote-key-${lineNumber}-${crypto.createHash('sha1').update(line).digest('hex').slice(0, 12)}`,
    lineNumber,
    rawLine: line,
    keyType,
    keyBlob,
    comment,
    fingerprint: fingerprintPublicKey(keyBlob),
    matchesLocal: Boolean(localIdentity && identity === localIdentity),
  };
}

function parseAuthorizedKeys(content, localIdentity = '') {
  return splitLines(content)
    .map((line, index) => parseAuthorizedKeyLine(line, index + 1, localIdentity))
    .filter(Boolean);
}

async function readLocalPublicKeyEntry(required = false) {
  const publicKeyPath = getPublicKeyPath();
  if (!(await exists(publicKeyPath))) {
    if (required) {
      throw new Error('등록할 id_rsa.pub 파일이 없습니다. 먼저 키를 발급하세요.');
    }
    return null;
  }

  const publicKey = (await fsp.readFile(publicKeyPath, 'utf8')).trim();
  if (!publicKey) {
    if (required) {
      throw new Error('id_rsa.pub 파일이 비어 있습니다.');
    }
    return null;
  }

  const parsed = parseAuthorizedKeyLine(publicKey, 0);
  if (!parsed) {
    if (required) {
      throw new Error('id_rsa.pub 파일을 authorized_keys 형식으로 해석하지 못했습니다.');
    }
    return null;
  }

  return {
    ...parsed,
    id: 'local-public-key',
    rawLine: publicKey,
    matchesLocal: true,
  };
}

function parseKnownHostIssueFromText(text) {
  const value = String(text || '');
  if (!/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(value) && !/Host key verification failed/i.test(value)) {
    return null;
  }

  const flattened = value.replace(/\r/g, '').replace(/\n/g, ' ');
  const offendingMatch = flattened.match(/Offending\s+(\S+)\s+key\s+in\s+(.+):(\d+)(?=\s|$)/i);
  const pathMatch = flattened.match(/Add correct host key in\s+(.+?)\s+to get rid of this message/i);
  const hostMatch = flattened.match(/Host key for\s+(.+?)\s+has changed/i);
  const fingerprintMatch = flattened.match(/fingerprint for the\s+(\S+)\s+key sent by the remote host is\s+(\S+)/i);

  if (!offendingMatch && !hostMatch) {
    return null;
  }

  return {
    kind: 'known-host-changed',
    host: (hostMatch?.[1] || '').trim(),
    knownHostsPath: (offendingMatch?.[2] || pathMatch?.[1] || path.join(getSshDir(), 'known_hosts')).trim(),
    lineNumber: Number(offendingMatch?.[3] || 0),
    keyType: (offendingMatch?.[1] || fingerprintMatch?.[1] || '').trim(),
    fingerprint: (fingerprintMatch?.[2] || '').trim().replace(/[.,;]+$/, ''),
  };
}

function knownHostIssueFromSteps(steps) {
  for (const step of steps || []) {
    const issue = parseKnownHostIssueFromText(`${step.stdout || ''}\n${step.stderr || ''}`);
    if (issue) {
      return issue;
    }
  }
  return null;
}

function withKnownHostIssue(result) {
  const knownHostIssue = knownHostIssueFromSteps(result.steps);
  return knownHostIssue ? { ...result, knownHostIssue } : result;
}

function hasProxyJump(host) {
  const value = String(host?.proxyJump || '').trim();
  return Boolean(value && value.toLowerCase() !== 'none');
}

function openSshTestArgs(alias, options = OPENSSH_NON_INTERACTIVE_OPTIONS) {
  return ['-F', getOpenSshConfigPath(), ...options, alias, 'true'];
}

function resolveKnownHostsPath(filePath) {
  const rawPath = String(filePath || '').trim() || path.join(getSshDir(), 'known_hosts');
  const expanded = rawPath
    .replace(/^['"]|['"]$/g, '')
    .replace(/^~(?=$|[\\/])/, getHomeDir())
    .replace(/%USERPROFILE%/gi, getHomeDir())
    .replace(/%HOME%/gi, getHomeDir())
    .replace(/\$HOME\b/g, getHomeDir())
    .replace(/\$\{HOME\}/g, getHomeDir());
  return path.resolve(expanded);
}

function assertKnownHostsPathAllowed(filePath) {
  const sshDir = path.resolve(getSshDir());
  const knownHostsPath = path.resolve(filePath);
  const normalizedSshDir = process.platform === 'win32' ? sshDir.toLowerCase() : sshDir;
  const normalizedKnownHostsPath = process.platform === 'win32' ? knownHostsPath.toLowerCase() : knownHostsPath;
  if (
    normalizedKnownHostsPath !== path.join(normalizedSshDir, 'known_hosts') &&
    !normalizedKnownHostsPath.startsWith(`${normalizedSshDir}${path.sep}`)
  ) {
    throw new Error('known_hosts 수정은 현재 사용자 ~/.ssh 폴더 안의 파일만 지원합니다.');
  }
  return knownHostsPath;
}

async function removeKnownHostsLine(filePath, lineNumber) {
  const raw = await fsp.readFile(filePath, 'utf8');
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > lines.length) {
    throw new Error(`known_hosts ${lineNumber || ''}번 라인을 찾지 못했습니다.`);
  }

  const [removedLine] = lines.splice(lineNumber - 1, 1);
  await fsp.writeFile(filePath, lines.length ? `${lines.join('\n')}\n` : '', 'utf8');
  return removedLine || '';
}

async function refreshKnownHostAfterFix(payload = {}) {
  const { alias } = await resolveRuntimeTarget(payload).catch(() => ({ alias: '' }));
  if (!alias) {
    return {
      attempted: false,
      message: 'known_hosts 충돌 항목을 삭제했습니다. 접속 테스트를 다시 실행하세요.',
    };
  }

  const step = await runCommand('ssh', [
    '-F',
    getOpenSshConfigPath(),
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=5',
    '-o',
    'ServerAliveCountMax=1',
    alias,
    'true',
  ]).catch((error) => ({
    code: 255,
    stdout: '',
    stderr: error.message || String(error),
  }));

  const output = `${step.stdout || ''}\n${step.stderr || ''}`;
  if (step.code === 0) {
    return {
      attempted: true,
      message: 'known_hosts 충돌 항목을 삭제하고 새 host key 등록 및 접속 확인까지 완료했습니다.',
    };
  }
  if (/permanently added/i.test(output)) {
    return {
      attempted: true,
      message: 'known_hosts 충돌 항목을 삭제하고 새 host key를 등록했습니다. 인증은 별도로 다시 확인하세요.',
    };
  }
  return {
    attempted: true,
    message: 'known_hosts 충돌 항목을 삭제했습니다. 새 host key 자동 등록은 완료되지 않아 접속 테스트를 다시 실행하세요.',
  };
}

async function fixKnownHostIssue(payload = {}) {
  const issue = payload.knownHostIssue || payload.issue || {};
  const knownHostsPath = assertKnownHostsPathAllowed(resolveKnownHostsPath(issue.knownHostsPath));
  await ensureSshDir();

  if (!(await exists(knownHostsPath))) {
    throw new Error(`${knownHostsPath} 파일이 없습니다.`);
  }

  const lineNumber = Number(issue.lineNumber || 0);
  if (lineNumber > 0) {
    const removedLine = await removeKnownHostsLine(knownHostsPath, lineNumber);
    const refresh = await refreshKnownHostAfterFix(payload);
    return {
      ok: true,
      knownHostsPath,
      lineNumber,
      removedLine,
      message: `${refresh.message} (삭제 라인: ${lineNumber})`,
    };
  }

  const { alias, host } = await resolveRuntimeTarget(payload).catch(() => ({ alias: '', host: normalizeRuntimeHost(payload.host || {}) }));
  const targets = [
    issue.host,
    alias,
    host.hostName,
    host.alias,
    ...(String(host.hostPatterns || '').split(/\s+/)),
  ].map((target) => String(target || '').trim()).filter(Boolean);

  for (const target of [...new Set(targets)]) {
    await runCommand('ssh-keygen', ['-R', target, '-f', knownHostsPath]).catch(() => undefined);
  }

  return {
    ok: true,
    knownHostsPath,
    lineNumber: 0,
    removedLine: '',
    message: (await refreshKnownHostAfterFix(payload)).message,
  };
}

async function testConnection(payload, webContents) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const runId = String(payload?.runId || crypto.randomUUID());
  const emit = createRunEmitter(webContents, runId, alias, 'connection-test');
  const label = 'Connection test';

  emit({ type: 'start', title: '접속 테스트', message: `${alias} 연결을 시도합니다.` });

  try {
    const diagnosticSteps = [];
    if (hasProxyJump(host)) {
      const proxyLabel = 'ProxyJump host key check';
      const args = openSshTestArgs(alias);
      emit({ type: 'step-start', label: proxyLabel, command: formatCommand('ssh', args) });
      const step = await runCommand('ssh', args, {
        onStdout: (data) => emit({ type: 'stdout', label: proxyLabel, data }),
        onStderr: (data) => emit({ type: 'stderr', label: proxyLabel, data }),
      });
      const labeledStep = { label: proxyLabel, ...step };
      diagnosticSteps.push(labeledStep);
      emit({ type: 'step-end', label: proxyLabel, step: labeledStep });

      const preflight = withKnownHostIssue({
        ok: step.code === 0,
        hostAlias: alias,
        steps: diagnosticSteps,
      });
      if (preflight.knownHostIssue || preflight.ok) {
        const message = preflight.knownHostIssue
          ? 'ProxyJump 경유 대상의 known_hosts 충돌로 접속이 차단되었습니다.'
          : '접속 테스트 성공';
        emit({ type: 'done', result: preflight, message });
        return preflight;
      }
    }

    if (await canUseSsh2Auth(host, password)) {
      const command = describeSsh2Command('ssh2 true', host);
      emit({ type: 'step-start', label, command });
      try {
        const ssh2Steps = await runSsh2Session(host, password, async (conn) => [
          await execWithSsh2(conn, label, 'true', '', {
            onStdout: (data) => emit({ type: 'stdout', label, data }),
            onStderr: (data) => emit({ type: 'stderr', label, data }),
          }),
        ]);
        emit({ type: 'step-end', label, step: ssh2Steps[0] });
        const result = {
          ok: ssh2Steps.every((step) => step.code === 0),
          hostAlias: alias,
          steps: [...diagnosticSteps, ...ssh2Steps],
        };
        const annotated = withKnownHostIssue(result);
        emit({ type: 'done', result: annotated, message: annotated.ok ? '접속 테스트 성공' : '접속 테스트 실패' });
        return annotated;
      } catch (error) {
        if (password) {
          throw error;
        }
        const step = {
          label,
          command,
          code: 255,
          stdout: '',
          stderr: `${error.message || String(error)}\nOpenSSH 설정으로 다시 확인합니다.`,
          durationMs: 0,
        };
        diagnosticSteps.push(step);
        emit({ type: 'stderr', label, data: step.stderr });
        emit({ type: 'step-end', label, step });
      }
    }

    const args = openSshTestArgs(alias);
    emit({ type: 'step-start', label, command: formatCommand('ssh', args) });
    const step = await runCommand('ssh', args, {
      onStdout: (data) => emit({ type: 'stdout', label, data }),
      onStderr: (data) => emit({ type: 'stderr', label, data }),
    });
    const labeledStep = { label, ...step };
    emit({ type: 'step-end', label, step: labeledStep });
    const result = {
      ok: step.code === 0,
      hostAlias: alias,
      steps: [...diagnosticSteps, labeledStep],
    };
    const annotated = withKnownHostIssue(result);
    const message = annotated.knownHostIssue ? 'known_hosts 충돌로 접속이 차단되었습니다.' : annotated.ok ? '접속 테스트 성공' : '접속 테스트 실패';
    emit({ type: 'done', result: annotated, message });
    return annotated;
  } catch (error) {
    emit({ type: 'error', title: '접속 테스트', message: error.message || String(error) });
    throw error;
  }
}

function runnableHostAlias(host) {
  const alias = String(host?.alias || String(host?.hostPatterns || '').split(/\s+/)[0] || '').trim();
  return alias && !/[*?\s]/.test(alias) ? alias : '';
}

function normalizeStatusHost(host) {
  const normalized = normalizeRuntimeHost(host || {});
  const alias = runnableHostAlias(normalized);
  return {
    ...normalized,
    id: String(host?.id || normalized.id || crypto.randomUUID()),
    alias,
    hostPatterns: String(host?.hostPatterns || normalized.hostPatterns || ''),
  };
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index], index);
      }
    }),
  );

  return results;
}

async function testSingleHostStatus(host) {
  const alias = host.alias;
  const checkedAt = new Date().toISOString();
  if (!alias) {
    return {
      id: host.id,
      alias: host.hostPatterns || '',
      ok: false,
      status: 'skipped',
      durationMs: 0,
      message: '실행 가능한 단일 Host alias가 아닙니다.',
      checkedAt,
    };
  }

  try {
    let step;
    if (hasProxyJump(host)) {
      step = await runCommand('ssh', openSshTestArgs(alias, HOST_STATUS_OPTIONS));
      const issue = knownHostIssueFromSteps([{ label: 'ProxyJump host key check', ...step }]);
      if (step.code !== 0 && !issue && (await canUseSsh2Auth(host, ''))) {
        try {
          const steps = await runSsh2Session(host, '', async (conn) => [await execWithSsh2(conn, 'Connection test', 'true')]);
          step = steps[0];
        } catch {
          // Keep the OpenSSH result because it matches the path used by terminal and key registration flows.
        }
      }
    } else if (await canUseSsh2Auth(host, '')) {
      try {
        const steps = await runSsh2Session(host, '', async (conn) => [await execWithSsh2(conn, 'Connection test', 'true')]);
        step = steps[0];
      } catch {
        step = await runCommand('ssh', openSshTestArgs(alias, HOST_STATUS_OPTIONS));
      }
    } else {
      step = await runCommand('ssh', openSshTestArgs(alias, HOST_STATUS_OPTIONS));
    }
    const ok = step.code === 0;
    const issue = knownHostIssueFromSteps([{ label: 'Connection test', ...step }]);
    const message = ok
      ? '접속 가능'
      : issue
        ? `known_hosts 충돌: ${issue.host || alias}`
        : (step.stderr || step.stdout || `ssh exited with code ${step.code}`).trim().slice(0, 500);
    return {
      id: host.id,
      alias,
      ok,
      status: ok ? 'online' : 'offline',
      durationMs: step.durationMs,
      message,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      id: host.id,
      alias,
      ok: false,
      status: 'offline',
      durationMs: 0,
      message: error.message || String(error),
      checkedAt: new Date().toISOString(),
    };
  }
}

async function testHostStatuses(payload = {}) {
  const sourceHosts = Array.isArray(payload.hosts) ? payload.hosts : (await readConfig()).hosts;
  const hosts = sourceHosts.map(normalizeStatusHost);
  const results = new Array(hosts.length);
  const runnable = [];

  hosts.forEach((host, index) => {
    if (!host.alias) {
      results[index] = {
        id: host.id,
        alias: host.hostPatterns || '',
        ok: false,
        status: 'skipped',
        durationMs: 0,
        message: '실행 가능한 단일 Host alias가 아닙니다.',
        checkedAt: new Date().toISOString(),
      };
      return;
    }
    runnable.push({ host, index });
  });

  const tested = await mapWithConcurrency(runnable, 6, ({ host }) => testSingleHostStatus(host));
  tested.forEach((status, index) => {
    results[runnable[index].index] = status;
  });

  return results;
}

async function inspectAuthorizedKeys(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const command = 'if [ -f "$HOME/.ssh/authorized_keys" ]; then cat "$HOME/.ssh/authorized_keys"; fi';
  const localPublicKey = await readLocalPublicKeyEntry(false);
  const localIdentity = publicKeyIdentity(localPublicKey);
  let steps;

  if (await canUseSsh2Auth(host, password)) {
    steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Read authorized_keys', command),
    ]);
  } else {
    const step = await runCommand('ssh', ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, command]);
    steps = [{ label: 'Read authorized_keys', ...step }];
  }

  const remoteKeys = parseAuthorizedKeys(steps[0]?.stdout || '', localIdentity);
  return {
    ok: steps.every((step) => step.code === 0),
    hostAlias: alias,
    steps,
    localPublicKey,
    remoteKeys,
    registered: remoteKeys.some((key) => key.matchesLocal),
  };
}

async function patchAuthorizedKey(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const publicKey = await readLocalPublicKeyEntry(true);
  const awkProgram = [
    'function has_key(line, parts, i, n) {',
    '  n = split(line, parts, /[ \\t]+/)',
    '  for (i = 1; i < n; i++) {',
    '    if (parts[i] == key_type && parts[i + 1] == key_blob) return 1',
    '  }',
    '  return 0',
    '}',
    '$0 !~ /^[[:space:]]*#/ && has_key($0) { found = 1 }',
    'END { exit found ? 0 : 1 }',
  ].join('\n');
  const script = [
    'set -e',
    'umask 077',
    'mkdir -p "$HOME/.ssh"',
    'touch "$HOME/.ssh/authorized_keys"',
    `if awk -v key_type=${shellQuote(publicKey.keyType)} -v key_blob=${shellQuote(publicKey.keyBlob)} ${shellQuote(awkProgram)} "$HOME/.ssh/authorized_keys"; then`,
    '  printf "%s\\n" "public key already registered"',
    'else',
    `  printf '%s\\n' ${shellQuote(publicKey.rawLine)} >> "$HOME/.ssh/authorized_keys"`,
    '  printf "%s\\n" "public key registered"',
    'fi',
    'chmod 700 "$HOME/.ssh"',
    'chmod 600 "$HOME/.ssh/authorized_keys"',
    '',
  ].join('\n');

  if (await canUseSsh2Auth(host, password)) {
    const steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Patch authorized_keys', 'sh -s', script),
    ]);
    return {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      steps,
    };
  }

  const step = await runCommand('ssh', ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'sh -s'], { stdin: script });
  return {
    ok: step.code === 0,
    hostAlias: alias,
    steps: [{ label: 'Patch authorized_keys', ...step }],
  };
}

async function deleteAuthorizedKey(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const keyLine = String(payload?.keyLine || '').trim();
  if (!keyLine) {
    throw new Error('삭제할 원격 public key가 필요합니다.');
  }

  const script = [
    'set -e',
    'file="$HOME/.ssh/authorized_keys"',
    '[ -f "$file" ] || exit 0',
    'tmp="${file}.remote-mgmt.$$"',
    `awk -v target=${shellQuote(keyLine)} '$0 != target { print }' "$file" > "$tmp"`,
    'cat "$tmp" > "$file"',
    'rm -f "$tmp"',
    'chmod 600 "$file"',
    '',
  ].join('\n');

  if (await canUseSsh2Auth(host, password)) {
    const steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Delete authorized_keys entry', 'sh -s', script),
    ]);
    return {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      steps,
    };
  }

  const step = await runCommand('ssh', ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'sh -s'], { stdin: script });
  return {
    ok: step.code === 0,
    hostAlias: alias,
    steps: [{ label: 'Delete authorized_keys entry', ...step }],
  };
}

async function loadMacros() {
  const storePath = getMacroStorePath();
  if (!(await exists(storePath))) {
    return [];
  }

  const parsed = JSON.parse(await fsp.readFile(storePath, 'utf8'));
  return normalizeMacroDefaults(Array.isArray(parsed.macros) ? parsed.macros : []);
}

async function persistMacros(macros) {
  const storePath = getMacroStorePath();
  const normalized = normalizeMacroDefaults(macros);
  await fsp.mkdir(path.dirname(storePath), { recursive: true });
  await fsp.writeFile(storePath, JSON.stringify({ macros: normalized }, null, 2));
  return normalized;
}

function normalizeMacroDefaults(macros) {
  let defaultSeen = false;
  return (Array.isArray(macros) ? macros : []).map((macro) => {
    const item = macro || {};
    const scope = item.scope === 'host' ? 'host' : 'global';
    const isDefault = scope === 'global' && Boolean(item.isDefault) && !defaultSeen;
    if (isDefault) {
      defaultSeen = true;
    }
    return {
      ...item,
      scope,
      hostAlias: scope === 'host' ? String(item.hostAlias || '').trim() : '',
      isDefault,
    };
  });
}

function normalizeMacro(macro) {
  const now = new Date().toISOString();
  const uploads = Array.isArray(macro.uploads) ? macro.uploads : [];
  const name = String(macro.name || '').trim();
  const scope = macro.scope === 'host' ? 'host' : 'global';
  const hostAlias = scope === 'host' ? String(macro.hostAlias || '').trim() : '';

  if (!name) {
    throw new Error('매크로 이름은 비워둘 수 없습니다.');
  }
  if (scope === 'host' && !hostAlias) {
    throw new Error('Host 매크로에는 Host alias가 필요합니다.');
  }

  return {
    id: macro.id || crypto.randomUUID(),
    scope,
    hostAlias,
    name,
    description: String(macro.description || '').trim(),
    script: String(macro.script || ''),
    isDefault: scope === 'global' && Boolean(macro.isDefault),
    uploads: uploads
      .map((upload) => ({
        localPath: String(upload.localPath || '').trim(),
        remotePath: String(upload.remotePath || '').trim(),
      }))
      .filter((upload) => upload.localPath || upload.remotePath),
    createdAt: macro.createdAt || now,
    updatedAt: now,
  };
}

async function saveMacro(macro) {
  const macros = await loadMacros();
  const normalized = normalizeMacro(macro);
  const index = macros.findIndex((item) => item.id === normalized.id);

  if (index >= 0) {
    macros[index] = normalized;
  } else {
    macros.push(normalized);
  }

  return persistMacros(normalized.isDefault ? macros.map((item) => ({ ...item, isDefault: item.id === normalized.id })) : macros);
}

async function saveMacros(payload = []) {
  const existing = await loadMacros();
  const existingById = new Map(existing.map((macro) => [macro.id, macro]));
  const normalized = (Array.isArray(payload) ? payload : []).map((macro) =>
    normalizeMacro({
      ...macro,
      createdAt: macro.createdAt || existingById.get(macro.id)?.createdAt,
    }),
  );
  return persistMacros(normalized);
}

async function deleteMacro(macroId) {
  const macros = await loadMacros();
  return persistMacros(macros.filter((macro) => macro.id !== macroId));
}

function sanitizeFileName(value, fallback = 'remote-mgmt') {
  const sanitized = String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return sanitized || fallback;
}

function ensureExtension(filePath, extension) {
  return filePath.toLowerCase().endsWith(`.${extension}`) ? filePath : `${filePath}.${extension}`;
}

function backupMetadata(type) {
  return {
    magic: type === 'macro' ? MACRO_FILE_MAGIC : type === 'macros' ? MACRO_BACKUP_MAGIC : FULL_BACKUP_MAGIC,
    version: 1,
    app: 'remote-mgmt',
    createdAt: new Date().toISOString(),
  };
}

function macroFilePayload(macro) {
  return {
    ...backupMetadata('macro'),
    macro: normalizeMacro({
      ...macro,
      id: macro.id || crypto.randomUUID(),
      createdAt: macro.createdAt,
    }),
  };
}

function normalizeImportedMacro(macro) {
  const now = new Date().toISOString();
  const normalized = normalizeMacro({
    ...macro,
    id: macro.id || crypto.randomUUID(),
    createdAt: macro.createdAt || now,
  });
  return {
    ...normalized,
    updatedAt: macro.updatedAt || normalized.updatedAt,
  };
}

function validateMacroStoreContent(content) {
  const parsed = JSON.parse(content || '{"macros":[]}');
  if (!Array.isArray(parsed.macros)) {
    throw new Error('백업 파일의 매크로 데이터 형식이 올바르지 않습니다.');
  }
  return JSON.stringify({ macros: normalizeMacroDefaults(parsed.macros.map(normalizeImportedMacro)) }, null, 2);
}

function validateMacroStoreContentForScope(content, scope = 'all') {
  const parsed = JSON.parse(content || '{"macros":[]}');
  if (!Array.isArray(parsed.macros)) {
    throw new Error('백업 파일의 매크로 데이터 형식이 올바르지 않습니다.');
  }
  const macros = normalizeMacroDefaults(parsed.macros.map(normalizeImportedMacro)).filter((macro) =>
    scope === 'global' ? macro.scope !== 'host' : true,
  );
  return JSON.stringify({ macros }, null, 2);
}

function readZipText(zip, entryName, fallback = '') {
  const entry = zip.getEntry(entryName);
  if (!entry) {
    return fallback;
  }
  return zip.readAsText(entry);
}

async function createFullBackup() {
  const defaultPath = path.join(app.getPath('downloads'), `remote-mgmt-backup-${timestamp()}.${FULL_BACKUP_EXTENSION}`);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Remote Management 백업 저장',
    defaultPath,
    filters: [{ name: 'Remote Management Backup', extensions: [FULL_BACKUP_EXTENSION] }],
  });

  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true, extension: FULL_BACKUP_EXTENSION, message: '백업 저장을 취소했습니다.' };
  }

  await ensureSshDir();
  const savePath = ensureExtension(result.filePath, FULL_BACKUP_EXTENSION);
  const zip = new AdmZip();
  const configPath = getConfigPath();
  const macroStorePath = getMacroStorePath();
  const macroContent = (await exists(macroStorePath)) ? await fsp.readFile(macroStorePath, 'utf8') : JSON.stringify({ macros: [] }, null, 2);
  validateMacroStoreContent(macroContent);

  zip.addFile(
    'metadata.json',
    Buffer.from(
      JSON.stringify(
        {
          ...backupMetadata('full'),
          files: {
            sshConfig: '~/.ssh/config',
            macros: 'macros.json',
          },
        },
        null,
        2,
      ),
    ),
  );
  zip.addFile('ssh/config', (await exists(configPath)) ? await fsp.readFile(configPath) : Buffer.from(''));
  zip.addFile('macros/macros.json', Buffer.from(macroContent));
  zip.writeZip(savePath);

  return {
    ok: true,
    canceled: false,
    extension: FULL_BACKUP_EXTENSION,
    path: savePath,
    included: ['~/.ssh/config', 'macros.json'],
    message: '백업 파일을 저장했습니다.',
  };
}

async function restoreFullBackup() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Remote Management 백업 복원',
    properties: ['openFile'],
    filters: [{ name: 'Remote Management Backup', extensions: [FULL_BACKUP_EXTENSION] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true, extension: FULL_BACKUP_EXTENSION, message: '백업 복원을 취소했습니다.' };
  }

  const backupPath = result.filePaths[0];
  const zip = new AdmZip(backupPath);
  const metadata = JSON.parse(readZipText(zip, 'metadata.json', '{}'));
  if (metadata.magic !== FULL_BACKUP_MAGIC) {
    throw new Error(`.${FULL_BACKUP_EXTENSION} 백업 파일이 아니거나 지원하지 않는 형식입니다.`);
  }

  const configContent = readZipText(zip, 'ssh/config', '');
  const macroContent = validateMacroStoreContent(readZipText(zip, 'macros/macros.json', '{"macros":[]}'));

  await ensureSshDir();
  await fsp.writeFile(getConfigPath(), configContent, { mode: 0o600 });
  if (process.platform !== 'win32') {
    await fsp.chmod(getConfigPath(), 0o600).catch(() => undefined);
  }

  const macroStorePath = getMacroStorePath();
  await fsp.mkdir(path.dirname(macroStorePath), { recursive: true });
  await fsp.writeFile(macroStorePath, macroContent);

  return {
    ok: true,
    canceled: false,
    extension: FULL_BACKUP_EXTENSION,
    path: backupPath,
    restored: ['~/.ssh/config', 'macros.json'],
    message: '백업 파일을 복원했습니다.',
  };
}

async function createMacroBackup() {
  const defaultPath = path.join(app.getPath('downloads'), `remote-mgmt-macros-${timestamp()}.${MACRO_BACKUP_EXTENSION}`);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Remote Management 매크로 백업 저장',
    defaultPath,
    filters: [{ name: 'Remote Management Macro Backup', extensions: [MACRO_BACKUP_EXTENSION] }],
  });

  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true, extension: MACRO_BACKUP_EXTENSION, message: '매크로 백업 저장을 취소했습니다.' };
  }

  const savePath = ensureExtension(result.filePath, MACRO_BACKUP_EXTENSION);
  const macros = normalizeMacroDefaults(await loadMacros()).filter((macro) => macro.scope !== 'host');
  const macroContent = JSON.stringify({ macros }, null, 2);
  const zip = new AdmZip();

  zip.addFile(
    'metadata.json',
    Buffer.from(
      JSON.stringify(
        {
          ...backupMetadata('macros'),
          files: {
            macros: 'macros.json',
          },
        },
        null,
        2,
      ),
    ),
  );
  zip.addFile('macros/macros.json', Buffer.from(macroContent));
  zip.writeZip(savePath);

  return {
    ok: true,
    canceled: false,
    extension: MACRO_BACKUP_EXTENSION,
    path: savePath,
    included: ['global macros'],
    message: '전역 매크로 백업 파일을 저장했습니다.',
  };
}

async function restoreMacroBackup() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Remote Management 매크로 백업 복원',
    properties: ['openFile'],
    filters: [{ name: 'Remote Management Macro Backup', extensions: [MACRO_BACKUP_EXTENSION] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true, extension: MACRO_BACKUP_EXTENSION, message: '매크로 백업 복원을 취소했습니다.' };
  }

  const backupPath = result.filePaths[0];
  const zip = new AdmZip(backupPath);
  const metadata = JSON.parse(readZipText(zip, 'metadata.json', '{}'));
  if (metadata.magic !== MACRO_BACKUP_MAGIC) {
    throw new Error(`.${MACRO_BACKUP_EXTENSION} 매크로 백업 파일이 아니거나 지원하지 않는 형식입니다.`);
  }

  const macroContent = validateMacroStoreContentForScope(readZipText(zip, 'macros/macros.json', '{"macros":[]}'), 'global');
  const restoredGlobalMacros = JSON.parse(macroContent).macros;
  const currentHostMacros = (await loadMacros()).filter((macro) => macro.scope === 'host');
  await persistMacros([...restoredGlobalMacros, ...currentHostMacros]);

  return {
    ok: true,
    canceled: false,
    extension: MACRO_BACKUP_EXTENSION,
    path: backupPath,
    restored: ['global macros'],
    message: '전역 매크로 백업 파일을 복원했습니다.',
  };
}

async function exportMacroFile(macro) {
  const normalized = normalizeMacro(macro || {});
  const defaultPath = path.join(app.getPath('downloads'), `${sanitizeFileName(normalized.name, 'macro')}.${MACRO_FILE_EXTENSION}`);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '매크로 파일 저장',
    defaultPath,
    filters: [{ name: 'Remote Management Macro', extensions: [MACRO_FILE_EXTENSION] }],
  });

  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true, extension: MACRO_FILE_EXTENSION, message: '매크로 다운로드를 취소했습니다.' };
  }

  const savePath = ensureExtension(result.filePath, MACRO_FILE_EXTENSION);
  await fsp.writeFile(savePath, JSON.stringify(macroFilePayload(normalized), null, 2));
  return {
    ok: true,
    canceled: false,
    extension: MACRO_FILE_EXTENSION,
    path: savePath,
    macro: normalized,
    message: '매크로 파일을 저장했습니다.',
  };
}

async function importMacroFile() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '매크로 파일 업로드',
    properties: ['openFile'],
    filters: [{ name: 'Remote Management Macro', extensions: [MACRO_FILE_EXTENSION] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true, extension: MACRO_FILE_EXTENSION, message: '매크로 업로드를 취소했습니다.' };
  }

  const filePath = result.filePaths[0];
  const payload = JSON.parse(await fsp.readFile(filePath, 'utf8'));
  if (payload.magic !== MACRO_FILE_MAGIC || !payload.macro) {
    throw new Error(`.${MACRO_FILE_EXTENSION} 매크로 파일이 아니거나 지원하지 않는 형식입니다.`);
  }

  const macro = normalizeImportedMacro(payload.macro);
  const macros = await loadMacros();
  const index = macros.findIndex((item) => item.id === macro.id);
  if (index >= 0) {
    macros[index] = macro;
  } else {
    macros.push(macro);
  }
  const nextMacros = await persistMacros(macros);

  return {
    ok: true,
    canceled: false,
    extension: MACRO_FILE_EXTENSION,
    path: filePath,
    macro,
    macros: nextMacros,
    message: index >= 0 ? '매크로 파일을 기존 항목에 반영했습니다.' : '매크로 파일을 업로드했습니다.',
  };
}

function buildRemoteMacroCommand(script) {
  const encodedScript = Buffer.from(String(script || ''), 'utf8').toString('base64');
  return [
    'tmp="$(mktemp /tmp/remote-mgmt-macro.XXXXXX)" || exit 1',
    `printf %s ${shellQuote(encodedScript)} | base64 -d > "$tmp"`,
    'chmod 700 "$tmp"',
    'bash "$tmp"',
    'code=$?',
    'rm -f "$tmp"',
    'exit "$code"',
  ].join('; ');
}

async function runMacroWithSsh2(alias, host, password, macro, emit = () => undefined, runId = '') {
  const steps = [];

  await runSsh2Session(host, password, async (conn) => {
    for (const upload of macro.uploads || []) {
      if (!upload.localPath || !upload.remotePath) {
        throw new Error('업로드 항목에는 로컬 파일과 원격 경로가 모두 필요합니다.');
      }
      if (!(await exists(upload.localPath))) {
        throw new Error(`업로드할 파일을 찾을 수 없습니다: ${upload.localPath}`);
      }

      const uploadKind = await getLocalUploadKind(upload.localPath);
      const remotePath = await normalizeRemotePath(conn, upload.remotePath);
      const label = `Upload ${uploadKind} ${path.basename(upload.localPath)}`;
      const command = `sftp put${uploadKind === 'directory' ? ' -r' : ''} ${upload.localPath} ${remotePath}`;
      const startedAt = Date.now();
      emit({ type: 'step-start', label, command });
      const uploadResult = await uploadPathWithSsh2(conn, upload.localPath, remotePath, uploadKind, {
        onStdout: (data) => emit({ type: 'stdout', label, data }),
        onStderr: (data) => emit({ type: 'stderr', label, data }),
      });
      const step = {
        label,
        command,
        code: uploadResult.ok ? 0 : 1,
        stdout: uploadResult.stdout,
        stderr: uploadResult.stderr,
        durationMs: Date.now() - startedAt,
      };
      steps.push(step);
      emit({ type: 'step-end', label, step });
      if (!uploadResult.ok) {
        return;
      }
    }

    if (steps.some((step) => step.code !== 0)) {
      return;
    }

    const label = `Run ${macro.name}`;
    const command = buildRemoteMacroCommand(macro.script || '');
    emit({ type: 'step-start', label, command: 'bash <remote-mgmt-macro>' });
    const step = await execWithSsh2(conn, label, command, '', {
      runId,
      interactiveInput: true,
      onStdout: (data) => emit({ type: 'stdout', label, data }),
      onStderr: (data) => emit({ type: 'stderr', label, data }),
    });
    step.command = 'bash <remote-mgmt-macro>';
    steps.push(step);
    emit({ type: 'step-end', label, step });
  });

  return {
    ok: steps.length > 0 && steps.every((step) => step.code === 0),
    hostAlias: alias,
    macro,
    steps,
  };
}

async function runMacro(payload, webContents) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const macroId = String(payload?.macroId || '');
  const macros = await loadMacros();
  const macro = macroId ? macros.find((item) => item.id === macroId) : macros.find((item) => item.isDefault);
  if (!macro) {
    throw new Error('실행할 매크로를 찾을 수 없습니다.');
  }
  const runId = String(payload?.runId || crypto.randomUUID());
  const emit = createRunEmitter(webContents, runId, alias, 'macro');

  emit({ type: 'start', title: `매크로 실행: ${macro.name}`, message: `${alias}에서 ${macro.name} 매크로를 실행합니다.` });

  try {
    if (await canUseSsh2Auth(host, password)) {
      const result = await runMacroWithSsh2(alias, host, password, macro, emit, runId);
      emit({ type: 'done', result, message: result.ok ? '매크로 실행 완료' : '매크로 실행 실패' });
      return result;
    }

    const steps = [];
    for (const upload of macro.uploads || []) {
      if (!upload.localPath || !upload.remotePath) {
        throw new Error('업로드 항목에는 로컬 파일과 원격 경로가 모두 필요합니다.');
      }
      if (!(await exists(upload.localPath))) {
        throw new Error(`업로드할 파일을 찾을 수 없습니다: ${upload.localPath}`);
      }

      const uploadKind = await getLocalUploadKind(upload.localPath);
      const args = ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS];
      if (uploadKind === 'directory') {
        args.push('-r');
      }
      args.push(upload.localPath, `${alias}:${shellQuote(upload.remotePath)}`);
      const label = `Upload ${uploadKind} ${path.basename(upload.localPath)}`;
      emit({ type: 'step-start', label, command: formatCommand('scp', args) });
      const step = await runCommand('scp', args, {
        onStdout: (data) => emit({ type: 'stdout', label, data }),
        onStderr: (data) => emit({ type: 'stderr', label, data }),
      });
      const labeledStep = { label, ...step };
      steps.push(labeledStep);
      emit({ type: 'step-end', label, step: labeledStep });
      if (step.code !== 0) {
        const result = { ok: false, hostAlias: alias, macro, steps };
        emit({ type: 'done', result, message: '업로드 실패' });
        return result;
      }
    }

    const label = `Run ${macro.name}`;
    const remoteCommand = buildRemoteMacroCommand(macro.script || '');
    const args = ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, remoteCommand];
    emit({ type: 'step-start', label, command: `ssh -F ${getOpenSshConfigPath()} ${alias} bash <remote-mgmt-macro>` });
    const sshStep = await runCommand('ssh', args, {
      runId,
      interactiveInput: true,
      onStdout: (data) => emit({ type: 'stdout', label, data }),
      onStderr: (data) => emit({ type: 'stderr', label, data }),
    });
    const labeledSshStep = { label, ...sshStep, command: `ssh -F ${getOpenSshConfigPath()} ${alias} bash <remote-mgmt-macro>` };
    steps.push(labeledSshStep);
    emit({ type: 'step-end', label, step: labeledSshStep });

    const result = {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      macro,
      steps,
    };
    emit({ type: 'done', result, message: result.ok ? '매크로 실행 완료' : '매크로 실행 실패' });
    return result;
  } catch (error) {
    emit({ type: 'error', title: `매크로 실행: ${macro.name}`, message: error.message || String(error) });
    throw error;
  }
}

async function listRemoteFiles(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.path || '/');

  const entries = await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const stats = await remoteStat(sftp, remotePath);
          if (!stats) {
            throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
          }
          if (!stats.isDirectory?.()) {
            throw new Error(`${remotePath} 경로는 폴더가 아닙니다.`);
          }

          const rawEntries = await sftpReadDir(sftp, remotePath);
          resolve(
            sortRemoteFileEntries(
              rawEntries
                .filter((entry) => entry.filename !== '.' && entry.filename !== '..')
                .map((entry) => mapRemoteFileEntry(remotePath, entry)),
            ),
          );
        } catch (listError) {
          reject(listError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    hostAlias: alias,
    path: remotePath,
    parentPath: remoteParentPath(remotePath),
    entries,
    message: `${remotePath} 목록을 조회했습니다.`,
  };
}

async function downloadRemoteFile(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '/');

  return runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const stats = await remoteStat(sftp, remotePath);
          if (!stats) {
            throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
          }

          if (stats.isDirectory?.()) {
            const result = await dialog.showOpenDialog(mainWindow, {
              title: '원격 폴더 다운로드 위치 선택',
              properties: ['openDirectory', 'createDirectory'],
            });
            if (result.canceled || result.filePaths.length === 0) {
              resolve({ ok: false, canceled: true, hostAlias: alias, remotePath, message: '다운로드를 취소했습니다.' });
              return;
            }

            const localPath = path.join(result.filePaths[0], remoteBaseName(remotePath));
            const transferred = [];
            await downloadRemoteDirectory(sftp, remotePath, localPath, transferred);
            resolve({
              ok: true,
              canceled: false,
              hostAlias: alias,
              remotePath,
              localPath,
              transferred,
              message: `원격 폴더를 다운로드했습니다. (${transferred.length}개 항목)`,
            });
            return;
          }

          const saveResult = await dialog.showSaveDialog(mainWindow, {
            title: '원격 파일 다운로드',
            defaultPath: path.join(app.getPath('downloads'), remoteBaseName(remotePath)),
          });
          if (saveResult.canceled || !saveResult.filePath) {
            resolve({ ok: false, canceled: true, hostAlias: alias, remotePath, message: '다운로드를 취소했습니다.' });
            return;
          }

          await fsp.mkdir(path.dirname(saveResult.filePath), { recursive: true });
          const getResult = await sftpFastGet(sftp, remotePath, saveResult.filePath);
          if (!getResult.ok) {
            throw new Error(getResult.stderr || `${remotePath} 다운로드에 실패했습니다.`);
          }
          resolve({
            ok: true,
            canceled: false,
            hostAlias: alias,
            remotePath,
            localPath: saveResult.filePath,
            transferred: [saveResult.filePath],
            message: '원격 파일을 다운로드했습니다.',
          });
        } catch (downloadError) {
          reject(downloadError);
        } finally {
          sftp.end();
        }
      });
    }),
  );
}

async function downloadRemoteFiles(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePaths = [...new Set((Array.isArray(payload.remotePaths) ? payload.remotePaths : []).map(normalizeAbsoluteRemotePath))].filter(
    (remotePath) => remotePath && remotePath !== '/',
  );
  if (remotePaths.length === 0) {
    return { ok: false, canceled: true, hostAlias: alias, remotePath: '', transferred: [], message: '다운로드할 원격 항목을 선택하지 않았습니다.' };
  }

  const result = await dialog.showOpenDialog(mainWindow, {
    title: '선택한 원격 항목 다운로드 위치 선택',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true, hostAlias: alias, remotePath: '', transferred: [], message: '다운로드를 취소했습니다.' };
  }

  const localRoot = result.filePaths[0];
  const transferred = [];
  await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          for (const remotePath of remotePaths) {
            const stats = await remoteStat(sftp, remotePath);
            if (!stats) {
              throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
            }

            const localPath = path.join(localRoot, remoteBaseName(remotePath));
            if (stats.isDirectory?.()) {
              await downloadRemoteDirectory(sftp, remotePath, localPath, transferred);
            } else {
              await fsp.mkdir(path.dirname(localPath), { recursive: true });
              const getResult = await sftpFastGet(sftp, remotePath, localPath);
              if (!getResult.ok) {
                throw new Error(getResult.stderr || `${remotePath} 다운로드에 실패했습니다.`);
              }
              transferred.push(localPath);
            }
          }
          resolve();
        } catch (downloadError) {
          reject(downloadError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath: remotePaths[0],
    localPath: localRoot,
    localPaths: remotePaths,
    transferred,
    message: `선택한 원격 항목을 다운로드했습니다. (${transferred.length}개 항목)`,
  };
}

async function uploadRemoteFiles(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '/');
  const localPaths = Array.isArray(payload.localPaths) ? payload.localPaths.filter(Boolean) : [];

  if (localPaths.length === 0) {
    return { ok: false, canceled: true, hostAlias: alias, remotePath, localPaths: [], message: '업로드할 파일 또는 폴더를 선택하지 않았습니다.' };
  }

  const transferred = [];
  await runSsh2Session(host, password, async (conn) => {
    for (const localPath of localPaths) {
      const uploadKind = await getLocalUploadKind(localPath);
      const targetPath = normalizeAbsoluteRemotePath(path.posix.join(remotePath, path.basename(localPath)));
      const result = await uploadPathWithSsh2(conn, localPath, targetPath, uploadKind);
      if (!result.ok) {
        throw new Error(result.stderr || `${localPath} 업로드에 실패했습니다.`);
      }
      transferred.push(targetPath);
    }
  });

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath,
    localPaths,
    transferred,
    message: `${transferred.length}개 항목을 업로드했습니다.`,
  };
}

async function moveRemoteFile(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const sourcePath = normalizeAbsoluteRemotePath(payload.sourcePath || '');
  const requestedTargetPath = normalizeAbsoluteRemotePath(payload.targetPath || '');
  if (!sourcePath || sourcePath === '/') {
    throw new Error('이동할 원격 파일 경로가 올바르지 않습니다.');
  }
  if (!requestedTargetPath) {
    throw new Error('이동할 대상 경로가 필요합니다.');
  }

  const targetPath = await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          let finalTargetPath = requestedTargetPath;
          const targetStats = await remoteStat(sftp, requestedTargetPath);
          if (targetStats?.isDirectory?.()) {
            finalTargetPath = normalizeAbsoluteRemotePath(path.posix.join(requestedTargetPath, remoteBaseName(sourcePath)));
          }

          const result = await sftpRename(sftp, sourcePath, finalTargetPath);
          if (!result.ok) {
            throw new Error(result.stderr || `${sourcePath} 이동에 실패했습니다.`);
          }
          resolve(finalTargetPath);
        } catch (moveError) {
          reject(moveError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath: sourcePath,
    targetPath,
    transferred: [targetPath],
    message: '원격 항목을 이동했습니다.',
  };
}

async function moveRemoteFiles(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const sourcePaths = [...new Set((Array.isArray(payload.sourcePaths) ? payload.sourcePaths : []).map(normalizeAbsoluteRemotePath))].filter(
    (remotePath) => remotePath && remotePath !== '/',
  );
  const targetDir = normalizeAbsoluteRemotePath(payload.targetPath || '');
  if (sourcePaths.length === 0) {
    return { ok: false, canceled: true, hostAlias: alias, remotePath: '', transferred: [], message: '이동할 원격 항목을 선택하지 않았습니다.' };
  }
  if (!targetDir) {
    throw new Error('이동할 대상 경로가 필요합니다.');
  }

  const transferred = [];
  await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const targetStats = await remoteStat(sftp, targetDir);
          if (!targetStats?.isDirectory?.()) {
            throw new Error('선택 항목 일괄 이동 대상은 원격 폴더여야 합니다.');
          }

          for (const sourcePath of sourcePaths) {
            const finalTargetPath = normalizeAbsoluteRemotePath(path.posix.join(targetDir, remoteBaseName(sourcePath)));
            const result = await sftpRename(sftp, sourcePath, finalTargetPath);
            if (!result.ok) {
              throw new Error(result.stderr || `${sourcePath} 이동에 실패했습니다.`);
            }
            transferred.push(finalTargetPath);
          }
          resolve();
        } catch (moveError) {
          reject(moveError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath: sourcePaths[0],
    targetPath: targetDir,
    transferred,
    message: `${transferred.length}개 원격 항목을 이동했습니다.`,
  };
}

async function readRemoteFileText(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '');
  if (!remotePath || remotePath === '/') {
    throw new Error('읽을 원격 파일 경로가 올바르지 않습니다.');
  }

  const content = await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const stats = await remoteStat(sftp, remotePath);
          if (!stats) {
            throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
          }
          if (stats.isDirectory?.()) {
            throw new Error(`${remotePath} 경로는 파일이 아닙니다.`);
          }
          resolve(await sftpReadText(sftp, remotePath));
        } catch (readError) {
          reject(readError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    hostAlias: alias,
    remotePath,
    content,
    message: '원격 파일을 읽었습니다.',
  };
}

async function writeRemoteFileText(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '');
  if (!remotePath || remotePath === '/') {
    throw new Error('저장할 원격 파일 경로가 올바르지 않습니다.');
  }

  await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const result = await sftpWriteText(sftp, remotePath, String(payload.content ?? ''));
          if (!result.ok) {
            throw new Error(result.stderr || `${remotePath} 저장에 실패했습니다.`);
          }
          resolve();
        } catch (writeError) {
          reject(writeError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath,
    transferred: [remotePath],
    message: '원격 파일을 저장했습니다.',
  };
}

async function readRemoteFileData(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '');
  if (!remotePath || remotePath === '/') {
    throw new Error('읽을 원격 파일 경로가 올바르지 않습니다.');
  }

  const buffer = await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const stats = await remoteStat(sftp, remotePath);
          if (!stats) {
            throw new Error(`${remotePath} 경로를 찾을 수 없습니다.`);
          }
          if (stats.isDirectory?.()) {
            throw new Error(`${remotePath} 경로는 파일이 아닙니다.`);
          }
          resolve(await sftpReadBuffer(sftp, remotePath));
        } catch (readError) {
          reject(readError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    hostAlias: alias,
    remotePath,
    mimeType: imageMimeType(remotePath),
    base64: buffer.toString('base64'),
    message: '원격 파일 데이터를 읽었습니다.',
  };
}

async function deleteRemoteFile(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePath = normalizeAbsoluteRemotePath(payload.remotePath || '');
  if (!remotePath || remotePath === '/') {
    throw new Error('삭제할 원격 파일 경로가 올바르지 않습니다.');
  }

  const deleted = [];
  await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          await deleteRemotePathRecursive(sftp, remotePath, deleted);
          resolve();
        } catch (deleteError) {
          reject(deleteError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath,
    transferred: deleted,
    message: `${deleted.length}개 원격 항목을 삭제했습니다.`,
  };
}

async function deleteRemoteFiles(payload = {}) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const remotePaths = [...new Set((Array.isArray(payload.remotePaths) ? payload.remotePaths : []).map(normalizeAbsoluteRemotePath))].filter(
    (remotePath) => remotePath && remotePath !== '/',
  );
  if (remotePaths.length === 0) {
    return { ok: false, canceled: true, hostAlias: alias, remotePath: '', transferred: [], message: '삭제할 원격 항목을 선택하지 않았습니다.' };
  }

  const deleted = [];
  await runSsh2Session(host, password, async (conn) =>
    new Promise((resolve, reject) => {
      conn.sftp(async (error, sftp) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          for (const remotePath of remotePaths) {
            await deleteRemotePathRecursive(sftp, remotePath, deleted);
          }
          resolve();
        } catch (deleteError) {
          reject(deleteError);
        } finally {
          sftp.end();
        }
      });
    }),
  );

  return {
    ok: true,
    canceled: false,
    hostAlias: alias,
    remotePath: remotePaths[0],
    localPaths: remotePaths,
    transferred: deleted,
    message: `${deleted.length}개 원격 항목을 삭제했습니다.`,
  };
}

function sendTerminalStatus(webContents, sessionId, status, message = '') {
  if (!webContents?.isDestroyed?.()) {
    webContents.send('terminal:status', { sessionId, status, message });
  }
}

function sendTerminalData(webContents, sessionId, data) {
  if (!webContents?.isDestroyed?.()) {
    webContents.send('terminal:data', { sessionId, data });
  }
}

function closeTerminalSession(sessionId, status = 'disconnected', message = '') {
  const session = terminalSessions.get(sessionId);
  if (!session) {
    return false;
  }

  terminalSessions.delete(sessionId);
  try {
    session.stream.end();
  } catch {
    // Best-effort cleanup for already closed shells.
  }
  closeSsh2Connection(session.conn);
  sendTerminalStatus(session.webContents, sessionId, status, message);
  return true;
}

function closeAllTerminalSessions() {
  [...terminalSessions.keys()].forEach((sessionId) => closeTerminalSession(sessionId, 'disconnected', '애플리케이션 종료'));
}

async function startTerminal(event, payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const sessionId = crypto.randomUUID();
  const webContents = event.sender;
  const conn = await connectWithSsh2(host, password);
  const cols = Math.max(20, Number(payload?.cols || 120));
  const rows = Math.max(8, Number(payload?.rows || 32));

  return new Promise((resolve, reject) => {
    conn.shell({ term: 'xterm-256color', cols, rows }, (error, stream) => {
      if (error) {
        closeSsh2Connection(conn);
        reject(error);
        return;
      }

      terminalSessions.set(sessionId, { conn, stream, webContents });
      sendTerminalStatus(webContents, sessionId, 'connected', `${alias} 연결됨`);

      stream
        .on('data', (chunk) => sendTerminalData(webContents, sessionId, chunk.toString()))
        .on('close', () => closeTerminalSession(sessionId, 'disconnected', `${alias} 연결 종료`))
        .on('error', (streamError) => closeTerminalSession(sessionId, 'error', streamError.message));

      stream.stderr?.on?.('data', (chunk) => sendTerminalData(webContents, sessionId, chunk.toString()));
      conn.on('error', (connError) => closeTerminalSession(sessionId, 'error', connError.message));
      conn.on('close', () => closeTerminalSession(sessionId, 'disconnected', `${alias} 연결 종료`));

      resolve({ sessionId, hostAlias: alias });
    });
  });
}

async function writeTerminal(payload = {}) {
  const sessionId = String(payload.sessionId || '');
  const data = String(payload.data || '');
  const session = terminalSessions.get(sessionId);
  if (!session) {
    throw new Error('활성 터미널 세션을 찾을 수 없습니다.');
  }
  session.stream.write(data);
  return { ok: true };
}

async function resizeTerminal(payload = {}) {
  const sessionId = String(payload.sessionId || '');
  const cols = Math.max(20, Number(payload.cols || 120));
  const rows = Math.max(8, Number(payload.rows || 32));
  const session = terminalSessions.get(sessionId);
  if (!session) {
    return { ok: false };
  }
  session.stream.setWindow(rows, cols, 0, 0);
  return { ok: true };
}

async function stopTerminal(payload = {}) {
  const sessionId = String(payload.sessionId || '');
  return { ok: closeTerminalSession(sessionId, 'disconnected', '사용자가 연결을 종료했습니다.') };
}

async function selectFiles() {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
  });
  return result.canceled ? [] : result.filePaths;
}

async function selectDirectories() {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'multiSelections'],
  });
  return result.canceled ? [] : result.filePaths;
}

async function selectUploadPaths() {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'openDirectory', 'multiSelections'],
  });
  return result.canceled ? [] : result.filePaths;
}

function registerIpcHandlers() {
  ipcMain.handle('app:getInfo', getAppInfo);
  ipcMain.handle('app:configureCodexRemoteConnections', configureCodexRemoteConnections);
  ipcMain.handle('ssh:readConfig', readConfig);
  ipcMain.handle('ssh:saveConfig', (_event, payload) => saveConfig(payload));
  ipcMain.handle('ssh:readRawConfig', readRawConfig);
  ipcMain.handle('ssh:saveRawConfig', (_event, payload) => saveRawConfig(payload));
  ipcMain.handle('ssh:getKeyStatus', getKeyStatus);
  ipcMain.handle('ssh:generateKey', (_event, payload) => generateKey(payload));
  ipcMain.handle('ssh:deleteKey', deleteKey);
  ipcMain.handle('ssh:testConnection', (event, payload) => testConnection(payload, event.sender));
  ipcMain.handle('ssh:fixKnownHostIssue', (_event, payload) => fixKnownHostIssue(payload));
  ipcMain.handle('ssh:testHostStatuses', (_event, payload) => testHostStatuses(payload));
  ipcMain.handle('ssh:inspectAuthorizedKeys', (_event, payload) => inspectAuthorizedKeys(payload));
  ipcMain.handle('ssh:patchAuthorizedKey', (_event, payload) => patchAuthorizedKey(payload));
  ipcMain.handle('ssh:deleteAuthorizedKey', (_event, payload) => deleteAuthorizedKey(payload));
  ipcMain.handle('macro:list', loadMacros);
  ipcMain.handle('macro:save', (_event, macro) => saveMacro(macro));
  ipcMain.handle('macro:saveAll', (_event, macros) => saveMacros(macros));
  ipcMain.handle('macro:delete', (_event, macroId) => deleteMacro(macroId));
  ipcMain.handle('macro:run', (event, payload) => runMacro(payload, event.sender));
  ipcMain.handle('run:input', (_event, payload) => sendRunInput(payload));
  ipcMain.handle('macro:export', (_event, macro) => exportMacroFile(macro));
  ipcMain.handle('macro:import', importMacroFile);
  ipcMain.handle('backup:create', createFullBackup);
  ipcMain.handle('backup:restore', restoreFullBackup);
  ipcMain.handle('backup:createMacros', createMacroBackup);
  ipcMain.handle('backup:restoreMacros', restoreMacroBackup);
  ipcMain.handle('file:list', (_event, payload) => listRemoteFiles(payload));
  ipcMain.handle('file:download', (_event, payload) => downloadRemoteFile(payload));
  ipcMain.handle('file:downloadMany', (_event, payload) => downloadRemoteFiles(payload));
  ipcMain.handle('file:upload', (_event, payload) => uploadRemoteFiles(payload));
  ipcMain.handle('file:move', (_event, payload) => moveRemoteFile(payload));
  ipcMain.handle('file:moveMany', (_event, payload) => moveRemoteFiles(payload));
  ipcMain.handle('file:readText', (_event, payload) => readRemoteFileText(payload));
  ipcMain.handle('file:writeText', (_event, payload) => writeRemoteFileText(payload));
  ipcMain.handle('file:readData', (_event, payload) => readRemoteFileData(payload));
  ipcMain.handle('file:delete', (_event, payload) => deleteRemoteFile(payload));
  ipcMain.handle('file:deleteMany', (_event, payload) => deleteRemoteFiles(payload));
  ipcMain.handle('terminal:start', (event, payload) => startTerminal(event, payload));
  ipcMain.handle('terminal:write', (_event, payload) => writeTerminal(payload));
  ipcMain.handle('terminal:resize', (_event, payload) => resizeTerminal(payload));
  ipcMain.handle('terminal:stop', (_event, payload) => stopTerminal(payload));
  ipcMain.handle('dialog:selectFiles', selectFiles);
  ipcMain.handle('dialog:selectDirectories', selectDirectories);
  ipcMain.handle('dialog:selectUploadPaths', selectUploadPaths);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    title: APP_TITLE,
    icon: APP_ICON_PATH,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'remote-mgmt', 'browser', 'index.html'));
  } else {
    mainWindow.loadURL('http://127.0.0.1:4200');
  }

  mainWindow.on('closed', closeAllTerminalSessions);
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  closeAllTerminalSessions();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
