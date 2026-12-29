export const SNAPSHOT_VERSION = 1;
export const MAX_SNAPSHOT_BYTES = 16384;
const SOURCE_KEY = /^[a-z0-9][a-z0-9_-]{0,23}$/;
const MAX_SOURCES = 12;
const MAX_WINDOWS = 6;
const MAX_MODELS = 12;

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function optEpoch(v) {
  if (v === undefined || v === null) return null;
  if (!isNum(v) || v < 0 || v > 4102444800) throw new Error('bad epoch');
  return Math.floor(v);
}

export function cleanText(v) {
  return v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\p{Cf}+/gu, '').replace(/\|/g, '/');
}

export function labelText(v) {
  return v.replace(/[^\p{L}\p{N} ._()+\-:\/,]+/gu, '').replace(/ {2,}/g, ' ').trim();
}

function optLabel(v, max) {
  const s = optStr(v, max);
  if (s === null) return null;
  return labelText(s) || null;
}

function optStr(v, max) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new Error('bad string');
  return cleanText(v.slice(0, max));
}

function optModels(v) {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_MODELS) throw new Error('bad models');
  const out = v.map((m) => {
    if (typeof m !== 'string') throw new Error('bad models');
    return labelText(cleanText(m.slice(0, 48)));
  }).filter(Boolean);
  return out.length ? out : null;
}

function normWindow(w) {
  if (!w || typeof w !== 'object') throw new Error('bad window');
  const name = optStr(w.name, 16);
  if (!name) throw new Error('window name required');
  if (!isNum(w.used_pct) || w.used_pct < 0 || w.used_pct > 1000) throw new Error('bad used_pct');
  const mins = w.window_mins === undefined || w.window_mins === null ? null : w.window_mins;
  if (mins !== null && (!isNum(mins) || mins <= 0)) throw new Error('bad window_mins');
  return {
    name,
    used_pct: Math.round(w.used_pct * 10) / 10,
    resets_at: optEpoch(w.resets_at),
    window_mins: mins === null ? null : Math.round(mins),
  };
}

function normSource(s) {
  if (!s || typeof s !== 'object') throw new Error('bad source');
  if (typeof s.ok !== 'boolean') throw new Error('source.ok required');
  const windows = s.windows === undefined || s.windows === null ? [] : s.windows;
  if (!Array.isArray(windows) || windows.length > MAX_WINDOWS) throw new Error('bad windows');
  return {
    ok: s.ok,
    captured_at: optEpoch(s.captured_at),
    plan: optLabel(s.plan, 32),
    model: optLabel(s.model, 64),
    models: optModels(s.models),
    via: optStr(s.via, 32),
    error: optStr(s.error, 200),
    windows: windows.map(normWindow),
  };
}

export function validateSnapshot(obj, nowSec) {
  try {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object');
    if (obj.v !== SNAPSHOT_VERSION) throw new Error('unsupported version');
    if (!isNum(obj.ts) || obj.ts < nowSec - 86400 || obj.ts > nowSec + 600) throw new Error('ts out of range');
    if (!obj.sources || typeof obj.sources !== 'object' || Array.isArray(obj.sources)) throw new Error('sources required');
    const keys = Object.keys(obj.sources);
    if (keys.length === 0 || keys.length > MAX_SOURCES) throw new Error('bad source count');
    const sources = {};
    for (const k of keys) {
      if (!SOURCE_KEY.test(k)) throw new Error('bad source key');
      try {
        sources[k] = normSource(obj.sources[k]);
      } catch (e) {
        throw new Error(k + ': ' + e.message);
      }
    }
    return { ok: true, value: { v: SNAPSHOT_VERSION, ts: Math.floor(obj.ts), sources } };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export function localDate(epochSec, offsetMin) {
  return new Date((epochSec + offsetMin * 60) * 1000).toISOString().slice(0, 10);
}

export function localTime(epochSec, offsetMin) {
  if (epochSec === null || epochSec === undefined) return null;
  return new Date((epochSec + offsetMin * 60) * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export function summarize(snapshot, nowSec, staleAfterSec) {
  if (!snapshot) return { received_at: null, sources: [] };
  const sources = Object.keys(snapshot.sources).sort().map((name) => {
    const s = snapshot.sources[name];
    const measured = s.captured_at === null ? snapshot.ts : s.captured_at;
    const age = Math.max(0, nowSec - measured);
    return {
      source: name,
      ok: s.ok,
      plan: s.plan,
      model: s.model ?? null,
      models: s.models ?? null,
      via: s.via,
      error: s.error,
      measured_at: measured,
      age_sec: age,
      stale: age > staleAfterSec,
      windows: s.windows.map((w) => ({
        name: w.name,
        used_pct: w.used_pct,
        left_pct: Math.max(0, Math.round((100 - w.used_pct) * 10) / 10),
        resets_at: w.resets_at,
        reset_passed: w.resets_at !== null && w.resets_at <= nowSec,
        window_mins: w.window_mins,
      })),
    };
  });
  return { received_at: snapshot.ts, sources };
}

export function formatLines(summary, offsetMin) {
  const lines = [];
  for (const s of summary.sources) {
    const when = localTime(s.measured_at, offsetMin);
    if (!s.ok) {
      lines.push(when + ' | ' + s.source + ' | unavailable | ' + (s.error || 'unknown'));
      continue;
    }
    for (const w of s.windows) {
      const reset = w.resets_at === null ? '-' : localTime(w.resets_at, offsetMin);
      const note = w.reset_passed ? ' (window reset since measurement)' : '';
      const plan = s.plan ? ' [' + s.plan + ']' : '';
      const model = s.model ? ' | last model ' + s.model : '';
      const models = s.models ? ' | models ' + s.models.join(', ') : '';
      lines.push(when + ' | ' + s.source + ' ' + w.name + plan + ' | used ' + w.used_pct + '% | left ' + w.left_pct + '% | resets ' + reset + note + model + models + (s.stale ? ' | stale' : ''));
    }
  }
  return lines;
}

export function hourlyDownsample(snapshots) {
  const byHour = new Map();
  for (const snap of snapshots) byHour.set(Math.floor(snap.ts / 3600), snap);
  return [...byHour.values()].sort((a, b) => a.ts - b.ts);
}

export function historyRows(snapshots, sourceFilter) {
  const rows = [];
  for (const snap of snapshots) {
    for (const name of Object.keys(snap.sources).sort()) {
      if (sourceFilter && name !== sourceFilter) continue;
      const s = snap.sources[name];
      for (const w of s.windows) {
        rows.push({ ts: s.captured_at === null ? snap.ts : s.captured_at, source: name, window: w.name, used_pct: w.used_pct, resets_at: w.resets_at });
      }
    }
  }
  return rows;
}

export function trendSeries(snapshots, nowSec, days = 7) {
  const startSec = nowSec - days * 86400;
  const maxSec = nowSec + 600;
  const bySource = Object.create(null);
  for (const snap of snapshots || []) {
    if (!snap || !snap.sources) continue;
    for (const [name, s] of Object.entries(snap.sources)) {
      if (!s || !s.ok || !Array.isArray(s.windows)) continue;
      const ts = s.captured_at === null || s.captured_at === undefined ? snap.ts : s.captured_at;
      if (!isNum(ts) || ts < startSec || ts > maxSec) continue;
      const hour = Math.floor(ts / 3600);
      let byWin = bySource[name];
      if (!byWin) {
        byWin = Object.create(null);
        bySource[name] = byWin;
      }
      for (const w of s.windows) {
        if (!w || typeof w.name !== 'string' || !isNum(w.used_pct)) continue;
        let byHour = byWin[w.name];
        if (!byHour) {
          byHour = new Map();
          byWin[w.name] = byHour;
        }
        const prev = byHour.get(hour);
        if (!prev || ts >= prev.ts) {
          const left_pct = Math.max(0, Math.min(100, Math.round((100 - w.used_pct) * 10) / 10));
          byHour.set(hour, { hour, ts, left_pct });
        }
      }
    }
  }
  const out = Object.create(null);
  for (const name of Object.keys(bySource)) {
    const wins = Object.create(null);
    for (const wname of Object.keys(bySource[name])) {
      wins[wname] = [...bySource[name][wname].values()].sort((a, b) => a.hour - b.hour);
    }
    out[name] = wins;
  }
  return out;
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i % x.length] || 0) ^ (y[i % y.length] || 0);
  return diff === 0 && x.length > 0;
}

export async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const SESSION_MAX_AGE = 2592000;

async function hmac(key, message) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sessionValue(key, tokenId, issuedSec) {
  return issuedSec + '.' + (await hmac(key, 'custos-dashboard-session-v2|' + tokenId + '|' + issuedSec));
}

export async function sessionOk(value, key, tokenId, nowSec) {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value || '');
  if (!m) return false;
  const issued = Number(m[1]);
  if (issued > nowSec + 300 || nowSec - issued > SESSION_MAX_AGE) return false;
  return safeEqual(value, await sessionValue(key, tokenId, issued));
}

export function dropGone(snapshot, dropAfterSec) {
  if (!snapshot) return snapshot;
  const sources = {};
  for (const [k, s] of Object.entries(snapshot.sources)) {
    if (snapshot.ts - s.seen_at <= dropAfterSec) sources[k] = s;
  }
  return { ...snapshot, sources };
}
