import { run, epochFromIso } from '../lib/exec.mjs';

const WINDOW_MINS = { '5h': 300, weekly: 10080 };

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 12) || 'group';
}

export function parseAgyUsageJson(text, keyPrefix) {
  const j = JSON.parse(text);
  const groups = j && j.command && j.command.data && j.command.data.groups;
  if (!Array.isArray(groups)) throw new Error('unrecognized agy usage output');
  const sources = {};
  for (const g of groups) {
    const buckets = Array.isArray(g.buckets) ? g.buckets : [];
    const first = buckets[0] && typeof buckets[0].id === 'string' ? buckets[0].id.split('-')[0] : slug(g.name);
    const windows = [];
    for (const b of buckets) {
      if (typeof b.remaining_fraction !== 'number') continue;
      const name = b.window || slug(b.name);
      windows.push({ name, used_pct: Math.round((1 - b.remaining_fraction) * 1000) / 10, resets_at: epochFromIso(b.reset_time), window_mins: WINDOW_MINS[name] ?? null });
    }
    sources[keyPrefix + '-' + slug(first)] = { ok: true, captured_at: Math.floor(Date.now() / 1000), plan: null, via: 'agy usage', windows };
  }
  return sources;
}

export default {
  type: 'agy',
  async collect(opts) {
    const r = await run(opts.command || 'agy', ['usage', '--json'], opts.timeout_ms || 30000);
    if (r.missing) return { skip: true, reason: r.error };
    if (!r.ok) return { sources: { [opts.key || 'agy']: { ok: false, via: 'agy usage', error: r.error } } };
    const all = parseAgyUsageJson(r.stdout, opts.key || 'agy');
    if (!Array.isArray(opts.groups)) return { sources: all };
    const prefix = (opts.key || 'agy') + '-';
    return { sources: Object.fromEntries(Object.entries(all).filter(([k]) => opts.groups.includes(k.slice(prefix.length)))) };
  },
};
