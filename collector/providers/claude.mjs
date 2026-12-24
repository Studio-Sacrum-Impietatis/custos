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
  return { ok: true, captured_at: typeof s.captured_at === 'number' ? s.captured_at : null, plan: null, model, via: 'statusline', windows };
}

const PLAN_TTL_MS = 24 * 60 * 60 * 1000;
const planReads = new Map();

// a failed read also waits a day: the command can contact the account service, so it must not run every cycle
async function readPlan(command, timeoutMs) {
  const last = planReads.get(command);
  if (last && Date.now() - last.at < PLAN_TTL_MS) return last.plan;
  const read = { at: Date.now(), plan: null };
  planReads.set(command, read);
  const r = await run(command, ['auth', 'status', '--json'], timeoutMs);
  if (r.ok) read.plan = parseClaudePlan(r.stdout);
  return read.plan;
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
    source.plan = await readPlan(opts.command || 'claude', opts.timeout_ms || 30000);
    return { sources: { [opts.key || 'claude']: source } };
  },
};
