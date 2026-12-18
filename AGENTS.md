# AGENTS.md

- Layout: `collector/` (Node CLI, runs on the user's machine), `worker/` (Cloudflare Worker). See `ARCHITECTURE.md`.
- Tests: `cd worker && npm test`, `cd collector && npm test`. Node 24+ (latest LTS 26 recommended). No dependencies; keep it that way unless a maintainer agrees.
- Read usage only from official outputs of each tool. Never read or send account tokens, prompts or code.
- New AI tool: add `collector/providers/<name>.mjs`, register it in `custos.mjs`, add a parser test with a real (scrubbed) output sample, document it in `docs/PROVIDERS.md`.
- Config files have no comments; document settings in `docs/CONFIG.md`.
- Do not commit `worker/wrangler.toml`, `collector/custos.config.json`, tokens, account IDs or personal paths.
- Conventional commits.
