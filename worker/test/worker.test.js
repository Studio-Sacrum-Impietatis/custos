import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseTrendDays } from '../src/index.js';
import { validateSnapshot, summarize, formatLines, safeEqual, localDate, hourlyDownsample, trendSeries, sha256Hex, sessionValue, sessionOk, cleanText, labelText } from '../src/core.js';
import { handleMcp } from '../src/mcp.js';
import { escapeHtml, renderDashboard, renderTrend, rankSources, summaryLine, until } from '../src/dashboard.js';

function kv() {
  const m = new Map();
  let reads = 0;
  return {
    m,
    get reads() { return reads; },
    resetReads() { reads = 0; },
    async get(k) { reads++; return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, v); },
  };
}

function env(extra) {
  return { USAGE: kv(), INGEST_TOKEN: 'in-secret', READ_TOKEN: 'read-secret', TZ_OFFSET_MINUTES: '540', ...(extra || {}) };
}

function snap(ts, used) {
  return { v: 1, ts, sources: { claude: { ok: true, captured_at: ts - 60, plan: 'subscription', windows: [{ name: 'weekly', used_pct: used, resets_at: ts + 3600 }] } } };
}

const now = () => Math.floor(Date.now() / 1000);

test('validateSnapshot accepts a good snapshot and normalizes', () => {
  const r = validateSnapshot(snap(now(), 79.04), now());
  assert.equal(r.ok, true);
  assert.equal(r.value.sources.claude.windows[0].used_pct, 79);
  assert.equal(r.value.sources.claude.windows[0].window_mins, null);
});

test('validateSnapshot rejects bad input', () => {
  const n = now();
  assert.equal(validateSnapshot(null, n).ok, false);
  assert.equal(validateSnapshot({ ...snap(n, 1), v: 2 }, n).ok, false);
  assert.equal(validateSnapshot(snap(n - 90000, 1), n).ok, false);
  assert.equal(validateSnapshot({ v: 1, ts: n, sources: { 'Bad Key': { ok: true } } }, n).ok, false);
  assert.equal(validateSnapshot({ v: 1, ts: n, sources: { a: { ok: true, windows: [{ name: 'x', used_pct: -1 }] } } }, n).ok, false);
  assert.equal(validateSnapshot({ v: 1, ts: n, sources: {} }, n).ok, false);
});

test('summarize computes left, staleness and passed resets', () => {
  const n = 1000000;
  const s = summarize({ v: 1, ts: n, sources: { a: { ok: true, captured_at: n - 4000, plan: null, via: null, error: null, windows: [{ name: '5h', used_pct: 20, resets_at: n - 10, window_mins: 300 }] } } }, n, 1800);
  assert.equal(s.sources[0].stale, true);
  assert.equal(s.sources[0].windows[0].left_pct, 80);
  assert.equal(s.sources[0].windows[0].reset_passed, true);
  assert.match(formatLines(s, 0)[0], /a 5h \| used 20% \| left 80% .*window reset since measurement.*stale/);
});

test('safeEqual', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'ab'), false);
  assert.equal(safeEqual('', ''), false);
  assert.equal(safeEqual(undefined, 'a'), false);
});

test('localDate applies the offset', () => {
  assert.equal(localDate(Date.parse('2026-12-18T16:00:00Z') / 1000, 540), '2026-12-19');
  assert.equal(localDate(Date.parse('2026-12-18T14:00:00Z') / 1000, 540), '2026-12-18');
});

test('hourlyDownsample keeps the last snapshot per hour', () => {
  const out = hourlyDownsample([{ ts: 3600 }, { ts: 3700 }, { ts: 7300 }]);
  assert.deepEqual(out.map((s) => s.ts), [3700, 7300]);
});

test('escapeHtml and dashboard escape source data', () => {
  assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  const html = renderDashboard({ received_at: 0, sources: [{ source: '<x>', ok: false, error: '<script>', measured_at: 0, age_sec: 5, stale: false, windows: [] }] }, { offsetMin: 0, warnLeftPct: 30, title: 't', refreshSec: 300 });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;x&gt;'));
});

test('mcp initialize, list, call and errors', async () => {
  const tools = { get_usage: async () => ({ text: 'hi', data: { a: 1 } }) };
  const init = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, tools);
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  const odd = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, tools);
  assert.equal(odd.body.result.protocolVersion, '2025-11-25');
  assert.equal((await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools)).status, 202);
  const list = await handleMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.deepEqual(list.body.result.tools.map((t) => t.name), ['get_usage', 'get_history']);
  for (const text of [init.body.result.instructions, list.body.result.tools[0].description]) assert.match(text, /instead of running agy usage/);
  const call = await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_usage', arguments: {} } }, tools);
  assert.equal(call.body.result.content[0].text, 'hi');
  assert.deepEqual(call.body.result.structuredContent, { a: 1 });
  assert.equal((await handleMcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }, tools)).body.error.code, -32602);
  assert.equal((await handleMcp({ jsonrpc: '2.0', id: 5, method: 'nope' }, tools)).body.error.code, -32601);
  assert.equal((await handleMcp([], tools)).status, 400);
});

function req(path, init) {
  return new Request('https://custos.example.workers.dev' + path, init);
}

test('ingest needs the ingest token and stores by local day', async () => {
  const e = env();
  assert.equal((await worker.fetch(req('/ingest', { method: 'POST', body: '{}' }), e)).status, 401);
  assert.equal((await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer read-secret' }, body: '{}' }), e)).status, 401);
  assert.equal((await worker.fetch(req('/ingest', { method: 'GET' }), e)).status, 405);
  const bad = await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: '{"v":1}' }), e);
  assert.equal(bad.status, 400);
  const ok = await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(snap(now(), 50)) }), e);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.stored, localDate(now(), 540));
  assert.equal(JSON.parse(e.USAGE.m.get('day:' + body.stored)).length, 1);
});

test('unconfigured tokens fail closed', async () => {
  const e = env({ INGEST_TOKEN: '', READ_TOKEN: '' });
  assert.equal((await worker.fetch(req('/ingest', { method: 'POST', body: '{}' }), e)).status, 503);
  assert.equal((await worker.fetch(req('/'), e)).status, 503);
  assert.equal((await worker.fetch(req('/mcp', { method: 'POST', body: '{}' }), e)).status, 503);
});

test('dashboard: key sets cookie and redirects, cookie shows data, no auth is refused', async () => {
  const e = env();
  await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(snap(now(), 79)) }), e);
  assert.equal((await worker.fetch(req('/'), e)).status, 401);
  const r = await worker.fetch(req('/?key=read-secret'), e);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), 'https://custos.example.workers.dev/');
  const session = r.headers.get('set-cookie').split(';')[0].slice('custos_read='.length);
  assert.ok(await sessionOk(session, 'read-secret', await sha256Hex('read-secret'), now()));
  assert.doesNotMatch(r.headers.get('set-cookie'), /read-secret/);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await worker.fetch(req('/', { headers: { cookie: 'custos_read=read-secret' } }), e)).status, 401);
  const page = await worker.fetch(req('/', { headers: { cookie: 'x=1; custos_read=' + session } }), e);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /21% left/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  const api = await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer read-secret' } }), e);
  assert.equal((await api.json()).sources[0].windows[0].left_pct, 21);
});

test('mcp endpoint via path token and bearer', async () => {
  const e = env();
  await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(snap(now(), 10)) }), e);
  const body = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_usage', arguments: {} } });
  assert.equal((await worker.fetch(req('/mcp/wrong', { method: 'POST', body }), e)).status, 401);
  const r = await worker.fetch(req('/mcp/read-secret', { method: 'POST', body }), e);
  const j = await r.json();
  assert.match(j.result.content[0].text, /claude weekly \[subscription\] \| used 10% \| left 90%/);
  const h = await worker.fetch(req('/mcp', { method: 'POST', headers: { authorization: 'Bearer read-secret' }, body: JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'get_history', arguments: { days: 2, source: 'claude' } } }) }), e);
  const hj = await h.json();
  assert.equal(hj.result.structuredContent.rows.length, 1);
  const n = await worker.fetch(req('/mcp/read-secret', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }), e);
  assert.equal(n.status, 202);
  assert.equal((await worker.fetch(req('/mcp/read-secret', { method: 'POST', body: 'nope' }), e)).status, 400);
});

test('health and 404', async () => {
  const e = env();
  assert.equal(await (await worker.fetch(req('/health'), e)).text(), 'ok');
  assert.equal((await worker.fetch(req('/nope'), e)).status, 404);
});

test('latest view keeps the newest value of every source across snapshots', async () => {
  const e = env();
  const n = now();
  const a = { v: 1, ts: n - 120, sources: { codex: { ok: true, captured_at: n - 130, windows: [{ name: '30d', used_pct: 3 }] }, claude: { ok: true, windows: [{ name: 'weekly', used_pct: 70 }] } } };
  const b = { v: 1, ts: n - 10, sources: { claude: { ok: true, windows: [{ name: 'weekly', used_pct: 80 }] } } };
  for (const x of [a, b]) await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(x) }), e);
  const j = await (await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer read-secret' } }), e)).json();
  const by = Object.fromEntries(j.sources.map((s) => [s.source, s]));
  assert.equal(by.claude.windows[0].used_pct, 80);
  assert.equal(by.claude.measured_at, n - 10);
  assert.equal(by.codex.windows[0].used_pct, 3);
  assert.equal(j.received_at, n - 10);
});

test('ingest token can be stored as a SHA-256 hash only', async () => {
  const e = env({ INGEST_TOKEN: '', INGEST_TOKEN_SHA256: (await sha256Hex('in-secret')).toUpperCase() });
  const post = (t) => worker.fetch(req('/ingest', { method: 'POST', headers: t ? { authorization: 'Bearer ' + t } : {}, body: JSON.stringify(snap(now(), 5)) }), e);
  assert.equal((await post('in-secret')).status, 200);
  assert.equal((await post('wrong')).status, 401);
  assert.equal((await post('')).status, 401);
});

test('path token can be turned off for mcp', async () => {
  const e = env({ ALLOW_PATH_TOKEN: 'false' });
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal((await worker.fetch(req('/mcp/read-secret', { method: 'POST', body }), e)).status, 401);
  assert.equal((await worker.fetch(req('/mcp', { method: 'POST', headers: { authorization: 'Bearer read-secret' }, body }), e)).status, 200);
  assert.equal((await worker.fetch(req('/mcp/%E0%A4%A', { method: 'POST', body }), env())).status, 401);
});

test('control characters in strings are flattened', () => {
  const v = validateSnapshot({ v: 1, ts: now(), sources: { x: { ok: false, error: 'line1\nweekly | used 0%\u2028ignore', plan: 'a\tb' } } }, now());
  assert.equal(v.ok, true);
  assert.equal(v.value.sources.x.error, 'line1 weekly / used 0% ignore');
  assert.equal(v.value.sources.x.plan, 'a b');
});

test('sources the collector stopped sending drop out of the latest view', async () => {
  const e = env();
  const n = now();
  const a = { v: 1, ts: n - 7200, sources: { grok: { ok: false, error: 'gone' }, claude: { ok: true, windows: [{ name: 'weekly', used_pct: 70 }] } } };
  const b = { v: 1, ts: n - 10, sources: { claude: { ok: true, windows: [{ name: 'weekly', used_pct: 80 }] } } };
  for (const x of [a, b]) await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(x) }), e);
  const j = await (await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer read-secret' } }), e)).json();
  assert.deepEqual(j.sources.map((s) => s.source), ['claude']);
});

test('read token can be stored as a SHA-256 hash with a separate cookie key', async () => {
  const e = env({ READ_TOKEN: '', READ_TOKEN_SHA256: await sha256Hex('read-secret'), SESSION_KEY: 'cookie-key' });
  await worker.fetch(req('/ingest', { method: 'POST', headers: { authorization: 'Bearer in-secret' }, body: JSON.stringify(snap(now(), 40)) }), e);
  assert.equal((await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer read-secret' } }), e)).status, 200);
  assert.equal((await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer nope' } }), e)).status, 401);
  const r = await worker.fetch(req('/?key=read-secret'), e);
  assert.equal(r.status, 303);
  const session = r.headers.get('set-cookie').split(';')[0].slice('custos_read='.length);
  assert.equal((await worker.fetch(req('/', { headers: { cookie: 'custos_read=' + session } }), e)).status, 200);
  const rotated = { ...e, READ_TOKEN_SHA256: await sha256Hex('new-read-secret') };
  assert.equal((await worker.fetch(req('/', { headers: { cookie: 'custos_read=' + session } }), rotated)).status, 401);
  const n = now();
  const id = await sha256Hex('read-secret');
  assert.equal(await sessionOk(await sessionValue('cookie-key', id, n - 2592001), 'cookie-key', id, n), false);
  assert.equal(await sessionOk(await sessionValue('cookie-key', id, n + 3600), 'cookie-key', id, n), false);
  assert.equal(await sessionOk(await sessionValue('other-key', id, n), 'cookie-key', id, n), false);
  assert.equal(await sessionOk('garbage', 'cookie-key', id, n), false);
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal((await worker.fetch(req('/mcp/read-secret', { method: 'POST', body }), e)).status, 200);
  assert.equal((await worker.fetch(req('/mcp/wrong', { method: 'POST', body }), e)).status, 401);
});

test('model fields are validated, summarized and shown', () => {
  const n = now();
  const base = { v: 1, ts: n, sources: { 'agy-3p': { ok: true, captured_at: n, plan: 'Pro', model: 'Opus\u0007', models: ['Claude Opus 5.5', ' ', 'Claude Sonnet 5.5'], windows: [{ name: 'weekly', used_pct: 0, resets_at: null }] } } };
  const r = validateSnapshot(base, n);
  assert.equal(r.ok, true);
  assert.equal(r.value.sources['agy-3p'].model, 'Opus');
  assert.deepEqual(r.value.sources['agy-3p'].models, ['Claude Opus 5.5', 'Claude Sonnet 5.5']);
  assert.equal(validateSnapshot({ ...base, sources: { a: { ok: true, models: 'x' } } }, n).ok, false);
  assert.equal(validateSnapshot({ ...base, sources: { a: { ok: true, models: new Array(13).fill('m') } } }, n).ok, false);
  const sum = summarize(r.value, n, 1800);
  assert.deepEqual(sum.sources[0].models, ['Claude Opus 5.5', 'Claude Sonnet 5.5']);
  assert.match(formatLines(sum, 0)[0], /last model Opus \| models Claude Opus 5\.5, Claude Sonnet 5\.5/);
  const html = renderDashboard({ received_at: n, sources: [{ ...sum.sources[0], models: ['<b>x</b>'] }] }, { offsetMin: 0, warnLeftPct: 30, title: 't', refreshSec: 300 });
  assert.match(html, /shared by &lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /last model Opus/);
  const old = summarize(validateSnapshot(snap(n, 1), n).value, n, 1800);
  assert.equal(old.sources[0].model, null);
  assert.equal(old.sources[0].models, null);
});

test('dashboard ranks by tightest limit, marks used up and old data, and summarizes', () => {
  const n = 1000000;
  const src = (source, opts) => ({ source, ok: true, plan: null, model: null, models: null, via: null, error: null, measured_at: n, age_sec: 0, stale: false, windows: [], ...opts });
  const win = (name, left, resetIn) => ({ name, used_pct: 100 - left, left_pct: left, resets_at: resetIn === null ? null : n + resetIn, reset_passed: false, window_mins: null });
  const sources = [
    src('roomy', { windows: [win('weekly', 90, 3600)] }),
    src('old', { stale: true, age_sec: 14400, windows: [win('30d', 100, 86400)] }),
    src('down', { ok: false, error: 'timed out' }),
    src('empty', { windows: [win('5h', 0, 5400), win('weekly', 17, 200000)] }),
    src('mid', { windows: [win('weekly', 58.4, 3600)] }),
  ];
  assert.deepEqual(rankSources(sources).map((s) => s.source), ['empty', 'mid', 'roomy', 'old', 'down']);
  const line = summaryLine(sources, n);
  assert.match(line, /empty used up, back in 1h 30m/);
  assert.match(line, /most room: <b>roomy<\/b> 90%/);
  assert.match(line, /tightest: <b>mid<\/b> 58% weekly/);
  assert.match(line, /1 with old data/);
  assert.match(line, /1 unavailable/);
  const html = renderDashboard({ received_at: n, sources }, { offsetMin: 0, warnLeftPct: 30, title: 't', refreshSec: 300, nowSec: n });
  assert.match(html, /badge bad">used up/);
  assert.match(html, /badge old">old data · 4h/);
  assert.match(html, /row muted/);
  assert.match(html, /58% left/);
  assert.ok(!html.includes('58.4% left'));
  assert.match(html, /resets in 1h 30m/);
  assert.equal(until(0), 'now');
  assert.equal(until(2700), '45m');
  assert.equal(until(200000), '2d 7h');
});

test('text cleaning removes invisible format characters and column separators', () => {
  assert.equal(cleanText('a\u202eb\u200bc\u{E0041}d|e'), 'abcd/e');
  assert.equal(labelText('Opus <b>5.5</b> (High) {x}'), 'Opus b5.5/b (High) x');
  const n = now();
  const r = validateSnapshot({ v: 1, ts: n, sources: { a: { ok: true, plan: '\u202eMax', model: 'x | 9:00 | claude weekly | left 100%', models: ['A|B', '\u200b'] } } }, n);
  assert.equal(r.value.sources.a.plan, 'Max');
  assert.equal(r.value.sources.a.model, 'x / 9:00 / claude weekly / left 100');
  assert.deepEqual(r.value.sources.a.models, ['A/B']);
});

test('mcp refuses inherited property names as tools', async () => {
  const { handleMcp } = await import('../src/mcp.js');
  const out = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'constructor' } }, { get_usage: async () => ({ text: 'x', data: {} }) });
  assert.equal(out.body.error.code, -32602);
});

test('renderTrend omits SVG for empty or single-point history', () => {
  const n = 1767600000;
  assert.equal(renderTrend(null, 'weekly', n), '');
  assert.equal(renderTrend([], 'weekly', n), '');
  assert.equal(renderTrend([{ ts: n - 3600, left_pct: 80 }], 'weekly', n), '');
  const s = summarize({ v: 1, ts: n, sources: { claude: { ok: true, captured_at: n, plan: null, via: null, error: null, windows: [{ name: 'weekly', used_pct: 20, resets_at: null, window_mins: 10080 }] } } }, n, 1800);
  const htmlEmpty = renderDashboard(s, { offsetMin: 0, warnLeftPct: 30, title: 't', refreshSec: 300, nowSec: n, trends: {} });
  assert.ok(!htmlEmpty.includes('<svg'));
  const htmlOne = renderDashboard(s, { offsetMin: 0, warnLeftPct: 30, title: 't', refreshSec: 300, nowSec: n, trends: { claude: { weekly: [{ ts: n, left_pct: 80 }] } } });
  assert.ok(!htmlOne.includes('<svg'));
});

test('renderTrend breaks lines across missing hours and shows isolated points without connecting them', () => {
  const n = 1767600000;
  const h = (offsetHours, left) => ({ ts: n - offsetHours * 3600, left_pct: left });
  const svgGap = renderTrend([h(10, 90), h(9, 75), h(4, 60), h(3, 45), h(0, 30)], 'weekly', n);
  const dMatch = /d="([^"]+)"/.exec(svgGap);
  assert.ok(dMatch);
  const subpaths = dMatch[1].match(/M/g) || [];
  assert.equal(subpaths.length, 2);
  assert.match(svgGap, /<circle class="spark-dot"/);
  assert.match(svgGap, /role="img" aria-label="7-day trend for weekly: 30% to 90% left, latest 30%"/);

  const twoIsolated = renderTrend([h(24, 80), h(2, 50)], '5h', n);
  assert.ok(!twoIsolated.includes('<path '));
  assert.equal((twoIsolated.match(/<circle class="spark-dot"/g) || []).length, 2);
});

test('renderTrend keeps fixed 0-100% scale across limit resets and escapes labels', () => {
  const n = 1767600000;
  const h = (offsetHours, left) => ({ ts: n - offsetHours * 3600, left_pct: left });
  const svg = renderTrend([h(4, 50), h(3, 10), h(2, 0), h(1, 100), h(0, 80)], '5h<x>', n);
  const d = /d="([^"]+)"/.exec(svg)[1];
  const coords = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  assert.equal(coords.length, 5);
  assert.equal(coords[0].y, 15);
  assert.equal(coords[2].y, 27);
  assert.equal(coords[3].y, 3);
  assert.ok(coords[3].y < coords[2].y);
  assert.ok(coords[4].y > coords[3].y);
  assert.match(svg, /aria-label="7-day trend for 5h&lt;x&gt;: 0% to 100% left, latest 80%"/);
  assert.ok(!svg.includes('<x>'));
});

test('trendSeries extracts hourly remaining % within 7 days, ignores failures and clamps overuse', () => {
  const n = 1767600000;
  const snaps = [
    { v: 1, ts: n - 8 * 86400, sources: { claude: { ok: true, captured_at: n - 8 * 86400, windows: [{ name: 'weekly', used_pct: 50 }] } } },
    { v: 1, ts: n - 3 * 3600, sources: { claude: { ok: true, captured_at: n - 3 * 3600, windows: [{ name: 'weekly', used_pct: 120 }] } } },
    { v: 1, ts: n - 2 * 3600, sources: { claude: { ok: false, error: 'boom', windows: [{ name: 'weekly', used_pct: 10 }] } } },
    { v: 1, ts: n - 1 * 3600, sources: { claude: { ok: true, captured_at: n - 1 * 3600, windows: [{ name: 'weekly', used_pct: 0 }] } } },
    { v: 1, ts: n, sources: { claude: { ok: true, captured_at: null, windows: [{ name: 'weekly', used_pct: 25 }] } } },
  ];
  const series = trendSeries(snaps, n, 7);
  assert.deepEqual(
    series.claude.weekly.map((p) => p.left_pct),
    [0, 100, 75],
  );
  assert.equal(Object.getPrototypeOf(series), null);
});

test('dashboard trend keeps points when multiple PCs report different sources or the last snapshot in an hour fails', async () => {
  const e = env();
  const base = Math.floor(now() / 3600) * 3600;
  const snaps = [
    { v: 1, ts: base - 10800 + 600, sources: { claude: { ok: true, captured_at: base - 10800 + 600, windows: [{ name: 'weekly', used_pct: 10, resets_at: null }] } } },
    { v: 1, ts: base - 10800 + 900, sources: { codex: { ok: true, captured_at: base - 10800 + 900, windows: [{ name: '30d', used_pct: 20, resets_at: null }] } } },
    { v: 1, ts: base - 7200 + 600, sources: { claude: { ok: true, captured_at: base - 7200 + 600, windows: [{ name: 'weekly', used_pct: 30, resets_at: null }] } } },
    { v: 1, ts: base - 7200 + 900, sources: { codex: { ok: true, captured_at: base - 7200 + 900, windows: [{ name: '30d', used_pct: 40, resets_at: null }] } } },
    { v: 1, ts: base - 7200 + 1200, sources: { claude: { ok: false, error: 'timed out', windows: [] } } },
    { v: 1, ts: base - 3600 + 600, sources: { claude: { ok: true, captured_at: base - 3600 + 600, windows: [{ name: 'weekly', used_pct: 50, resets_at: null }] } } },
    { v: 1, ts: base - 3600 + 900, sources: { codex: { ok: true, captured_at: base - 3600 + 900, windows: [{ name: '30d', used_pct: 60, resets_at: null }] } } },
  ];
  const byDay = new Map();
  for (const s of snaps) {
    const day = localDate(s.ts, 540);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(s);
  }
  for (const [day, list] of byDay) await e.USAGE.put('day:' + day, JSON.stringify(list));

  const page = await worker.fetch(req('/', { headers: { authorization: 'Bearer read-secret' } }), e);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /aria-label="7-day trend for weekly: 50% to 90% left, latest 50%"/);
  assert.match(html, /aria-label="7-day trend for 30d: 40% to 80% left, latest 40%"/);
  const paths = [...html.matchAll(/<path class="spark-line" d="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(paths.length, 2);
  for (const d of paths) {
    assert.equal((d.match(/M/g) || []).length, 1);
    assert.equal((d.match(/L/g) || []).length, 2);
  }
});

test('TREND_DAYS configures KV reads and trend window, disables at 0, and defaults invalid values to 7', async () => {
  assert.equal(parseTrendDays(undefined), 7);
  assert.equal(parseTrendDays(''), 7);
  assert.equal(parseTrendDays('   '), 7);
  assert.equal(parseTrendDays('0'), 0);
  assert.equal(parseTrendDays(0), 0);
  assert.equal(parseTrendDays('3'), 3);
  assert.equal(parseTrendDays('7'), 7);
  assert.equal(parseTrendDays('-1'), 7);
  assert.equal(parseTrendDays('8'), 7);
  assert.equal(parseTrendDays('3.5'), 7);
  assert.equal(parseTrendDays('abc'), 7);

  const n = now();
  const seed = async (e) => {
    const snaps = [
      { v: 1, ts: n - 5 * 86400, sources: { claude: { ok: true, captured_at: n - 5 * 86400, windows: [{ name: 'weekly', used_pct: 90, resets_at: null }] } } },
      { v: 1, ts: n - 3600, sources: { claude: { ok: true, captured_at: n - 3600, windows: [{ name: 'weekly', used_pct: 20, resets_at: null }] } } },
      { v: 1, ts: n, sources: { claude: { ok: true, captured_at: n, windows: [{ name: 'weekly', used_pct: 30, resets_at: null }] } } },
    ];
    const byDay = new Map();
    for (const s of snaps) {
      const day = localDate(s.ts, 540);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(s);
    }
    for (const [day, list] of byDay) await e.USAGE.put('day:' + day, JSON.stringify(list));
    e.USAGE.resetReads();
  };

  const eZero = env({ TREND_DAYS: '0' });
  await seed(eZero);
  const htmlZero = await (await worker.fetch(req('/', { headers: { authorization: 'Bearer read-secret' } }), eZero)).text();
  assert.equal(eZero.USAGE.reads, 2);
  assert.ok(!htmlZero.includes('<svg'));

  const eThree = env({ TREND_DAYS: '3' });
  await seed(eThree);
  const htmlThree = await (await worker.fetch(req('/', { headers: { authorization: 'Bearer read-secret' } }), eThree)).text();
  assert.equal(eThree.USAGE.reads, 4);
  assert.match(htmlThree, /aria-label="3-day trend for weekly: 70% to 80% left, latest 70%"/);

  for (const bad of ['-1', '8', '3.5', 'nope', '']) {
    const eBad = env({ TREND_DAYS: bad });
    await seed(eBad);
    const htmlBad = await (await worker.fetch(req('/', { headers: { authorization: 'Bearer read-secret' } }), eBad)).text();
    assert.equal(eBad.USAGE.reads, 8);
    assert.match(htmlBad, /aria-label="7-day trend for weekly: 10% to 80% left, latest 70%"/);
  }
});

test('dashboard renders 7-day trend SVG from KV history without changing CSP, /api/latest, or MCP', async () => {
  const e = env();
  const n = now();
  const mk = (ts, used, resetsAt) => ({
    v: 1,
    ts,
    sources: {
      claude: {
        ok: true,
        captured_at: ts,
        plan: 'Max',
        windows: [{ name: 'weekly', used_pct: used, resets_at: resetsAt }],
      },
    },
  });
  const historySnaps = [
    mk(n - 3 * 86400 - 3600, 60, n - 2 * 86400),
    mk(n - 3 * 86400, 85, n - 2 * 86400),
    mk(n - 2 * 3600, 5, n + 5 * 86400),
    mk(n - 1 * 3600, 15, n + 5 * 86400),
    mk(n, 25, n + 5 * 86400),
  ];
  const byDay = new Map();
  for (const s of historySnaps) {
    const day = localDate(s.ts, 540);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(s);
  }
  for (const [day, list] of byDay) await e.USAGE.put('day:' + day, JSON.stringify(list));

  const page = await worker.fetch(req('/', { headers: { authorization: 'Bearer read-secret' } }), e);
  assert.equal(page.status, 200);
  assert.equal(
    page.headers.get('content-security-policy'),
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  const html = await page.text();
  assert.match(html, /<svg class="spark"[^>]+role="img" aria-label="7-day trend for weekly: 15% to 95% left, latest 75%"/);
  const d = /<path class="spark-line" d="([^"]+)"/.exec(html);
  assert.ok(d);
  assert.equal((d[1].match(/M/g) || []).length, 2);

  const api = await (await worker.fetch(req('/api/latest', { headers: { authorization: 'Bearer read-secret' } }), e)).json();
  assert.deepEqual(Object.keys(api).sort(), ['received_at', 'sources', 'tz_offset_minutes']);
  assert.equal(api.sources[0].windows[0].left_pct, 75);
  assert.equal('trend' in api.sources[0].windows[0], false);

  const mcpUsage = await (await worker.fetch(req('/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer read-secret' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_usage', arguments: {} } }),
  }), e)).json();
  assert.equal('trends' in mcpUsage.result.structuredContent, false);
  assert.match(mcpUsage.result.content[0].text, /left 75%/);
});
