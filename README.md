# stuckmap

> **Find where AI coding agents get stuck in your codebase — and fix it.**
>
> 从本地 AI 编程 Agent（Claude Code / Codex …）的会话日志中，找出代码库里让 Agent 反复卡住的文件，生成热力图与针对性的 AGENTS.md / CLAUDE.md 说明，并用数据验证效果。

🔒 **100% local.** stuckmap only reads the logs already on your machine. Nothing is uploaded.

> 🚧 Early development (milestone M3). Design: [docs/design.md](docs/design.md) · Signals: [docs/signals.md](docs/signals.md)

## Usage

```bash
pnpm install && pnpm build
node dist/cli.js                      # = scan: rank stuck files in this repo (last 90 days)
node dist/cli.js scan --since all --top 10
node dist/cli.js show src/billing.ts  # every incident, with evidence
node dist/cli.js report --open        # offline HTML heatmap (single file, no network)
node dist/cli.js docs                 # draft AGENTS.md notes from the evidence (dry run)
node dist/cli.js docs --write         # …and write them
node dist/cli.js sources --all-repos  # which logs were found, which repos they cover
```

Example output:

```
stuckmap scan · /home/me/my-app · since 2026-08-30 · 412 episodes (Claude Code 412)
Repo Friction Index (RFI): 2.31

#  File                         Score  Episodes  Top signals
1  src/billing/proration.ts       9.4        11  human correction ×6, edit thrash ×4
2  src/db/migrations/runner.ts    7.8         8  command failed ×9, failed edit ×3
3  packages/ui/theme/tokens.ts    6.1        14  search flail ×12
```

Every scan also saves what it found (redacted, truncated) to `~/.cache/stuckmap`,
so history survives when agents clean up old transcripts. `--no-cache` disables this.

## Turn evidence into AGENTS.md notes

`stuckmap docs` takes the most-stuck files, packs their (redacted) incidents —
what the agent was asked, what failed, what you said — and asks a model to write
a few specific notes per file. Every note must cite the incidents it is based
on; uncited notes are dropped. Notes go into a marked block in `AGENTS.md`
(or `CLAUDE.md`, or next to each file with `--nested`), so re-running only
replaces stuckmap's block.

stuckmap holds no API key. It uses an agent CLI you already have:

| `--llm` | What runs |
|---|---|
| `claude-cli` (default) | `claude -p`, in an empty temp directory |
| `codex-cli` | `codex exec --sandbox read-only` |
| `none` | writes the prompt to a file; answer it with any model (or let your agent do it), then `stuckmap docs --response answer.json` |

It is a dry run until you add `--write`.

**Agent skill:** `skills/stuckmap/SKILL.md` lets Claude Code or Codex run stuckmap
for you ("where do agents get stuck in this repo?") and write the notes itself
via `--llm none` / `--response`.

## HTML report

`stuckmap report` writes one self-contained HTML file: a treemap where area is
lines of code and color is friction, a ranking, a weekly trend, and a drawer with
every incident's evidence plus a "Copy as AGENTS.md note" button. Filters for
agent and time window re-score in the browser. It makes no network requests;
`--no-excerpts` leaves out all prompt and error text.

![stuckmap report (synthetic demo data)](docs/images/report.png)

<sub>Screenshot built from synthetic logs for illustration.</sub>

## Roadmap

| Milestone | What |
|---|---|
| **M0** ✅ | Unified event model, Claude Code adapter, repo matching, `sources` |
| **M1** ✅ | Episodes, 8 stuck signals, scoring, `scan` / `show`, history cache, redaction |
| **M2** ✅ | Offline HTML heatmap report |
| **M3** ✅ | Codex adapter, `docs` — AGENTS.md / CLAUDE.md notes from evidence, agent skill |
| M4 | `compare` (before/after), share card, public demo report |

## Supported agents

- [x] Claude Code (`~/.claude/projects`)
- [x] Codex CLI (`~/.codex/sessions`, `archived_sessions`)
- [ ] Gemini CLI, OpenCode, Cursor, DeepSeek Harness — later

## License

MIT
