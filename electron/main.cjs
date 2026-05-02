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
  'ConnectTimeout=4',
  '-o',
  'ConnectionAttempts=1',
  '-o',
  'NumberOfPasswordPrompts=0',
  '-o',
  'ServerAliveInterval=3',
  '-o',
  'ServerAliveCountMax=1',
];
const TAG_COMMENT_PATTERN = /^\s*#\s*remote-mgmt-tags\s*:\s*(.*)$/i;
const FULL_BACKUP_EXTENSION = 'rmgbackup';
const MACRO_FILE_EXTENSION = 'rmgmacro';
const FULL_BACKUP_MAGIC = 'remote-mgmt.full-backup';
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
    child.on('close', (code) => {
      resolve({
        command: formatCommand(command, args),
        code: code ?? 0,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });

    if (options.stdin !== undefined) {
      child.stdin.write(options.stdin);
      child.stdin.end();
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

      stream
        .on('close', (code) => {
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

      if (stdin) {
        stream.write(stdin);
      }
      stream.end();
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

function sftpFastPut(sftp, localPath, remotePath) {
  return new Promise((resolve) => {
    sftp.fastPut(localPath, remotePath, (error) => {
      resolve({ ok: !error, stderr: error?.message || '' });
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

async function testConnection(payload, webContents) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const runId = String(payload?.runId || crypto.randomUUID());
  const emit = createRunEmitter(webContents, runId, alias, 'connection-test');
  const label = 'Connection test';

  emit({ type: 'start', title: '접속 테스트', message: `${alias} 연결을 시도합니다.` });

  try {
    if (await canUseSsh2Auth(host, password)) {
      emit({ type: 'step-start', label, command: describeSsh2Command('ssh2 true', host) });
      const steps = await runSsh2Session(host, password, async (conn) => [
        await execWithSsh2(conn, label, 'true', '', {
          onStdout: (data) => emit({ type: 'stdout', label, data }),
          onStderr: (data) => emit({ type: 'stderr', label, data }),
        }),
      ]);
      emit({ type: 'step-end', label, step: steps[0] });
      const result = {
        ok: steps.every((step) => step.code === 0),
        hostAlias: alias,
        steps,
      };
      emit({ type: 'done', result, message: result.ok ? '접속 테스트 성공' : '접속 테스트 실패' });
      return result;
    }

    const args = ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'true'];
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
      steps: [labeledStep],
    };
    emit({ type: 'done', result, message: result.ok ? '접속 테스트 성공' : '접속 테스트 실패' });
    return result;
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
  return {
    id: String(host?.id || crypto.randomUUID()),
    alias: runnableHostAlias(host),
    hostPatterns: String(host?.hostPatterns || ''),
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
    const step = await runCommand('ssh', ['-F', getOpenSshConfigPath(), ...HOST_STATUS_OPTIONS, alias, 'true']);
    const ok = step.code === 0;
    const message = ok ? '접속 가능' : (step.stderr || step.stdout || `ssh exited with code ${step.code}`).trim().slice(0, 500);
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
  return Array.isArray(parsed.macros) ? parsed.macros : [];
}

async function persistMacros(macros) {
  const storePath = getMacroStorePath();
  await fsp.mkdir(path.dirname(storePath), { recursive: true });
  await fsp.writeFile(storePath, JSON.stringify({ macros }, null, 2));
  return macros;
}

function normalizeMacro(macro) {
  const now = new Date().toISOString();
  const uploads = Array.isArray(macro.uploads) ? macro.uploads : [];
  const name = String(macro.name || '').trim();

  if (!name) {
    throw new Error('매크로 이름은 비워둘 수 없습니다.');
  }

  return {
    id: macro.id || crypto.randomUUID(),
    name,
    description: String(macro.description || '').trim(),
    script: String(macro.script || ''),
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

  return persistMacros(macros);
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
    magic: type === 'macro' ? MACRO_FILE_MAGIC : FULL_BACKUP_MAGIC,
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
  return JSON.stringify({ macros: parsed.macros.map(normalizeImportedMacro) }, null, 2);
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

async function runMacroWithSsh2(alias, host, password, macro, emit = () => undefined) {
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
    emit({ type: 'step-start', label, command: 'bash -s' });
    const step = await execWithSsh2(conn, label, 'bash -s', macro.script || '', {
      onStdout: (data) => emit({ type: 'stdout', label, data }),
      onStderr: (data) => emit({ type: 'stderr', label, data }),
    });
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
  const macro = macros.find((item) => item.id === macroId);
  if (!macro) {
    throw new Error('실행할 매크로를 찾을 수 없습니다.');
  }
  const runId = String(payload?.runId || crypto.randomUUID());
  const emit = createRunEmitter(webContents, runId, alias, 'macro');

  emit({ type: 'start', title: `매크로 실행: ${macro.name}`, message: `${alias}에서 ${macro.name} 매크로를 실행합니다.` });

  try {
    if (await canUseSsh2Auth(host, password)) {
      const result = await runMacroWithSsh2(alias, host, password, macro, emit);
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
    const args = ['-F', getOpenSshConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'bash -s'];
    emit({ type: 'step-start', label, command: formatCommand('ssh', args) });
    const sshStep = await runCommand('ssh', args, {
      stdin: macro.script || '',
      onStdout: (data) => emit({ type: 'stdout', label, data }),
      onStderr: (data) => emit({ type: 'stderr', label, data }),
    });
    const labeledSshStep = { label, ...sshStep };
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
  ipcMain.handle('ssh:readConfig', readConfig);
  ipcMain.handle('ssh:saveConfig', (_event, payload) => saveConfig(payload));
  ipcMain.handle('ssh:readRawConfig', readRawConfig);
  ipcMain.handle('ssh:saveRawConfig', (_event, payload) => saveRawConfig(payload));
  ipcMain.handle('ssh:getKeyStatus', getKeyStatus);
  ipcMain.handle('ssh:generateKey', (_event, payload) => generateKey(payload));
  ipcMain.handle('ssh:deleteKey', deleteKey);
  ipcMain.handle('ssh:testConnection', (event, payload) => testConnection(payload, event.sender));
  ipcMain.handle('ssh:testHostStatuses', (_event, payload) => testHostStatuses(payload));
  ipcMain.handle('ssh:inspectAuthorizedKeys', (_event, payload) => inspectAuthorizedKeys(payload));
  ipcMain.handle('ssh:patchAuthorizedKey', (_event, payload) => patchAuthorizedKey(payload));
  ipcMain.handle('ssh:deleteAuthorizedKey', (_event, payload) => deleteAuthorizedKey(payload));
  ipcMain.handle('macro:list', loadMacros);
  ipcMain.handle('macro:save', (_event, macro) => saveMacro(macro));
  ipcMain.handle('macro:delete', (_event, macroId) => deleteMacro(macroId));
  ipcMain.handle('macro:run', (event, payload) => runMacro(payload, event.sender));
  ipcMain.handle('macro:export', (_event, macro) => exportMacroFile(macro));
  ipcMain.handle('macro:import', importMacroFile);
  ipcMain.handle('backup:create', createFullBackup);
  ipcMain.handle('backup:restore', restoreFullBackup);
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
    title: 'Remote Management',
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
