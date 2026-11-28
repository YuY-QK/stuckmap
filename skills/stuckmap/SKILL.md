---
name: stuckmap
description: Find the files in this repository where AI coding agents keep getting stuck (failed edits, failing commands, user corrections) using stuckmap, and turn that evidence into AGENTS.md / CLAUDE.md notes. Use when the user asks where agents struggle in this codebase, why the agent keeps failing in some module, or to improve the agent instructions file from real sessions.
---

# stuckmap

stuckmap reads the local Claude Code / Codex session logs on this machine and
ranks the files where agents got stuck. Everything runs locally.

Run it as `npx stuckmap` (or `node <path-to-stuckmap>/dist/cli.js` if it is not
installed from npm).

## Show where agents get stuck

1. Run `npx stuckmap scan --json --top 10` in the repository.
2. Summarize the top files for the user: score, episodes, and the main signals.
3. For a file the user cares about, run `npx stuckmap show <file>` and explain
   the incidents (what the agent tried, what failed, what the user said).
4. Offer `npx stuckmap report --open` for the interactive heatmap.

## Write AGENTS.md notes from the evidence

You can be the model that writes the notes, so no extra API key is needed:

1. Run `npx stuckmap docs --llm none --prompt-out <tmp>/stuckmap-prompt.md`.
2. Read that file and answer it exactly as it asks: JSON only, every note citing
   evidence ids, nothing the evidence doesn't support. Save the JSON to
   `<tmp>/stuckmap-answer.json`.
3. Run `npx stuckmap docs --response <tmp>/stuckmap-answer.json` and show the
   user the preview.
4. Only after the user agrees, run it again with `--write` (add `--nested` to put
   notes next to each file, `--target CLAUDE.md` to choose the file).

Do not edit the `<!-- stuckmap:begin -->` … `<!-- stuckmap:end -->` block by
hand; regenerate it instead.
