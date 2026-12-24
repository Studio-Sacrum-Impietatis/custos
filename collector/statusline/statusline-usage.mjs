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

const shortHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

// true when this session got a response since its last render: the token counts of its last API call have changed
function gotResponse(sessionId, lastCall) {
  if (typeof sessionId !== 'string' || !sessionId) return false;
  const dir = join(homedir(), '.claude', 'usage-sessions');
  const file = join(dir, shortHash(sessionId) + '.json');
  let seen;
  try { seen = JSON.parse(readFileSync(file, 'utf8')).last_call; } catch {}
  // the counts are empty before the first response and after /compact
  const empty = !Object.values(lastCall ?? {}).some((v) => typeof v === 'number' && v > 0);
  const now = empty ? seen ?? null : shortHash(JSON.stringify(lastCall));
  try {
    mkdirSync(dir, { recursive: true });
    if (seen === undefined) for (const name of readdirSync(dir).filter((n) => /^[0-9a-f]{16}\.json$/.test(n))) {
      // no window lasts longer than 7 days, so an older session has no limits left to repeat
      if (Date.now() - statSync(join(dir, name)).mtimeMs > 8 * 86400000) unlinkSync(join(dir, name));
    }
    writeFileSync(file, JSON.stringify({ last_call: now }));
  } catch {
    return false;
  }
  return seen !== undefined && now !== seen;
}

const rl = data.rate_limits ?? null;
const fresh = gotResponse(data.session_id, data.context_window?.current_usage);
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
