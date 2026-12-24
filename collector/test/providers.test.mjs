import { test } from 'node:test';
import assert from 'node:assert/strict';
import claude, { parseClaudePlan, parseClaudeSnapshot } from '../providers/claude.mjs';
import { parseCodexSessionLog, parseAppServerResult, lastCodexModel } from '../providers/codex.mjs';
import { parseAgyUsageJson, groupModels } from '../providers/agy.mjs';
import { parseGrokUsageJson } from '../providers/grok.mjs';
import { collectAll, oneLine, parseArgs, isUnused, cleanError, ingestToken, withDefaults, DEFAULT_CONFIG, checkUrl } from '../custos.mjs';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('claude statusline snapshot with only the weekly window', () => {
  const s = parseClaudeSnapshot('{"captured_at":1797579785,"claude_version":"2.1.352","session_id":"x","five_hour":null,"seven_day":{"used_percentage":79,"resets_at":1797822000}}');
  assert.equal(s.ok, true);
  assert.equal(s.captured_at, 1797579785);
  assert.deepEqual(s.windows, [{ name: 'weekly', used_pct: 79, resets_at: 1797822000, window_mins: 10080 }]);
});

test('claude plan name comes from the auth status output', () => {
  const status = (o) => JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'me@example.com', orgName: 'Example', ...o });
  assert.equal(parseClaudePlan(status({ subscriptionType: 'max', planTier: 'max_20x' })), 'Ultra');
  assert.equal(parseClaudePlan(status({ subscriptionType: 'max', planTier: 'max_5x' })), 'Max');
  assert.equal(parseClaudePlan(status({ subscriptionType: 'pro' })), 'Pro');
  assert.equal(parseClaudePlan(status({ subscriptionType: 'max' })), null, 'could be Max or Ultra');
  assert.equal(parseClaudePlan(status({ planTier: 'something_new' })), null);
  assert.equal(parseClaudePlan('not json'), null);
});

test('claude keeps the usage when the plan name cannot be read', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'custos-')), 'usage.json');
  writeFileSync(file, JSON.stringify({ captured_at: 1, seven_day: { used_percentage: 5, resets_at: 2 } }));
  const { sources } = await claude.collect({ snapshot_file: file, command: 'custos-no-such-command' });
  assert.equal(sources.claude.ok, true);
  assert.equal(sources.claude.plan, null);
  assert.equal(sources.claude.windows[0].used_pct, 5);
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

test('unused sources are hidden, used or failing ones are kept', () => {
  assert.equal(isUnused({ ok: true, windows: [{ name: 'weekly', used_pct: 0, resets_at: null }, { name: '5h', used_pct: 0, resets_at: null }] }), true);
  assert.equal(isUnused({ ok: true, windows: [{ name: '30d', used_pct: 0, resets_at: 1800165119 }] }), false);
  assert.equal(isUnused({ ok: true, windows: [{ name: 'weekly', used_pct: 3, resets_at: null }] }), false);
  assert.equal(isUnused({ ok: false, error: 'x' }), false);
});

test('errors sent to the server lose stderr, extra lines and the home path', () => {
  assert.equal(cleanError('no codex session logs in /home/alice/.codex/sessions', '/home/alice'), 'no codex session logs in ~/.codex/sessions');
  assert.equal(cleanError('app-server exited with code 1; stderr: C:\\Users\\alice\\x', 'C:\\Users\\alice'), 'app-server exited with code 1');
  assert.equal(cleanError('first\nsecond', ''), 'first');
});

test('ingest token is read from a file before the environment variable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  const f = join(dir, 'token');
  writeFileSync(f, 'from-file\n');
  assert.equal(await ingestToken({ CUSTOS_INGEST_TOKEN_FILE: f, CUSTOS_INGEST_TOKEN: 'from-env' }), 'from-file');
  assert.equal(await ingestToken({ CUSTOS_INGEST_TOKEN: 'from-env' }), 'from-env');
  assert.equal(await ingestToken({}), '');
});

test('claude snapshot passes the last model through', () => {
  const s = parseClaudeSnapshot('{"captured_at":1,"model":"Opus","seven_day":{"used_percentage":5,"resets_at":2}}');
  assert.equal(s.model, 'Opus');
  assert.equal(parseClaudeSnapshot('{"captured_at":1,"seven_day":{"used_percentage":5}}').model, null);
});

test('codex session log reports the model of the last turn_context', () => {
  const lines = [
    JSON.stringify({ timestamp: '2026-12-18T06:00:00.000Z', type: 'turn_context', payload: { model: 'old-model' } }),
    JSON.stringify({ timestamp: '2026-12-18T07:00:00.000Z', type: 'turn_context', payload: { model: 'new-model' } }),
    JSON.stringify({ timestamp: '2026-12-18T07:07:20.000Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 1, window_minutes: 43200, resets_at: 5 }, plan_type: 'free' } } }),
  ].join('\n');
  assert.equal(parseCodexSessionLog(lines).model, 'new-model');
  assert.equal(lastCodexModel(['{"type":"event_msg"}']), null);
});

test('agy groups list the models that share the limit', () => {
  assert.deepEqual(groupModels({ description: 'Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Orchestrator (Neon)' }), ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Orchestrator (Neon)']);
  assert.deepEqual(groupModels({ name: 'Claude and GPT models', description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5', buckets: [] }), ['Claude Opus 5.5', 'Claude Sonnet 5.5']);
  assert.deepEqual(groupModels({ models: [{ display_name: 'Claude Opus 5.5' }, 'Claude Sonnet 5.5', 7] }), ['Claude Opus 5.5', 'Claude Sonnet 5.5']);
  assert.equal(groupModels({ name: 'x' }), null);
});

test('plan label from config and always_show override hiding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  const f = join(dir, 'usage-latest.json');
  writeFileSync(f, JSON.stringify({ captured_at: 1, model: 'Opus', seven_day: { used_percentage: 0, resets_at: null } }));
  const hidden = await collectAll({ providers: [{ type: 'claude', snapshot_file: f, plan: 'Max', command: 'custos-no-such-command' }] });
  assert.equal(hidden.snapshot.sources.claude, undefined);
  const shown = await collectAll({ always_show: ['claude'], providers: [{ type: 'claude', snapshot_file: f, plan: 'Max', command: 'custos-no-such-command' }] });
  assert.equal(shown.snapshot.sources.claude.plan, 'Max (set by hand)');
  assert.equal(shown.snapshot.sources.claude.model, 'Opus');
  assert.match(oneLine(shown.snapshot), /claude\[Max \(set by hand\)\]\{Opus\}/);
});

test('claude reads the plan name at start and then once a day', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  const f = join(dir, 'usage-latest.json');
  const calls = join(dir, 'calls');
  const fake = (name, body) => {
    const p = join(dir, name);
    writeFileSync(p, '#!/bin/sh\necho x >> "' + calls + '"\n' + body + '\n');
    chmodSync(p, 0o755);
    return p;
  };
  const count = () => readFileSync(calls, 'utf8').trim().split('\n').length;
  const collect = async (command, used) => {
    writeFileSync(f, JSON.stringify({ captured_at: 1, seven_day: { used_percentage: used, resets_at: 2 } }));
    return (await claude.collect({ snapshot_file: f, command })).sources.claude;
  };
  t.mock.timers.enable({ apis: ['Date'], now: 0 });

  const ok = fake('claude-ok', `echo '{"planTier":"max_5x"}'`);
  for (let i = 0; i < 288; i++) {
    const s = await collect(ok, i % 100);
    assert.equal(s.plan, 'Max');
    assert.equal(s.windows[0].used_pct, i % 100, 'usage still updates every cycle');
    t.mock.timers.tick(5 * 60 * 1000 - 1);
  }
  assert.equal(count(), 1);
  fake('claude-ok', `echo '{"planTier":"max_20x"}'`);
  t.mock.timers.tick(288);
  assert.equal((await collect(ok, 1)).plan, 'Ultra');
  assert.equal(count(), 2);

  const failing = fake('claude-failing', 'exit 1');
  for (let i = 0; i < 3; i++) assert.equal((await collect(failing, 1)).plan, null);
  assert.equal(count(), 3, 'a failed read is not retried every cycle');
});

test('default providers read local files only', () => {
  assert.deepEqual(DEFAULT_CONFIG.providers, [{ type: 'claude' }, { type: 'codex' }]);
  for (const c of [null, [], {}, { providers: 'agy' }]) assert.deepEqual(withDefaults(c).providers, DEFAULT_CONFIG.providers);
});

test('a config file without providers keeps the default providers', () => {
  assert.deepEqual(withDefaults({ always_show: ['agy-3p'] }), { always_show: ['agy-3p'], providers: DEFAULT_CONFIG.providers });
  assert.deepEqual(withDefaults({ providers: [{ type: 'codex' }] }).providers, [{ type: 'codex' }]);
});

test('CUSTOS_URL must be https except for localhost', () => {
  assert.equal(checkUrl('https://custos.example.workers.dev/'), 'https://custos.example.workers.dev');
  assert.equal(checkUrl('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => checkUrl('http://custos.example.workers.dev'), /https/);
  assert.throws(() => checkUrl('https://user:pw@custos.example.workers.dev'), /user name/);
  assert.throws(() => checkUrl('not a url'), /valid URL/);
});

test('a plan name typed into the config never replaces the one the tool reports', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  const planOf = async (reported) => {
    const script = join(dir, 'tool.mjs');
    writeFileSync(script, 'console.log(' + JSON.stringify(JSON.stringify({ ok: true, captured_at: 1, plan: reported, windows: [] })) + ')');
    const { snapshot } = await collectAll({ providers: [{ type: 'command', key: 'tool', command: process.execPath, args: [script], plan: 'An old name that is long' }] });
    return snapshot.sources.tool.plan;
  };
  assert.equal(await planOf('Max'), 'Max');
  assert.equal(await planOf(null), 'An old name that i (set by hand)');
});

test('the one-line readout marks old numbers', () => {
  const line = (age) => oneLine({ ts: 10000, sources: { claude: { ok: true, captured_at: 10000 - age, windows: [] } } });
  assert.match(line(3600), /\(old data\)$/);
  assert.doesNotMatch(line(60), /old data/);
});
