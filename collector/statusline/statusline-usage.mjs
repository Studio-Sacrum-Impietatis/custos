import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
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

// Claude Code sends the same windows again when nothing was answered, minus the ones that have been reset since
function isRepeat(limits, seen) {
  return ['five_hour', 'seven_day'].every((k) => !limits[k] || (limits[k].used_percentage === seen?.[k]?.used_percentage && limits[k].resets_at === seen[k].resets_at));
}

// true when this session was seen before and its limits are new, so they come from a response it just got
function gotNewLimits(sessionId, limits) {
  if (typeof sessionId !== 'string' || !sessionId) return false;
  const dir = join(homedir(), '.claude', 'usage-sessions');
  const own = createHash('sha256').update(sessionId).digest('hex').slice(0, 16) + '.json';
  const seen = new Map();
  try {
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir).filter((n) => /^[0-9a-f]{16}\.json$/.test(n))) {
      const file = join(dir, name);
      try {
        // no window lasts longer than 7 days, so older entries cannot be repeated
        if (Date.now() - statSync(file).mtimeMs > 8 * 86400000) unlinkSync(file);
        else seen.set(name, JSON.parse(readFileSync(file, 'utf8')));
      } catch {}
    }
    writeFileSync(join(dir, own), JSON.stringify({ five_hour: limits?.five_hour ?? null, seven_day: limits?.seven_day ?? null }));
  } catch {
    return false;
  }
  return limits !== null && seen.has(own) && ![...seen.values()].some((s) => isRepeat(limits, s));
}

const rl = data.rate_limits ?? null;
const fresh = gotNewLimits(data.session_id, rl);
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
  const older = !fresh && snap.captured_at - prev.captured_at < 86400 && (isOlder(prev.five_hour, snap.five_hour) || isOlder(prev.seven_day, snap.seven_day));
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
