import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../statusline/statusline-usage.mjs', import.meta.url));
const now = Math.floor(Date.now() / 1000);
const win = (used_percentage, resets_at) => ({ used_percentage, resets_at });

function render(previous, rate_limits) {
  const home = mkdtempSync(join(tmpdir(), 'custos-'));
  const file = join(home, '.claude', 'usage-latest.json');
  mkdirSync(join(home, '.claude'));
  if (previous) writeFileSync(file, typeof previous === 'string' ? previous : JSON.stringify(previous));
  const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify({ rate_limits }), env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(readFileSync(file, 'utf8'));
}

test('an idle session does not overwrite newer usage', () => {
  const weekly = now + 300000;
  const prev = { captured_at: now - 600, five_hour: win(10, now + 9000), seven_day: win(80, weekly) };
  assert.deepEqual(render(prev, { seven_day: win(60, weekly) }), prev);
  assert.deepEqual(render(prev, { five_hour: win(90, now + 3000), seven_day: win(80, weekly) }), prev);
});

test('newer usage, a new window and a day-old file are written', () => {
  const weekly = now + 300000;
  const prev = { captured_at: now - 600, five_hour: win(90, now + 9000), seven_day: win(80, weekly) };
  assert.equal(render(prev, { five_hour: win(90, now + 9000), seven_day: win(81, weekly) }).seven_day.used_percentage, 81);
  assert.equal(render(prev, { five_hour: win(1, now + 27000), seven_day: win(80, weekly) }).five_hour.used_percentage, 1);
  assert.equal(render(prev, { five_hour: null, seven_day: win(80, weekly) }).five_hour, null);
  assert.equal(render({ ...prev, captured_at: now - 90000 }, { seven_day: win(5, weekly) }).seven_day.used_percentage, 5);
  assert.equal(render(null, { seven_day: win(5, weekly) }).seven_day.used_percentage, 5);
  assert.equal(render('not json', { seven_day: win(5, weekly) }).seven_day.used_percentage, 5);
});
