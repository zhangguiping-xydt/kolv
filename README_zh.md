<div align="center">

# Kolv

**Local-First AI 知识编译器**

把散乱的文档、网页、笔记与 Git 代码仓库，持续编译成**人类可读（100% 兼容 Obsidian）、AI 可用（原生 MCP）、可审核可溯源（Git Diff + 矛盾检测）**的本地活百科与知识图谱。

[English](./README.md) · [中文文档](./README_zh.md)

</div>

---

## 为什么做 Kolv？

- **传统 RAG 不会复利**：每次提问都在切碎的文档里临时拼凑，知识无法沉淀演进。
- **手工 PKM 令人崩溃**：90% 的人在 Obsidian/Notion 建完目录三个月后就放弃整理。
- **AI 编程工具反复失忆**：在 Claude Code、Cursor、Codex 间切换，项目架构与踩坑经验全散落各处。

**Kolv 像编译器一样工作**：把 `raw/` 原始资料和代码仓库持续编译成互相双链的纯 Markdown 活百科（`wiki/`），人类与 AI 共享同一份本地真相。

## 核心特性

- **双场景开箱即用**：同时支持 **个人知识库（Personal Wiki）** 与 **代码仓库活百科（Codebase Living Wiki）**。
- **Git 风格 Diff 审核 + 矛盾检测**：AI 绝不静默覆盖你的笔记。所有变更先进入 Review Inbox，高亮观点/规范冲突与原文溯源引用，一键 **Accept & Commit** 或 **Reject**。
- **纯 Markdown + 零外部数据库依赖**：底层 100% 纯 `.md` 文件 + `[[双链]]` + Git 快照 + 内置 SQLite（`FTS5` 全文 + 图谱索引），无需 Docker、无需 Neo4j、零锁定。
- **原生 MCP 接入**：一键复制到 Claude Code / Cursor / Codex / Antigravity，不仅能精准检索图谱，还能把开发踩坑自动反写到待审队列。
- **零门槛体验**：内置免 API Key 演示知识库，启动即体验知识图谱、Diff 冲突审核与溯源问答。

## 快速开始

```bash
pnpm install
pnpm build

# 启动本地 Web UI（内置免 Key 演示知识库）
pnpm serve
```

## License

MIT
