const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Client, utils: sshUtils } = require('ssh2');

let mainWindow;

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

function getSshDir() {
  return path.join(os.homedir(), '.ssh');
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

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(command, args, {
      cwd: options.cwd || os.homedir(),
      env: { ...process.env, ...(options.env || {}) },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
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
  const homeDir = os.homedir();
  const userName = os.userInfo().username;
  let expanded = String(filePath || '').trim();

  if (!expanded) {
    return '';
  }

  expanded = expanded.replace(/^['"]|['"]$/g, '');
  expanded = expanded
    .replace(/\$HOME\b/g, homeDir)
    .replace(/\$\{HOME\}/g, homeDir)
    .replace(/%d/g, homeDir)
    .replace(/%u/g, userName);

  if (expanded === '~') {
    return homeDir;
  }
  if (expanded.startsWith('~/')) {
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

async function getSsh2AuthOptions(host, password) {
  const privateKey = await readPrivateKeyForHost(host, password);
  const agent = process.env.SSH_AUTH_SOCK || '';
  const authHandler = ['none'];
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

function execWithSsh2(conn, label, command, stdin = '') {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    conn.exec(command, (error, stream) => {
      if (error) {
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
          stdout += chunk.toString();
        });

      stream.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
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

async function uploadPathWithSsh2(conn, localPath, remotePath, uploadKind) {
  return new Promise((resolve) => {
    conn.sftp(async (error, sftp) => {
      if (error) {
        resolve({ ok: false, stdout: '', stderr: error.message });
        return;
      }

      try {
        const isDirectory = uploadKind === 'directory';
        if (!isDirectory) {
          const parentResult = await ensureRemoteDirectory(sftp, path.posix.dirname(remotePath));
          if (!parentResult.ok) {
            resolve({ ok: false, stdout: '', stderr: parentResult.stderr });
            return;
          }
          const putResult = await sftpFastPut(sftp, localPath, remotePath);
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
            throw new Error(mkdirResult.stderr);
          }
          created.push(targetDir);

          const entries = await fsp.readdir(sourceDir, { withFileTypes: true });
          for (const entry of entries) {
            const sourcePath = path.join(sourceDir, entry.name);
            const targetPath = path.posix.join(targetDir, entry.name);
            if (entry.isDirectory()) {
              await uploadDirectory(sourcePath, targetPath);
            } else if (entry.isFile()) {
              const parentResult = await ensureRemoteDirectory(sftp, path.posix.dirname(targetPath));
              if (!parentResult.ok) {
                throw new Error(parentResult.stderr);
              }
              const putResult = await sftpFastPut(sftp, sourcePath, targetPath);
              if (!putResult.ok) {
                throw new Error(putResult.stderr);
              }
              uploaded.push(targetPath);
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
  const backupPath = await backupFile(configPath);

  await fsp.writeFile(configPath, content, { mode: 0o600 });
  if (process.platform !== 'win32') {
    await fsp.chmod(configPath, 0o600).catch(() => undefined);
  }

  const state = await readConfig();
  return {
    ...state,
    backupPath,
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

async function testConnection(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);

  if (password) {
    const steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Connection test', 'true'),
    ]);
    return {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      steps,
    };
  }

  const step = await runCommand('ssh', ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'true']);
  return {
    ok: step.code === 0,
    hostAlias: alias,
    steps: [{ label: 'Connection test', ...step }],
  };
}

async function inspectAuthorizedKeys(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const command = 'if [ -f "$HOME/.ssh/authorized_keys" ]; then cat "$HOME/.ssh/authorized_keys"; fi';
  const localPublicKey = await readLocalPublicKeyEntry(false);
  const localIdentity = publicKeyIdentity(localPublicKey);
  let steps;

  if (password) {
    steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Read authorized_keys', command),
    ]);
  } else {
    const step = await runCommand('ssh', ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, command]);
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

  if (password) {
    const steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Patch authorized_keys', 'sh -s', script),
    ]);
    return {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      steps,
    };
  }

  const step = await runCommand('ssh', ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'sh -s'], { stdin: script });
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

  if (password) {
    const steps = await runSsh2Session(host, password, async (conn) => [
      await execWithSsh2(conn, 'Delete authorized_keys entry', 'sh -s', script),
    ]);
    return {
      ok: steps.every((step) => step.code === 0),
      hostAlias: alias,
      steps,
    };
  }

  const step = await runCommand('ssh', ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'sh -s'], { stdin: script });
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

async function runMacroWithSsh2(alias, host, password, macro) {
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
      const startedAt = Date.now();
      const uploadResult = await uploadPathWithSsh2(conn, upload.localPath, remotePath, uploadKind);
      steps.push({
        label: `Upload ${uploadKind} ${path.basename(upload.localPath)}`,
        command: `sftp put${uploadKind === 'directory' ? ' -r' : ''} ${upload.localPath} ${remotePath}`,
        code: uploadResult.ok ? 0 : 1,
        stdout: uploadResult.stdout,
        stderr: uploadResult.stderr,
        durationMs: Date.now() - startedAt,
      });
      if (!uploadResult.ok) {
        return;
      }
    }

    if (steps.some((step) => step.code !== 0)) {
      return;
    }

    steps.push(await execWithSsh2(conn, `Run ${macro.name}`, 'bash -s', macro.script || ''));
  });

  return {
    ok: steps.length > 0 && steps.every((step) => step.code === 0),
    hostAlias: alias,
    macro,
    steps,
  };
}

async function runMacro(payload) {
  const { alias, host, password } = await resolveRuntimeTarget(payload);
  const macroId = String(payload?.macroId || '');
  const macros = await loadMacros();
  const macro = macros.find((item) => item.id === macroId);
  if (!macro) {
    throw new Error('실행할 매크로를 찾을 수 없습니다.');
  }

  if (password) {
    return runMacroWithSsh2(alias, host, password, macro);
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
    const args = ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS];
    if (uploadKind === 'directory') {
      args.push('-r');
    }
    args.push(upload.localPath, `${alias}:${shellQuote(upload.remotePath)}`);
    const step = await runCommand('scp', args);
    steps.push({ label: `Upload ${path.basename(upload.localPath)}`, ...step });
    if (step.code !== 0) {
      return { ok: false, hostAlias: alias, macro, steps };
    }
  }

  const sshStep = await runCommand('ssh', ['-F', getConfigPath(), ...OPENSSH_NON_INTERACTIVE_OPTIONS, alias, 'bash -s'], { stdin: macro.script || '' });
  steps.push({ label: `Run ${macro.name}`, ...sshStep });

  return {
    ok: steps.every((step) => step.code === 0),
    hostAlias: alias,
    macro,
    steps,
  };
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
  ipcMain.handle('ssh:getKeyStatus', getKeyStatus);
  ipcMain.handle('ssh:generateKey', (_event, payload) => generateKey(payload));
  ipcMain.handle('ssh:deleteKey', deleteKey);
  ipcMain.handle('ssh:testConnection', (_event, payload) => testConnection(payload));
  ipcMain.handle('ssh:inspectAuthorizedKeys', (_event, payload) => inspectAuthorizedKeys(payload));
  ipcMain.handle('ssh:patchAuthorizedKey', (_event, payload) => patchAuthorizedKey(payload));
  ipcMain.handle('ssh:deleteAuthorizedKey', (_event, payload) => deleteAuthorizedKey(payload));
  ipcMain.handle('macro:list', loadMacros);
  ipcMain.handle('macro:save', (_event, macro) => saveMacro(macro));
  ipcMain.handle('macro:delete', (_event, macroId) => deleteMacro(macroId));
  ipcMain.handle('macro:run', (_event, payload) => runMacro(payload));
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
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
