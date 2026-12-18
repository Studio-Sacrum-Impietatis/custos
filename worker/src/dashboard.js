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
  if (leftPct <= warnLeft / 3) return 'bad';
  if (leftPct <= warnLeft) return 'warn';
  return 'good';
}

export function renderDashboard(summary, opts) {
  const { offsetMin, warnLeftPct, title, refreshSec } = opts;
  const cards = summary.sources.map((s) => {
    const head = '<h2>' + escapeHtml(s.source) + (s.plan ? ' <span class="plan">' + escapeHtml(s.plan) + '</span>' : '') + '</h2>';
    const meta = '<p class="meta' + (s.stale ? ' stale' : '') + '">measured ' + escapeHtml(localTime(s.measured_at, offsetMin)) + ' (' + age(s.age_sec) + ' ago' + (s.stale ? ', stale' : '') + ')' + (s.via ? ' via ' + escapeHtml(s.via) : '') + '</p>';
    const info = [];
    if (s.model) info.push('last model ' + escapeHtml(s.model));
    if (s.models) info.push('shared by ' + s.models.map(escapeHtml).join(', '));
    const models = info.length ? '<p class="models">' + info.join(' · ') + '</p>' : '';
    if (!s.ok) return '<section class="card">' + head + meta + '<p class="err">' + escapeHtml(s.error || 'unavailable') + '</p></section>';
    const rows = s.windows.map((w) => {
      const lv = w.reset_passed ? 'muted' : level(w.left_pct, warnLeftPct);
      const width = Math.min(100, Math.max(0, w.left_pct));
      const reset = w.resets_at === null ? '' : 'resets ' + escapeHtml(localTime(w.resets_at, offsetMin)) + (w.reset_passed ? ' (passed)' : '');
      return '<div class="row"><div class="label">' + escapeHtml(w.name) + '</div><div class="bar ' + lv + '"><span style="width:' + width + '%"></span></div><div class="num">' + escapeHtml(w.left_pct) + '% left</div><div class="reset">' + reset + '</div></div>';
    }).join('');
    return '<section class="card">' + head + meta + models + (rows || '<p class="meta">no limit windows reported</p>') + '</section>';
  }).join('');
  const empty = summary.sources.length ? '' : '<p>No snapshot received yet.</p>';
  const updated = summary.received_at ? 'last snapshot ' + escapeHtml(localTime(summary.received_at, offsetMin)) : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="' + refreshSec + '"><meta name="robots" content="noindex"><title>' + escapeHtml(title) + '</title><style>' + CSS + '</style></head><body>' +
    '<header><h1>' + escapeHtml(title) + '</h1><p class="meta">' + updated + ' · times UTC' + (offsetMin >= 0 ? '+' : '') + (offsetMin / 60) + '</p></header><main>' + empty + cards + '</main></body></html>';
}

const CSS = [
  ':root{color-scheme:light dark;--bg:#f6f6f4;--fg:#1d1d1b;--card:#fff;--muted:#77776f;--track:#e4e4df;--good:#3d8b5a;--warn:#c78a1c;--bad:#c2412d}',
  '@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ececea;--card:#1f1f1d;--muted:#9a9a92;--track:#2e2e2b}}',
  'body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif}',
  'header,main{max-width:720px;margin:0 auto;padding:16px}',
  'h1{font-size:20px;margin:0}h2{font-size:16px;margin:0 0 4px}',
  '.plan{font-weight:400;color:var(--muted);font-size:13px}',
  '.models{font-size:13px;margin:0 0 8px}',
  '.card{background:var(--card);border-radius:10px;padding:14px 16px;margin:0 0 12px}',
  '.meta{color:var(--muted);font-size:13px;margin:0 0 8px}.stale{color:var(--warn)}.err{color:var(--bad)}',
  '.row{display:grid;grid-template-columns:64px 1fr 80px;gap:4px 10px;align-items:center;margin:6px 0}',
  '.reset{grid-column:2/4;color:var(--muted);font-size:12px}',
  '.bar{height:10px;background:var(--track);border-radius:5px;overflow:hidden}',
  '.bar span{display:block;height:100%;background:var(--good)}.bar.warn span{background:var(--warn)}.bar.bad span{background:var(--bad)}.bar.muted span{background:var(--muted)}',
  '.num{text-align:right;font-variant-numeric:tabular-nums}',
].join('');
