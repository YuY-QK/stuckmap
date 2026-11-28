# stuckmap — notes for coding agents

stuckmap reads local AI-agent session logs (Claude Code first, Codex next) and
ranks the files where agents got stuck. Full design: `docs/design.md`.

## Commands

- `pnpm install` — install deps (Node ≥ 20, pnpm 10)
- `pnpm test` — vitest, fixture-driven
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm build` — bundles `src/cli.ts` to `dist/cli.js` with tsup
- `pnpm dev -- sources --all-repos` — run the CLI from source
- `pnpm demo` — regenerate `examples/demo-report.html` and `docs/images/*` from synthetic logs (`scripts/make-demo.ts`)

## Layout

- `src/core/schema.ts` — the unified event model. Adapters produce it; nothing downstream reads raw logs.
- `src/adapters/` — one file per agent (`claude-code.ts`, `codex.ts`); `shell.ts` classifies shell commands (reads/searches/tests) for agents that work through the shell.
- `src/core/repo.ts` — maps working directories to repositories (worktrees collapse onto the main repo).
- `src/commands/` — one module per CLI command; keep logic in pure functions so tests can call them directly.
- `src/docs/` — `stuckmap docs`: evidence packs, the prompt and strict answer parsing, CLI model backends, and the marker-based AGENTS.md writer.
- `skills/stuckmap/SKILL.md` — agent skill shipped with the repo (and in the npm package).
- Releases: bump `version` in package.json, update CHANGELOG.md, push tag `vX.Y.Z`; `.github/workflows/release.yml` publishes to npm. `docs/launch.md` is the launch checklist.
- `src/scoring/core.ts` — pure scoring math shared by the CLI and the browser report. Keep it free of Node imports.
- `src/report/` — the HTML report: `data.ts` (embedded data format), `template.ts`/`styles.ts`, and `app.ts` (browser code, bundled to `dist/report-app.js`; bundled on the fly with esbuild when running from source).
- `fixtures/` — **synthetic** logs that mirror the real formats. Per agent, one directory per fixture set (`fixtures/claude-code/{basic,friction}`, `fixtures/codex/friction`); `setupClaudeHome(set)` installs them; `__REPO__` / `__OTHER__` are replaced by temp paths in `test/helpers.ts`.

## Rules

- Never commit real session logs or anything copied from them. Fixtures are hand-written.
- No network access at runtime. `docs` only hands redacted evidence to a CLI the user chose with `--llm`; stuckmap itself never holds an API key.
- Adapters must tolerate unknown fields and malformed lines: count and skip, never crash.
- Every new adapter or signal ships with fixture-driven tests.
- Report code renders log-derived text with `textContent` only, never `innerHTML`; embedded JSON goes through `safeJson`.
