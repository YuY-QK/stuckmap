# Changelog

## 0.1.0 — first release

- `scan` / `show`: rank the files where agents got stuck, with the evidence for every incident
- 8 deterministic stuck signals (failed edits, edit thrash/reverts, search flail, failing commands, human corrections and interrupts, denied actions, abandoned work) and a Bayesian-smoothed per-file score
- Adapters for Claude Code (`~/.claude/projects`) and Codex CLI (`~/.codex/sessions`)
- `report`: one offline HTML file — treemap heatmap, ranking, weekly trend, incident drawer, filters
- `docs`: turn the evidence into cited AGENTS.md / CLAUDE.md notes via `claude -p`, `codex exec`, or any model (`--llm none`)
- `compare`: friction before vs. after notes were added
- `card`: shareable 1200×630 PNG/SVG, optionally anonymized
- History cache that survives agents deleting old transcripts; redaction of secrets, emails, private IPs and home paths everywhere
- Agent skill (`skills/stuckmap/SKILL.md`)
