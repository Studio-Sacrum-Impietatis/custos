import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../statusline/statusline-usage.mjs', import.meta.url));
const now = Math.floor(Date.now() / 1000);
const win = (used_percentage, resets_at) => ({ used_percentage, resets_at });

function machine(previous) {
  const home = mkdtempSync(join(tmpdir(), 'custos-'));
  const file = join(home, '.claude', 'usage-latest.json');
  mkdirSync(join(home, '.claude'));
  if (previous) writeFileSync(file, typeof previous === 'string' ? previous : JSON.stringify(previous));
  return {
    sessions: join(home, '.claude', 'usage-sessions'),
    render(rate_limits, session_id) {
      const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify({ session_id, rate_limits }), env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    },
  };
}
const render = (previous, rate_limits) => machine(previous).render(rate_limits);
const weeklyUsed = (snap) => snap.seven_day.used_percentage;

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

test('a real drop in the same window is written on the next response', () => {
  const weekly = now + 300000;
  const pc = machine();
  pc.render({ seven_day: win(99, weekly) }, 'a');
  assert.equal(weeklyUsed(pc.render({ seven_day: win(40, weekly) }, 'a')), 40);
  assert.equal(weeklyUsed(pc.render({ seven_day: win(41, weekly) }, 'a')), 41);
});

test('a session that starts after the drop reports it with its first response', () => {
  const weekly = now + 300000;
  const pc = machine();
  pc.render({ seven_day: win(99, weekly) }, 'a');
  pc.render(undefined, 'b');
  assert.equal(weeklyUsed(pc.render({ seven_day: win(40, weekly) }, 'b')), 40);
});

test('idle sessions cannot bring old numbers back', () => {
  const weekly = now + 300000;
  const pc = machine();
  pc.render({ five_hour: win(20, now + 3000), seven_day: win(60, weekly) }, 'idle');
  pc.render({ seven_day: win(79, weekly) }, 'busy');
  pc.render({ seven_day: win(80, weekly) }, 'busy');
  assert.equal(weeklyUsed(pc.render({ five_hour: win(20, now + 3000), seven_day: win(60, weekly) }, 'idle')), 80);
  assert.equal(weeklyUsed(pc.render({ seven_day: win(60, weekly) }, 'idle')), 80, 'its 5h window was reset');
  assert.equal(weeklyUsed(pc.render({ seven_day: win(50, weekly) }, 'never seen')), 80, 'open since before the update');
  pc.render(undefined, 'resumed');
  assert.equal(weeklyUsed(pc.render({ seven_day: win(60, weekly) }, 'resumed')), 80, 'the idle session switched to another conversation');
});

test('session notes hold no session ID and are removed after 8 days', () => {
  const pc = machine();
  pc.render({ seven_day: win(5, now + 300000) }, 'session-1');
  const [name] = readdirSync(pc.sessions);
  assert.match(name, /^[0-9a-f]{16}\.json$/);
  assert.doesNotMatch(readFileSync(join(pc.sessions, name), 'utf8'), /session-1/);
  utimesSync(join(pc.sessions, name), now - 9 * 86400, now - 9 * 86400);
  pc.render({ seven_day: win(6, now + 300000) }, 'session-2');
  assert.equal(readdirSync(pc.sessions).length, 1);
  assert.ok(!readdirSync(pc.sessions).includes(name));
});
