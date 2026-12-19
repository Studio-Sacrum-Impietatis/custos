import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processSpec, quoteWinArg, isMissingCommand, onWindowsPath, run, resolveWindowsCommand, childEnv } from '../lib/exec.mjs';
import codex from '../providers/codex.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, delimiter } from 'node:path';

test('onWindowsPath finds commands through PATH and PATHEXT', () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  writeFileSync(join(dir, 'tool.CMD'), '');
  const env = { PATH: dir, PATHEXT: '.EXE;.CMD' };
  assert.equal(onWindowsPath('tool', env), true);
  assert.equal(onWindowsPath('nope', env), false);
  assert.equal(onWindowsPath(join(dir, 'tool.CMD'), env), true);
});

test('a command that does not exist is reported as missing on every platform', async () => {
  const r = await run('custos-no-such-command-xyz', ['usage', '--json'], 10000);
  assert.equal(r.ok, false);
  assert.equal(r.missing, true);
});

test('non-windows runs the command directly', () => {
  const spec = processSpec('agy', ['usage', '--json'], 'linux');
  assert.equal(spec.file, 'agy');
  assert.deepEqual(spec.args, ['usage', '--json']);
  assert.equal(spec.options.cwd, homedir());
});

test('windows goes through cmd.exe without the shell option', () => {
  const spec = processSpec('codex', ['app-server', '--listen', 'stdio://'], 'win32', 'C:\\Windows\\system32\\cmd.exe', () => 'C:\\Tools\\npm\\codex.cmd');
  assert.equal(spec.file, 'C:\\Windows\\system32\\cmd.exe');
  assert.deepEqual(spec.args, ['/d', '/s', '/c', '"C:\\Tools\\npm\\codex.cmd app-server --listen stdio://"']);
  assert.equal(spec.options.windowsVerbatimArguments, true);
  assert.equal(spec.options.cwd, homedir());
  assert.equal(spec.options.env.NoDefaultCurrentDirectoryInExePath, '1');
  assert.throws(() => processSpec('nope', [], 'win32', 'cmd.exe', () => null), /command not found/);
});

test('windows arguments with spaces are quoted and metacharacters are refused', () => {
  assert.equal(quoteWinArg('C:\\Program Files\\x'), '"C:\\Program Files\\x"');
  assert.throws(() => quoteWinArg('a&b'));
  assert.throws(() => quoteWinArg('%PATH%'));
  assert.throws(() => quoteWinArg('say "hi"'));
});

test('missing command is detected by ENOENT or the cmd.exe exit code', () => {
  assert.equal(isMissingCommand({ code: 'ENOENT' }, 'linux'), true);
  assert.equal(isMissingCommand({ code: 9009 }, 'win32'), true);
  assert.equal(isMissingCommand({ code: 9009 }, 'linux'), false);
  assert.equal(isMissingCommand({ code: 1 }, 'win32'), false);
  assert.equal(isMissingCommand(null, 'win32'), false);
});

test('windows commands resolve to an absolute file from absolute PATH entries only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  writeFileSync(join(dir, 'agy.CMD'), '');
  const seen = new Set([join(dir, 'agy.CMD'), join('.', 'agy.CMD'), join('rel', 'agy.CMD')]);
  const exists = (p) => seen.has(p);
  assert.equal(resolveWindowsCommand('agy', { PATH: ['.', 'rel', '', dir].join(delimiter), PATHEXT: '.EXE;.CMD' }, exists), join(dir, 'agy.CMD'));
  assert.equal(resolveWindowsCommand('agy', { PATH: ['.', 'rel'].join(delimiter), PATHEXT: '.CMD' }, exists), null);
});

test('child processes do not inherit custos variables', () => {
  const env = childEnv({ PATH: '/bin', CUSTOS_INGEST_TOKEN: 'x', CUSTOS_INGEST_TOKEN_FILE: 'y', custos_url: 'z' }, 'win32');
  assert.deepEqual(Object.keys(env).sort(), ['AGY_CLI_DISABLE_AUTO_UPDATE', 'NoDefaultCurrentDirectoryInExePath', 'PATH']);
  assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, 'true');
  assert.equal(childEnv({ CUSTOS_URL: 'u', HOME: '/h' }, 'linux').CUSTOS_URL, undefined);
});

function hangingScript() {
  const dir = mkdtempSync(join(tmpdir(), 'custos-'));
  const script = join(dir, 'hang.mjs');
  writeFileSync(script, "import { writeFileSync } from 'node:fs';\nwriteFileSync(process.argv[2], String(process.pid));\nsetTimeout(() => {}, 30000);\n");
  return [script, join(dir, 'pid')];
}

async function assertGone(pidFile) {
  const pid = Number(readFileSync(pidFile, 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 50 && alive(); i++) await new Promise((done) => setTimeout(done, 100));
  assert.equal(alive(), false);
}

test('a command that times out does not leave its process running', async () => {
  const args = hangingScript();
  const r = await run('node', args, 3000);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timed out');
  await assertGone(args[1]);
});

test('a codex app-server that does not answer is ended', async () => {
  const args = hangingScript();
  await assert.rejects(codex.collect({ mode: 'app-server', command: 'node', app_server_args: args, timeout_ms: 3000 }), /timed out/);
  await assertGone(args[1]);
});

test('a background process that keeps the output open does not block past the timeout', async () => {
  const script = join(mkdtempSync(join(tmpdir(), 'custos-')), 'background.mjs');
  writeFileSync(script, "import { spawn } from 'node:child_process';\nspawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000)'], { stdio: 'inherit', detached: true, windowsHide: true }).unref();\n");
  const start = Date.now();
  await run('node', [script], 3000);
  assert.ok(Date.now() - start < 8000);
});
test('a command that finishes returns its output', async () => {
  const r = await run('node', ['--version'], 10000);
  assert.equal(r.ok, true);
  assert.equal(r.stdout.trim(), process.version);
});
