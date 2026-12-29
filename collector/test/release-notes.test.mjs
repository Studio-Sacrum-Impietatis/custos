import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseBody } from '../../scripts/release-notes.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const scriptPath = fileURLToPath(new URL('../../scripts/release-notes.mjs', import.meta.url));

function runCli(args, input = '', cwd = undefined, entryPath = scriptPath) {
  return spawnSync(process.execPath, [entryPath, ...args], {
    input,
    cwd,
    encoding: 'utf8',
  });
}

test('extracts exact version section without matching superstrings', () => {
  const notes = [
    '# Patch notes',
    '',
    '## 0.1.10',
    '',
    '### wrong ten',
    '',
    '## 10.1.1',
    '',
    '### wrong major',
    '',
    '## 0.1.1',
    '',
    '### exact match',
    '',
    '## 0.1.0',
    '',
    '### older',
  ].join('\n');
  const body = '## [0.1.1](https://example.com/compare/v0.1.0...v0.1.1) (2026-12-19)\n\n* fix\n';

  assert.equal(
    releaseBody(notes, 'v0.1.1', body),
    '### exact match\n\n---\n\n## [0.1.1](https://example.com/compare/v0.1.0...v0.1.1) (2026-12-19)\n\n* fix\n',
  );
  assert.equal(releaseBody(notes, '0.1.1', body), releaseBody(notes, 'v0.1.1', body));
});

test('keeps multiple ### headings inside a section and stops only at ## ', () => {
  const notes = [
    '## 0.3.0',
    '',
    '### Korean title',
    '',
    '- item 1',
    '',
    '### English title',
    '',
    '- item 2',
    '',
    '### Third heading',
    '',
    '- item 3',
    '',
    '## 0.2.0',
    '',
    '### Previous',
  ].join('\n');
  const body = '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n';

  assert.equal(
    releaseBody(notes, '0.3.0', body),
    [
      '### Korean title',
      '',
      '- item 1',
      '',
      '### English title',
      '',
      '- item 2',
      '',
      '### Third heading',
      '',
      '- item 3',
      '',
      '---',
      '',
      '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)',
      '',
    ].join('\n'),
  );
});

test('reads the last version section through the end of the file', () => {
  const notes = [
    '## 0.2.0',
    '',
    '### newer',
    '',
    '## 0.1.0',
    '',
    '### first Korean',
    '',
    '### first English',
    '',
    '- line',
    '',
    '',
  ].join('\n');
  const body = '## 0.1.0 (2026-12-19)\n\n* init';

  assert.equal(
    releaseBody(notes, 'v0.1.0', body),
    '### first Korean\n\n### first English\n\n- line\n\n---\n\n## 0.1.0 (2026-12-19)\n\n* init',
  );
});

test('preserves literal $& and $1 characters in patch notes', () => {
  const notes = '## 0.3.0\n\n### Price $& and $1 and $` and $\'\n\n- keep $& $1\n';
  const body = '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n';

  assert.equal(
    releaseBody(notes, '0.3.0', body),
    '### Price $& and $1 and $` and $\'\n\n- keep $& $1\n\n---\n\n## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n',
  );
});

test('normalizes CRLF line endings in patch notes and release body to LF', () => {
  const notes = '## 0.3.0\r\n\r\n### title\r\n\r\n- item\r\n\r\n## 0.2.0\r\nold\r\n';
  const body = '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\r\n\r\n* feat\r\n';
  const out = releaseBody(notes, 'v0.3.0', body);

  assert.equal(out.includes('\r'), false);
  assert.equal(
    out,
    '### title\n\n- item\n\n---\n\n## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n\n* feat\n',
  );
});

test('is idempotent and replaces existing text before the version heading', () => {
  const notes = '## 0.3.0\n\n### updated\n\n- new line\n';
  const oldNotes = '## 0.3.0\n\n### old\n\n- old line\n';
  const body = '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n\n* feat\n';

  const first = releaseBody(oldNotes, 'v0.3.0', body);
  const second = releaseBody(oldNotes, 'v0.3.0', first);
  const updated = releaseBody(notes, 'v0.3.0', first);

  assert.equal(second, first);
  assert.equal(
    updated,
    '### updated\n\n- new line\n\n---\n\n## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n\n* feat\n',
  );
});

test('ignores non-matching superstring version headings in release body', () => {
  const notes = '## 0.1.1\n\n### note\n';
  const body = '## [0.1.10](https://example.com/compare/v0.1.9...v0.1.10) (2026-12-20)\n';
  assert.throws(() => releaseBody(notes, '0.1.1', body), /0\.1\.1/);
});

test('fails on missing or empty patch notes section', () => {
  const body = '## [0.3.0](https://example.com/compare/v0.2.0...v0.3.0) (2026-12-24)\n';
  assert.throws(() => releaseBody('## 0.2.0\n\n### old\n', '0.3.0', body), /not found/);
  assert.throws(() => releaseBody('## 0.3.0\n\n   \n\n## 0.2.0\n\n### old\n', '0.3.0', body), /empty/);
  assert.throws(() => releaseBody('## 0.3.0', '0.3.0', body), /empty/);

  const missingCli = runCli(['v9.9.9'], '## [9.9.9](https://example.com) (2026-12-29)\n');
  assert.equal(missingCli.status, 1);
  assert.equal(missingCli.stdout, '');
  assert.match(missingCli.stderr, /9\.9\.9/);
});

test('fails on missing release heading including empty body', () => {
  const notes = '## 0.3.0\n\n### note\n';
  assert.throws(() => releaseBody(notes, '0.3.0', ''), /heading not found/);
  assert.throws(() => releaseBody(notes, '0.3.0', '## [0.2.0](https://example.com) (2026-12-24)\n'), /heading not found/);

  for (const input of ['', '## [0.2.0](https://example.com) (2026-12-24)\n']) {
    const res = runCli(['v0.3.0'], input);
    assert.equal(res.status, 1);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /0\.3\.0/);
  }
});

test('fails on missing or malformed version tags', () => {
  const notes = '## 0.3.0\n\n### note\n';
  const body = '## [0.3.0](https://example.com) (2026-12-24)\n';
  for (const bad of ['', undefined, 'v0.3', '0.3', 'v0.3.0-rc.1', 'vv0.3.0']) {
    assert.throws(() => releaseBody(notes, bad, body));
  }

  for (const args of [[], ['v0.3'], ['0.3'], ['v0.3.0', 'extra']]) {
    const res = runCli(args, body);
    assert.equal(res.status, 1);
    assert.equal(res.stdout, '');
    assert.ok(res.stderr.trim().length > 0);
  }
});

test('CLI reads PATCH_NOTES.md relative to the script from another working directory', () => {
  const body = '## [0.3.0](https://github.com/Studio-Sacrum-Impietatis/custos/compare/v0.2.0...v0.3.0) (2026-12-24)\n';
  const fromRepo = runCli(['v0.3.0'], body);
  const fromTmp = runCli(['0.3.0'], body, tmpdir());

  assert.equal(fromRepo.status, 0);
  assert.equal(fromTmp.status, 0);
  assert.equal(fromRepo.stderr, '');
  assert.equal(fromTmp.stderr, '');
  assert.equal(fromTmp.stdout, fromRepo.stdout);
  assert.match(fromTmp.stdout, /\n\n---\n\n## \[0\.3\.0\]/);
});

test('CLI runs when invoked through a directory or file symlink', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'custos-release-notes-'));
  try {
    const repoLink = join(dir, 'repo-link');
    const fileLink = join(dir, 'release-notes-link.mjs');
    try {
      symlinkSync(repoRoot, repoLink, 'dir');
      symlinkSync(scriptPath, fileLink, 'file');
    } catch (err) {
      if (err?.code === 'EPERM' || err?.code === 'EACCES') {
        t.skip(`symlinks are not permitted in this environment (${err.code})`);
        return;
      }
      throw err;
    }

    const body = '## [0.3.0](https://github.com/Studio-Sacrum-Impietatis/custos/compare/v0.2.0...v0.3.0) (2026-12-24)\n';
    const direct = runCli(['v0.3.0'], body);
    const viaDirLink = runCli(['v0.3.0'], body, tmpdir(), join(repoLink, 'scripts', 'release-notes.mjs'));
    const viaFileLink = runCli(['v0.3.0'], body, tmpdir(), fileLink);

    assert.equal(direct.status, 0);
    for (const res of [viaDirLink, viaFileLink]) {
      assert.equal(res.status, 0);
      assert.equal(res.stderr, '');
      assert.equal(res.stdout, direct.stdout);
      assert.match(res.stdout, /\n\n---\n\n## \[0\.3\.0\]/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importing release-notes.mjs does not run the CLI even with a synthetic argv[1]', () => {
  const moduleUrl = new URL('../../scripts/release-notes.mjs', import.meta.url).href;
  const res = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { releaseBody } from ${JSON.stringify(moduleUrl)}; process.stdout.write(typeof releaseBody);`,
      'nonexistent-entry',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');
  assert.equal(res.stdout, 'function');
});
