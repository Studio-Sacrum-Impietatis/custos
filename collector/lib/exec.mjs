import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, isAbsolute } from 'node:path';

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

// cmd.exe searches the current folder before PATH, and exits 1 (not 9009) with a localized message for an unknown command,
// so resolve the command to an absolute file from absolute PATH entries before running it
export function resolveWindowsCommand(command, env, exists = isFile) {
  if (/[\\/]/.test(command)) return existsSync(command) ? command : null;
  const exts = ['', ...(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)];
  for (const dir of (env.PATH || env.Path || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    for (const ext of exts) {
      const p = join(dir, command + ext);
      if (exists(p)) return p;
    }
  }
  return null;
}

export function onWindowsPath(command, env) {
  return resolveWindowsCommand(command, env) !== null;
}

export function childEnv(env = process.env, platform = process.platform) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!/^CUSTOS_/i.test(k)) out[k] = v;
  if (platform === 'win32') {
    out.NoDefaultCurrentDirectoryInExePath = '1';
    // agy's update check starts a process with its own console, which windowsHide cannot hide
    out.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
  }
  return out;
}

export function childOptions(platform = process.platform) {
  return { cwd: homedir(), env: childEnv(process.env, platform) };
}

const SAFE_ARG = /^[A-Za-z0-9_\-.:\/\\=@+,]+$/;

export function quoteWinArg(a) {
  const s = String(a);
  if (/["%!\r\n^&|<>]/.test(s)) throw new Error('unsupported character in command argument: ' + s);
  return SAFE_ARG.test(s) ? s : '"' + s + '"';
}

export function processSpec(command, args, platform = process.platform, comspec = process.env.ComSpec, resolve = (c) => resolveWindowsCommand(c, process.env)) {
  if (platform !== 'win32') return { file: command, args, options: childOptions(platform) };
  const file = resolve(command);
  if (!file) throw new Error('command not found: ' + command);
  const line = [file, ...args].map(quoteWinArg).join(' ');
  return { file: comspec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + line + '"'], options: { ...childOptions(platform), windowsVerbatimArguments: true } };
}

export function isMissingCommand(err, platform = process.platform) {
  if (!err) return false;
  if (err.code === 'ENOENT') return true;
  return platform === 'win32' && err.code === 9009;
}

// child.kill() would end only the cmd.exe wrapper on Windows
export function killTree(child) {
  // a background process can hold the output open after the command itself has ended
  child.stdout.destroy();
  child.stderr.destroy();
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== 'win32') {
    child.kill();
    return;
  }
  const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {
    child.kill();
  });
}

export function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    if (process.platform === 'win32' && !onWindowsPath(command, process.env)) {
      resolve({ ok: false, missing: true, stdout: '', stderr: '', error: 'command not found: ' + command });
      return;
    }
    let spec;
    try {
      spec = processSpec(command, args);
    } catch (e) {
      resolve({ ok: false, missing: false, stdout: '', stderr: '', error: e.message });
      return;
    }
    let timedOut = false;
    const child = execFile(spec.file, spec.args, { ...spec.options, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      clearTimeout(timer);
      if (isMissingCommand(err)) {
        resolve({ ok: false, missing: true, stdout: String(stdout || ''), stderr: String(stderr || ''), error: 'command not found: ' + command });
        return;
      }
      if (err) {
        resolve({ ok: false, missing: false, stdout: String(stdout || ''), stderr: String(stderr || ''), error: timedOut ? 'timed out' : String(err.message).split('\n')[0] });
        return;
      }
      resolve({ ok: true, stdout: String(stdout), stderr: String(stderr) });
    });
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
  });
}

export function epochFromIso(s) {
  if (typeof s !== 'string' || !s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.floor(t / 1000);
}

export function windowName(mins) {
  if (mins === 300) return '5h';
  if (mins === 10080) return 'weekly';
  if (mins === 43200) return '30d';
  if (typeof mins === 'number' && mins > 0) return mins + 'm';
  return 'window';
}
