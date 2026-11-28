<div align="center">

# stuckmap

**Find where AI coding agents get stuck in your codebase — and fix it.**

stuckmap reads the Claude Code and Codex session logs already on your machine,
ranks the files where agents keep failing, and turns that evidence into
AGENTS.md notes you can prove helped.

[![CI](https://github.com/YuY-QK/stuckmap/actions/workflows/ci.yml/badge.svg)](https://github.com/YuY-QK/stuckmap/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/stuckmap)](https://www.npmjs.com/package/stuckmap)
![100% local](https://img.shields.io/badge/data-100%25%20local-2ea44f)
![license](https://img.shields.io/badge/license-MIT-blue)

[中文说明](README.zh-CN.md)

![stuckmap report](docs/images/demo.gif)

<sub>Demo built from synthetic logs (`pnpm demo`). Your report comes from your own sessions.</sub>

</div>

```bash
npx stuckmap            # in any repo you've used Claude Code or Codex in
```

🔒 **Nothing leaves your machine.** stuckmap reads local logs, makes no network
requests, has no telemetry, and redacts secrets, emails and private IPs from
everything it stores or shows.

## Why

You already know the feeling: some modules the agent nails, others it fumbles
every time — the edit "can't find the text to replace", the tests fail the same
way three times, you type *"no, that's wrong"* again. That evidence is sitting in
your session logs. stuckmap turns it into a map.

**Where agents get stuck is where your codebase holds knowledge that isn't
written down** — and new teammates usually stumble in exactly the same places.

## What you get

```text
$ npx stuckmap
stuckmap scan · ~/code/my-app · since 2026-08-30 · 412 episodes (Claude Code 318, Codex 94)
Repo Friction Index (RFI): 2.31

#  File                         Score  Episodes  Top signals
1  src/billing/proration.ts       9.4        11  human correction ×6, edit thrash ×4
2  src/db/migrations/runner.ts    7.8         8  command failed ×9, failed edit ×3
3  packages/ui/theme/tokens.ts    6.1        14  search flail ×12
```
<sub>Example output.</sub>

| Command | What it does |
|---|---|
| `stuckmap` / `scan` | Rank the files where agents got stuck |
| `stuckmap show <file>` | Every incident for a file: the task, what failed, what you said |
| `stuckmap report --open` | One offline HTML file: heatmap, ranking, trend, evidence drawer |
| `stuckmap docs` | Draft AGENTS.md / CLAUDE.md notes from the evidence (dry run; `--write` to apply) |
| `stuckmap compare` | Friction before vs. after the notes were added |
| `stuckmap card` | A shareable 1200×630 image (`--anonymize` for private repos) |
| `stuckmap sources` | Which logs were found and which repos they cover |

All commands take `--since 30d`, `--agent claude-code,codex`, `--json`.

![share card](docs/images/card.png)

## How it works

1. **Read** each agent's logs and normalize them into one event model
   (Claude Code: `~/.claude/projects`; Codex: `~/.codex/sessions`).
2. **Split** sessions into *episodes*: one human prompt and everything the agent
   did until the next one.
3. **Detect** eight deterministic stuck signals per episode — failed edits, edit
   thrash and reverts, searching around before finding a file, failing commands
   (blamed on the files in the stack trace), your corrections and interrupts,
   denied actions, abandoned work. No LLM involved; every point is traceable to
   evidence. Details: [docs/signals.md](docs/signals.md).
4. **Score** each file by friction per episode that touched it, smoothed toward
   the repo average so files seen once don't top the list by accident.

Agents delete old transcripts (Claude Code keeps about 30 days by default), so each
scan also saves what it found — redacted and truncated — to `~/.cache/stuckmap`.

## From evidence to better agent instructions

```bash
stuckmap docs            # preview notes for the 5 most-stuck files
stuckmap docs --write    # write them into AGENTS.md (or CLAUDE.md, or --nested)
# …keep working for a couple of weeks…
stuckmap compare         # did the notes help?
```

`docs` hands the redacted evidence to a model and requires every note to cite the
incidents it is based on — uncited notes are dropped, so generic advice can't get
in. stuckmap holds no API key; it uses a CLI you already have:

| `--llm` | Runs |
|---|---|
| `claude-cli` (default) | `claude -p` in an empty temp directory |
| `codex-cli` | `codex exec --sandbox read-only` |
| `none` | writes the prompt to a file — answer it with any model, then `--response answer.json` |

Notes live in a marked block, so re-running only replaces stuckmap's part.

**As an agent skill:** copy [`skills/stuckmap`](skills/stuckmap/SKILL.md) into your
skills folder and ask your agent *"where do agents get stuck in this repo?"* — it can
run stuckmap and write the notes itself.

## Configuration

Optional `stuckmap.config.json` at the repo root:

```json
{
  "since": "90d",
  "weights": { "human_correction": 6 },
  "disable": ["abandon"],
  "ignore": ["generated/**", "*.snap"],
  "lexicon": { "correction": ["跑不起来"] },
  "minExposure": 2
}
```

## Supported agents

- [x] Claude Code
- [x] Codex CLI
- [ ] Gemini CLI, OpenCode, Cursor, DeepSeek Harness — [adapters welcome](CONTRIBUTING.md)

## FAQ

**Does it upload my code or logs?** No. It reads files locally. The only time anything
leaves is `stuckmap docs` with `--llm claude-cli`/`codex-cli`, which passes redacted
excerpts to the CLI you chose — the same tool you already send your code to.

**Is the score scientific?** It's a transparent heuristic: every signal is a simple rule,
weights are configurable, and `show` / the report let you check each point against the
raw evidence. `compare` exists so you can measure, not trust.

**My agent's log format changed and stuckmap misses things.** Please open an issue with
`stuckmap sources` output and the agent version (never attach real logs).

## Development

```bash
pnpm install && pnpm test && pnpm build
pnpm dev -- scan --since all     # run from source
pnpm demo                        # regenerate the demo assets from synthetic logs
```

Design notes: [docs/design.md](docs/design.md) (Chinese) · Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## License

MIT
