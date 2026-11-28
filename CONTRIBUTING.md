# Contributing

Thanks for helping! Setup: Node ≥ 20 and pnpm 10, then `pnpm install && pnpm test`.
`AGENTS.md` describes the layout and the rules (it is also what coding agents read).

## Good first contributions

- **A new agent adapter** (Gemini CLI, OpenCode, Cursor, DeepSeek Harness, …): one file in
  `src/adapters/` that turns the agent's logs into the unified events in `src/core/schema.ts`.
  `claude-code.ts` and `codex.ts` are the references. Add hand-written, synthetic fixtures under
  `fixtures/<agent>/` and tests.
- **A new stuck signal**: a pure function of one episode in `src/signals/`, registered in
  `src/signals/index.ts`, with a default weight in `src/signals/types.ts`, documented in
  `docs/signals.md`, and unit tests (see `test/signals.test.ts`).
- **A log format change** in an agent we support: run `stuckmap sources` and open an issue with
  the agent version. Please never attach real session logs; describe the structure instead.

## Rules

- Never commit real session logs or anything copied from them.
- stuckmap makes no network requests on its own and holds no API keys.
- Text from logs is redacted before it is stored or shown; keep it that way.
