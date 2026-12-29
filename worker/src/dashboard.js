import { localTime } from './core.js';

export function escapeHtml(v) {
  return String(v === null || v === undefined ? '' : v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function age(sec) {
  if (sec < 90) return Math.round(sec) + 's';
  if (sec < 5400) return Math.round(sec / 60) + 'm';
  if (sec < 172800) return Math.round(sec / 3600) + 'h';
  return Math.round(sec / 86400) + 'd';
}

function level(leftPct, warnLeft) {
  if (leftPct <= 0) return 'bad';
  if (leftPct <= warnLeft / 3) return 'bad';
  if (leftPct <= warnLeft) return 'warn';
  return 'good';
}

export function until(sec) {
  if (sec <= 0) return 'now';
  const m = Math.round(sec / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 48) return h + 'h ' + (m % 60) + 'm';
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}

function pct(v) {
  return Math.round(v) + '%';
}

function liveWindows(s) {
  return s.ok && !s.stale ? s.windows.filter((w) => !w.reset_passed) : [];
}

function tightest(s) {
  let best = null;
  for (const w of liveWindows(s)) if (!best || w.left_pct < best.left_pct) best = w;
  return best;
}

export function rankSources(sources) {
  const group = (s) => (!s.ok ? 3 : s.stale ? 2 : tightest(s) ? 0 : 1);
  return [...sources].sort((a, b) => {
    const g = group(a) - group(b);
    if (g) return g;
    const ta = tightest(a);
    const tb = tightest(b);
    if (ta && tb && ta.left_pct !== tb.left_pct) return ta.left_pct - tb.left_pct;
    return a.source < b.source ? -1 : 1;
  });
}

export function summaryLine(sources, nowSec) {
  const live = sources.map((s) => ({ s, w: tightest(s) })).filter((x) => x.w);
  const parts = [];
  const out = live.filter((x) => x.w.left_pct <= 0);
  for (const x of out) parts.push('<span class="bad">' + escapeHtml(x.s.source) + ' used up' + (x.w.resets_at ? ', back in ' + until(x.w.resets_at - nowSec) : '') + '</span>');
  const open = live.filter((x) => x.w.left_pct > 0);
  if (open.length) {
    const most = open.reduce((a, b) => (b.w.left_pct > a.w.left_pct ? b : a));
    const least = open.reduce((a, b) => (b.w.left_pct < a.w.left_pct ? b : a));
    parts.push('most room: <b>' + escapeHtml(most.s.source) + '</b> ' + pct(most.w.left_pct));
    if (least !== most) parts.push('tightest: <b>' + escapeHtml(least.s.source) + '</b> ' + pct(least.w.left_pct) + ' ' + escapeHtml(least.w.name));
  }
  const stale = sources.filter((s) => s.ok && s.stale).length;
  if (stale) parts.push(stale + ' with old data');
  const failed = sources.filter((s) => !s.ok).length;
  if (failed) parts.push(failed + ' unavailable');
  return parts.map((x) => '<span class="part">' + x + '</span>').join(' · ');
}

const TREND_W = 240;
const TREND_H = 30;
const TREND_PAD_X = 2;
const TREND_PAD_Y = 3;

function fmtNum(n) {
  const s = n.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

export function renderTrend(points, windowName, nowSec, days = 7) {
  if (!Array.isArray(points) || points.length <= 1 || !Number.isFinite(nowSec)) return '';
  const spanSec = days * 86400;
  if (spanSec <= 0) return '';
  const startSec = nowSec - spanSec;
  const pts = points
    .filter((p) => p && Number.isFinite(p.ts) && Number.isFinite(p.left_pct))
    .map((p) => ({
      ts: p.ts,
      hour: Number.isFinite(p.hour) ? p.hour : Math.floor(p.ts / 3600),
      left_pct: Math.max(0, Math.min(100, p.left_pct)),
    }))
    .sort((a, b) => a.hour - b.hour || a.ts - b.ts);
  if (pts.length <= 1) return '';

  const xOf = (ts) => {
    const clamped = Math.min(nowSec, Math.max(startSec, ts));
    return TREND_PAD_X + ((clamped - startSec) / spanSec) * (TREND_W - 2 * TREND_PAD_X);
  };
  const yOf = (leftPct) => TREND_PAD_Y + ((100 - leftPct) / 100) * (TREND_H - 2 * TREND_PAD_Y);

  const segments = [];
  let cur = [];
  for (const p of pts) {
    if (cur.length && p.hour - cur[cur.length - 1].hour > 1) {
      segments.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) segments.push(cur);

  const paths = [];
  const dots = [];
  for (const seg of segments) {
    if (seg.length >= 2) {
      paths.push(seg.map((p, i) => (i === 0 ? 'M' : 'L') + fmtNum(xOf(p.ts)) + ' ' + fmtNum(yOf(p.left_pct))).join(' '));
    } else {
      dots.push('<circle class="spark-dot" cx="' + fmtNum(xOf(seg[0].ts)) + '" cy="' + fmtNum(yOf(seg[0].left_pct)) + '" r="1.5"/>');
    }
  }

  let minLeft = 100;
  let maxLeft = 0;
  for (const p of pts) {
    if (p.left_pct < minLeft) minLeft = p.left_pct;
    if (p.left_pct > maxLeft) maxLeft = p.left_pct;
  }
  const minR = Math.round(minLeft);
  const maxR = Math.round(maxLeft);
  const latestR = Math.round(pts[pts.length - 1].left_pct);
  const rangeText = minR === maxR ? 'steady at ' + latestR + '% left' : minR + '% to ' + maxR + '% left, latest ' + latestR + '%';
  const label = days + '-day trend for ' + windowName + ': ' + rangeText;
  const x2 = TREND_W - TREND_PAD_X;
  const yMid = TREND_H / 2;
  const yBot = TREND_H - TREND_PAD_Y;

  return '<div class="trend"><span class="trend-lbl" aria-hidden="true">' + days + 'd</span>' +
    '<svg class="spark" viewBox="0 0 ' + TREND_W + ' ' + TREND_H + '" width="' + TREND_W + '" height="' + TREND_H + '" role="img" aria-label="' + escapeHtml(label) + '">' +
    '<line class="spark-guide" x1="' + TREND_PAD_X + '" y1="' + TREND_PAD_Y + '" x2="' + x2 + '" y2="' + TREND_PAD_Y + '"/>' +
    '<line class="spark-guide spark-mid" x1="' + TREND_PAD_X + '" y1="' + yMid + '" x2="' + x2 + '" y2="' + yMid + '"/>' +
    '<line class="spark-guide" x1="' + TREND_PAD_X + '" y1="' + yBot + '" x2="' + x2 + '" y2="' + yBot + '"/>' +
    (paths.length ? '<path class="spark-line" d="' + paths.join(' ') + '"/>' : '') +
    dots.join('') +
    '</svg></div>';
}

export function renderDashboard(summary, opts) {
  const { offsetMin, warnLeftPct, title, refreshSec, trends } = opts;
  const trendDays = opts.trendDays ?? 7;
  const nowSec = opts.nowSec ?? (summary.sources[0] ? summary.sources[0].measured_at + summary.sources[0].age_sec : 0);
  const ranked = rankSources(summary.sources);
  const cards = ranked.map((s) => {
    const t = tightest(s);
    let badge = '';
    if (!s.ok) badge = '<span class="badge bad">unavailable</span>';
    else if (s.stale) badge = '<span class="badge old">old data · ' + age(s.age_sec) + '</span>';
    else if (t && t.left_pct <= 0) badge = '<span class="badge bad">used up</span>';
    const head = '<h2>' + escapeHtml(s.source) + (s.plan ? ' <span class="plan">' + escapeHtml(s.plan) + '</span>' : '') + badge + '</h2>';
    const info = [];
    if (s.model) info.push('last model ' + escapeHtml(s.model));
    if (s.models) info.push('shared by ' + s.models.map(escapeHtml).join(', '));
    const models = info.length ? '<p class="models">' + info.join(' · ') + '</p>' : '';
    const foot = '<p class="meta">measured ' + escapeHtml(localTime(s.measured_at, offsetMin)) + ' (' + age(s.age_sec) + ' ago)' + (s.via ? ' via ' + escapeHtml(s.via) : '') + '</p>';
    if (!s.ok) return '<section class="card">' + head + '<p class="err">' + escapeHtml(s.error || 'unavailable') + '</p>' + foot + '</section>';
    const sourceTrends = trends && Object.hasOwn(trends, s.source) ? trends[s.source] : null;
    const rows = s.windows.map((w) => {
      const lv = s.stale || w.reset_passed ? 'muted' : level(w.left_pct, warnLeftPct);
      const width = Math.min(100, Math.max(0, w.left_pct));
      let reset = '';
      if (w.reset_passed) reset = 'reset since this measurement';
      else if (w.resets_at !== null) reset = 'resets in ' + until(w.resets_at - nowSec) + ' · ' + escapeHtml(localTime(w.resets_at, offsetMin).slice(5));
      const pts = sourceTrends && Object.hasOwn(sourceTrends, w.name) ? sourceTrends[w.name] : null;
      const trend = renderTrend(pts, w.name, nowSec, trendDays);
      return '<div class="row ' + lv + '"><div class="label">' + escapeHtml(w.name) + '</div><div class="bar"><span style="width:' + width + '%"></span></div><div class="num">' + pct(w.left_pct) + ' left</div>' + (reset ? '<div class="reset">' + reset + '</div>' : '') + trend + '</div>';
    }).join('');
    return '<section class="card' + (s.stale ? ' is-old' : '') + '">' + head + models + (rows || '<p class="meta">no limit windows reported</p>') + foot + '</section>';
  }).join('');
  const empty = summary.sources.length ? '' : '<p>No snapshot received yet.</p>';
  const line = summary.sources.length ? '<p class="summary">' + summaryLine(summary.sources, nowSec) + '</p>' : '';
  const updated = summary.received_at ? 'last snapshot ' + escapeHtml(localTime(summary.received_at, offsetMin)) : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="' + refreshSec + '"><meta name="robots" content="noindex"><title>' + escapeHtml(title) + '</title><style>' + CSS + '</style></head><body>' +
    '<header><h1>' + escapeHtml(title) + '</h1>' + line + '<p class="meta">' + updated + ' · times UTC' + (offsetMin >= 0 ? '+' : '') + (offsetMin / 60) + '</p></header><main>' + empty + cards + '</main></body></html>';
}

const CSS = [
  ':root{color-scheme:light dark;--bg:#f6f6f4;--fg:#1d1d1b;--card:#fff;--muted:#6a6a63;--track:#e4e4df;--good:#3d8b5a;--warn:#b37a12;--bad:#c2412d;--old:#8a8a83}',
  '@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ececea;--card:#1f1f1d;--muted:#a8a8a0;--track:#2e2e2b;--old:#77776f}}',
  'body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif}',
  'header,main{max-width:720px;margin:0 auto;padding:16px}',
  'h1{font-size:20px;margin:0 0 6px}h2{font-size:16px;margin:0 0 6px;display:flex;flex-wrap:wrap;align-items:baseline;gap:6px}',
  '.summary{font-size:15px;margin:0 0 4px}.summary .part{white-space:nowrap}.summary .bad{color:var(--bad);font-weight:600}',
  '.plan{font-weight:400;color:var(--muted);font-size:13px}',
  '.badge{font-size:12px;font-weight:600;border-radius:4px;padding:1px 6px;margin-left:auto}',
  '.badge.bad{background:var(--bad);color:#fff}.badge.old{border:1px dashed var(--old);color:var(--muted);font-weight:400}',
  '.models{font-size:13px;margin:0 0 8px}',
  '.card{background:var(--card);border-radius:10px;padding:14px 16px;margin:0 0 12px}',
  '.card.is-old .num{color:var(--muted)}',
  '.meta{color:var(--muted);font-size:13px;margin:8px 0 0}header .meta{margin:0}.err{color:var(--bad);margin:0}',
  '.row{display:grid;grid-template-columns:64px 1fr 80px;gap:2px 10px;align-items:center;margin:8px 0}',
  '.reset{grid-column:2/4;color:var(--muted);font-size:13px}',
  '.trend{grid-column:2/4;display:flex;align-items:center;gap:8px;margin-top:4px}',
  '.trend-lbl{color:var(--muted);font-size:11px;line-height:1;flex:none}',
  '.spark{display:block;width:100%;max-width:280px;min-width:0;height:auto}',
  '.spark-guide{stroke:var(--track);stroke-width:1}.spark-mid{stroke-dasharray:2 3}',
  '.spark-line{fill:none;stroke:var(--good);stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}',
  '.warn .spark-line{stroke:var(--warn)}.bad .spark-line{stroke:var(--bad)}.muted .spark-line{stroke:var(--old)}',
  '.spark-dot{fill:var(--good)}.warn .spark-dot{fill:var(--warn)}.bad .spark-dot{fill:var(--bad)}.muted .spark-dot{fill:var(--old)}',
  '.bar{height:10px;background:var(--track);border-radius:5px;overflow:hidden}',
  '.bar span{display:block;height:100%;background:var(--good)}.warn .bar span{background:var(--warn)}.bad .bar span{background:var(--bad)}.muted .bar span{background:var(--old)}',
  '.bad .num{color:var(--bad);font-weight:600}',
  '.num{text-align:right;font-variant-numeric:tabular-nums}',
].join('');
