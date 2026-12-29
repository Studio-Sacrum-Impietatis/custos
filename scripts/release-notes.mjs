import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function parseVersion(tag) {
  if (typeof tag !== 'string' || !tag) throw new Error('version tag is required');
  const match = /^v?(\d+\.\d+\.\d+)$/.exec(tag);
  if (!match) throw new Error(`invalid version tag: ${tag}`);
  return match[1];
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n');
}

export function releaseBody(patchNotes, version, body) {
  const ver = parseVersion(version);
  const escaped = ver.replace(/\./g, '\\.');

  const notes = normalizeNewlines(String(patchNotes ?? ''));
  const headingMatch = new RegExp(`^## ${escaped}[ \\t]*(?:\\n|$)`, 'm').exec(notes);
  if (!headingMatch) throw new Error(`patch notes section not found for ${ver}`);

  const after = notes.slice(headingMatch.index + headingMatch[0].length);
  const nextHeading = after.search(/^## /m);
  const rawSection = nextHeading === -1 ? after : after.slice(0, nextHeading);
  const section = rawSection.replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '');
  if (!section.trim()) throw new Error(`patch notes section is empty for ${ver}`);

  const input = normalizeNewlines(String(body ?? ''));
  const bodyMatch = new RegExp(`^## (?:\\[${escaped}\\]\\(|${escaped} \\()`, 'm').exec(input);
  if (!bodyMatch) throw new Error(`release heading not found for ${ver}`);

  return section + '\n\n---\n\n' + input.slice(bodyMatch.index);
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  if (process.argv.length !== 3) throw new Error('usage: node scripts/release-notes.mjs <version>');
  const version = parseVersion(process.argv[2]);
  const patchNotes = readFileSync(new URL('../PATCH_NOTES.md', import.meta.url), 'utf8');
  const body = await readStdin();
  process.stdout.write(releaseBody(patchNotes, version, body));
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
    process.exitCode = 1;
  });
}
