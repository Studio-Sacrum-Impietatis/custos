import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processSpec, quoteWinArg, isMissingCommand } from '../lib/exec.mjs';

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
