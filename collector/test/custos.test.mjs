import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const collectorDir = fileURLToPath(new URL('..', import.meta.url));
const custosPath = fileURLToPath(new URL('../custos.mjs', import.meta.url));
const custosUrl = new URL('../custos.mjs', import.meta.url).href;

function runCli(args, entryPath = custosPath, cwd = undefined) {
  return spawnSync(process.execPath, [entryPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

test('custos.mjs runs --help when invoked directly', () => {
  const res = runCli(['--help']);
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');
  assert.match(res.stdout, /^usage: node custos\.mjs /);
});

function assertMatchesDirectHelp(res) {
  const direct = runCli(['--help']);
  assert.equal(direct.status, 0);
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');
  assert.equal(res.stdout, direct.stdout);
}

test('custos.mjs runs --help when invoked through a directory symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-dir-symlink-'));
  try {
    const dirLink = join(dir, 'collector-link');
    symlinkSync(collectorDir, dirLink, 'junction');
    assertMatchesDirectHelp(runCli(['--help'], join(dirLink, 'custos.mjs'), tmpdir()));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('custos.mjs runs --help when invoked through a file symlink', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-file-symlink-'));
  try {
    const fileLink = join(dir, 'custos-link.mjs');
    try {
      symlinkSync(custosPath, fileLink, 'file');
    } catch (err) {
      if (err?.code === 'EPERM' || err?.code === 'EACCES') {
        t.skip(`symlinks are not permitted in this environment (${err.code})`);
        return;
      }
      throw err;
    }

    assertMatchesDirectHelp(runCli(['--help'], fileLink, tmpdir()));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importing custos.mjs from another module does not execute the CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-import-'));
  try {
    const importer = join(dir, 'importer.mjs');
    writeFileSync(
      importer,
      `import { parseArgs } from ${JSON.stringify(custosUrl)};\nprocess.stdout.write(typeof parseArgs);\n`,
    );
    const res = runCli(['--help'], importer);
    assert.equal(res.status, 0);
    assert.equal(res.stderr, '');
    assert.equal(res.stdout, 'function');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importing custos.mjs with missing or nonexistent argv[1] does not throw or execute', () => {
  const code = `import { parseArgs } from ${JSON.stringify(custosUrl)}; process.stdout.write(typeof parseArgs);`;

  const withoutArgv1 = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(withoutArgv1.status, 0);
  assert.equal(withoutArgv1.stderr, '');
  assert.equal(withoutArgv1.stdout, 'function');

  const missingArgv1 = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', code, 'nonexistent-entry', '--help'],
    { encoding: 'utf8' },
  );
  assert.equal(missingArgv1.status, 0);
  assert.equal(missingArgv1.stderr, '');
  assert.equal(missingArgv1.stdout, 'function');
});
