<div align="center">

<a href="#快速开始30-秒上手">
  <img src="./assets/hero-banner.svg" alt="Kolv — 本地优先 AI 知识编译器与全场景共享外脑" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP 原生支持](https://img.shields.io/badge/MCP-8%20工具%20%7C%20Claude%20%C2%B7%20Cursor%20%C2%B7%20Codex-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 100% 兼容](https://img.shields.io/badge/Obsidian-100%25%20纯%20Markdown-a78bfa?style=flat-square)](./packages/core)
[![零 Docker](https://img.shields.io/badge/零%20Docker-内置%20node%3Asqlite-38bdf8?style=flat-square)](#系统架构)

[English](./README.md) · **简体中文** · [查看 Kolv 生成的源码地图](docs/code-map.md) · [Wiki 同步与审核](docs/wiki-sync.md#中文说明)

### 本地优先 AI 知识编译器 · 私有版 DeepWiki · 给所有 AI 用的共享外脑

**会随代码过期的经验。**`kolv learn` 从通过的回归测试提炼出待审经验，绑定背后的文件与函数；代码一变，这条经验就暂停复用。

把散乱的 PDF、网页、Obsidian 笔记、私有代码库与本机 AI 对话记录**持续编译成 100% 兼容 Obsidian 的纯 Markdown 活百科**——内置**原地生长知识图谱**、**Git 风格矛盾 Diff 审核门禁**、**行号级原文溯源直读**，并支持**一键带给任意 AI 使用**（ChatGPT / Claude / 豆包 / Gemini 上下文打包 + Claude Code / Cursor / Codex 自动接入 MCP）。默认本地推理，无需 Docker 和外置数据库。

</div>

---

<p align="center">
  <img src="./assets/demo-tour.gif" alt="Kolv 15 秒实机演示 — 知识图谱、DeepWiki 行号级溯源、矛盾 Diff 审核、溯源问答、使用与连接 AI" width="100%" />
</p>

---

## 为什么做 Kolv？

> **Agent 记忆还在引用代码早已改掉的规则。私有代码不敢传云端 DeepWiki；`CLAUDE.md` 代码一改就过期；传统切块 RAG 把新旧冲突文档混在一起胡说；建完却喂不给 AI 的笔记库终究沦为“电子松鼠仓”。**

- **会随代码过期的经验**：`kolv learn` 运行一个可信的回归用例，通过后生成待审经验，并用 SHA-256 绑定测试文件、它覆盖的函数以及 Kolv 能静态解析的跨文件调用。其中任何一项变化，Kolv 都会暂停复用，直到 `kolv recheck` 用未改动的测试重新验证并经你再次审核。查询从不运行测试。
- **100% 本地的私有版 DeepWiki 与多源编译器**：支持 PDF、文件夹、网页、GitHub PR、B站/YouTube 视频、本地 Git 仓库与本机 Claude Code / Codex 历史对话（自动脱敏 API Key、中英文密码与服务器 IP），生成按 PageRank 排序的架构百科与 Mermaid 依赖图。
- **Git 风格矛盾 Diff 门禁与防腐烂检测**：无冲突更新自动合入，遇到新旧观点/架构冲突自动拦截进 **Diff 审核箱**，红绿对比人工拍板并提交 Git 快照；`kolv drift` 将 `git diff` 精准映射到受影响的过时词条。
- **交互式行号级原文溯源（Citation Pinning）**：正文悬浮 `[^1]` 即看原文摘要，点击高亮对应溯源卡片，点 **`查看原文上下文`** 直接在卡片内展开带行号的真实本地源码片段并可一键在访达/资源管理器定位。
- **全场景「使用与连接 AI」出口**：
  - **写方案 / 做研究 / 网页版 AI 用户**：按当前任务与 Token 预算一键生成高密度 **Context Pack**（比全库直塞节省 85%–99% 上下文），一键复制粘给 ChatGPT / Claude / 豆包 / Gemini 直接用；
  - **编程 AI 用户**：弹窗内选项目文件夹一键自动写入 `.mcp.json` / `.cursor/mcp.json` 与托管规则块（`CLAUDE.md` / `.cursor/rules/kolv-memory.mdc` / `AGENTS.md`），绝不覆盖你手写的已有规则。
- **零锁定、零外置数据库**：纯 Markdown 为唯一事实源 + Node 22 内置 `node:sqlite`（FTS5 + 384 维本地/神经向量 RRF + 1-hop 图谱）；`@kolv/core` 运行时共 **7 个依赖**（`unpdf`、`typescript` 与 5 个用于解析的 `@lezer/*` 包），都不含原生编译。

---

## 快速开始（30 秒上手）

> 环境要求：**Node.js >= 22.13**（原生免 Flag 内置 `node:sqlite`，无需 Docker，无需 C++ 编译）。
> 如果当前 Node 构建未包含 SQLite FTS5，Kolv 会以子串匹配替代 BM25，并保留向量检索。

### 从源码构建并体验内置演示库

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile  # 使用 pnpm 9
pnpm build
pnpm serve
# ➜ 浏览器打开 http://127.0.0.1:4789（内置 2 套中英双语交互演示库，无需任何 API Key）
```

### 从通过的回归测试生成待审经验

在已编译、已审核源码定位页的可信项目根目录运行，先装好项目自己的测试依赖。只指定一个 pytest 节点 ID，或一个只含一条具名用例的 Node 测试文件。Kolv 只运行这一个用例，通过才生成待审经验，且必须人工审核。

~~~bash
# 只有一份已跟踪源码相对 HEAD 改变时，尝试自动定位
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# 跨文件修复可列出多个函数或文件，并补充修复原因
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution '先按收据编号去重，再写入账本' --vault "$vault"

kolv review --vault "$vault"                # 查看待审经验及其依据
kolv review --accept ID --vault "$vault"    # 核对后用提案编号批准
~~~

- **绑定什么**。测试文件的校验摘要、你列出的每个 `文件` 或 `文件#函数`，以及 Kolv 在 Python 和 JS/TS 中解析到的跨文件调用。
- **什么会暂停复用**。测试文件、已记录的调用或被调函数发生变化。移动函数或修改普通注释通常不触发复核。
- **证明不了什么**。单项测试通过不代表完整覆盖；静态分析可能漏掉动态调用、未索引依赖和运行配置。查询不会运行测试。

### 依赖变化后复核经验

依赖变化后，经验进入 `stale`，查询时暂停推荐。用原测试显式复核，核实新提案后再批准：

~~~bash
kolv recall "Invoice redelivery" --details --vault "$vault"    # stale 列表里是经验标识
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --accept ID --vault "$vault"
~~~

测试文件本身改过时，需要用 `learn` 重新提交，而不是 `recheck`。

### 接入本地代码库

在完成构建的 Kolv 目录中执行以下命令。MCP 直接使用本地 CLI，不需要从 npm 下载，请保留该目录。

```bash
# 1. 自动探测本地 Ollama（也可离线编译），写入 MCP 与 CLAUDE.md
node packages/cli/dist/index.js attach /path/to/project

# 2. 启动可视化知识图谱、百科文档、Diff 审核箱与「使用与连接 AI」工作台
node packages/cli/dist/index.js serve --vault /path/to/project/.wiki

# 3. 改完代码后，一键检测哪些已编译文档可能过时
node packages/cli/dist/index.js drift /path/to/project
```

即使环境中存在云端 API Key，`attach` 也只会自动选择本机 Ollama 或离线编译器。使用 `--provider local-heuristic` 可跳过模型探测。显式指定远程模型会向该服务发送源材料片段和上下文。

`compile --auto-accept` 和 `watch` 会将冲突和手动编辑过的页面留在审核箱。编译页的元数据中包含 `kolvHash` 指纹；旧页面缺少指纹时，首次替换也需要人工审核。

### 继续深入

完整规则、边界和评测说明见[记忆、经验与源码上下文](docs/memory-and-code-context.md#中文说明)。

- **带条件和别名查询**：`kolv remember` 支持 `--aliases` 和 `--when`，条件不符时 `kolv recall` 暂停复用。（[规则](docs/memory-and-code-context.md#按业务条件复用经验)）
- **离线定位实现**：`kolv pack "<问题>" --mode brief --budget 400` 最多给出三个候选声明，`kolv excerpt <路径:行号>` 预览其中一个。（[规则](docs/memory-and-code-context.md#离线定位源码实现)）
- **检查修改范围**：`kolv impact "<需求或路径:行号>"` 列出最多三处建议检查的位置。（[规则](docs/memory-and-code-context.md#检查修改范围)）
- **跟踪调用、学习历史**：`kolv trace`、`kolv learn-history` 和 `kolv related`。（[规则](docs/memory-and-code-context.md#跟踪跨文件调用和业务变更)）
- **跨语言检索**：安装可选的 MiniLM 编码器后，`kolv index-semantic` 建立本地私有索引。（[规则](docs/memory-and-code-context.md#可选的本地跨语言检索)）

---

## 真实界面实拍

| DeepWiki 活架构 + Mermaid + 行号级原文溯源 | Git 风格矛盾冲突检测与 Diff 审核箱 |
| :---: | :---: |
| ![DeepWiki Mermaid & Citation Pinning](./assets/screenshots/deepwiki-mermaid.png) | ![Diff Review Inbox](./assets/screenshots/diff-review-inbox.png) |

| 溯源问答 + 一键复制（含原文出处） | 使用与连接 AI（上下文打包 + 一键自动接入 MCP） |
| :---: | :---: |
| ![Compile & Ask Q&A](./assets/screenshots/compile-ask-qa.png) | ![Use & Connect AI](./assets/screenshots/use-connect-ai.png) |

---

## 真实代码库基准实测（Benchmark）

以下数据于 2026-12-14 在 Apple Silicon + Node 24.15 上实测，使用零 Key 离线编译器与内置 `node:sqlite` FTS5 + 384 维向量 RRF。`openclaw` 取提交 `2777468`。全量编译耗时 = 分析 + 编译。可在任意本地仓库运行 `node scripts/benchmark.mjs <仓库路径>` 复现：

| 测试仓库 | 索引文件数 | 源码行数 (LOC) | 跨模块依赖边 | 全量编译耗时 | 上下文压缩比 | 混合检索平均延迟 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`kolv`**（本仓库） | 111 | 33,777 | 3 | **576 ms** | **7.4×** (`1,253 KB → 169 KB`) | **2.54 ms** |
| **`openclaw`**（大型生产仓库） | 2,500 | 431,951 | 329 | **3.77 s** | **31.9×** (`16.0 MB → 503 KB`) | **6.18 ms** |

---

## CLI 命令

所有命令都接受 `--vault <dir>`；以 `kolv --help` 的输出为准。

```bash
# 经验与记忆
kolv remember "<主题>" --solution "<解法>" --verification "<验证>" [--evidence a,b] [--code 文件[#函数],…]
                          [--aliases x,y] [--when <JSON>] [--agent <名称>] [--slug <slug>]
kolv learn <test.py::test_name|case.test.js> [--code 文件#函数[,文件]] [--topic <标题>] [--solution <解法>] [--agent <名称>]
kolv recheck <经验标识> <原测试>                              # 用未改动的测试重新验证
kolv recall "<需求>" [--when <JSON>] [--details]
kolv study start|report|stop                                  # 30 天本地主动查询记录
kolv study rate <ID> useful|wrong|stale|miss

# 任务上下文
kolv pack "<需求>" [--mode brief|full] [--budget N] [--format claude|cursor|agents|markdown] [--when <JSON>] [--history]
               [--retrieval auto|semantic|lexical|rerank] [--intent "<英文描述>"] [--symbols "A.m,other"] [--lang zh|en]
kolv pack-stream [--warm]                                      # 从 stdin 读取 JSONL 短任务
kolv excerpt <相对路径:行号>                                   # 读取已审核声明的当前 16 行
kolv impact "<需求或路径:行号>" [--history] [--when <JSON>]
kolv trace <相对路径:行号> [--depth 1..3] [--history]
kolv related "<需求>"
kolv learn-history <仓库> [--commits 500]
kolv forget-history <仓库>
kolv index-semantic                                            # 可选的本地索引（需先安装 MiniLM 编码器）

# 编译、审核与检索
kolv init [dir] [--schema personal|codebase] [--no-git]       # 初始化本地 Markdown 知识库
kolv compile <path|url|repo> [--provider <p>] [--auto-accept] [--force] [--ci-report <file>]
kolv watch [dir]                                               # 自动合入无冲突更新，仅在冲突时停下
kolv review [--accept <id> [--force] | --reject <id>]          # 查看或批准待审提案
kolv search <query>                                            # SQLite FTS5 + 384 维向量 RRF 混合检索
kolv drift [dir] [--base <git-ref>]                            # 基于 git diff 检测受影响的过时词条
kolv distill [dir] [--commits 200] [--sessions] [--lang zh|en] # 挖掘 Git 热点或本机 AI 对话（自动脱敏）
kolv deep <dir> <subsystem> [--auto-accept] [--commits 160] [--lang zh|en]   # 深度编译一个子系统

# 接入助手与启动界面
kolv attach [dir] [--provider <p>] [--learn-tests] [--no-claude-md]          # 编译仓库并写入 MCP 与 CLAUDE.md
kolv mcp [vaultDir] [--warm]                                   # Stdio MCP Server（8 个工具）
kolv serve [--port 4789] [--warm]                              # 本地 Web Studio（仅监听 127.0.0.1）
```

### 内置 8 个 MCP 工具（`@kolv/mcp`，声明 `readOnlyHint` 注解）

可在界面左下角点 **`使用与连接 AI`** 自动写入项目配置、运行本地 `attach` 命令，或在构建后的 Kolv 目录中手动接入：

```bash
# Claude Code
claude mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"

# OpenAI Codex CLI（7 个只读工具已声明 readOnlyHint: true，只读沙箱免审批丝滑调用）
codex mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"
```

内置工具（跨语言支持 TS/JS、Python、Go、Rust、Java/Kotlin、C/C++、Swift、Ruby、PHP）：`kolv_search`、`kolv_read_page`、`kolv_graph_neighbors`、`kolv_list_contradictions`、`kolv_propose_knowledge`、`kolv_get_context_pack`、`kolv_mine_hotspots`（热力榜 + 共现耦合）、`kolv_inspect_subsystem`（按需子系统深潜与测试发现）。

### 支持的模型与本机凭证存储

开箱即用 **零 Key 离线编译器 + 内置本地语义检索**；在右上角「系统设置」配置模型后，会自动以 **`0600` 仅当前用户可读权限** 保存至 `~/.kolv/credentials.json`（不进 Git、明文绝不回传前端，重启浏览器不丢失）：
- **OpenAI / DeepSeek / OpenRouter**（`OPENAI_API_KEY` + 自定义 Base URL）
- **Anthropic Claude**（`ANTHROPIC_API_KEY`） / **Google Gemini**（`GEMINI_API_KEY`）
- **本地 Ollama**（自动探测 `127.0.0.1:11434`，100% 离线内网安全）

---

## 系统架构

<p align="center">
  <img src="./assets/architecture.svg" alt="Kolv 系统架构图" width="100%" />
</p>

---

## 安全与质量保障

- **严格本地优先安全设计**：仅监听 `127.0.0.1`，API 只应答界面自身的源、校验 `Host` 且不授予 CORS，密钥与保存时的源绑定，入库与每次外发前自动脱敏，全跳转链路 DNS 级 SSRF 拦截并只连接校验通过的地址，`0600` 本机凭证持久化与服务端密钥注入，按库 FIFO 异步写锁，工作区白名单源码预览，MCP Git 工具只读取已编译进知识库的仓库。详见 [SECURITY.md](./SECURITY.md)。
- **持续集成与自动化回归**：构建后运行 `pnpm test`，覆盖 `@kolv/core`、`@kolv/mcp`、`kolv` CLI/HTTP 与 `@kolv/web`（Node 22 和 24）。

---

## 路线图

- [x] **v0.1**：多语言知识编译与 DeepWiki 内核、数据驱动 Git 故障雷达/共现耦合、子系统按需深潜（`kolv deep`）、SQLite FTS5 + 384 维/神经向量 RRF、智能自动合入 + 矛盾 Diff 审核箱、行号级原文溯源直读、本机 AI 对话脱敏提炼、「使用与连接 AI」（全场景 Context Pack + 一键自动接入 Claude/Cursor/Codex）、8 工具原生 MCP Server（`readOnlyHint` 注解）、`0600` 本机凭证存储、按库写锁、中英双语暗黑旗舰 UI
- [ ] **v0.2**：Tree-sitter WASM 完整 AST 调用图、快/强模型分级调度、官方 GitHub Action PR 审阅机器人
- [ ] **v0.3**：Tauri v2 签名桌面端安装包（macOS / Windows / Linux）与浏览器一键剪藏插件
- [ ] **v1.0**：团队私有化自托管模式、飞书 / Confluence / Notion / Slack 企业级连接器

---

## 欢迎贡献 & License

欢迎提交 PR 贡献更多解析器、AST 语言支持与领域模板，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

MIT © [Kolv Contributors](./LICENSE)
