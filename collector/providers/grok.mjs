import { run, epochFromIso } from '../lib/exec.mjs';

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function resetOf(o) {
  const r = o.resets_at ?? o.reset_at ?? o.resetsAt ?? o.reset_time ?? o.resetTime ?? null;
  if (typeof r === 'number') return r > 1e12 ? Math.floor(r / 1000) : r;
  return epochFromIso(r);
}

function usedPctOf(o) {
  const p = num(o.used_percent) ?? num(o.usedPercent) ?? num(o.used_percentage) ?? num(o.percent_used);
  if (p !== null) return p;
  const rem = num(o.remaining_fraction) ?? num(o.remainingFraction);
  if (rem !== null) return (1 - rem) * 100;
  const used = num(o.used);
  const limit = num(o.limit);
  if (used !== null && limit) return (used / limit) * 100;
  return null;
}

export function parseGrokUsageJson(text) {
  const root = JSON.parse(text);
  const windows = [];
  const seen = new Set();
  function visit(o, path, depth) {
    if (!o || typeof o !== 'object' || depth > 5 || windows.length >= 6) return;
    if (!Array.isArray(o)) {
      const pct = usedPctOf(o);
      if (pct !== null) {
        const name = String(o.window || o.name || o.period || path || 'usage').slice(0, 16);
        if (!seen.has(name)) {
          seen.add(name);
          windows.push({ name, used_pct: Math.round(pct * 10) / 10, resets_at: resetOf(o), window_mins: null });
        }
        return;
      }
    }
    for (const [k, v] of Object.entries(o)) visit(v, Array.isArray(o) ? path : k, depth + 1);
  }
  visit(root, '', 0);
  if (!windows.length) throw new Error('no usage percentage found in grok usage output');
  const plan = typeof root.plan === 'string' ? root.plan : typeof root.tier === 'string' ? root.tier : null;
  return { ok: true, captured_at: Math.floor(Date.now() / 1000), plan, via: 'grok usage', windows };
}

export default {
  type: 'grok',
  experimental: true,
  async collect(opts) {
    const r = await run(opts.command || 'grok', ['usage', '--json'], opts.timeout_ms || 30000);
    if (r.missing) return { skip: true, reason: r.error };
    const key = opts.key || 'grok';
    if (!r.ok) return { sources: { [key]: { ok: false, via: 'grok usage', error: r.error } } };
    try {
      return { sources: { [key]: parseGrokUsageJson(r.stdout) } };
    } catch (e) {
      return { sources: { [key]: { ok: false, via: 'grok usage', error: e.message } } };
    }
  },
};
