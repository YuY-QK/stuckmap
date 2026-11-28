# stuckmap

> **Find where AI coding agents get stuck in your codebase — and fix it.**
>
> 从本地 AI 编程 Agent（Claude Code / Codex …）的会话日志中，找出代码库里让 Agent 反复卡住的文件，生成热力图与针对性的 AGENTS.md / CLAUDE.md 说明，并用数据验证效果。

🔒 **100% local.** stuckmap only reads the logs already on your machine. Nothing is uploaded.

> 🚧 Early development (milestone M0). The design is in [docs/design.md](docs/design.md).

## What works today

```bash
pnpm install && pnpm build
node dist/cli.js sources              # agent logs found + sessions in this repo
node dist/cli.js sources --all-repos  # every repository your agents worked in
node dist/cli.js sources --since 30d --json
```

Example output:

```
stuckmap sources · /home/me/my-app

Agent        Log files  Sessions  Sub-agents  In this repo  Episodes  Time range
Claude Code         42        38           6            11       127  2026-09-02 → 2026-11-28
```

## Roadmap

| Milestone | What |
|---|---|
| **M0** ✅ | Unified event model, Claude Code adapter, repo matching, `sources` |
| M1 | Episodes, stuck signals (failed edits, edit thrash, test failures, human corrections…), `scan` |
| M2 | Offline HTML heatmap report |
| M3 | Codex adapter, `docs` — generate AGENTS.md / CLAUDE.md notes from evidence |
| M4 | `compare` (before/after), share card, public demo report |

## Supported agents

- [x] Claude Code (`~/.claude/projects`)
- [ ] Codex CLI (`~/.codex/sessions`) — M3
- [ ] Gemini CLI, OpenCode, Cursor, DeepSeek Harness — later

## License

MIT
