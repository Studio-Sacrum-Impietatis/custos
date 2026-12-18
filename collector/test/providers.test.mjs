import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeSnapshot } from '../providers/claude.mjs';
import { parseCodexSessionLog, parseAppServerResult } from '../providers/codex.mjs';
import { parseAgyUsageJson } from '../providers/agy.mjs';
import { parseGrokUsageJson } from '../providers/grok.mjs';
import { collectAll, oneLine, parseArgs } from '../custos.mjs';

test('claude statusline snapshot with only the weekly window', () => {
  const s = parseClaudeSnapshot('{"captured_at":1797579785,"claude_version":"2.1.352","session_id":"x","five_hour":null,"seven_day":{"used_percentage":79,"resets_at":1797822000}}');
  assert.equal(s.ok, true);
  assert.equal(s.captured_at, 1797579785);
  assert.deepEqual(s.windows, [{ name: 'weekly', used_pct: 79, resets_at: 1797822000, window_mins: 10080 }]);
});

test('codex session log picks the last rate_limits line', () => {
  const lines = [
    JSON.stringify({ timestamp: '2026-12-18T06:00:00.000Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 5, window_minutes: 300, resets_at: 100 }, plan_type: 'plus' } } }),
    JSON.stringify({ timestamp: '2026-12-18T07:07:20.000Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: 0, window_minutes: 43200, resets_at: 1800165119 }, secondary: null, plan_type: 'free' } } }),
    JSON.stringify({ timestamp: '2026-12-18T07:07:21.000Z', type: 'event_msg', payload: { type: 'agent_message' } }),
  ].join('\n');
  const s = parseCodexSessionLog(lines);
  assert.equal(s.plan, 'free');
  assert.equal(s.captured_at, Date.parse('2026-12-18T07:07:20.000Z') / 1000);
  assert.deepEqual(s.windows, [{ name: '30d', used_pct: 0, resets_at: 1800165119, window_mins: 43200 }]);
});

test('codex session log without rate limits returns null', () => {
  assert.equal(parseCodexSessionLog('{"payload":{"type":"agent_message"}}\nnot json rate_limits'), null);
});

test('codex app-server result maps primary and secondary windows', () => {
  const s = parseAppServerResult({ rateLimits: { planType: 'plus', primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 10 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 20 } } }, 99);
  assert.equal(s.plan, 'plus');
  assert.deepEqual(s.windows.map((w) => w.name), ['5h', 'weekly']);
  assert.equal(s.captured_at, 99);
});

test('agy usage json becomes one source per model group', () => {
  const json = JSON.stringify({ command: { name: 'usage', data: { groups: [
    { name: 'Gemini Models', buckets: [
      { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.577413022518158, reset_time: '2026-12-21T07:11:39Z' },
      { id: 'gemini-5h', window: '5h', remaining_fraction: 0.6080082654953003, reset_time: '2026-12-18T09:50:27Z' },
    ] },
    { name: 'Claude and GPT models', buckets: [
      { id: '3p-weekly', window: 'weekly', remaining_fraction: 1 },
      { id: '3p-5h', window: '5h', remaining_fraction: 1 },
    ] },
  ] } } });
  const s = parseAgyUsageJson(json, 'agy');
  assert.deepEqual(Object.keys(s), ['agy-gemini', 'agy-3p']);
  assert.equal(s['agy-gemini'].windows[0].used_pct, 42.3);
  assert.equal(s['agy-gemini'].windows[0].resets_at, Date.parse('2026-12-21T07:11:39Z') / 1000);
  assert.equal(s['agy-gemini'].windows[1].window_mins, 300);
  assert.equal(s['agy-3p'].windows[0].used_pct, 0);
  assert.equal(s['agy-3p'].windows[0].resets_at, null);
});

test('agy usage with unexpected shape throws', () => {
  assert.throws(() => parseAgyUsageJson('{"status":"SUCCESS"}', 'agy'), /unrecognized/);
});

test('grok usage parser accepts common shapes', () => {
  const s = parseGrokUsageJson('{"plan":"SuperGrok","limits":[{"window":"weekly","used_percent":33.3,"resets_at":"2026-12-25T00:00:00Z"}]}');
  assert.equal(s.plan, 'SuperGrok');
  assert.deepEqual(s.windows[0], { name: 'weekly', used_pct: 33.3, resets_at: Date.parse('2026-12-25T00:00:00Z') / 1000, window_mins: null });
  const t = parseGrokUsageJson('{"usage":{"used":25,"limit":100}}');
  assert.equal(t.windows[0].name, 'usage');
  assert.equal(t.windows[0].used_pct, 25);
  assert.throws(() => parseGrokUsageJson('{"hello":"world"}'), /no usage percentage/);
});

test('collectAll skips disabled and unknown providers and keeps errors per source', async () => {
  const { snapshot, notes } = await collectAll({ providers: [{ type: 'agy', enabled: false }, { type: 'nope' }, { type: 'claude', snapshot_file: '/definitely/missing/file.json' }] });
  assert.equal(snapshot.v, 1);
  assert.equal(snapshot.sources.claude.ok, false);
  assert.ok(notes.some((n) => n.includes('unknown provider type: nope')));
  assert.equal(snapshot.sources.agy, undefined);
});

test('oneLine shows left percent', () => {
  const line = oneLine({ sources: { codex: { ok: true, plan: 'free', captured_at: 0, windows: [{ name: '30d', used_pct: 10, resets_at: null }] }, agy: { ok: false } } });
  assert.match(line, /codex\[free\] 30d 90% left/);
  assert.match(line, /agy n\/a/);
});

test('parseArgs validates --every', () => {
  assert.equal(parseArgs(['--every', '300']).every, 300);
  assert.throws(() => parseArgs(['--every', '5']));
  assert.throws(() => parseArgs(['--bogus']));
});
