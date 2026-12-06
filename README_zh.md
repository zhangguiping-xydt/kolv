<div align="center">

<a href="#快速开始60-秒体验">
  <img src="./assets/hero-banner.svg" alt="Kolv — Local-First AI 知识编译器" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP Ready](https://img.shields.io/badge/MCP-原生支持-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 兼容](https://img.shields.io/badge/Obsidian-100%25%20兼容-a78bfa?style=flat-square)](./packages/core)
[![零 Docker](https://img.shields.io/badge/零%20Docker-内置%20SQLite%20FTS5-38bdf8?style=flat-square)](#系统架构)

[English](./README.md) · **简体中文**

</div>

---

## 为什么做 Kolv？

> **传统 RAG 不会复利，手工 PKM 令人崩溃，AI 编程工具反复失忆。**

- **传统切块 RAG**：每次提问都从零切块检索，既不会沉淀演进，还会把新旧冲突文档默默混在一起胡说八道。
- **传统笔记软件**（Obsidian / Notion）：90% 的人在三个月后死于"只收藏不整理"的分类焦虑。
- **AI 编程工具**（Claude Code / Cursor / Codex）：换个对话就忘掉项目架构、ADR 历史决策和踩过的坑。

**Kolv 像编译器一样持续编译你的知识**：把杂乱的 PDF、网页、YouTube/B站视频和 Git 代码库扔进去，自动编译成**互相双链的纯 Markdown 活百科**——带 **Git 风格 Diff 审核**、**自动矛盾检测**、**精确原文溯源**与**原生 MCP 协议**，同时服务人类与所有 AI Agent。

---

## 核心能力对比

| 核心维度 | **Kolv** | 重型 RAG (`RAGFlow` / `Dify`) | 传统笔记 (`Obsidian` / `Notion`) | Agent Memory SDK (`Mem0` / `Cognee`) | 简易 LLM Wiki 脚本 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **可持续复利的编译型 Markdown 百科** | **支持** | 不支持（碎块） | 纯手工整理 | 黑盒数据库 | 较简陋 |
| **Git 风格 Diff 审核与一键回滚** | **原生支持** | 无 | 无 | 无 | 无 |
| **自动矛盾检测（新旧观点/规范冲突）** | **原生告警卡** | 无 | 无 | 有限 | 手工写 Prompt |
| **100% 兼容 Obsidian（纯文件零锁定）** | **支持** | 不支持 | 仅 Obsidian | 不支持 | 部分支持 |
| **双场景：个人知识库 + 代码库活百科** | **原生双模式** | 偏文档库 | 纯手工 | 偏底层 API | 单一场景 |
| **原生 MCP（支持检索 + Agent 提案回写）** | **一键配置** | 部分 | 需插件 | 支持 | 部分 |
| **零 Docker / 零外置数据库极速启动** | **内置 `node:sqlite`** | 重度 Docker | 桌面软件 | 需部署图/向量库 | 仅命令行 |
| **旗舰暗黑 UI（实时图谱 + 溯源问答）** | **支持** | 企业后台风 | 仅图谱 | 无界面 | 无界面 |

---

## 核心特性

- **多源智能解析器**
  - **PDF 按页解析与拖拽上传**：纯本地逐页提取文本并保留 `[Page N/Total]` 精确页码溯源。
  - **Git 代码库 / GitHub PR & Issue**：自动扫描本地仓库模块与导出符号，或解析 GitHub PR/Issue 讨论，沉淀架构百科与 ADR 决策。
  - **YouTube & B站（Bilibili）**：自动识别视频链接，抓取字幕时间戳、分 P 章节与视频简介。
- **智能无冲突自动合并 + Git 风格 Diff 审核门禁与矛盾检测**
  - 默认支持 **Smart Auto-Merge**：无矛盾更新自动落盘并生成 Git 快照（也可切换为 **严格审阅** 模式全量进待审箱）；一旦检测到新旧观点或架构规范冲突，自动拦截在 **Review Inbox** 中呈现红绿行级 Diff、引用证据与 **Contradiction Detected（矛盾冲突对比卡）**。
- **零外部数据库混合检索引擎**
  - 基于 Node 原生 `node:sqlite`，融合 **`FTS5` BM25 全文检索 + 本地 384 维语义向量 / 神经 Embedding（OpenAI / Gemini / Ollama，RRF 融合）+ 1-hop 双链图谱扩展**。删除 `.kolv/index.sqlite` 随时可从纯 Markdown 毫秒重建。
- **真流式 SSE 编译体验**
  - 实时推送编译进度（扫描 → 哈希缓存跳过未变更源 → 抽取 → 交叉链接与冲突检测 → 暂存 Diff）。
- **双向原生 MCP 协议**
  - 一键接入 **Claude Code / Cursor / Codex / Antigravity**：Agent 不仅能查图谱、读原文、查冲突，还能调用 `kolv_propose_knowledge` 把踩坑经验反写到你的待审队列。
- **零门槛免 Key 体验**
  - 内置 **2 套精美演示库**（*AI Systems Research* 与 *Kolv Codebase Living Wiki*），无需填写任何 API Key 即可立刻体验知识图谱、冲突 Diff 审核与溯源问答。

---

## 系统架构

<p align="center">
  <img src="./assets/architecture.svg" alt="Kolv 系统架构图" width="100%" />
</p>

---

## 快速开始（60 秒体验）

> 环境要求：**Node.js >= 22.13**（直接复用原生免 Flag 内置 `node:sqlite`，无需 Docker，无需 C++ 编译）。

```bash
# 方式一：直接使用 npx 启动（自带免 Key 演示知识库）
npx kolv serve
# ➜ 浏览器打开 http://127.0.0.1:4789

# 方式二：在源码目录构建启动
pnpm install && pnpm build
pnpm serve
```

### 常用 CLI 命令

```bash
# 初始化个人知识库或代码仓库活百科
npx kolv init ./my-vault --schema personal
npx kolv init ./repo-wiki --schema codebase

# 编译 PDF、目录、本地 Git 仓库、YouTube/B站视频或 GitHub PR
npx kolv compile ./papers/hybrid-retrieval.pdf --vault ./my-vault
npx kolv compile https://github.com/owner/repo/pull/42 --vault ./repo-wiki
npx kolv compile https://www.bilibili.com/video/BV1xx411c7mD --vault ./my-vault

# 一键挂载到代码仓库（自动编译 + 写入 .mcp.json）或监听变更
npx kolv attach .
npx kolv watch . --vault ./.kolv-wiki

# 终端审核或混合检索
npx kolv review --vault ./my-vault
npx kolv search "SQLite 混合检索" --vault ./my-vault
```

### 一键接入 Claude Code / Cursor（MCP）

```bash
claude mcp add kolv -- npx -y kolv mcp "/path/to/your/vault"
```

### 支持的模型引擎
内置 **零 Key 离线启发式编译器**，也可在界面 Settings 中自由切换：
- **OpenAI / DeepSeek / OpenRouter**（支持自定义 Base URL）
- **Anthropic Claude** / **Google Gemini**
- **本地 Ollama**（100% 离线内网可用，天然适配企业安全需求）

---

## 路线图

- [x] **v0.1**：Local-first 纯 Markdown 编译内核、SQLite FTS5 + 向量 RRF 混合检索、Git Diff 审核与矛盾检测、PDF/YouTube/B站/GitHub PR/代码库解析、SSE 流式 UI、原生 MCP Server
- [ ] **v0.2**：官方 GitHub Action（Merge PR 自动增量更新仓库活文档）、Tree-sitter AST 符号调用图、`npm publish`（`npx kolv` 一行即用）
- [ ] **v0.3**：Tauri v2 轻量原生桌面端（macOS / Windows / Linux）与浏览器一键剪藏插件
- [ ] **v1.0**：团队私有化 Docker 自托管模式、飞书 / Confluence / Notion / Slack 企业级连接器生态

---

## 欢迎贡献 & License

欢迎提交 PR 扩展更多数据源解析器（微信公众号、飞书、Notion、播客、ArXiv）与领域编译 Schema！

MIT © [Kolv Contributors](./LICENSE)
