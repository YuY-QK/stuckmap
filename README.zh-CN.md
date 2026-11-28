<div align="center">

# stuckmap

**找出 AI 编程 Agent 在你代码库里反复卡住的地方，然后修好它。**

stuckmap 读取你电脑上已有的 Claude Code / Codex 会话日志，给 Agent 最容易出错的文件排名，
再把这些证据变成能写进 AGENTS.md 的说明，并且用数据验证说明是否真的有用。

[English](README.md)

![stuckmap 报告](docs/images/demo.gif)

<sub>演示用的是模拟日志（`pnpm demo` 生成）。你的报告来自你自己的会话。</sub>

</div>

```bash
npx stuckmap            # 在任何用过 Claude Code 或 Codex 的仓库里运行
```

🔒 **数据不出本机。** 只读本地日志，不联网、无遥测；存储和展示的内容都会脱敏（密钥、邮箱、内网 IP、home 路径）。

## 为什么需要它

用 Agent 写代码的人都有这种感觉：有些模块 Agent 一次就对，有些模块它每次都翻车——
"找不到要替换的文本"、同一个测试连挂三次、你又一次打出"不对"。
这些证据都躺在会话日志里，stuckmap 把它们变成一张地图。

**Agent 卡住的地方，就是代码库里隐性知识最多的地方**——新同事大概率也会卡在同样的位置。

## 命令一览

| 命令 | 作用 |
|---|---|
| `stuckmap` / `scan` | 给 Agent 卡住的文件排名 |
| `stuckmap show <文件>` | 某个文件的每一次卡点：当时的任务、什么失败了、你说了什么 |
| `stuckmap report --open` | 一个离线 HTML：热力图、排行、趋势、证据详情 |
| `stuckmap docs` | 根据证据起草 AGENTS.md / CLAUDE.md 说明（默认只预览，`--write` 写入） |
| `stuckmap compare` | 加说明前后的卡点对比 |
| `stuckmap card` | 生成 1200×630 分享图（私有仓库用 `--anonymize`） |
| `stuckmap sources` | 找到了哪些日志、涉及哪些仓库 |

所有命令都支持 `--since 30d`、`--agent claude-code,codex`、`--json`。

## 工作原理

1. **读取**各家 Agent 的日志并统一成同一种事件格式。
2. **切分**成"回合"：一条人类提问加上 Agent 到下一条提问之前做的所有事。
3. **识别** 8 种卡点信号：编辑落空、反复改/改回去、找了半天才找到文件、命令失败（按报错堆栈归因到文件）、你的纠正和打断、被拒绝的操作、放弃。全部是确定性规则，不用大模型，每一分都能追溯到证据。详见 [docs/signals.md](docs/signals.md)。
4. **打分**：按"每个碰过该文件的回合平均卡多少"计算，并向全仓库平均值平滑，避免偶然一次失败就排第一。

Claude Code 默认只保留约 30 天日志，所以每次扫描都会把结果（脱敏、截断后）存到 `~/.cache/stuckmap`，历史不会丢。

## 从证据到更好的 Agent 说明

```bash
stuckmap docs            # 预览最卡的 5 个文件的说明
stuckmap docs --write    # 写入 AGENTS.md（或 CLAUDE.md，或用 --nested 写到文件所在目录）
# ……继续正常干活一两周……
stuckmap compare         # 说明有没有用？
```

`docs` 把脱敏后的证据交给模型，并要求每条说明都必须注明依据了哪几次卡点；没有依据的说明会被丢掉。
stuckmap 不需要 API Key，直接用你已有的 CLI：`claude -p`（默认）、`codex exec`，或者 `--llm none` 把提示词写到文件里，交给任意模型回答后用 `--response` 写回。

**作为 Agent Skill 使用：** 把 [`skills/stuckmap`](skills/stuckmap/SKILL.md) 放进你的 skills 目录，
然后问 Agent"这个仓库哪里最卡？"，它会自己跑 stuckmap 并写说明。

## 支持的 Agent

- [x] Claude Code
- [x] Codex CLI
- [ ] Gemini CLI、OpenCode、Cursor、DeepSeek Harness —— [欢迎贡献 adapter](CONTRIBUTING.md)

## 开发

```bash
pnpm install && pnpm test && pnpm build
pnpm dev -- scan --since all
```

设计文档：[docs/design.md](docs/design.md) · 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)

## 许可证

MIT
