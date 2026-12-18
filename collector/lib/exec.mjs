import { execFile } from 'node:child_process';

const SAFE_ARG = /^[A-Za-z0-9_\-.:\/\\=@+,]+$/;

export function quoteWinArg(a) {
  const s = String(a);
  if (/["%!\r\n^&|<>]/.test(s)) throw new Error('unsupported character in command argument: ' + s);
  return SAFE_ARG.test(s) ? s : '"' + s + '"';
}

export function processSpec(command, args, platform = process.platform, comspec = process.env.ComSpec) {
  if (platform !== 'win32') return { file: command, args, options: {} };
  const line = [command, ...args].map(quoteWinArg).join(' ');
  return { file: comspec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + line + '"'], options: { windowsVerbatimArguments: true } };
}

export function isMissingCommand(err, platform = process.platform) {
  if (!err) return false;
  if (err.code === 'ENOENT') return true;
  return platform === 'win32' && err.code === 9009;
}

export function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    let spec;
    try {
      spec = processSpec(command, args);
    } catch (e) {
      resolve({ ok: false, missing: false, stdout: '', stderr: '', error: e.message });
      return;
    }
    execFile(spec.file, spec.args, { ...spec.options, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (isMissingCommand(err)) {
        resolve({ ok: false, missing: true, stdout: String(stdout || ''), stderr: String(stderr || ''), error: 'command not found: ' + command });
        return;
      }
      if (err) {
        resolve({ ok: false, missing: false, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err.killed ? 'timed out' : String(err.message).split('\n')[0] });
        return;
      }
      resolve({ ok: true, stdout: String(stdout), stderr: String(stderr) });
    });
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
