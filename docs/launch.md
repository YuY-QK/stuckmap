# Launch checklist

## Before launch (needs you)

- [ ] **Dogfood on real repos.** Run `npx stuckmap` (or `node dist/cli.js`) in 2–3 repos you use
      Claude Code / Codex in. Is the top 10 right? Note false positives → open issues / tune rules.
- [ ] **Try `docs` for real** with `--llm claude-cli` and `--llm codex-cli` (flags were only tested
      against fake CLIs), then `--write` in one repo.
- [ ] **Check Codex parsing** on your own rollouts: `stuckmap scan --agent codex`.
- [ ] **Real screenshot (optional, best for the post):** a report/card from a public repo of yours
      (`stuckmap card` / `--anonymize` for private ones). Replace the synthetic demo if you like.
- [ ] **npm:** create an npm access token → repo Settings → Secrets → `NPM_TOKEN`.
      Then `git tag v0.1.0 && git push origin v0.1.0` — the Release workflow tests, publishes, and
      creates the GitHub release. Check `npx stuckmap@latest --version`.
- [ ] Repo settings: description, topics (`claude-code`, `codex`, `ai-agents`, `agents-md`,
      `developer-tools`, `cli`), social preview image = `docs/images/card.png`.
- [ ] Open 3–5 `good first issue`s: Gemini CLI adapter, OpenCode adapter, Cursor adapter,
      a new signal idea, Windows path testing.

## Launch day (Tue–Thu, ~21:00 Beijing = US morning)

Post everywhere within ~2 hours so stars cluster (that's what GitHub Trending rewards).
Reply to every comment for the first 48 hours.

### Hacker News — Show HN

> **Show HN: Stuckmap – find where AI coding agents get stuck in your codebase**
>
> I use Claude Code and Codex daily and noticed the same modules trip them up again and again:
> edits that "can't find the text to replace", the same test failing three times, me typing
> "no, that's wrong". All of that is already in the local session logs.
>
> stuckmap reads those logs (nothing leaves your machine), splits sessions into episodes, and
> detects stuck signals — failed edits, edit/revert thrash, failing commands blamed via stack
> traces, user corrections and interrupts — then ranks files by friction per episode.
>
> It can also draft AGENTS.md notes from the evidence (each note must cite incidents, using the
> `claude`/`codex` CLI you already have) and `compare` friction before/after, so you can check
> whether the notes helped.
>
> `npx stuckmap` in any repo you've used Claude Code or Codex in. MIT. Feedback on the signals
> very welcome — they're simple rules, documented in docs/signals.md.

### X / Twitter thread

1. Where do AI coding agents get stuck in *your* codebase? Your session logs already know.
   I built stuckmap: `npx stuckmap` → a heatmap of the files where Claude Code / Codex keep failing. 100% local. [GIF]
2. It finds 8 kinds of stuck: failed edits, edit→revert thrash, searching around, failing tests
   (blamed via stack traces), you saying "no, wrong", interrupts, denied actions, abandoned work.
3. Then `stuckmap docs` turns the evidence into AGENTS.md notes — every note must cite real incidents,
   so no "write clean code" fluff. Uses the claude/codex CLI you already have, no API key.
4. And `stuckmap compare` shows friction before vs. after the notes. Measure, don't guess.
5. MIT, contributions welcome (Gemini CLI / Cursor adapters next): github.com/YuY-QK/stuckmap

### Reddit

r/ClaudeAI, r/ChatGPTCoding, r/OpenAI (Codex) — same story, lead with the GIF, ask for feedback on
signals. Follow each sub's self-promotion rules.

### 中文社区（V2EX 分享创造 / 掘金 / 即刻 / 小红书）

> **做了个小工具：找出 AI Agent 在你代码库里最"卡"的文件**
>
> 天天用 Claude Code / Codex，发现有些模块 Agent 一碰就翻车：编辑找不到要替换的文本、同一个测试连挂三次、
> 我又一次打出"不对"。这些其实都记录在本地会话日志里。
>
> stuckmap 读这些日志（完全本地，不上传），识别 8 种卡点信号，按"每次碰这个文件平均卡多少"给文件排名，
> 生成离线热力图报告；还能根据证据自动写 AGENTS.md 说明（每条必须引用真实卡点，直接用你已有的 claude/codex CLI，
> 不需要 API Key），并用 `compare` 对比加说明前后的效果。
>
> `npx stuckmap` 即可，MIT 开源：github.com/YuY-QK/stuckmap ，欢迎提意见 / 贡献其他 Agent 的适配。

小红书：发分享卡片图 + "我的仓库里最折磨 AI 的 5 个文件"。

### Lists

PRs to awesome-claude-code, awesome-codex / awesome-ai-agents style lists after launch day.

## After launch

- Ship a 0.1.x within a week with fixes from feedback (keeps the repo active on Trending).
- Collect anonymized cards people share; a "most stuck file" thread is good follow-up content.
- Next features by demand: more adapters, function-level attribution (tree-sitter), team merge of
  exported JSON, a GitHub Action.
