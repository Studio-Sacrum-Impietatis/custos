import { MAX_SNAPSHOT_BYTES, validateSnapshot, summarize, formatLines, localDate, hourlyDownsample, historyRows, trendSeries, safeEqual, sha256Hex, sessionValue, sessionOk, SESSION_MAX_AGE, dropGone } from './core.js';
import { handleMcp } from './mcp.js';
import { renderDashboard } from './dashboard.js';

const COOKIE = 'custos_read';
const MAX_PER_DAY = 600;
const DEFAULT_TREND_DAYS = 7;

export function parseTrendDays(v) {
  if (v === undefined || v === null) return DEFAULT_TREND_DAYS;
  const s = String(v).trim();
  if (!/^\d+$/.test(s)) return DEFAULT_TREND_DAYS;
  const n = Number(s);
  return n >= 0 && n <= DEFAULT_TREND_DAYS ? n : DEFAULT_TREND_DAYS;
}

function settings(env) {
  const int = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
  return {
    offsetMin: int(env.TZ_OFFSET_MINUTES, 0),
    staleAfterSec: int(env.STALE_AFTER_MINUTES, 30) * 60,
    retentionDays: Math.max(2, int(env.RETENTION_DAYS, 35)),
    warnLeftPct: int(env.WARN_LEFT_PERCENT, 30),
    dropAfterSec: int(env.DROP_AFTER_MINUTES, 60) * 60,
    allowPathToken: env.ALLOW_PATH_TOKEN !== 'false',
    title: env.DASHBOARD_TITLE || 'custos',
    trendDays: parseTrendDays(env.TREND_DAYS),
  };
}

function json(body, status, extra) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) } });
}

function text(body, status, extra) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) } });
}

function bearer(request) {
  const h = request.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function cookie(request, name) {
  const h = request.headers.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

async function readDay(env, day) {
  const raw = await env.USAGE.get('day:' + day);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function readRecentDays(env, nowSec, cfg, days) {
  const dates = [];
  for (let d = days - 1; d >= 0; d--) dates.push(localDate(nowSec - d * 86400, cfg.offsetMin));
  return Promise.all(dates.map((day) => readDay(env, day)));
}

function latestFromSnapshots(snaps, dropAfterSec) {
  if (!snaps.length) return null;
  const sources = {};
  for (const snap of snaps) {
    for (const [k, s] of Object.entries(snap.sources)) sources[k] = { ...s, captured_at: s.captured_at === null ? snap.ts : s.captured_at, seen_at: snap.ts };
  }
  return dropGone({ v: 1, ts: snaps[snaps.length - 1].ts, sources }, dropAfterSec);
}

export async function latestSnapshot(env, nowSec, cfg) {
  return latestFromSnapshots((await readRecentDays(env, nowSec, cfg, 2)).flat(), cfg.dropAfterSec);
}

export async function history(env, nowSec, cfg, days) {
  return (await readRecentDays(env, nowSec, cfg, days)).flat();
}

async function ingestAuthorized(request, env) {
  const presented = bearer(request);
  if (env.INGEST_TOKEN_SHA256) return presented !== '' && safeEqual(await sha256Hex(presented), env.INGEST_TOKEN_SHA256.trim().toLowerCase());
  return safeEqual(presented, env.INGEST_TOKEN);
}

async function ingest(request, env, nowSec, cfg) {
  if (!env.INGEST_TOKEN && !env.INGEST_TOKEN_SHA256) return text('not configured', 503);
  if (!(await ingestAuthorized(request, env))) return text('unauthorized', 401);
  const raw = await request.text();
  if (raw.length > MAX_SNAPSHOT_BYTES) return text('too large', 413);
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return text('invalid json', 400);
  }
  const v = validateSnapshot(obj, nowSec);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);
  const day = localDate(v.value.ts, cfg.offsetMin);
  const arr = await readDay(env, day);
  arr.push(v.value);
  if (arr.length > MAX_PER_DAY) arr.splice(0, arr.length - MAX_PER_DAY);
  await env.USAGE.put('day:' + day, JSON.stringify(arr), { expirationTtl: cfg.retentionDays * 86400 });
  return json({ ok: true, stored: day, count: arr.length });
}

function readConfigured(env) {
  return Boolean(env.READ_TOKEN || env.READ_TOKEN_SHA256);
}

async function readTokenOk(presented, env) {
  if (!presented) return false;
  if (env.READ_TOKEN_SHA256) return safeEqual(await sha256Hex(presented), env.READ_TOKEN_SHA256.trim().toLowerCase());
  return safeEqual(presented, env.READ_TOKEN || '');
}

function sessionKey(env) {
  return env.SESSION_KEY || env.READ_TOKEN || env.READ_TOKEN_SHA256;
}

async function readTokenId(env) {
  return env.READ_TOKEN_SHA256 ? env.READ_TOKEN_SHA256.trim().toLowerCase() : sha256Hex(env.READ_TOKEN);
}

async function readAuthorized(request, env, url, nowSec) {
  if (!readConfigured(env)) return false;
  if ((await readTokenOk(bearer(request), env)) || (await readTokenOk(url.searchParams.get('key') || '', env))) return true;
  const c = cookie(request, COOKIE);
  return c !== '' && sessionOk(c, sessionKey(env), await readTokenId(env), nowSec);
}

function mcpTools(env, nowSec, cfg) {
  return {
    async get_usage() {
      const summary = summarize(await latestSnapshot(env, nowSec, cfg), nowSec, cfg.staleAfterSec);
      const lines = formatLines(summary, cfg.offsetMin);
      return { text: lines.length ? lines.join('\n') : 'no snapshot received yet', data: { tz_offset_minutes: cfg.offsetMin, ...summary } };
    },
    async get_history(args) {
      const days = Math.min(14, Math.max(1, Math.floor(Number(args.days) || 1)));
      const source = typeof args.source === 'string' && args.source ? args.source.slice(0, 24) : null;
      const rows = historyRows(hourlyDownsample(await history(env, nowSec, cfg, days)), source);
      return { text: JSON.stringify(rows), data: { tz_offset_minutes: cfg.offsetMin, days, source, rows } };
    },
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const nowSec = Math.floor(Date.now() / 1000);
    const cfg = settings(env);
    const path = url.pathname;

    if (path === '/health') return text('ok', 200);

    if (path === '/ingest') {
      if (request.method !== 'POST') return text('method not allowed', 405, { allow: 'POST' });
      return ingest(request, env, nowSec, cfg);
    }

    if (path === '/mcp' || path.startsWith('/mcp/')) {
      let pathToken = '';
      try { pathToken = path.length > 5 ? decodeURIComponent(path.slice(5)) : ''; } catch { pathToken = ''; }
      const ok = readConfigured(env) && ((cfg.allowPathToken && (await readTokenOk(pathToken, env))) || (await readTokenOk(bearer(request), env)));
      if (!ok) return text(readConfigured(env) ? 'unauthorized' : 'not configured', readConfigured(env) ? 401 : 503);
      if (request.method !== 'POST') return text('method not allowed', 405, { allow: 'POST' });
      let msg;
      try {
        msg = JSON.parse(await request.text());
      } catch {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, 400);
      }
      const out = await handleMcp(msg, mcpTools(env, nowSec, cfg));
      if (out.body === null) return new Response(null, { status: out.status });
      return json(out.body, out.status);
    }

    if (path === '/' || path === '/api/latest') {
      if (request.method !== 'GET') return text('method not allowed', 405, { allow: 'GET' });
      if (!(await readAuthorized(request, env, url, nowSec))) {
        return text(readConfigured(env) ? 'unauthorized: open this page once with ?key=<read token>' : 'not configured', readConfigured(env) ? 401 : 503);
      }
      if (url.searchParams.has('key')) {
        const clean = url.origin + url.pathname;
        return new Response(null, {
          status: 303,
          headers: { location: clean, 'set-cookie': COOKIE + '=' + (await sessionValue(sessionKey(env), await readTokenId(env), nowSec)) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_MAX_AGE, 'cache-control': 'no-store' },
        });
      }
      if (path === '/api/latest') {
        const summary = summarize(await latestSnapshot(env, nowSec, cfg), nowSec, cfg.staleAfterSec);
        return json({ tz_offset_minutes: cfg.offsetMin, ...summary });
      }
      let summary;
      let trends = null;
      if (cfg.trendDays === 0) {
        summary = summarize(await latestSnapshot(env, nowSec, cfg), nowSec, cfg.staleAfterSec);
      } else {
        const recent = await readRecentDays(env, nowSec, cfg, cfg.trendDays + 1);
        summary = summarize(latestFromSnapshots(recent.slice(-2).flat(), cfg.dropAfterSec), nowSec, cfg.staleAfterSec);
        trends = trendSeries(recent.flat(), nowSec, cfg.trendDays);
      }
      const html = renderDashboard(summary, { offsetMin: cfg.offsetMin, warnLeftPct: cfg.warnLeftPct, title: cfg.title, refreshSec: 300, nowSec, trends, trendDays: cfg.trendDays });
      return new Response(html, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    return text('not found', 404);
  },
};
