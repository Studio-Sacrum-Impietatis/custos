import { readdir, stat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { epochFromIso, windowName, processSpec, killTree } from '../lib/exec.mjs';
import pkg from '../package.json' with { type: 'json' };

async function newestJsonl(dir) {
  let best = null;
  async function walk(d, depth) {
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory() && depth < 4) await walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        const m = (await stat(p)).mtimeMs;
        if (!best || m > best.m) best = { p, m };
      }
    }
  }
  await walk(dir, 0);
  return best ? best.p : null;
}

function windowsFrom(rl, keys) {
  const out = [];
  for (const k of keys) {
    const w = rl[k];
    if (!w) continue;
    const used = w.used_percent ?? w.usedPercent;
    if (typeof used !== 'number') continue;
    const mins = w.window_minutes ?? w.windowDurationMins ?? null;
    out.push({ name: windowName(mins), used_pct: used, resets_at: w.resets_at ?? w.resetsAt ?? null, window_mins: mins });
  }
  return out;
}

export function lastCodexModel(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('turn_context')) continue;
    let j;
    try {
      j = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (j.type === 'turn_context' && j.payload && typeof j.payload.model === 'string' && j.payload.model) return j.payload.model;
  }
  return null;
}

export function parseCodexSessionLog(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('rate_limits')) continue;
    let j;
    try {
      j = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const rl = j.payload && j.payload.rate_limits;
    if (!rl) continue;
    return { ok: true, captured_at: epochFromIso(j.timestamp), plan: rl.plan_type ?? null, model: lastCodexModel(lines), via: 'session-log', windows: windowsFrom(rl, ['primary', 'secondary']) };
  }
  return null;
}

export function parseAppServerResult(result, nowSec) {
  const rl = result.rateLimits || {};
  return { ok: true, captured_at: nowSec, plan: rl.planType ?? null, via: 'app-server', windows: windowsFrom(rl, ['primary', 'secondary']) };
}

function appServerRead(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    let spec;
    try { spec = processSpec(command, args); } catch (e) { reject(e); return; }
    const child = spawn(spec.file, spec.args, { ...spec.options, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    let err = '';
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.stdin.end(); } catch {}
      setTimeout(() => killTree(child), 2000).unref();
      fn(v);
    };
    const timer = setTimeout(() => finish(reject, new Error('app-server timed out; stderr: ' + err.slice(0, 300))), timeoutMs);
    child.on('error', (e) => finish(reject, e));
    child.on('exit', (code) => finish(reject, new Error('app-server exited with code ' + code + '; stderr: ' + err.slice(0, 300))));
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('{')) continue;
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 0) {
          if (m.error) return finish(reject, new Error('initialize failed: ' + JSON.stringify(m.error)));
          child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
          child.stdin.write(JSON.stringify({ method: 'account/rateLimits/read', id: 1, params: null }) + '\n');
        } else if (m.id === 1) {
          if (m.error) return finish(reject, new Error('rateLimits/read failed: ' + JSON.stringify(m.error)));
          return finish(resolve, m.result);
        }
      }
    });
    child.stdin.write(JSON.stringify({ method: 'initialize', id: 0, params: { clientInfo: { name: 'custos', title: null, version: pkg.version }, capabilities: null } }) + '\n');
  });
}

export default {
  type: 'codex',
  async collect(opts) {
    const key = opts.key || 'codex';
    if (opts.mode === 'app-server') {
      const args = opts.app_server_args || ['app-server'];
      const result = await appServerRead(opts.command || 'codex', args, opts.timeout_ms || 30000);
      return { sources: { [key]: parseAppServerResult(result, Math.floor(Date.now() / 1000)) } };
    }
    const dir = opts.sessions_dir || join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');
    const file = await newestJsonl(dir);
    if (!file) return { skip: true, reason: 'no codex session logs in ' + dir };
    const parsed = parseCodexSessionLog(await readFile(file, 'utf8'));
    if (!parsed) return { sources: { [key]: { ok: false, via: 'session-log', error: 'no rate_limits event in the newest session log' } } };
    return { sources: { [key]: parsed } };
  },
};
