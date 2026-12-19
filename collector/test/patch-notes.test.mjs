import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const versions = (name) => [...readFileSync(new URL('../../' + name, import.meta.url), 'utf8').matchAll(/^## \[?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);

test('every released version has patch notes', () => {
  const released = versions('CHANGELOG.md');
  assert.ok(released.length > 0);
  const missing = released.filter((v) => !versions('PATCH_NOTES.md').includes(v));
  assert.deepEqual(missing, [], 'add an entry to PATCH_NOTES.md (see "Releases" in AGENTS.md)');
});
