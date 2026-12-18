import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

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
    return { sources: { [opts.key || 'claude']: parseClaudeSnapshot(text) } };
  },
};
