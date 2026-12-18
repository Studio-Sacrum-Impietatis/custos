import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

let data = {};
try { data = JSON.parse(readFileSync(0, 'utf8')); } catch {}

const rl = data.rate_limits ?? null;
if (rl !== null) if (rl.five_hour || rl.seven_day) {
  const out = join(homedir(), '.claude', 'usage-latest.json');
  const snap = {
    captured_at: Math.floor(Date.now() / 1000),
    claude_version: data.version ?? null,
    model: data.model?.display_name ?? null,
    five_hour: rl.five_hour ?? null,
    seven_day: rl.seven_day ?? null,
  };
  try {
    writeFileSync(out + '.tmp', JSON.stringify(snap));
    renameSync(out + '.tmp', out);
  } catch {}
}

function pct(w) {
  if (!w || w.used_percentage == null) return '-';
  return Math.round(w.used_percentage) + '%';
}
const parts = [];
if (data.model?.display_name) parts.push(data.model.display_name);
const ctx = data.context_window?.used_percentage;
if (ctx != null) parts.push('ctx ' + Math.round(ctx) + '%');
if (rl !== null) parts.push('5h ' + pct(rl.five_hour) + ' 7d ' + pct(rl.seven_day));
console.log(parts.join(' | '));
