#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import claude from './providers/claude.mjs';
import codex from './providers/codex.mjs';
import agy from './providers/agy.mjs';
import grok from './providers/grok.mjs';
import command from './providers/command.mjs';

export const PROVIDERS = { claude, codex, agy, grok, command };
// only providers that read local files: agy and grok query the account on every cycle, so the user has to choose them
export const DEFAULT_CONFIG = { providers: [{ type: 'claude' }, { type: 'codex' }] };

export function withDefaults(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  return Array.isArray(c.providers) ? c : { ...c, providers: DEFAULT_CONFIG.providers };
}

export function parseArgs(argv) {
  const a = { config: null, dryRun: false, json: false, quiet: false, every: 0 };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--config') a.config = argv[++i];
    else if (v === '--dry-run') a.dryRun = true;
    else if (v === '--json') a.json = true;
    else if (v === '--quiet') a.quiet = true;
    else if (v === '--every') {
      a.every = Number(argv[++i]);
      if (!Number.isInteger(a.every) || a.every < 60) throw new Error('--every needs whole seconds, at least 60');
    }
    else if (v === '-h' || v === '--help') a.help = true;
    else throw new Error('unknown argument: ' + v);
  }
  return a;
}

export function isUnused(source) {
  if (!source || !source.ok || !Array.isArray(source.windows) || !source.windows.length) return false;
  return source.windows.every((w) => w.used_pct === 0 && (w.resets_at === null || w.resets_at === undefined));
}

export function cleanError(message, home = homedir()) {
  let m = String(message).split('; stderr:')[0].split('\n')[0];
  if (home) m = m.split(home).join('~');
  return m.slice(0, 160);
}

export async function collectAll(config) {
  const sources = {};
  const notes = [];
  const alwaysShow = new Set(Array.isArray(config.always_show) ? config.always_show : []);
  for (const p of config.providers || []) {
    if (p.enabled === false) continue;
    const impl = PROVIDERS[p.type];
    if (!impl) {
      notes.push('unknown provider type: ' + p.type);
      continue;
    }
    try {
      const out = await impl.collect(p);
      if (out.skip) {
        notes.push(p.type + ': skipped (' + out.reason + ')');
        continue;
      }
      for (const [k, src] of Object.entries(out.sources)) {
        // a typed name goes out of date unnoticed, so it only fills a gap and says so (the Worker keeps 32 characters)
        if (src.ok && !src.plan && typeof p.plan === 'string' && p.plan) src.plan = p.plan.slice(0, 18) + ' (set by hand)';
        if (config.hide_unused !== false && !alwaysShow.has(k) && isUnused(src)) {
          notes.push(k + ': hidden (no use in the current window)');
          continue;
        }
        sources[k] = src.ok ? src : { ...src, error: cleanError(src.error || 'unknown error') };
      }
    } catch (e) {
      notes.push((p.key || p.type) + ': ' + String(e.message));
      sources[p.key || p.type] = { ok: false, error: cleanError(e.message) };
    }
  }
  return { snapshot: { v: 1, ts: Math.floor(Date.now() / 1000), sources }, notes };
}

function fmtTime(sec) {
  if (!sec) return '?';
  const d = new Date(sec * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

export function oneLine(snapshot) {
  const parts = [];
  for (const [name, s] of Object.entries(snapshot.sources)) {
    if (!s.ok) {
      parts.push(name + ' n/a');
      continue;
    }
    const ws = (s.windows || []).map((w) => w.name + ' ' + Math.round(100 - w.used_pct) + '% left' + (w.resets_at ? ' (reset ' + fmtTime(w.resets_at) + ')' : ''));
    parts.push(name + (s.plan ? '[' + s.plan + ']' : '') + (s.model ? '{' + s.model + '}' : '') + ' ' + (ws.join(', ') || 'no windows') + ' @' + fmtTime(s.captured_at) + (snapshot.ts - s.captured_at > 1800 ? ' (old data)' : ''));
  }
  return parts.join(' | ') || 'no sources';
}

export function checkUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error('CUSTOS_URL is not a valid URL');
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('CUSTOS_URL must use https:// (http:// only for localhost)');
  if (u.username || u.password) throw new Error('CUSTOS_URL must not contain a user name or password');
  return u.origin + u.pathname.replace(/\/+$/, '');
}

async function send(url, token, snapshot) {
  const res = await fetch(checkUrl(url) + '/ingest', {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(snapshot),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.text();
  if (!res.ok) throw new Error('ingest failed: HTTP ' + res.status + ' ' + body.slice(0, 200));
  return body;
}

export async function ingestToken(env) {
  if (env.CUSTOS_INGEST_TOKEN_FILE) return (await readFile(env.CUSTOS_INGEST_TOKEN_FILE, 'utf8')).trim();
  return env.CUSTOS_INGEST_TOKEN || '';
}

async function once(args) {
  const here = dirname(fileURLToPath(import.meta.url));
  const cfgPath = args.config || process.env.CUSTOS_CONFIG || join(here, 'custos.config.json');
  let config = DEFAULT_CONFIG;
  try {
    config = withDefaults(JSON.parse(await readFile(cfgPath, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT' || args.config) throw e;
  }
  const { snapshot, notes } = await collectAll(config);
  if (args.json) console.log(JSON.stringify(snapshot, null, 2));
  else if (!args.quiet) console.log(oneLine(snapshot));
  if (!args.quiet) for (const n of notes) console.error('note: ' + n);
  const url = process.env.CUSTOS_URL;
  const token = await ingestToken(process.env);
  if (args.dryRun || !url) return;
  if (!token) throw new Error('CUSTOS_URL is set but neither CUSTOS_INGEST_TOKEN_FILE nor CUSTOS_INGEST_TOKEN is set');
  if (!Object.keys(snapshot.sources).length) return;
  const r = await send(url, token, snapshot);
  if (!args.quiet) console.error('sent: ' + r);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: node custos.mjs [--config file] [--dry-run] [--json] [--quiet] [--every seconds]\nenv: CUSTOS_URL, CUSTOS_INGEST_TOKEN_FILE or CUSTOS_INGEST_TOKEN');
    return;
  }
  if (!args.every) return once(args);
  for (;;) {
    try {
      await once(args);
    } catch (e) {
      console.error(new Date().toISOString() + ' custos: ' + e.message);
    }
    await new Promise((r) => setTimeout(r, args.every * 1000));
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((e) => {
    console.error('custos: ' + e.message);
    process.exit(1);
  });
}
