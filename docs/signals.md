# Stuck signals

Every signal is a deterministic rule over one **episode** (one human prompt and
everything the agent did until the next prompt). Each hit is an *incident* with
`units`; its friction is `units × weight`. Weights live in config, so changing
them never requires re-reading logs. Disabled signals are still recorded (and
cached) — they just weigh 0.

| id | weight | fires when | blamed file(s) | units |
|---|---|---|---|---|
| `edit_miss` | 3 | an edit/write fails (e.g. text to replace not found). Denials, interrupts and Claude Code's "read it first" guard don't count | the edited file | 1 |
| `edit_thrash` | 1 | a file gets ≥ 3 successful edits in one episode | that file | edits − 2 |
| `edit_revert` | 4 | an edit restores text an earlier edit in the episode replaced | that file | 1 |
| `search_flail` | 1 | before the first edit of a file: ≥ `flailThreshold` (6) reads/searches, or ≥ 2 empty searches. Shell `cat`/`rg`/`grep`/`find`… count as lookups | the file finally edited | 1 |
| `shell_fail` | 2 | a shell/test command fails (not denied/interrupted) | repo files named in the error output (stack traces, compiler errors, test headers; max 5); otherwise the last file edited in the episode | 1, or 1.5 if the same error already happened in the episode; max 3 per file per episode |
| `human_correction` | 5 | the next prompt *starts* with a correction ("不对", "no,", "revert", "still failing"…), or the user interrupted after edits | files edited before the pushback | 1/√n each |
| `permission_denied` | 3 | the user refused a call on a file | that file | 1 |
| `abandon` | 2 | the next prompt gives up ("算了", "forget it", "different approach"…), or the session ended on two failures in a row | files edited in the episode (else touched) | 1/√n each |

Lexicons only look at the first 80 characters of the prompt. Add your own terms
in `stuckmap.config.json`:

```json
{
  "weights": { "human_correction": 6 },
  "disable": ["abandon"],
  "ignore": ["generated/**", "*.snap"],
  "lexicon": { "correction": ["跑不起来"], "abandon": ["先这样吧"] },
  "minExposure": 2,
  "alpha": 3,
  "flailThreshold": 6,
  "since": "90d"
}
```

## Scoring

```
raw(f)      = Σ units × weight
exposure(f) = episodes that touched f (or have an incident on it)
score(f)    = (raw + α·μ) / (exposure + α)       μ = repo friction per file touch
RFI         = total friction / episodes
```

Files with `exposure < minExposure` are hidden from the ranking (`--all` shows them).
