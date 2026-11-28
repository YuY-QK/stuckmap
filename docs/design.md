# stuckmap 设计方案：Agent 卡点热力图

> 状态：设计稿 v0.1（2026-11-27）
> 一句话：**从你本地的 AI 编程 Agent 会话日志里，找出代码库中让 Agent（以及大概率也让人）反复卡住的文件，画成热力图，并自动生成针对性的 AGENTS.md / CLAUDE.md 说明，再用数据验证说明是否真的有效。**

---

## 1. 定位

### 1.1 要解决的问题

- 用 Agent 写代码的人都有这种感觉：某些模块 Agent 一碰就出错、反复改、改完被你骂。但这种感觉**没有被量化**，也就无法有针对性地改进。
- 大家写 AGENTS.md / CLAUDE.md 时靠拍脑袋：写了一堆 Agent 本来就懂的东西，真正坑的地方反而没写。
- Agent 会话日志里其实记录了全部证据：哪次编辑失败、哪条命令报错、你哪句话在纠正它。这些数据现在**完全没人用**。

### 1.2 核心洞察

> **Agent 卡住的地方 = 代码库里隐性知识最多的地方。** 这是一种以前不存在的、新的代码质量信号。
> 人类新人大概率也会卡在同样的地方，所以它同时也是"新人入职难点图"。

### 1.3 目标用户

1. 重度使用 Claude Code / Codex 等 Agent 的个人开发者（首发核心用户）。
2. 团队技术负责人：想知道团队代码库哪里最需要文档或重构。
3. 开源维护者：想让贡献者（人和 Agent）更容易上手。

### 1.4 不做什么（Non-goals）

- 不做实时监控 / 不做云服务 / 不上传任何数据。
- 不做通用的 Agent 用量与费用统计（已有大量同类工具）。
- 不做会话跨 Agent 交接、记忆管理（已有 `deja-vu`、`baton` 等）。
- 第一版不做函数级（符号级）定位，只到文件和目录。

### 1.5 与已有项目的区别

| 项目 | 做什么 | stuckmap 的不同 |
|---|---|---|
| `wevm/frog`（约 267★） | 描述为"Agent 的自动摩擦日志"，偏向让 Agent 主动上报遇到的阻碍 | stuckmap **不需要提前接入**，直接挖掘你已有的历史日志；输出是**代码库地图** + 文档修复 + 效果对比 |
| `cc-wrapped` 等用量统计 | 统计 token、费用、时长 | 关注的是"**哪里**难"，以文件为单位，而不是"用了多少" |
| `skill-lint` 等 | 检查 skill 配置 | 关注的是你的**业务代码**，不是 Agent 配置 |

---

## 2. 核心概念

### 2.1 术语

| 术语 | 含义 |
|---|---|
| Session（会话） | 一个 Agent 日志文件对应的一次完整会话 |
| Episode（回合） | 从一条人类消息开始，到下一条人类消息之前的全部 Agent 行为。**卡点信号以回合为单位计算** |
| Touch（触碰） | 一个回合中 Agent 读 / 搜 / 改了某个文件 |
| Exposure（曝光） | 某文件被触碰过的回合数，用于归一化 |
| Signal（信号） | 一种可检测的"卡住"迹象，见 2.2 |
| Incident（事件） | 一次具体的信号命中，带证据片段，可在报告中回放 |

### 2.2 卡点信号（v1）

这是本项目的核心。每个信号都必须**可解释**，在报告里能点开看到原始证据。

| ID | 名称 | 检测规则 | 归因到 | 默认权重 |
|---|---|---|---|---|
| S1 | 编辑落空 `edit_miss` | 编辑类工具返回错误（如 old_string 找不到、文件已变化）。说明 Agent 对文件内容的理解是错的 | 目标文件 | 3 |
| S2 | 编辑震荡 `edit_thrash` | 同一回合内对同一文件编辑 ≥3 次；或者出现**来回改**（后一次编辑的 new 等于前一次的 old） | 目标文件 | 每多一次 +1；来回改 +4 |
| S3 | 找不着北 `search_flail` | 回合内首次成功编辑某文件之前，已经有 ≥N 次（默认 6）读取或搜索；或者搜索结果为空 | 最终被编辑的文件（0.5）及其目录 | 1 |
| S4 | 命令失败 `shell_fail` | Shell 或测试命令非零退出，从报错输出（堆栈、编译错误）里解析出仓库内的文件路径；同一错误连续出现 ≥2 次则加重 | 报错里出现的文件；没有路径时归因到本回合刚编辑的文件 | 2（重复 3） |
| S5 | 人类纠正 `human_correction` | Agent 编辑之后，下一条人类消息命中纠正词库（见 2.4），或者用户中断了 Agent | 上一回合被编辑的文件 | **5**（最强信号） |
| S6 | 权限拒绝 `permission_denied` | 用户拒绝了对某文件的编辑或命令 | 目标文件 | 3 |
| S7 | 放弃 `abandon` | 回合以"算了 / 换个思路 / forget it"等结束，或者会话在一串失败之后终止 | 该回合触碰的文件 | 2 |
| S8 | 事后回滚 `git_revert`（v2，`--git` 开启） | Agent 写入的改动在之后 7 天内被 git 提交撤销 | 目标文件 | 4 |

**设计原则：**

- 只用确定性规则，不依赖大模型。LLM 只作为可选的增强（比如更准确地判断"人类纠正"）。
- 每条规则都能单独开关，权重可以在配置里调整。
- 宁可漏报也不误报：报告的可信度比覆盖率更重要。

### 2.3 打分模型

```
raw(f)      = Σ_s  w_s × count_s(f)                    # 该文件的原始卡点分
exposure(f) = 触碰过该文件的回合数
score(f)    = (raw(f) + α·μ) / (exposure(f) + α)       # 贝叶斯平均，μ = 全仓库平均每回合卡点分，α 默认 3
```

- **为什么要归一化：** 大文件、核心文件天然被频繁触碰，不归一化的话，热力图就只是"使用频率图"。贝叶斯平均让只出现过一次的文件不会因为一次偶然失败就排到第一。
- **置信度：** exposure < 2 的文件默认不进 Top 榜，只在热力图上用浅色显示。
- **目录分数：** 子文件按 exposure 加权平均。
- **仓库卡点指数（RFI，Repo Friction Index）：** 全部回合的平均 raw 分。用于前后对比（见 4.5），这是证明"改了文档确实有用"的关键指标。

### 2.4 人类纠正词库（S5）

内置中英文两套，用户可以在配置里扩展。只匹配消息的**开头一段**（默认前 80 个字符），避免误伤。

- 中文：不对、错了、不是这样、撤回、回滚、改回去、别改、又错了、还是不行、没用、你搞错了、重来
- 英文：no, / nope / wrong / revert / undo / that's not / still failing / doesn't work / stop / you broke
- 中断标记：Agent 日志里的用户中断记录（例如 Claude Code 的 `[Request interrupted by user]`）

开启 `--classify` 后，会把候选消息交给 LLM 做二分类（纠正 / 非纠正），以降低误报。

---

## 3. 系统架构

```
  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐
  │ Claude Code  │  │    Codex     │  │  Gemini CLI  │  │ 公开轨迹数据集     │
  │   adapter    │  │   adapter    │  │ adapter (v2) │  │ SWE-agent 等 (v1.x)│
  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └─────────┬─────────┘
         └─────────────────┴────────┬────────┴────────────────────┘
                                    ▼
                    统一事件模型（Unified Agent Events）
                                    ▼
             仓库匹配与路径归一化（cwd → repoRoot → 相对路径）
                                    ▼
                        回合切分（Episode Builder）
                                    ▼
                    信号提取器 S1…S8（各自独立、可插拔）
                                    ▼
                      归因 + 打分 + 聚合（文件 / 目录 / 时间）
                                    ▼
                            Incident Store（本地缓存）
                                    ▼
   ┌──────────┬──────────┬─────────────────┬────────────┬──────────┬──────────┐
   │ 终端表格  │   JSON   │ HTML 报告(热力图)│ docs 生成器 │ compare  │ 分享卡片  │
   └──────────┴──────────┴─────────────────┴────────────┴──────────┴──────────┘
```

### 3.1 统一事件模型（核心数据结构）

所有 adapter 都只负责把各家日志翻译成这个格式，下游完全不关心日志来自哪个 Agent。

```ts
type AgentKind = 'claude-code' | 'codex' | 'gemini-cli' | 'swe-agent' | 'openhands';

interface Session {
  id: string;
  agent: AgentKind;
  agentVersion?: string;
  sourceFile: string;        // 原始日志路径
  cwd: string;
  gitBranch?: string;
  startedAt: string;         // ISO 时间
  endedAt: string;
  isSubagent: boolean;       // 子 Agent（侧链）会话
  events: AgentEvent[];
}

type ToolCategory = 'read' | 'search' | 'edit' | 'write' | 'shell' | 'test' | 'other';

type AgentEvent =
  | { kind: 'human_prompt'; t: string; text: string }
  | { kind: 'interrupt'; t: string }
  | { kind: 'agent_text'; t: string; text: string }
  | { kind: 'tool_call'; t: string; id: string; category: ToolCategory; rawName: string;
      files: string[];               // 涉及的文件（绝对或相对路径，后续统一归一化）
      command?: string;              // shell 命令
      query?: string;                // 搜索词
      editFp?: { before: string; after: string } }  // 编辑前后内容的哈希，用于检测"来回改"
  | { kind: 'tool_result'; t: string; callId: string; ok: boolean;
      exitCode?: number; errorText?: string }       // errorText 截断到 4KB
  | { kind: 'permission_denied'; t: string; callId: string };
```

### 3.2 Adapter 设计

每个 adapter 实现同一个接口：

```ts
interface Adapter {
  kind: AgentKind;
  discover(): Promise<string[]>;                      // 找到本机所有日志文件
  sniff(file: string): Promise<boolean>;              // 判断文件格式是否匹配（兼容版本变化）
  parse(file: string): AsyncIterable<Session>;        // 流式解析
}
```

#### Claude Code（v1 首要支持，已在本机实测日志结构）

- 位置：`~/.claude/projects/<cwd 中的 / 替换为 ->/<sessionId>.jsonl`；子 Agent 会话在同名目录下。
- 每行一个 JSON，关键字段：`type`（user / assistant / system / attachment …）、`uuid`、`parentUuid`、`timestamp`、`cwd`、`gitBranch`、`isSidechain`、`version`、`message.content[]`。
- `message.content[]` 中：`tool_use`（`name`、`input`，例如 `input.file_path`、`input.command`）和 `tool_result`（`tool_use_id`、`is_error`、`content`）。
- 工具名映射：`Read`→read；`Grep` / `Glob`→search；`Edit` / `MultiEdit` / `NotebookEdit`→edit；`Write`→write；`Bash`→shell（命令里含 test / pytest / jest / vitest / cargo test / go test 等则归为 test）；`mcp__*` 及其他→other。
- 人类消息要过滤掉系统注入的内容（system-reminder、工具结果回传等）：只取 `type=user`、`origin.kind=human`（老版本没有这个字段时，退化为"content 是纯文本"的判断）。
- 权限拒绝：从 `permissionDecision` 字段或 tool_result 中的拒绝文本识别。
- **重要：** Claude Code 默认会按 `cleanupPeriodDays`（默认约 30 天）清理旧日志。所以 stuckmap 每次扫描都会把提取出的 Incident 持久化到本地缓存（见 3.4），历史数据不会因日志被清理而丢失。README 里要提示用户可以调大这个设置。

#### Codex CLI（v1 支持，开发前需用真实日志校验）

- 位置：`~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`。
- 每行一条带 `type` 和 `payload` 的记录（如 session_meta、response_item、event_msg、turn_context）；工具调用主要是 shell 命令和 `apply_patch`。
- 文件路径从 apply_patch 的补丁头（`*** Update File: <path>`、`*** Add File:` 等）解析；补丁应用失败即为 S1。
- shell 命令里的读文件操作（cat / sed -n / rg / grep）也要识别为 read / search，否则 S3 在 Codex 上会失效。
- ⚠️ 以上字段来自对 Codex 日志的已知了解，各版本可能有变化。**M3 开工前必须先采样真实日志做 fixture。**

#### 后续 adapter

- Gemini CLI、OpenCode、Cursor（本地 SQLite）、DeepSeek Harness（dsh），按社区需求排序。
- 公开轨迹数据集（SWE-agent / OpenHands 等公开的 SWE-bench 运行轨迹）：用于**在没有个人日志的情况下生成演示报告**，也是首发营销内容的数据来源（见第 8 节）。使用前需核实各数据集的许可。

**版本兼容策略：** adapter 内部用宽松的 schema（zod `passthrough`）解析，未知字段忽略；`sniff()` 失败时给出明确提示："检测到 Claude Code vX 日志格式未知，请提交 issue 并附上 `stuckmap debug-sample`（自动脱敏的结构样本）"。

### 3.3 仓库匹配与路径归一化

1. 对每个会话的 `cwd` 执行 `git rev-parse --show-toplevel`；对 worktree 用 `--git-common-dir` 合并到同一个仓库。
2. 只保留属于当前仓库的会话（`stuckmap --all-repos` 可以列出全部仓库的排行）。
3. 文件路径统一转成相对于仓库根目录的 POSIX 路径；仓库外的路径丢弃。
4. 已删除或重命名的文件：用 `git log --follow --name-status` 做重命名映射，映射不到就标记为"已删除"，并在报告中显示为灰色。
5. 忽略规则：默认忽略 `node_modules`、`dist`、lock 文件和 `.gitignore` 中的路径，可在配置中追加。

### 3.4 本地缓存（Incident Store）

- 位置：`~/.cache/stuckmap/<repo-hash>/`，内容是 SQLite 或 JSONL 格式的 Incident 和 Session 摘要。
- 增量扫描：以日志文件的 mtime 和 size 作为键，没有变化就跳过。几百 MB 的日志第二次扫描应在 1 秒内完成。
- 缓存里只存**截断、脱敏后**的证据片段，不存完整对话。

---

## 4. 功能与输出

### 4.1 命令行

```bash
npx stuckmap                         # 等于 scan：当前仓库、所有 Agent、最近 90 天
stuckmap sources                     # 列出检测到的日志来源、会话数、时间范围
stuckmap scan  [--since 30d] [--agent claude-code,codex] [--top 20] [--json]
stuckmap show  <file>                # 某个文件的全部卡点事件时间线
stuckmap report [-o stuckmap.html] [--open] [--no-excerpts]
stuckmap docs  [--top 5] [--llm claude-cli|codex-cli|openai|none] \
               [--target AGENTS.md|CLAUDE.md|nested] [--write]
stuckmap compare --before 2026-11-01..2026-11-15 --after 2026-11-16..2026-11-30
stuckmap card  [--anonymize] -o card.png
stuckmap debug-sample                # 导出脱敏的日志结构样本，用于报告格式问题
```

### 4.2 终端输出示例

```
stuckmap · my-app · 最近 90 天 · 412 个回合（Claude Code 318 / Codex 94）
仓库卡点指数 RFI：2.31

 #  文件                               卡点分  回合  主要信号
 1  src/billing/proration.ts            9.4     11   人类纠正×6  编辑震荡×4
 2  src/db/migrations/runner.ts         7.8      8   命令失败×9  编辑落空×3
 3  packages/ui/src/theme/tokens.ts     6.1     14   找不着北×12
 4  src/auth/session-store.ts           5.7      6   人类纠正×3  权限拒绝×2
 …
下一步：stuckmap report --open  查看热力图 · stuckmap docs  为前 5 名生成说明
```

### 4.3 HTML 报告（首发的视觉核心）

一个**完全离线的单文件 HTML**，可以直接发给同事，样式参考 GitHub 的深色和浅色主题。

- **主视图：** 矩形树图（treemap）。面积表示文件行数（可切换为 exposure），颜色表示卡点分（冷色到暖色）。点击目录可以下钻。
- **侧栏：** Top 20 榜单，以及按 Agent 和时间段筛选。
- **文件详情抽屉：**
  - 信号构成柱状条（为什么它热）。
  - Incident 时间线：每条都带证据片段，例如 Agent 想改什么、报了什么错、你说了什么（已脱敏，截断到 300 字符）。
  - "复制为 AGENTS.md 说明"按钮。
- **趋势视图：** 按周显示的 RFI 折线，以及 Top 文件的分数变化。
- 技术实现：d3-hierarchy 计算布局，原生 SVG 渲染，数据以 JSON 内嵌在页面里。用 esbuild 打包进模板，不依赖任何 CDN。

### 4.4 docs：自动生成针对性说明

这是从"看见问题"到"解决问题"的闭环。

1. 为 Top-K 文件各打包一份**证据包**：最多 8 个 Incident、相关报错、用户的纠正原话、Agent 当时的错误假设。
2. 用固定的 prompt 模板让 LLM 总结出"这个文件的坑"。要求：只写 Agent 犯过错的点，每条 ≤2 行，必须引用证据编号，禁止泛泛而谈。
3. **LLM 后端（关键设计）：** 优先调用用户**本机已有的 Agent CLI**（`claude -p`、`codex exec`），直接用用户已经付费的订阅，不需要额外的 API Key。也支持 OpenAI 兼容接口。`--llm none` 则只输出 prompt 文件，让用户自己粘贴。
4. 写入位置：
   - 根目录 AGENTS.md / CLAUDE.md 中的标记区块 `<!-- stuckmap:begin -->` … `<!-- stuckmap:end -->`，重复运行时只更新区块内容。
   - 或者 `--target nested`：写入对应目录下的 AGENTS.md / CLAUDE.md（两家 Agent 都支持读取子目录里的说明文件），只在 Agent 进入该目录时加载，不污染全局上下文。
5. 默认只显示 diff，加 `--write` 才真正写入。

生成结果示例：

```markdown
<!-- stuckmap:begin -->
## Agent 注意事项（由 stuckmap 根据 11 次真实卡点生成，2026-11-27）
### src/billing/proration.ts
- 金额一律用整数"分"计算，不要引入浮点；`roundHalfEven` 在 utils/money.ts，不是 Math.round。（证据 #3 #7）
- 修改后必须跑 `pnpm test billing --runInBand`，并行跑会因为共享 fixture 随机失败。（证据 #2 #5 #9）
<!-- stuckmap:end -->
```

### 4.5 compare：用数据证明说明有效

```
stuckmap compare --before 11-01..11-15 --after 11-16..11-30
                         之前    之后    变化
RFI（全仓库）             2.31    1.42   -39%
src/billing/proration.ts  9.4     3.1    -67%  ← 11-16 加入了 stuckmap 说明
src/db/migrations/…       7.8     7.5     -4%
```

- 自动标出在两个区间之间被 stuckmap 写过说明的文件，便于归因。
- 这是 README 里最有说服力的一张图："加了 5 条说明，Agent 卡点减少 39%"。

### 4.6 分享卡片

- 输出 1200×630 PNG：仓库名、RFI、"最折磨 AI 的 5 个文件"、迷你热力图。
- `--anonymize` 会把路径替换为目录层级加哈希，适合公司项目。
- 用于社交传播，作用类似 Wrapped 那种"晒图"。

### 4.7 作为 Agent Skill 分发

- 在仓库里附带 `skills/stuckmap/SKILL.md`，兼容 Claude Code 和 Codex 的 skill 格式。
- 用户直接对 Agent 说"看看我仓库哪里最卡"，Agent 就会调用 `npx stuckmap scan --json`，解读结果并提议补充说明。
- 这让项目同时出现在"工具"和"skill"两个热门分类里。

---

## 5. 隐私与安全（必须写在 README 第一屏）

Agent 日志里有源码、密钥和私人对话，用户会不会信任这个工具，是项目能否成功的前提。

1. **默认完全离线：** 不联网、无遥测。只有显式使用 `--llm` 时，才会把**脱敏后的证据包**交给用户自己选择的后端。
2. **脱敏：** 常见密钥格式（AWS、GitHub、OpenAI、Anthropic 等）、高熵字符串、邮箱、内网 IP 一律替换为 `‹redacted›`。HTML 报告和缓存中都执行脱敏。
3. **最小化：** 证据片段截断到 300 字符；`--no-excerpts` 生成不含任何原文的报告。
4. **只读：** 永远不修改 Agent 的日志文件。写入 AGENTS.md 必须加 `--write`。
5. 用脱敏的 fixture 做测试，CI 中有专门的"泄露测试"：往 fixture 里埋入假密钥，断言所有输出中都不出现它。

---

## 6. 技术选型

| 方面 | 选择 | 理由 |
|---|---|---|
| 语言 | TypeScript（Node ≥ 20） | 目标用户的机器上几乎都装了 Node，可以 `npx` 零安装运行；HTML 报告也是同一技术栈 |
| CLI 框架 | `cac` 或 `commander` | 轻量 |
| 日志解析 | `node:readline` 流式读取 + `zod` 宽松校验 | 日志可能有数 GB，不能整体读入内存 |
| 缓存 | `better-sqlite3`（若原生依赖安装有问题，则退回 JSONL） | 增量扫描 |
| 报告 | 原生 TS + `d3-hierarchy`，用 esbuild 打包内嵌 | 单文件、离线 |
| 卡片 | `satori` + `@resvg/resvg-js` | 从 HTML 或 JSX 生成 PNG，不依赖浏览器 |
| 测试 | `vitest` + 黄金文件（golden）测试 | adapter 和信号都用 fixture 驱动 |
| 构建发布 | `tsup`，npm 包名 `stuckmap`，GitHub Actions 自动发布 | |

备选：如果追求单二进制和极致速度，可以用 Go 重写核心。但 v1 优先考虑开发速度和 `npx` 分发，不建议一开始就用 Go。

---

## 7. 仓库结构

```
stuckmap/
├─ src/
│  ├─ cli.ts
│  ├─ config.ts                    # 读取 stuckmap.config.json
│  ├─ core/
│  │  ├─ schema.ts                 # 统一事件模型（3.1）
│  │  ├─ repo.ts                   # 仓库匹配、路径归一化、重命名映射
│  │  ├─ episodes.ts               # 回合切分
│  │  └─ store.ts                  # 本地缓存
│  ├─ adapters/
│  │  ├─ index.ts                  # 注册与自动发现
│  │  ├─ claude-code.ts
│  │  ├─ codex.ts
│  │  └─ swe-agent.ts              # v1.x
│  ├─ signals/
│  │  ├─ index.ts                  # Signal 接口与注册
│  │  ├─ edit-miss.ts  edit-thrash.ts  search-flail.ts  shell-fail.ts
│  │  ├─ human-correction.ts  permission-denied.ts  abandon.ts
│  │  ├─ path-extract.ts           # 从报错 / 堆栈中提取文件路径（Python / JS / TS / Go / Rust / Java）
│  │  └─ lexicon.ts                # 纠正词库
│  ├─ scoring/score.ts             # 2.3 的打分模型
│  ├─ privacy/redact.ts
│  ├─ llm/ claude-cli.ts codex-cli.ts openai-compat.ts
│  └─ outputs/
│     ├─ table.ts  json.ts  compare.ts  card.tsx
│     ├─ docs/ evidence.ts prompt.ts writer.ts
│     └─ report/ template.html app.ts treemap.ts drawer.ts
├─ skills/stuckmap/SKILL.md
├─ fixtures/                       # 脱敏的真实日志样本（按 agent / 版本分类）
├─ test/
├─ examples/                       # 基于公开轨迹生成的演示报告
├─ docs/ signals.md adapters.md privacy.md scoring.md
├─ README.md  README.zh-CN.md
└─ stuckmap.config.example.json
```

信号接口（便于社区贡献新信号）：

```ts
interface Signal {
  id: string;                      // 'S1' …
  name: string;
  defaultWeight: number;
  detect(episode: Episode, ctx: Ctx): Incident[];   // 纯函数，便于测试
}

interface Incident {
  signal: string;
  file: string;                    // 仓库相对路径
  weight: number;
  sessionId: string;
  episodeIndex: number;
  t: string;
  evidence: { kind: 'error' | 'human' | 'edit' | 'command'; text: string }[];  // 已脱敏
}
```

配置文件示例 `stuckmap.config.json`：

```json
{
  "since": "90d",
  "weights": { "human_correction": 5, "edit_miss": 3 },
  "disable": ["abandon"],
  "ignore": ["**/*.snap", "generated/**"],
  "lexicon": { "zh": ["跑不起来"], "en": ["nah"] },
  "minExposure": 2,
  "alpha": 3
}
```

---

## 8. 开发里程碑

| 阶段 | 时间 | 内容 | 验收标准 |
|---|---|---|---|
| **M0 骨架** | 第 1～2 天 | 项目脚手架、统一事件模型、Claude Code adapter、`sources` 命令、fixture 测试 | 能列出本机所有 Claude Code 会话，并正确匹配到仓库 |
| **M1 信号与打分** | 第 3～6 天 | 回合切分，S1～S7，打分，`scan` / `show` / `--json`，本地缓存 | **吃自己的狗粮**：在你自己的 2～3 个仓库上，Top 10 里至少 7 个让你觉得"确实是坑" |
| **M2 报告** | 第 7～10 天 | HTML 热力图、详情抽屉、趋势、脱敏和泄露测试 | 报告单文件 < 2MB，离线可用，没有任何泄露 |
| **M3 闭环** | 第 11～14 天 | Codex adapter（先采样真实日志）、`docs`（claude-cli / codex-cli 后端）、skill 打包 | 生成的说明每条都能对应到证据，并通过人工审阅 |
| **M4 发布准备** | 第 15～18 天 | `compare`、`card`、公开轨迹 adapter、演示报告、README、GIF | 见第 9 节的发布清单 |
| v1.x | 发布后 | Gemini CLI / OpenCode / Cursor / dsh adapter、S8 git 回滚信号、团队合并（每人导出脱敏 JSON 后合并）、tree-sitter 函数级定位、GitHub Action | 以社区 issue 投票排序 |

---

## 9. 发布策略（专门针对这个项目）

1. **首发内容就是数据：** 用公开的 SWE-bench Agent 轨迹，或者你自己让 Agent 在几个知名开源仓库里修几十个真实 issue，产出一篇文章《AI Agent 在 X / Y / Z 仓库里最卡的文件是哪些》，配热力图。这类内容本身就有传播性，也是最好的效果演示。
2. **README 第一屏：**
   - 一句话："Find where AI agents get stuck in your codebase — and fix it."
   - 热力图 GIF。
   - `npx stuckmap`。
   - 一句隐私声明："100% 本地，不上传任何数据"。
3. **第二屏：** compare 的前后对比图，用"卡点下降 39%"这样的实测结果证明工具不只是好看。
4. **渠道：**
   - 英文：Hacker News 的 Show HN、r/ClaudeAI、r/ChatGPTCoding、X（带热力图）。
   - 中文：V2EX、即刻、掘金、小红书（发卡片图）。
   - 同时向各种 awesome-claude-code、awesome-codex 清单提 PR。
5. **社区钩子：**
   - "贡献一个 adapter"、"贡献一个信号"做成 good first issue。
   - 征集大家晒卡片，搞一个"最折磨 AI 的文件"话题。

---

## 10. 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| 各家日志格式随版本变化 | adapter 失效 | `sniff` 加版本检测；用 fixture 覆盖多个版本；`debug-sample` 让用户一键提交脱敏样本；CI 中定期检查 |
| 归因有噪声（误报） | 用户不信任结果 | 归一化加置信阈值；每个分数都能下钻到证据；开放权重配置；`--classify` 用 LLM 复核 |
| 用户日志太少 | 报告空洞 | exposure 门槛；日志少时提示"数据不足"；提供基于公开数据的演示报告 |
| 隐私顾虑 | 不敢装 | 完全离线、开源可审计、泄露测试、`--no-excerpts` |
| Claude Code 默认清理旧日志 | 历史丢失 | 每次扫描都把 Incident 持久化到本地缓存；提示调大 `cleanupPeriodDays` |
| 官方把类似功能做进产品 | 失去差异化 | 坚持**跨 Agent 中立**（同时支持 Claude / Codex / Gemini / dsh）以及"生成说明 + 效果验证"的闭环，这是单一厂商不会做的 |

---

## 11. 成功指标

- 产品：狗粮测试中 Top 10 的命中率 ≥ 70%；用 `docs` 加了说明的文件，在 compare 中卡点分平均下降 ≥ 30%。
- 增长：首周 500★，一个月 2000★；收到至少 3 个社区贡献的 adapter 或信号。

---

## 12. 待你决定的事项

1. **项目名：** 推荐 `stuckmap`（GitHub 和 npm 上目前都没有同名项目），备选 `snagmap`（同样空闲）。
2. **语言：** 推荐 TypeScript（理由见第 6 节）。如果你更熟悉 Go 或 Python，可以调整。
3. **首发支持范围：** 推荐 Claude Code 加 Codex 两家。如果想更快发布，可以只做 Claude Code。
