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

把散乱的 PDF、网页、Obsidian 笔记、私有代码库与本机 AI 对话记录**持续编译成 100% 兼容 Obsidian 的纯 Markdown 活百科**——内置**原地生长知识图谱**、**Git 风格矛盾 Diff 审核门禁**、**行号级原文溯源直读**、**随代码变化自动失效的经验校验**，并支持**一键带给任意 AI 使用**（ChatGPT / Claude / 豆包 / Gemini 上下文打包 + Claude Code / Cursor / Codex 自动接入 MCP）。默认本地运行，无需 Docker 和外置数据库。

</div>

---

<p align="center">
  <img src="./assets/demo-tour.gif" alt="Kolv 15 秒实机演示 — 知识图谱、DeepWiki 行号级溯源、矛盾 Diff 审核、溯源问答、使用与连接 AI" width="100%" />
</p>

---

## 为什么做 Kolv？

> **建完却喂不给 AI 的笔记库终究沦为“电子松鼠仓”；私有代码不敢传云端 DeepWiki；`CLAUDE.md` 代码一改就过期；传统切块 RAG 把新旧冲突文档混在一起胡说；Agent 记忆还在引用代码早已改掉的规则。**

- **100% 本地的私有版 DeepWiki 与多源编译器**：支持 PDF、文件夹、Markdown/Obsidian 笔记、网页、GitHub PR、B站/YouTube 视频、本地 Git 仓库与本机 Claude Code / Codex 历史对话（自动脱敏 API Key、中英文密码与服务器 IP），生成按 PageRank 排序的架构百科与 Mermaid 依赖图。
- **全场景「使用与连接 AI」出口**：
  - **写方案 / 做研究 / 网页版 AI 用户**：按当前任务与 Token 预算一键生成高密度 **Context Pack**（比全库直塞节省 85%–99% 上下文），一键复制粘给 ChatGPT / Claude / 豆包 / Gemini 直接用；
  - **编程 AI 用户**：弹窗内选项目文件夹一键自动写入 `.mcp.json` / `.cursor/mcp.json` 与托管规则块（`CLAUDE.md` / `.cursor/rules/kolv-memory.mdc` / `AGENTS.md`），绝不覆盖你手写的已有规则。
- **Git 风格矛盾 Diff 门禁与防腐烂检测**：无冲突更新自动合入，遇到新旧观点/架构冲突自动拦截进 **Diff 审核箱**，红绿对比人工拍板并提交 Git 快照；`kolv drift` 将 `git diff` 精准映射到受影响的过时词条。
- **交互式行号级原文溯源（Citation Pinning）**：正文悬浮 `[^1]` 即看原文摘要，点击高亮对应溯源卡片，点 **`查看原文上下文`** 直接在卡片内展开带行号的真实本地源码片段并可一键在访达/资源管理器定位。
- **会随代码自动失效的经验校验**：可选的 `kolv learn` / `kolv recheck` 用 SHA-256 将已审核经验绑定到回归测试、目标函数与静态解析的跨文件调用——底层代码一变即自动暂停复用，直到重新验证通过。
- **零锁定、零外置数据库**：纯 Markdown 为唯一事实源 + Node 22 内置 `node:sqlite`（FTS5 + 384 维本地/神经向量 RRF + 1-hop 图谱）；`@kolv/core` 运行时共 **7 个纯 JS 依赖**（`unpdf`、`typescript` 与 5 个 `@lezer/*` 解析器），无需任何原生 C++ 编译。

---

## 快速开始（30 秒上手）

> 环境要求：**Node.js >= 22.13**（原生免 Flag 内置 `node:sqlite`，无需 Docker，无需 C++ 编译）。
> 如果当前 Node 构建未包含 SQLite FTS5，Kolv 会自动降级为子串匹配 + 向量检索。

### 1. 启动可视化工作台，体验内置演示库

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile  # 使用 pnpm 9
pnpm build
pnpm serve
# ➜ 浏览器打开 http://127.0.0.1:4789（内置 2 套中英双语交互演示库，无需任何 API Key）
```

打开网页后即可直接拖入本地文件夹、PDF 或网页链接，在审核箱处理矛盾 Diff、带行号溯源提问、一键复制 **Context Pack** 给 ChatGPT / Claude / 豆包 / Gemini，或一键接入本地代码仓库。

### 2. 一键接入本地代码库与编程 AI

在完成构建的 Kolv 目录中执行以下命令（请保留该目录，MCP 直接调用本地 CLI，无需从 npm 下载）：

```bash
# 1. 自动探测本地 Ollama（也可零 Key 离线编译），写入 MCP 与 CLAUDE.md
node packages/cli/dist/index.js attach /path/to/project

# 2. 启动可视化知识图谱、百科文档、Diff 审核箱与「使用与连接 AI」工作台
node packages/cli/dist/index.js serve --vault /path/to/project/.wiki

# 3. 按当前任务打包精简上下文，或改完代码后检测过时文档
node packages/cli/dist/index.js pack "上传超时在哪里重试？" --vault /path/to/project/.wiki --lang zh
node packages/cli/dist/index.js drift /path/to/project
```

即使环境中存在云端 API Key，`attach` 默认也只选择本机 Ollama 或零 Key 离线编译器（显式传 `--provider` 才启用远程模型）。编译页自带 `kolvHash` 元数据指纹，`compile --auto-accept` 与 `watch` 绝不会静默覆盖你手动编辑过的页面或存在冲突的词条。

### 3. 进阶：代码绑定经验与源码影响面分析

如果需要让编程助手在代码库中复用“随代码过期”的回归经验或做离线源码定位 / 调用链影响面检查，详见 **[记忆、经验与源码上下文](docs/memory-and-code-context.md#中文说明)** 与 **[经验复核设计](docs/lesson-revalidation.md)**：

- **随代码过期的经验**：`kolv learn` / `kolv recheck` 用 SHA-256 绑定回归测试与跨文件调用，代码一变自动暂停复用。（[说明](docs/memory-and-code-context.md#从通过的回归测试生成待审经验)）
- **带业务条件与别名查询**：`kolv remember` / `kolv recall` 支持 `--when` 条件与 `--aliases` 别名，条件不符时暂停推荐。（[说明](docs/memory-and-code-context.md#按业务条件复用经验)）
- **离线源码定位与修改影响面**：`kolv pack --mode brief`、`kolv excerpt`、`kolv impact`、`kolv trace` 与 `kolv learn-history`。（[说明](docs/memory-and-code-context.md#离线定位源码实现)）
- **可选的本地跨语言重排**：安装 CPU MiniLM 编码器后用 `kolv index-semantic` 建立私有向量索引。（[说明](docs/memory-and-code-context.md#可选的本地跨语言检索)）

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

所有命令都接受 `--vault <dir>`。运行 `kolv --help` 查看核心工作流，运行 `kolv --help --all` 查看全部命令。

### 核心命令

```bash
# 可视化工作台与 AI 连接
kolv serve [--port 4789] [--warm]                              # 本地 Web Studio（仅监听 127.0.0.1）
kolv attach [dir] [--provider <p>] [--learn-tests] [--no-claude-md]  # 编译仓库并写入 MCP 与 CLAUDE.md
kolv mcp [vaultDir] [--warm]                                   # Stdio MCP Server（8 个工具）

# 编译、检索、审核与上下文打包
kolv init [dir] [--schema personal|codebase] [--no-git]        # 初始化本地 Markdown 知识库
kolv compile <path|url|repo> [--provider <p>] [--auto-accept] [--force] [--ci-report <file>]
kolv pack "<需求>" [--mode brief|full] [--budget N] [--format claude|cursor|agents|markdown] [--lang zh|en]
kolv search <query>                                            # SQLite FTS5 + 384 维向量 RRF 混合检索
kolv review [--accept <id> [--force] | --reject <id>]          # 查看或批准待审提案
kolv watch [dir]                                               # 自动合入无冲突更新，仅在冲突时停下
kolv watch . --learn-tests <test> [...]                        # 只在受信任的项目中运行指定测试，自动维护单条断言

# 代码库维护与深度挖掘
kolv drift [dir] [--base <git-ref>]                            # 基于 git diff 检测受影响的过时词条
kolv distill [dir] [--commits 200] [--sessions] [--lang zh|en] # 挖掘 Git 热点或本机 AI 对话（自动脱敏）
kolv deep <dir> <subsystem> [--auto-accept] [--commits 160] [--lang zh|en]  # 深度编译一个子系统
```

<details>
<summary><strong>进阶：代码记忆与源码分析命令</strong>（详见 <a href="docs/memory-and-code-context.md#中文说明">docs/memory-and-code-context.md</a>）</summary>

```bash
# 代码绑定经验与条件记忆
kolv learn <test.py::test_name|case.test.js> [--code 文件#函数[,文件]] [--topic <标题>] [--solution <解法>] [--when <JSON>]
kolv recheck <经验标识> <原测试>                               # 用未改动的测试重新验证
kolv remember "<主题>" --solution "<解法>" --verification "<验证>" [--evidence a,b] [--code 文件[#函数],…] [--aliases x,y] [--when <JSON>]
kolv recall "<需求>" [--when <JSON>] [--details]
kolv study start|report|stop                                   # 30 天本地主动查询记录（需主动开启）
kolv study rate <ID> useful|wrong|stale|miss

# 细粒度源码定位、调用链与历史学习
kolv excerpt <相对路径:行号>                                   # 读取已审核声明的当前 16 行
kolv impact "<需求或路径:行号>" [--history] [--when <JSON>]    # 列出最多 3 处建议检查的关联位置
kolv trace <相对路径:行号> [--depth 1..3] [--history]          # 查看上下游静态调用链
kolv related "<需求>"                                          # 基于本地历史推荐相关文件
kolv learn-history <仓库> [--commits 500] [--auto-refresh]     # 单次学习或一次授权自动更新
kolv forget-history <仓库>                                     # 撤销自动更新并清理项目历史索引
kolv pack-stream [--warm]                                      # 从 stdin 读取 JSONL 短任务
kolv index-semantic                                            # 可选的本地 MiniLM 向量索引
```

</details>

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
