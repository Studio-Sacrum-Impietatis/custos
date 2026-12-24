import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { run } from '../lib/exec.mjs';

const PLANS = { max_5x: 'Max', max_20x: 'Ultra', pro: 'Pro', team: 'Team', enterprise: 'Enterprise' };

// the output also holds the account email and organization: take the plan and nothing else
export function parseClaudePlan(text) {
  try {
    const s = JSON.parse(text);
    // subscriptionType is "max" for both Max and Ultra, only planTier tells them apart
    return PLANS[s.planTier] ?? PLANS[s.subscriptionType] ?? null;
  } catch {
    return null;
  }
}

export function parseClaudeSnapshot(text) {
  const s = JSON.parse(text);
  const windows = [];
  if (s.five_hour && typeof s.five_hour.used_percentage === 'number') windows.push({ name: '5h', used_pct: s.five_hour.used_percentage, resets_at: s.five_hour.resets_at ?? null, window_mins: 300 });
  if (s.seven_day && typeof s.seven_day.used_percentage === 'number') windows.push({ name: 'weekly', used_pct: s.seven_day.used_percentage, resets_at: s.seven_day.resets_at ?? null, window_mins: 10080 });
  const model = typeof s.model === 'string' && s.model ? s.model : null;
  return { ok: true, captured_at: typeof s.captured_at === 'number' ? s.captured_at : null, plan: 'subscription', model, via: 'statusline', windows };
}

export default {
  type: 'claude',
  async collect(opts) {
    const file = opts.snapshot_file || join(homedir(), '.claude', 'usage-latest.json');
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return { sources: { [opts.key || 'claude']: { ok: false, via: 'statusline', error: 'no statusline snapshot yet; install the statusline script and send one message' } } };
      throw e;
    }
    const source = parseClaudeSnapshot(text);
    if (!opts.plan) {
      const r = await run(opts.command || 'claude', ['auth', 'status', '--json'], opts.timeout_ms || 30000);
      source.plan = (r.ok && parseClaudePlan(r.stdout)) || source.plan;
    }
    return { sources: { [opts.key || 'claude']: source } };
  },
};
