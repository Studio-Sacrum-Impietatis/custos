import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

let data = {};
try { data = JSON.parse(readFileSync(0, 'utf8')); } catch {}

// an idle session re-renders with the limits of its last response, so a lower value in the same window is older
function isOlder(prev, next) {
  if (!prev?.resets_at || !next?.resets_at) return false;
  if (next.resets_at < prev.resets_at - 60) return true;
  return next.resets_at <= prev.resets_at + 60 && next.used_percentage < prev.used_percentage;
}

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
  let prev = {};
  try { prev = JSON.parse(readFileSync(out, 'utf8')) ?? {}; } catch {}
  // shortcut: a real drop in the same window (plan change) waits up to a day, use a per-session response time if the input gets one
  const older = snap.captured_at - prev.captured_at < 86400 && (isOlder(prev.five_hour, snap.five_hour) || isOlder(prev.seven_day, snap.seven_day));
  if (!older) {
    try {
      writeFileSync(out + '.tmp', JSON.stringify(snap));
      renameSync(out + '.tmp', out);
    } catch {}
  }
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
