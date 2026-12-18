import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processSpec, quoteWinArg, isMissingCommand, onWindowsPath, run } from '../lib/exec.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  assert.deepEqual(processSpec('agy', ['usage', '--json'], 'linux'), { file: 'agy', args: ['usage', '--json'], options: {} });
});

test('windows goes through cmd.exe without the shell option', () => {
  const spec = processSpec('codex', ['app-server', '--listen', 'stdio://'], 'win32', 'C:\\Windows\\system32\\cmd.exe');
  assert.equal(spec.file, 'C:\\Windows\\system32\\cmd.exe');
  assert.deepEqual(spec.args, ['/d', '/s', '/c', '"codex app-server --listen stdio://"']);
  assert.deepEqual(spec.options, { windowsVerbatimArguments: true });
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
