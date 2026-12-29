# AGENTS.md

- Layout: `collector/` (Node CLI, runs on the user's machine), `worker/` (Cloudflare Worker). See `ARCHITECTURE.md`.
- Tests: `cd worker && npm test`, `cd collector && npm test`. Node 24+ (latest LTS 26 recommended). No dependencies; keep it that way unless a maintainer agrees.
- Read usage only from official outputs of each tool. Never read or send account tokens, prompts or code.
- New AI tool: add `collector/providers/<name>.mjs`, register it in `custos.mjs`, add a parser test with a real (scrubbed) output sample, document it in `docs/PROVIDERS.md`.
- Config files have no comments; document settings in `docs/CONFIG.md`.
- Do not commit `worker/wrangler.toml`, `collector/custos.config.json`, tokens, account IDs or personal paths.
- Conventional commits. `release-please` turns them into the version, `CHANGELOG.md`, tag and GitHub Release; never edit versions or the changelog by hand. One version covers `collector/` and `worker/`. While below 1.0, `fix` bumps the patch and `feat` or a breaking change bumps the minor.
- Mark a change as breaking (`!`) when users must act on update: config keys, environment variables, the snapshot format, `/api/latest` or the MCP tools. Say what to do in the commit body.

## Releases

1. Before merging the release PR, add an entry for its version at the top of `PATCH_NOTES.md` in a small `docs(patch-notes)` PR:
   - `## X.Y.Z`, then one Korean and one English block, each with a short title and 2-6 lines.
   - Categories, in this order: 새 기능 / New, 개선 / Improvements, 버그 수정 / Bug fixes, 보안 / Security, 알려진 이슈 / Known issues. Link the PR numbers.
   - Write for users, friendly but true (Korean in 해요체): what they see, and what they must do after updating. Only what the release ships, no internal names. Write Korean and English separately, not word for word. No emoji.
2. Run both test suites on the release PR's head; its own CI may wait for approval. The collector tests fail when a released version has no entry.
3. Merging the release PR publishes the tag and the GitHub Release at once, so ask the maintainer first.
4. The `release-please` workflow puts the patch notes entry at the top of the GitHub Release, above the generated list. Check the published release. If that step failed, or the entry changed later, run `scripts/release-notes.mjs` on the release body and update it with `gh release edit`.
