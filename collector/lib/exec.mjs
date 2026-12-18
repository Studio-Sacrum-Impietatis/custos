import { execFile } from 'node:child_process';

export function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, shell: process.platform === 'win32', maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && (err.code === 'ENOENT' || (process.platform === 'win32' && /is not recognized as an internal or external command/i.test(String(stderr))))) {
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
