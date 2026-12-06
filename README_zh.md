<div align="center">

<a href="#快速开始30-秒上手">
  <img src="./assets/hero-banner.svg" alt="Kolv — 本地私有版 DeepWiki 与 AI 编程助手共享 MCP 大脑" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP 原生支持](https://img.shields.io/badge/MCP-Claude%20Code%20%7C%20Cursor-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 100% 兼容](https://img.shields.io/badge/Obsidian-100%25%20纯%20Markdown-a78bfa?style=flat-square)](./packages/core)
[![零 Docker](https://img.shields.io/badge/零%20Docker-内置%20node%3Asqlite-38bdf8?style=flat-square)](#系统架构)

[English](./README.md) · **简体中文**

### 本地私有版 DeepWiki & Claude Code / Cursor / Codex 共享 MCP 大脑

把公司私有代码库、PDF、GitHub PR、B站/YouTube 视频**增量编译成 100% 兼容 Obsidian 的纯 Markdown 活百科**——内置 **PageRank 阅读路径**、**Mermaid 架构拓扑图**、**Git 风格矛盾 Diff 审核门禁** 与 **双向 MCP 协议**。零 Docker、零外置数据库、不上传一行源码。

</div>

---

<p align="center">
  <img src="./assets/screenshots/graph-studio.png" alt="Kolv Studio — 交互式知识图谱实拍" width="100%" />
</p>

---

## 为什么做 Kolv？

> **公司私有代码不敢传云端 DeepWiki；`CLAUDE.md` 代码一改就过期；传统切块 RAG 把新旧冲突文档混在一起胡说。**

- **100% 本地的私有版 DeepWiki**：把几千文件的陌生仓库编译成按 PageRank 排序的架构百科、Mermaid 模块依赖图与安装启动指南，源码全程不离本机。
- **所有 AI 编程助手共用一个持久化大脑**：一行命令 `npx kolv attach .` 自动编译仓库、写入 `.mcp.json` / `.cursor/mcp.json` 并同步 `CLAUDE.md`。**Claude Code、Cursor、Codex** 既能秒查架构真相，还能通过 `kolv_propose_knowledge` 把踩坑经验安全反写回你的 Diff 审核箱。
- **防文档腐烂与矛盾门禁**：`kolv drift` 直接把 `git diff` 映射到受影响的过时百科页面；编译遇到新旧结论冲突自动拦截进 **Diff 审核箱**，红绿对比确认后一键落盘并记录 Git 快照。
- **零锁定、零外置数据库**：全部产出均为本地纯 Markdown（可直接用 Obsidian 打开）+ Node 原生 `node:sqlite`（FTS5 全文 + 384 维本地/神经向量 RRF 融合 + 1-hop 图谱），索引文件删掉也能毫秒级重建。

---

## 快速开始（30 秒上手）

> 环境要求：**Node.js >= 22.13**（原生免 Flag 内置 `node:sqlite`，无需 Docker，无需 C++ 编译）。

### 方式一：一行命令接入任意本地代码库（推荐）

```bash
# 1. 自动探测环境 Key / 本地 Ollama（零配置也可直接跑）、预估 Token 成本、编译仓库并写入 MCP 与 CLAUDE.md
npx kolv attach .

# 2. 启动可视化知识图谱、DeepWiki 与 Diff 审核箱
npx kolv serve --vault ./.wiki
# ➜ 浏览器打开 http://127.0.0.1:4789

# 3. 改完代码后，一键检测哪些已编译文档可能过时
npx kolv drift .
```

### 方式二：零门槛直接体验内置演示库

```bash
npx kolv serve
# ➜ 打开 http://127.0.0.1:4789（内置 2 套交互演示知识库，无需任何 API Key）
```

### 方式三：源码构建与测试

```bash
pnpm install && pnpm build
pnpm test    # 运行 @kolv/core、@kolv/mcp 与 kolv CLI/HTTP 全量自动化测试
pnpm serve
```

---

## 真实界面实拍

| DeepWiki 活架构百科 + 按需懒加载 Mermaid 拓扑图 | 矛盾冲突检测与 Git 红绿 Diff 审核箱 |
| :---: | :---: |
| ![DeepWiki Mermaid](./assets/screenshots/deepwiki-mermaid.png) | ![Diff Review Inbox](./assets/screenshots/diff-review-inbox.png) |

| 溯源问答（SQLite FTS5 + 语义向量 RRF + 1-hop 图谱） |
| :---: |
| ![Compile & Ask Q&A](./assets/screenshots/compile-ask-qa.png) |

---

## 真实代码库基准实测（Benchmark）

以下数据在 Apple Silicon + Node 24 环境下使用零 Key 静态编译与内置 `node:sqlite` 实测得出，可在任意本地仓库运行 `node scripts/benchmark.mjs <仓库路径>` 一键复现：

| 测试仓库 | 索引文件数 | 源码行数 (LOC) | 跨模块依赖边 | 全量编译耗时 | 上下文压缩比 | 混合检索平均延迟 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`kolv`**（本仓库） | 32 | 14,276 | 3 | **49 ms** | **29.5×** (`530 KB → 18 KB`) | **0.22 ms** |
| **`openclaw`**（大型生产仓库） | 2,500 | 433,675 | 328 | **558 ms** | **489.5×** (`16.1 MB → 33 KB`) | **0.21 ms** |

---

## 常用 CLI 命令

```bash
kolv attach [dir] [--vault <dir>] [--no-claude-md]     # 自动探测模型、成本预估、编译并配置 MCP & CLAUDE.md
kolv serve [--port 4789] [--vault <dir>]               # 启动本地 Web Studio（仅监听 127.0.0.1）
kolv drift [dir] [--vault <dir>] [--base <git-ref>]    # 基于 git diff 检测受影响的过时百科词条
kolv watch [dir] [--vault <dir>]                       # 后台静默监听变更并自动合入无冲突更新
kolv init [dir] [--schema personal|codebase] [--no-git]# 初始化本地 Markdown 知识库
kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] [--auto-accept] [--ci-report <file>]
kolv review [--accept <id> [--force] | --reject <id>]  # 终端审核暂存 Diff 提案
kolv search <query> [--vault <dir>]                    # SQLite FTS5 + 384 维向量 RRF 混合检索
kolv mcp [vaultDir | --vault <dir>]                    # 启动标准 Stdio MCP Server（5 个读写工具）
```

### 一键接入 Claude Code / Cursor / Codex（MCP）

运行 `npx kolv attach .` 会自动写入 `.mcp.json` 和 `.cursor/mcp.json`，也可手动接入：

```bash
claude mcp add kolv -- npx -y kolv mcp "/path/to/your/vault"
```

内置 5 个 MCP 工具：`kolv_search`、`kolv_read_page`、`kolv_graph_neighbors`、`kolv_list_contradictions`、`kolv_propose_knowledge`。

### 支持的模型与向量引擎
开箱即用 **零 Key 离线编译器 + 本地 384 维混合向量**，也可自动识别本机环境变量或运行中的本地模型：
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

- **严格本地优先安全设计**：仅监听 `127.0.0.1` 并做 `Host`/`Origin`/`Sec-Fetch-Site` 防护、全跳转链路 DNS 级 SSRF 拦截、API Key 不写 `localStorage` 且阻断未知 Origin 外泄、Mermaid SVG 严格 `url(#...)` 白名单。详见 [SECURITY.md](./SECURITY.md)。
- **持续集成与自动化回归**：覆盖 `@kolv/core`、`@kolv/mcp`、`kolv` CLI/HTTP 的完整自动化测试套件（Node 22 & 24 CI 门禁）。详见 [CHANGELOG.md](./CHANGELOG.md)。

---

## 路线图

- [x] **v0.1**：本地 DeepWiki 与纯 Markdown 编译内核、SQLite FTS5 + 384 维/神经向量 RRF、智能自动合入 + 矛盾 Diff 审核箱、`kolv attach` + `CLAUDE.md` 自动同步 + `kolv drift`、PDF/YouTube/B站/GitHub PR 解析、原生 MCP Server、暗黑旗舰 UI
- [ ] **v0.2**：Tree-sitter WASM 完整 AST 调用图、按模块增量 LLM 重编译、官方 GitHub Action PR 审阅机器人
- [ ] **v0.3**：Tauri v2 轻量原生桌面端（macOS / Windows / Linux）与浏览器一键剪藏插件
- [ ] **v1.0**：团队私有化自托管模式、飞书 / Confluence / Notion / Slack 企业级连接器

---

## 欢迎贡献 & License

欢迎提交 PR 贡献更多解析器、AST 语言支持与领域模板，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

MIT © [Kolv Contributors](./LICENSE)
