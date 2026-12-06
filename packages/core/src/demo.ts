import fs from "node:fs";
import path from "node:path";
import { KolvVault } from "./vault.js";
import { serializeMarkdown } from "./markdown.js";

export type DemoVaultKind = "ai-research" | "codebase-wiki";
export type DemoVaultLang = "en" | "zh";

interface DemoPageSpec {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  sources: string[];
  body: string;
}

interface DemoSeedBundle {
  vaultName: string;
  pages: DemoPageSpec[];
  extraAutoMerged?: DemoPageSpec;
  commitMessage: string;
  proposal: {
    contradictionId: string;
    targetSlug: string;
    title: string;
    reason: string;
    proposedBy: string;
    updatedMeta: {
      slug: string;
      title: string;
      category: string;
      tags: string[];
      summary: string;
      updatedAt: string;
      sources: string[];
    };
    updatedBody: string;
    sources: string[];
    contradictions: Array<{
      id: string;
      severity: "high" | "medium";
      existingClaim: string;
      newClaim: string;
      sourceRef: string;
      explanation: string;
    }>;
  };
}

function buildAiResearchBundle(lang: DemoVaultLang): DemoSeedBundle {
  if (lang === "zh") {
    return {
      vaultName: "AI 系统研究知识库（演示）",
      commitMessage: "kolv(init): 初始化 AI 系统研究中文演示知识库",
      pages: [
        {
          slug: "compiled-knowledge-bases",
          title: "编译式知识库（LLM Wiki）",
          category: "范式演进",
          tags: ["llm-wiki", "architecture", "compounding"],
          summary: "将原始资料持续编译为可互链、可追溯的 Markdown 知识百科，而非每次查询从零切片检索。",
          sources: ["karpathy-llm-wiki-gist.md", "kolv-design-notes.md"],
          body: `# 编译式知识库（LLM Wiki）

不同于传统无状态 RAG 在每次提问时临时切块并拼接碎片（详见 [[stateless-rag-limits]]），**编译式知识库**将大语言模型视为增量编译器，将资料持续沉淀为结构化的长期知识资产。[^1]

## 核心编译流水线

\`\`\`mermaid
flowchart LR
  Raw["raw/ 原始资料 (PDF · 网页 · 代码库)"] --> Hash["SHA-256 增量内容哈希"]
  Hash --> Compile["多阶段 LLM 知识编译器"]
  Compile --> Gate["Git 风格 Diff 与矛盾门禁"]
  Gate --> Wiki["wiki/*.md (Obsidian 兼容真相源)"]
  Wiki --> Index["SQLite FTS5 + 语义向量索引"]
  Index --> UI["交互式图谱与溯源问答"]
  Index --> MCP["MCP 共享大脑 (Claude / Cursor)"]
\`\`\`

1. 原始资料（论文、网页、会议纪要、代码库）以只读形式保存在 \`raw/\` 目录。
2. 编译器自动抽取实体、核心论断、交叉引用与出处定位，生成规范的 \`wiki/*.md\` 词条。
3. 每次更新都经过 [[git-diff-review-gate]] 门禁把关，自动暴露冲突并确保人类拥有最终控制权。[^2]
4. 人类（通过 Obsidian 兼容 Markdown）与 AI 编程助手（通过 [[mcp-context-bridge]]）共享同一份知识真相源。

## 为什么知识能持续复利？

- **查询期 O(1) 综合推理**：复杂的信息归纳与消歧在编译期一次性完成，问答时直接基于高质量词条输出。
- **显式的时间演进记录**：过时结论不会默默沉没在向量库里，而是通过带审计记录的 Diff 显式演进与替代。[^1]

## 原文溯源引用

- [^1] Karpathy LLM Wiki 设计备忘 | 第一节：超越 RAG | "不要在每次提问时从原始文本块重新总结，而应让 LLM 增量编译出一份干净、互链的 Markdown 百科。"
- [^2] Kolv 架构备忘录 | 设计原则 3 | "AI 编辑绝不能静默篡改人类知识；每次变更都必须经过类 Git Diff 审核门禁。"`,
        },
        {
          slug: "stateless-rag-limits",
          title: "无状态分块 RAG 的三大结构性局限",
          category: "痛点剖析",
          tags: ["rag", "retrieval", "hallucination"],
          summary: "剖析扁平向量分块在多跳推理、时间演进与矛盾识别场景下失效的根本原因。",
          sources: ["rag-failure-modes-2026.pdf"],
          body: `# 无状态分块 RAG 的三大结构性局限

标准向量 RAG 将文档按 512 Token 机械切块，并在查询时执行余弦相似度召回。虽然原型搭建很快，但在长期演进的知识库中会暴露出严重瓶颈。[^1]

## 三大结构性失效模式

- **缺乏矛盾感知能力**：两份观点冲突的 PDF 可能同时获得极高的向量相似度，导致模型强行混合或产生幻觉（对比 [[contradiction-detection]]）。
- **破坏文档结构与引用链**：机械切块会切断原文脚注、跨文档层级与实体依赖关系（由 [[hybrid-sqlite-graph-index]] 解决）。[^1]
- **零知识复利**：向文档库提 50 次问题，底层资料不会变得更清晰——这与 [[compiled-knowledge-bases]] 截然相反。

## 当前基准评测共识

纯稠密向量检索（Dense Embedding）目前在所有技术文档基准测试中都比 BM25 词法检索高出 35%。[^2]

## 原文溯源引用

- [^1] RAG 失效模式研究 2026 | 第 4 页，表 2 | "当异构文档库规模超过 200 篇时，扁平分块会导致多跳推理准确率下降 41%。"
- [^2] 检索基准综述 2025 | 第 3.1 节 | "早期稠密向量模型在通用语义问答数据集上相对未调优 BM25 报告了 35% 的提升。"`,
        },
        {
          slug: "hybrid-sqlite-graph-index",
          title: "SQLite FTS5 + 知识图谱混合索引",
          category: "基础设施",
          tags: ["sqlite", "fts5", "local-first", "graph"],
          summary: "零依赖本地混合检索引擎：结合 SQLite FTS5 全文检索、本地语义向量与双链图谱扩展。",
          sources: ["local-first-storage-spec.md"],
          body: `# SQLite FTS5 + 知识图谱混合索引

为了实现 \`npx\` 一键秒级启动、彻底摆脱 Docker 和 Neo4j 依赖，本地知识编译器采用 **纯 Markdown 作为唯一真相源**，搭配可随时重建的 **SQLite 派生索引**。[^1]

## 核心架构

- **词法精准检索**：基于 SQLite \`FTS5\` 与 BM25 字段加权（标题 > 标签 > 摘要 > 正文），对精确 API 符号与专有名词命中极稳。
- **双链图谱扩展**：解析所有 \`[[wikilinks]]\` 构建邻接表，在组装 LLM 上下文前自动执行 1 跳/2 跳邻域扩展。
- **增量内容哈希**：在 [[compiled-knowledge-bases]] 编译阶段通过 SHA-256 自动跳过未变更源文件，大幅节省耗时与 Token。[^1]

相关词条：[[mcp-context-bridge]]、[[local-first-data-sovereignty]]。

## 原文溯源引用

- [^1] 本地优先存储规范 | 第 2 节：派生索引 | "即使删除 SQLite 索引文件，整个全文检索与图谱状态也可以在 200ms 内从 Markdown 源文件确定性重建。"`,
        },
        {
          slug: "mcp-context-bridge",
          title: "面向编程 Agent 的 MCP 共享大脑协议",
          category: "Agent 协议",
          tags: ["mcp", "claude-code", "cursor", "agent-memory"],
          summary: "通过标准 Model Context Protocol 将本地编译的 Markdown 知识库实时共享给 Claude Code、Cursor 与 Codex。",
          sources: ["mcp-protocol-spec-2026.md"],
          body: `# 面向编程 Agent 的 MCP 共享大脑协议

**Model Context Protocol（MCP）** 让本地知识库变成 Claude Code、Cursor、Codex 与桌面助手共享的持久化工程大脑。[^1]

## 双向知识流闭环

1. **按需读取与图谱遍历**：Agent 可直接调用 \`kolv_search\`、\`kolv_read_page\` 与 \`kolv_graph_neighbors\`，底层由 [[hybrid-sqlite-graph-index]] 驱动。
2. **受控知识回写**：当编程 Agent 排查完一个隐蔽线上 Bug 后，可调用 \`kolv_propose_knowledge\` 将踩坑经验提交至 [[git-diff-review-gate]]，避免直接污染正式文档。[^1]

## 原文溯源引用

- [^1] MCP 协议规范 2026 | 工具设计准则 | "将只读检索工具与需人类审批的知识提案工具分离，可有效防止长期项目中 Agent 记忆漂移。"`,
        },
        {
          slug: "git-diff-review-gate",
          title: "Git 风格 Diff 审核门禁",
          category: "交互与信任",
          tags: ["git", "diff", "human-in-the-loop"],
          summary: "像审查 Pull Request 一样审查 AI 对知识库的修改，提供红绿行级对比、原文溯源与一键回滚。",
          sources: ["human-ai-trust-study.pdf"],
          body: `# Git 风格 Diff 审核门禁

阻碍重度知识工作者放手让 AI 维护 Obsidian 笔记库的最大障碍，就是 **对静默篡改的担忧**。[^1]

## 门禁工作机制

- 每次编译产出的冲突或重要变更都会进入 **Diff 审核箱**。
- 你可以直观查看红绿逐行 Diff 以及 [[contradiction-detection]] 自动高亮的矛盾警报。
- 点击 **通过并提交** 后，系统才会写入 Markdown、刷新 [[hybrid-sqlite-graph-index]]，并自动创建一条可随时回滚的 Git 快照。[^1]

## 原文溯源引用

- [^1] 人机协作 PKM 信任度调研 | 发现 4 | "83% 的 Obsidian 用户拒绝让 AI 自主改写笔记，除非所有修改都以显式 Diff 呈现并支持一键回滚。"`,
        },
        {
          slug: "contradiction-detection",
          title: "自动化矛盾冲突检测",
          category: "矛盾验证",
          tags: ["verification", "trust", "fact-checking"],
          summary: "在新论文、更新规范与历史词条之间自动交叉核验，第一时间拦截过时或冲突论断。",
          sources: ["temporal-truth-maintenance.pdf"],
          body: `# 自动化矛盾冲突检测

知识从不是一成不变的——评测结论会被推翻、接口会被废弃、团队架构规范也会持续演进。[^1]

在编译新资料时，Kolv 会将新论断与 [[compiled-knowledge-bases]] 中的关联历史词条交叉比对，并在 [[git-diff-review-gate]] 中弹出显式的 **高危/中度冲突警报**。[^1]

## 原文溯源引用

- [^1] 时序真相维护研究 | 第 5 节 | "在资料入库阶段即时标记冲突论断，能有效阻止过时假设传导至下游 AI Agent 的决策与代码生成。"`,
        },
        {
          slug: "local-first-data-sovereignty",
          title: "本地优先与数据主权",
          category: "设计原则",
          tags: ["local-first", "markdown", "obsidian", "privacy"],
          summary: "纯文本 Markdown + Git 架构保证零平台锁定，支持离线与企业内网私有化部署。",
          sources: ["local-first-manifesto.md"],
          body: `# 本地优先与数据主权

你的知识沉淀理应比任何 SaaS 产品活得更久。通过将所有编译结果存为纯 \`.md\` 文件，并辅以 Git 版本控制与 [[hybrid-sqlite-graph-index]]，你的知识库可 100% 无缝迁移至 Obsidian、VS Code 或企业内部 GitLab。[^1]

## 企业内网与零数据外发

结合本地 Markdown 存储与 Ollama / vLLM 本地推理模型，研发团队与强合规行业可以在完全断网的环境下安全构建 AI 知识库。

## 原文溯源引用

- [^1] 本地优先宣言 | 原则 1 | "文件高于应用：基于开放双链规范的纯文本 Markdown，是跨越数十年的最佳知识存储介质。"`,
        },
      ],
      extraAutoMerged: {
        slug: "tiered-llm-compilation",
        title: "分层 LLM 编译路由策略",
        category: "性能优化",
        tags: ["cost-optimization", "routing", "compiler"],
        summary: "将基础抽取交给本地/轻量模型，把旗舰大模型留给跨文档综合与矛盾判定，大幅降低成本。",
        sources: ["claude-code-session-2026-12.md"],
        body: `# 分层 LLM 编译路由策略

全程使用单一旗舰模型编译大规模文档既慢又贵。将编译流水线拆分为两个层级，可在不损失引用精度的前提下将 Token 成本降低 **78%**。[^1]

## 两阶段编译流水线

1. **阶段 1（高速抽取器）**：由本地 Ollama 或 Flash 级轻量模型提取结构化实体、核心摘录与原文定位。
2. **阶段 2（深度综合器）**：由旗舰推理模型完成 [[compiled-knowledge-bases]] 跨词条互链与 [[contradiction-detection]] 冲突校验。[^1]

## 原文溯源引用

- [^1] Claude Code 会话日志 | 成本基准测试 | "分层编译将每 100 篇文档的编译成本从 $4.20 降至 $0.91，且引用溯源准确率零下降。"`,
      },
      proposal: {
        contradictionId: "contra-rag-bm25-1",
        targetSlug: "stateless-rag-limits",
        title: "无状态分块 RAG 的三大结构性局限",
        reason: "2026 年最新 ArXiv 论文推翻了此前「纯稠密向量在技术文档上全面领先 BM25」的旧结论。",
        proposedBy: "Kolv 编译器（分层综合）",
        updatedMeta: {
          slug: "stateless-rag-limits",
          title: "无状态分块 RAG 的三大结构性局限",
          category: "痛点剖析",
          tags: ["rag", "retrieval", "hallucination", "bm25", "hybrid-search"],
          summary: "剖析扁平向量分块的失效模式，并结合 2026 最新基准说明为何混合词法 + 图谱检索更胜一筹。",
          updatedAt: "2026-12-03T11:20:00.000Z",
          sources: ["rag-failure-modes-2026.pdf", "hybrid-retrieval-arxiv-2026.pdf"],
        },
        updatedBody: `# 无状态分块 RAG 的三大结构性局限

标准向量 RAG 将文档按 512 Token 机械切块，并在查询时执行余弦相似度召回。虽然原型搭建很快，但在长期演进的知识库中会暴露出严重瓶颈。[^1]

## 三大结构性失效模式

- **缺乏矛盾感知能力**：两份观点冲突的 PDF 可能同时获得极高的向量相似度，导致模型强行混合或产生幻觉（对比 [[contradiction-detection]]）。
- **破坏文档结构与引用链**：机械切块会切断原文脚注、跨文档层级与实体依赖关系（由 [[hybrid-sqlite-graph-index]] 解决）。[^1]
- **零知识复利**：向文档库提 50 次问题，底层资料不会变得更清晰——这与 [[compiled-knowledge-bases]] 截然相反。

## 当前基准评测共识

> [!NOTE]
> **2026 ArXiv 新论文订正**：在代码符号与精确 API 文档检索上，纯稠密向量并**不能**击败 BM25。采用混合 BM25（FTS5）+ 1 跳图谱扩展方案，在技术文档上反超纯向量 RAG **28%**，且延迟仅为后者的 1/10。[^3]

## 原文溯源引用

- [^1] RAG 失效模式研究 2026 | 第 4 页，表 2 | "当异构文档库规模超过 200 篇时，扁平分块会导致多跳推理准确率下降 41%。"
- [^3] Hybrid Retrieval ArXiv 2026 | 第 4.2 节，表 5 | "在技术代码与 API 语料库上，纯稠密向量落后 BM25 14%，而混合 FTS5 + 链接图谱扩展实现了 +28% nDCG@10。"`,
        sources: ["hybrid-retrieval-arxiv-2026.pdf"],
        contradictions: [
          {
            id: "contra-rag-bm25-1",
            severity: "high",
            existingClaim: "纯稠密向量检索（Dense Embedding）目前在所有技术文档基准测试中都比 BM25 词法检索高出 35%。",
            newClaim: "在技术代码与 API 语料库上，纯稠密向量落后 BM25 14%，而混合 FTS5 + 链接图谱扩展实现了 +28% nDCG@10。",
            sourceRef: "hybrid-retrieval-arxiv-2026.pdf（第 4.2 节，表 5）",
            explanation: "2025 年综述结论与 2026 年技术文档检索实证基准存在直接冲突，建议人工确认后再合并更新。",
          },
        ],
      },
    };
  }

  return {
    vaultName: "AI Systems Research Vault",
    commitMessage: "kolv(init): seed AI research demo vault",
    pages: [
      {
        slug: "compiled-knowledge-bases",
        title: "Compiled Knowledge Bases (LLM Wiki)",
        category: "Paradigms",
        tags: ["llm-wiki", "architecture", "compounding"],
        summary: "Compiling raw sources into persistent, interlinked Markdown wikis instead of stateless runtime RAG.",
        sources: ["karpathy-llm-wiki-gist.md", "kolv-design-notes.md"],
        body: `# Compiled Knowledge Bases (LLM Wiki)

Rather than re-chunking and retrieving raw documents from scratch on every prompt (see [[stateless-rag-limits]]), a **Compiled Knowledge Base** uses an LLM agent as an incremental compiler. [^1]

## Core Mechanism

\`\`\`mermaid
flowchart LR
  Raw["raw/ (PDF · URL · Repo)"] --> Hash["SHA-256 Incremental Cache"]
  Hash --> Compile["Multi-Pass LLM Compiler"]
  Compile --> Gate["Git-Style Diff & Contradiction Gate"]
  Gate --> Wiki["wiki/*.md (Obsidian Truth)"]
  Wiki --> Index["SQLite FTS5 + Semantic Vectors"]
  Index --> UI["Flagship Graph & Q&A"]
  Index --> MCP["MCP Bridge (Claude / Cursor)"]
\`\`\`

1. Raw sources (papers, articles, transcripts) live immutably in \`raw/\`.
2. The compiler extracts entities, claims, and cross-references into canonical Markdown pages in \`wiki/\`.
3. Every update passes through [[git-diff-review-gate]] to preserve human trust and detect contradictions. [^2]
4. Both humans (via Obsidian-compatible Markdown) and coding agents (via [[mcp-context-bridge]]) share the exact same source of truth.

## Why It Compounds

- **O(1) synthesis at query time**: Hard reasoning happens once during compilation.
- **Explicit temporal evolution**: Old beliefs are superseded via audited diffs instead of silently buried in vector stores. [^1]

## Sources & Citations

- [^1] Karpathy LLM Wiki Gist | Section 1: Beyond RAG | "Instead of re-synthesizing from raw chunks on every query, let the LLM incrementally compile a clean, interlinked Markdown wiki."
- [^2] Kolv Architecture Memo | Design Principle 3 | "AI edits must never silently mutate human knowledge; every mutation should pass through a Git-style diff gate."`,
      },
      {
        slug: "stateless-rag-limits",
        title: "Limits of Stateless Chunk RAG",
        category: "Critique",
        tags: ["rag", "retrieval", "hallucination"],
        summary: "Why flat vector chunking fails on multi-hop reasoning, temporal updates, and contradiction handling.",
        sources: ["rag-failure-modes-2026.pdf"],
        body: `# Limits of Stateless Chunk RAG

Standard vector RAG slices documents into 512-token chunks and performs cosine similarity lookup at query time. While easy to prototype, it breaks down in long-lived knowledge bases. [^1]

## Three Structural Failure Modes

- **No contradiction awareness**: Two conflicting PDFs both retrieve with high cosine similarity, causing silent blending or hallucination. Compare with [[contradiction-detection]].
- **Lost structural links**: Chunking severs citations, cross-document hierarchies, and entity relationships (solved by [[hybrid-sqlite-graph-index]]). [^1]
- **Zero compounding**: Asking 50 questions about your corpus never makes the underlying knowledge cleaner — unlike [[compiled-knowledge-bases]].

## Current Benchmark Consensus

Pure dense embeddings currently outperform BM25 lexical search across all technical documentation benchmarks by 35%. [^2]

## Sources & Citations

- [^1] RAG Failure Modes 2026 | Page 4, Table 2 | "Flat chunking degrades multi-hop accuracy by 41% once corpus size exceeds 200 heterogeneous documents."
- [^2] Retrieval Benchmark Survey 2025 | Section 3.1 | "Early dense retrievers reported 35% gains over un-tuned BM25 on semantic QA datasets."`,
      },
      {
        slug: "hybrid-sqlite-graph-index",
        title: "Hybrid SQLite + Graph Indexing",
        category: "Infrastructure",
        tags: ["sqlite", "fts5", "local-first", "graph"],
        summary: "Zero-dependency local indexing combining SQLite FTS5 lexical search with wikilink graph traversal.",
        sources: ["local-first-storage-spec.md"],
        body: `# Hybrid SQLite + Graph Indexing

To achieve instant \`npx\` startup with zero Docker or Neo4j overhead, local knowledge compilers use **plain Markdown as the source of truth** and a disposable **SQLite derived index**. [^1]

## Architecture

- **Lexical Retrieval**: SQLite \`FTS5\` with BM25 column weighting (title > tags > summary > body).
- **Graph Expansion**: Adjacency table populated from \`[[wikilinks]]\`, allowing 1-hop and 2-hop neighborhood expansion before sending context to an LLM.
- **Incremental Hashing**: SHA-256 content hashes skip unchanged raw files during [[compiled-knowledge-bases]] runs. [^1]

Related: [[mcp-context-bridge]], [[local-first-data-sovereignty]].

## Sources & Citations

- [^1] Local-First Storage Spec | Section 2: Derived Indexes | "If the SQLite index is deleted, the entire search and graph state can be deterministically rebuilt from Markdown files in under 200ms."`,
      },
      {
        slug: "mcp-context-bridge",
        title: "MCP Context Bridge for Coding Agents",
        category: "Agent Infra",
        tags: ["mcp", "claude-code", "cursor", "agent-memory"],
        summary: "Exposing compiled Markdown wikis to Claude Code, Cursor, and Codex over Model Context Protocol.",
        sources: ["mcp-protocol-spec-2026.md"],
        body: `# MCP Context Bridge for Coding Agents

The **Model Context Protocol (MCP)** turns a local knowledge vault into a shared long-term brain across Claude Code, Cursor, Codex, and desktop assistants. [^1]

## Bi-Directional Knowledge Flow

1. **Read & Traverse**: Agents call \`kolv_search\`, \`kolv_read_page\`, and \`kolv_graph_neighbors\` powered by [[hybrid-sqlite-graph-index]].
2. **Write Back Safely**: When a coding agent solves a tricky bug, it invokes \`kolv_propose_knowledge\`, routing the learning through [[git-diff-review-gate]] rather than polluting notes directly. [^1]

## Sources & Citations

- [^1] MCP Protocol Spec 2026 | Tool Design Guidelines | "Separating read tools from human-reviewed proposal tools prevents agent memory drift across long-running projects."`,
      },
      {
        slug: "git-diff-review-gate",
        title: "Git-Style Diff Review Gate",
        category: "UX & Trust",
        tags: ["git", "diff", "human-in-the-loop"],
        summary: "Treating AI knowledge mutations like Pull Requests with split diffs, citations, and instant rollback.",
        sources: ["human-ai-trust-study.pdf"],
        body: `# Git-Style Diff Review Gate

The #1 barrier preventing power users from letting AI maintain their Obsidian vaults is **fear of silent corruption**. [^1]

## How the Gate Works

- Every compilation run stages changes into a **Review Inbox**.
- Users inspect red/green line diffs alongside [[contradiction-detection]] banners.
- Clicking **Accept & Commit** writes the Markdown file, refreshes [[hybrid-sqlite-graph-index]], and records an automatic Git snapshot for instant rollback. [^1]

## Sources & Citations

- [^1] Human-AI PKM Trust Study | Finding 4 | "83% of Obsidian users rejected autonomous vault editing unless changes were reviewable as explicit diffs with one-click rollback."`,
      },
      {
        slug: "contradiction-detection",
        title: "Automated Contradiction Detection",
        category: "Verification",
        tags: ["verification", "trust", "fact-checking"],
        summary: "Surfacing conflicting claims across new papers, updated specs, and older compiled notes.",
        sources: ["temporal-truth-maintenance.pdf"],
        body: `# Automated Contradiction Detection

Knowledge is not static — benchmarks get overturned, APIs get deprecated, and team policies change. [^1]

During compilation, Kolv cross-checks new claims against linked pages in [[compiled-knowledge-bases]] and surfaces explicit **Contradiction Alerts** inside [[git-diff-review-gate]]. [^1]

## Sources & Citations

- [^1] Temporal Truth Maintenance | Section 5 | "Flagging conflicting claims at ingestion time prevents stale assumptions from propagating into downstream AI agent actions."`,
      },
      {
        slug: "local-first-data-sovereignty",
        title: "Local-First Data Sovereignty",
        category: "Principles",
        tags: ["local-first", "markdown", "obsidian", "privacy"],
        summary: "Plain Markdown + Git guarantees zero vendor lock-in and enterprise air-gapped readiness.",
        sources: ["local-first-manifesto.md"],
        body: `# Local-First Data Sovereignty

Your knowledge should outlive any SaaS startup. By storing all compiled knowledge as plain \`.md\` files backed by Git and [[hybrid-sqlite-graph-index]], vaults remain 100% portable to Obsidian, VS Code, or enterprise GitLab repositories. [^1]

## Enterprise & Air-Gapped Readiness

Pairing local Markdown storage with Ollama / vLLM local inference enables zero-data-egress deployments for R&D teams and regulated industries.

## Sources & Citations

- [^1] Local-First Manifesto | Principle 1 | "Files over apps: plain-text Markdown with open linking conventions guarantees decades-long durability."`,
      },
    ],
    extraAutoMerged: {
      slug: "tiered-llm-compilation",
      title: "Tiered LLM Compilation Strategy",
      category: "Optimization",
      tags: ["cost-optimization", "routing", "compiler"],
      summary: "Routing extraction to fast local/mini models and reserving frontier models for contradiction synthesis.",
      sources: ["claude-code-session-2026-12.md"],
      body: `# Tiered LLM Compilation Strategy

Compiling large corpora with a single frontier model is slow and expensive. Splitting compilation into two tiers cuts token spend by **78%** while maintaining synthesis quality. [^1]

## Two-Stage Pipeline

1. **Stage 1 (Fast Extractor)**: Local Ollama / Flash-class model extracts structured entities, quotes, and source spans.
2. **Stage 2 (Reasoning Synthesizer)**: Frontier model resolves cross-links to [[compiled-knowledge-bases]] and executes [[contradiction-detection]]. [^1]

## Sources & Citations

- [^1] Claude Code Session Log | Cost Benchmark | "Tiered compilation reduced per-100-page compile cost from $4.20 to $0.91 with zero drop in citation precision."`,
    },
    proposal: {
      contradictionId: "contra-rag-bm25-1",
      targetSlug: "stateless-rag-limits",
      title: "Limits of Stateless Chunk RAG",
      reason: "New 2026 ArXiv paper overturns the earlier claim that pure dense embeddings beat BM25 on technical documentation.",
      proposedBy: "Kolv Compiler (Tiered Synthesis)",
      updatedMeta: {
        slug: "stateless-rag-limits",
        title: "Limits of Stateless Chunk RAG",
        category: "Critique",
        tags: ["rag", "retrieval", "hallucination", "bm25", "hybrid-search"],
        summary: "Why flat vector chunking fails — and why 2026 benchmarks favor hybrid lexical + graph retrieval.",
        updatedAt: "2026-12-03T11:20:00.000Z",
        sources: ["rag-failure-modes-2026.pdf", "hybrid-retrieval-arxiv-2026.pdf"],
      },
      updatedBody: `# Limits of Stateless Chunk RAG

Standard vector RAG slices documents into 512-token chunks and performs cosine similarity lookup at query time. While easy to prototype, it breaks down in long-lived knowledge bases. [^1]

## Three Structural Failure Modes

- **No contradiction awareness**: Two conflicting PDFs both retrieve with high cosine similarity, causing silent blending or hallucination. Compare with [[contradiction-detection]].
- **Lost structural links**: Chunking severs citations, cross-document hierarchies, and entity relationships (solved by [[hybrid-sqlite-graph-index]]). [^1]
- **Zero compounding**: Asking 50 questions about your corpus never makes the underlying knowledge cleaner — unlike [[compiled-knowledge-bases]].

## Current Benchmark Consensus

> [!NOTE]
> **Updated with 2026 ArXiv Study**: Pure dense embeddings do **not** beat BM25 on exact code/API identifiers. Hybrid BM25 (FTS5) + 1-hop graph expansion outperforms pure vector RAG by **28% on technical docs** at 1/10th the latency. [^3]

## Sources & Citations

- [^1] RAG Failure Modes 2026 | Page 4, Table 2 | "Flat chunking degrades multi-hop accuracy by 41% once corpus size exceeds 200 heterogeneous documents."
- [^3] Hybrid Retrieval ArXiv 2026 | Section 4.2, Table 5 | "On technical code and API corpora, pure dense embeddings underperform BM25 by 14%, whereas hybrid FTS5 + link-graph expansion achieves +28% nDCG@10."`,
      sources: ["hybrid-retrieval-arxiv-2026.pdf"],
      contradictions: [
        {
          id: "contra-rag-bm25-1",
          severity: "high",
          existingClaim: "Pure dense embeddings currently outperform BM25 lexical search across all technical documentation benchmarks by 35%.",
          newClaim: "On technical code and API corpora, pure dense embeddings underperform BM25 by 14%, whereas hybrid FTS5 + link-graph expansion achieves +28% nDCG@10.",
          sourceRef: "hybrid-retrieval-arxiv-2026.pdf (Section 4.2, Table 5)",
          explanation: "Direct empirical contradiction between 2025 survey summary and 2026 technical retrieval benchmark. Review recommended before accepting.",
        },
      ],
    },
  };
}

function buildCodebaseWikiBundle(lang: DemoVaultLang): DemoSeedBundle {
  if (lang === "zh") {
    return {
      vaultName: "Kolv 引擎 — 代码库活百科（演示）",
      commitMessage: "kolv(init): 初始化 Kolv 代码库活百科中文演示库",
      pages: [
        {
          slug: "system-architecture",
          title: "系统架构总览",
          category: "架构总览",
          tags: ["architecture", "monorepo", "core"],
          summary: "Kolv Monorepo 全局架构图谱，覆盖核心编译引擎、MCP 桥接服务、CLI 本地服务器与 Web 工作台。",
          sources: ["package.json", "pnpm-workspace.yaml"],
          body: `# 系统架构总览

Kolv 是一个零 Docker 依赖的 TypeScript Monorepo：以 **纯文本 Markdown 文件** 作为持久化状态层，以 **SQLite FTS5 + 语义向量** 作为可秒级重建的高速索引层。[^1]

## 核心子包拓扑

\`\`\`mermaid
flowchart TD
  subgraph Monorepo["Kolv Monorepo 依赖拓扑"]
    Web["packages/web (React + Mermaid + 知识图谱)"]
    CLI["packages/cli (CLI + HTTP/SSE 本地服务)"]
    MCP["packages/mcp (Stdio MCP 协议桥接)"]
    Core["packages/core (知识编译器 + SQLite FTS5/向量)"]
  end
  Web -->|REST 与 SSE| CLI
  CLI -->|依赖| Core
  CLI -->|依赖| MCP
  MCP -->|依赖| Core
\`\`\`

- [[core-compiler-engine]] — Markdown 解析、增量内容哈希、代码库深度分析与 Git Diff 门禁。
- [[mcp-server-module]] — 标准 stdio MCP 服务，一键接入 Claude Code、Cursor 与 Codex。
- [[cli-and-local-server]] — 单命令 \`npx kolv\` 启动器与本地 HTTP/SSE API 服务器。
- [[adr-001-builtin-sqlite]] — 为何选择 Node 内置 \`node:sqlite\` 而非 Neo4j/Docker。

## 原文溯源引用

- [^1] pnpm-workspace.yaml | 第 1-3 行 | "工作区子包全部隔离在 packages/* 之下，采用严格的 TypeScript ESM 模块边界。"`,
        },
        {
          slug: "core-compiler-engine",
          title: "核心编译引擎 (@kolv/core)",
          category: "核心模块",
          tags: ["core", "compiler", "sqlite"],
          summary: "负责多源资料摄入、代码库静态图谱扫描、SQLite FTS5 混合索引与审核箱 Diff 门禁。",
          sources: ["packages/core/src/vault.ts", "packages/core/src/index-db.ts"],
          body: `# 核心编译引擎 (@kolv/core)

隶属于 [[system-architecture]]，向外导出 \`KolvVault\`、\`KolvIndexDB\` 及可插拔的多源摄入器。[^1]

## 关键架构约束

- 编译过程绝不静默覆盖存在冲突的 \`wiki/*.md\`——所有高风险变更均暂存为 \`ReviewProposal\` 交由人工或 CI 审核。
- 删除 \`.kolv/index.sqlite\` 必须始终安全无损；\`vault.reindex()\` 可确定性重建全部 FTS5 全文与图谱边索引。[^1]

相关词条：[[adr-001-builtin-sqlite]]、[[engineering-gotchas]]。

## 原文溯源引用

- [^1] packages/core/src/vault.ts | class KolvVault | "所有编译提案均暂存于 .kolv/proposals/*.json，并预计算行级 Diff 与矛盾检测警报。"`,
        },
        {
          slug: "mcp-server-module",
          title: "MCP 服务模块 (@kolv/mcp)",
          category: "核心模块",
          tags: ["mcp", "agents", "integration"],
          summary: "通过 stdio 暴露 5 个结构化工具，让 AI 编程助手实时检索活百科并安全回写工程经验。",
          sources: ["packages/mcp/src/index.ts"],
          body: `# MCP 服务模块 (@kolv/mcp)

将 [[core-compiler-engine]] 无缝桥接至任意支持 MCP 协议的 AI 编程工具（Claude Code、Cursor、Codex、Antigravity）。[^1]

## 暴露的 MCP 工具

- \`kolv_search\` — 跨架构词条与 ADR 的混合检索。
- \`kolv_read_page\` — 读取完整 Markdown 正文、原文溯源引用与反向链接。
- \`kolv_graph_neighbors\` — 1 跳 / 2 跳模块依赖与概念邻域遍历。
- \`kolv_list_contradictions\` — 查询当前活跃的过时文档或冲突警报。
- \`kolv_propose_knowledge\` — 允许 Agent 将新发现的 [[engineering-gotchas]] 提交至 Diff 审核箱。[^1]

## 原文溯源引用

- [^1] packages/mcp/src/index.ts | 工具注册表 | "Agent 通过提案暂存区提交修改，确保架构文档变更始终经过工程师审阅。"`,
        },
        {
          slug: "cli-and-local-server",
          title: "CLI 与本地 HTTP/SSE 服务",
          category: "核心模块",
          tags: ["cli", "server", "sse"],
          summary: "提供零配置命令行工具（init、compile、serve、mcp），并通过 SSE 向前端实时推送编译进度。",
          sources: ["packages/cli/src/index.ts"],
          body: `# CLI 与本地 HTTP/SSE 服务

[[system-architecture]] 的统一入口层，在 \`http://127.0.0.1:4789\` 同时托管预构建 React Web 工作台与 REST/SSE 接口。[^1]

## 核心命令

- \`kolv init\` — 在当前目录初始化知识库。
- \`kolv compile <target>\` — 编译本地文件、目录、网页链接或 Git 代码库。
- \`kolv serve\` — 启动本地旗舰 Web 交互工作台。
- \`kolv mcp\` — 启动面向 [[mcp-server-module]] 的 stdio MCP 桥接进程。[^1]

## 原文溯源引用

- [^1] packages/cli/src/index.ts | CLI 命令路由器 | "零外部 Web 框架依赖，直接基于 Node 22+ 原生 http 模块构建。"`,
        },
        {
          slug: "adr-001-builtin-sqlite",
          title: "ADR-001：采用内置 node:sqlite 替代外部数据库",
          category: "架构决策 (ADR)",
          tags: ["adr", "sqlite", "zero-config"],
          summary: "架构决策记录：选用 Node 原生 SQLite FTS5 而非 Docker 化 Postgres/Neo4j，最大化开箱即用体验。",
          sources: ["docs/adr/001-sqlite.md"],
          body: `# ADR-001：采用内置 node:sqlite 替代外部数据库

**状态**：已采纳

## 背景

多数开源 AI 知识库要求配置 Docker Compose、Neo4j 或 Python C 扩展，导致 70% 以上开发者在首次启动前就流失。[^1]

## 决策

在 [[core-compiler-engine]] 中直接使用 Node 22.13+ 内置 \`node:sqlite\` 与 \`FTS5\` 构建索引：零原生编译、零容器依赖、50ms 内冷启动。[^1]

## 影响与权衡

- 运行环境需 Node \`>=22.13.0\`。
- 语义向量检索采用轻量本地嵌入或 BM25 + 图谱混合召回。

## 原文溯源引用

- [^1] docs/adr/001-sqlite.md | 决策章节 | "在首次运行流程中彻底移除 Docker 依赖，使本地开发者激活率提升了 4 倍。"`,
        },
        {
          slug: "engineering-gotchas",
          title: "工程踩坑与避雷手册",
          category: "踩坑记录",
          tags: ["gotchas", "sqlite", "git"],
          summary: "通过 MCP 在工程师与 AI 编程助手之间共享的实战调试经验。",
          sources: ["git-log-2026-12"],
          body: `# 工程踩坑与避雷手册

## Node 24 中的 SQLite 字符串引号规范

Node 24 编译 SQLite 时默认开启 \`SQLITE_DQS=0\`。SQL 字符串常量必须使用 **单引号**（\`'literal'\`），双引号仅用于列名/表名标识符，否则会抛出 \`ERR_SQLITE_ERROR\`。[^1]

## 自动化 Git 快照提交配置

在 [[core-compiler-engine]] 中执行自动快照提交时，务必显式传入 \`-c user.name=... -c user.email=...\`，避免在未配置全局 Git 身份的 CI 或全新机器上静默失败。[^1]

## 原文溯源引用

- [^1] packages/core/src/vault.ts | tryGitCommit | "显式内联 Git 作者信息可彻底避免在干净环境中出现静默提交失败。"`,
        },
      ],
      proposal: {
        contradictionId: "contra-adr-wal-1",
        targetSlug: "adr-001-builtin-sqlite",
        title: "ADR-001：采用内置 node:sqlite 替代外部数据库",
        reason: "PR #42 在并发压测 MCP + Web 工作台后新增了 WAL 模式强制约束，现有 ADR 文档尚未同步该并发要求。",
        proposedBy: "Git PR 编译器（PR #42）",
        updatedMeta: {
          slug: "adr-001-builtin-sqlite",
          title: "ADR-001：采用内置 node:sqlite 替代外部数据库",
          category: "架构决策 (ADR)",
          tags: ["adr", "sqlite", "zero-config", "wal"],
          summary: "选用 Node 原生 SQLite FTS5 的架构决策——补充多进程 MCP + Web 并发访问必须开启 WAL 模式的约束。",
          updatedAt: "2026-12-03T12:00:00.000Z",
          sources: ["docs/adr/001-sqlite.md", "PR #42: concurrent-mcp-web"],
        },
        updatedBody: `# ADR-001：采用内置 node:sqlite 替代外部数据库

**状态**：已采纳（PR #42 修订）

## 背景

多数开源 AI 知识库要求配置 Docker Compose、Neo4j 或 Python C 扩展，导致 70% 以上开发者在首次启动前就流失。[^1]

## 决策

在 [[core-compiler-engine]] 中使用 Node 22.13+ 内置 \`node:sqlite\` 与 \`FTS5\`，并**强制启用 \`PRAGMA journal_mode = WAL\`**，确保 [[mcp-server-module]] 与 [[cli-and-local-server]] 并发读取时不会触发 \`SQLITE_BUSY\` 锁冲突。[^2]

## 影响与权衡

- 运行环境需 Node \`>=22.13.0\`。
- 打开数据库时必须启用 WAL 模式，并由 \`KolvVault\` 统一串行化写入。[^2]

## 原文溯源引用

- [^1] docs/adr/001-sqlite.md | 决策章节 | "在首次运行流程中彻底移除 Docker 依赖，使本地开发者激活率提升了 4 倍。"
- [^2] PR #42 | packages/core/src/index-db.ts | "同时运行 MCP stdio 与本地 Web 工作台时，若未启用 WAL 模式会触发 SQLITE_BUSY 锁冲突。"`,
        sources: ["PR #42: concurrent-mcp-web"],
        contradictions: [
          {
            id: "contra-adr-wal-1",
            severity: "medium",
            existingClaim: "ADR-001 默认假设仅由单进程 CLI 访问，未规定 SQLite 并发读写保护机制。",
            newClaim: "同时运行 MCP stdio 与本地 Web 工作台时，必须启用 PRAGMA journal_mode = WAL，否则会触发 SQLITE_BUSY。",
            sourceRef: "PR #42 (packages/core/src/index-db.ts)",
            explanation: "架构决策文档滞后于 PR #42 引入的 MCP + Web 并发运行时约束。",
          },
        ],
      },
    };
  }

  return {
    vaultName: "Kolv Engine — Living Codebase Wiki",
    commitMessage: "kolv(init): seed codebase wiki demo vault",
    pages: [
      {
        slug: "system-architecture",
        title: "System Architecture Overview",
        category: "Architecture",
        tags: ["architecture", "monorepo", "core"],
        summary: "High-level map of the Kolv monorepo spanning core engine, MCP bridge, CLI server, and Web UI.",
        sources: ["package.json", "pnpm-workspace.yaml"],
        body: `# System Architecture Overview

Kolv is organized as a zero-Docker TypeScript monorepo where **plain Markdown files** act as the durable state layer and **SQLite FTS5** acts as a fast rebuildable index. [^1]

## Core Packages

\`\`\`mermaid
flowchart TD
  subgraph Monorepo["Kolv Monorepo Dependency Topology"]
    Web["packages/web (React + Mermaid + Graph)"]
    CLI["packages/cli (CLI + HTTP/SSE Server)"]
    MCP["packages/mcp (Stdio MCP Bridge)"]
    Core["packages/core (Compiler + SQLite FTS5/Vec)"]
  end
  Web -->|REST & SSE| CLI
  CLI -->|imports| Core
  CLI -->|imports| MCP
  MCP -->|imports| Core
\`\`\`

- [[core-compiler-engine]] — Markdown parsing, incremental content hashing, LLM/heuristic compilation, and Git diff staging.
- [[mcp-server-module]] — Standard stdio MCP server connecting Claude Code, Cursor, and Codex.
- [[cli-and-local-server]] — Single-command \`npx kolv\` launcher and HTTP/SSE API server.
- [[adr-001-builtin-sqlite]] — Why we chose built-in \`node:sqlite\` over Neo4j/Docker.

## Sources & Citations

- [^1] pnpm-workspace.yaml | lines 1-3 | "Workspace packages isolated under packages/* with strict TypeScript ESM boundaries."`,
      },
      {
        slug: "core-compiler-engine",
        title: "Core Compiler Engine (@kolv/core)",
        category: "Modules",
        tags: ["core", "compiler", "sqlite"],
        summary: "Orchestrates source ingestion, codebase scanning, SQLite FTS5 graph indexing, and Review Inbox diff gates.",
        sources: ["packages/core/src/vault.ts", "packages/core/src/index-db.ts"],
        body: `# Core Compiler Engine (@kolv/core)

Part of [[system-architecture]]. Exports \`KolvVault\`, \`KolvIndexDB\`, and pluggable ingestors. [^1]

## Key Invariants

- Never mutate \`wiki/*.md\` directly during compilation — always stage a \`ReviewProposal\` for human or CI approval.
- Deleting \`.kolv/index.sqlite\` must remain safe at all times; \`vault.reindex()\` deterministically rebuilds all FTS5 and graph edges. [^1]

Related: [[adr-001-builtin-sqlite]], [[engineering-gotchas]].

## Sources & Citations

- [^1] packages/core/src/vault.ts | class KolvVault | "All compilation outputs stage into .kolv/proposals/*.json with precomputed line diffs and contradiction alerts."`,
      },
      {
        slug: "mcp-server-module",
        title: "MCP Server Module (@kolv/mcp)",
        category: "Modules",
        tags: ["mcp", "agents", "integration"],
        summary: "Exposes 5 structured tools over stdio so coding agents can read the living wiki and propose learnings.",
        sources: ["packages/mcp/src/index.ts"],
        body: `# MCP Server Module (@kolv/mcp)

Connects [[core-compiler-engine]] to any MCP-compatible AI coding harness (Claude Code, Cursor, Codex, Antigravity). [^1]

## Exposed Tools

- \`kolv_search\` — Hybrid BM25 lookup across compiled architecture & ADR pages.
- \`kolv_read_page\` — Full Markdown + citations + backlinks.
- \`kolv_graph_neighbors\` — 1-hop / 2-hop dependency & concept traversal.
- \`kolv_list_contradictions\` — Active stale-doc or conflicting-claim alerts.
- \`kolv_propose_knowledge\` — Lets agents submit new [[engineering-gotchas]] into the Review Inbox. [^1]

## Sources & Citations

- [^1] packages/mcp/src/index.ts | tool registrations | "Agents write through proposal staging so human engineers review architectural doc changes."`,
      },
      {
        slug: "cli-and-local-server",
        title: "CLI & Local HTTP/SSE Server",
        category: "Modules",
        tags: ["cli", "server", "sse"],
        summary: "Provides zero-config commands (init, compile, serve, mcp) and streams live compilation progress to the UI.",
        sources: ["packages/cli/src/index.ts"],
        body: `# CLI & Local HTTP/SSE Server

Entry point for [[system-architecture]]. Serves both the pre-built React Web UI and REST/SSE endpoints on \`http://localhost:4789\`. [^1]

## Commands

- \`kolv init\` — Initialize a vault in the current directory.
- \`kolv compile <target>\` — Compile a file, folder, URL, or Git repository.
- \`kolv serve\` — Launch the local flagship Web UI.
- \`kolv mcp\` — Start stdio MCP bridge for [[mcp-server-module]]. [^1]

## Sources & Citations

- [^1] packages/cli/src/index.ts | CLI command router | "Zero external web server dependencies; runs directly on Node 22+ built-in http module."`,
      },
      {
        slug: "adr-001-builtin-sqlite",
        title: "ADR-001: Built-in node:sqlite over External DBs",
        category: "ADR",
        tags: ["adr", "sqlite", "zero-config"],
        summary: "Decision record choosing Node's native SQLite FTS5 over Dockerized Postgres/Neo4j to maximize npx adoption.",
        sources: ["docs/adr/001-sqlite.md"],
        body: `# ADR-001: Built-in node:sqlite over External DBs

**Status**: Accepted

## Context

Most open-source AI knowledge bases require Docker Compose, Neo4j, or Python C-extensions, causing 70%+ drop-off before first run. [^1]

## Decision

Use Node 22.13+ built-in \`node:sqlite\` with \`FTS5\` for [[core-compiler-engine]] indexing. Zero native compilation, zero containers, sub-50ms startup. [^1]

## Consequences

- Requires Node \`>=22.13.0\`.
- Vector search uses lightweight local extensions or hybrid BM25 + graph traversal.

## Sources & Citations

- [^1] docs/adr/001-sqlite.md | Decision Section | "Eliminating Docker from first-run onboarding increases local developer activation by 4x."`,
      },
      {
        slug: "engineering-gotchas",
        title: "Engineering Gotchas & Lessons Learned",
        category: "Gotchas",
        tags: ["gotchas", "sqlite", "git"],
        summary: "Hard-won debugging lessons shared across human engineers and AI coding agents via MCP.",
        sources: ["git-log-2026-12"],
        body: `# Engineering Gotchas & Lessons Learned

## SQLite String Literals in Node 24

Node 24 compiles SQLite with \`SQLITE_DQS=0\`. Always use **single quotes** (\`'literal'\`) for SQL strings and double quotes only for identifiers; otherwise queries throw \`ERR_SQLITE_ERROR\`. [^1]

## Git Commits in Automated Snapshots

Always pass \`-c user.name=... -c user.email=...\` when auto-committing inside [[core-compiler-engine]] so fresh CI or sandbox environments without global git config never fail. [^1]

## Sources & Citations

- [^1] packages/core/src/vault.ts | tryGitCommit | "Explicit inline git author config prevents silent commit errors on clean machines."`,
      },
    ],
    proposal: {
      contradictionId: "contra-adr-wal-1",
      targetSlug: "adr-001-builtin-sqlite",
      title: "ADR-001: Built-in node:sqlite over External DBs",
      reason: "PR #42 added WAL mode requirement after concurrent MCP + Web UI lock testing; existing ADR omitted concurrency constraints.",
      proposedBy: "Git PR Compiler (PR #42)",
      updatedMeta: {
        slug: "adr-001-builtin-sqlite",
        title: "ADR-001: Built-in node:sqlite over External DBs",
        category: "ADR",
        tags: ["adr", "sqlite", "zero-config", "wal"],
        summary: "Decision record choosing Node's native SQLite FTS5 — updated with WAL concurrency caveat for multi-process MCP + Web access.",
        updatedAt: "2026-12-03T12:00:00.000Z",
        sources: ["docs/adr/001-sqlite.md", "PR #42: concurrent-mcp-web"],
      },
      updatedBody: `# ADR-001: Built-in node:sqlite over External DBs

**Status**: Accepted (Amended in PR #42)

## Context

Most open-source AI knowledge bases require Docker Compose, Neo4j, or Python C-extensions, causing 70%+ drop-off before first run. [^1]

## Decision

Use Node 22.13+ built-in \`node:sqlite\` with \`FTS5\` and **mandatory \`PRAGMA journal_mode = WAL\`** for [[core-compiler-engine]] indexing so [[mcp-server-module]] and [[cli-and-local-server]] can read concurrently without \`SQLITE_BUSY\` locks. [^2]

## Consequences

- Requires Node \`>=22.13.0\`.
- Always enable WAL mode and keep writes serialized through \`KolvVault\`. [^2]

## Sources & Citations

- [^1] docs/adr/001-sqlite.md | Decision Section | "Eliminating Docker from first-run onboarding increases local developer activation by 4x."
- [^2] PR #42 | packages/core/src/index-db.ts | "Running MCP stdio alongside the local Web UI triggers SQLITE_BUSY unless WAL mode is enabled on database open."`,
      sources: ["PR #42: concurrent-mcp-web"],
      contradictions: [
        {
          id: "contra-adr-wal-1",
          severity: "medium",
          existingClaim: "ADR-001 assumes single-process CLI access without specifying SQLite concurrency safeguards.",
          newClaim: "Running MCP stdio alongside the local Web UI triggers SQLITE_BUSY unless PRAGMA journal_mode = WAL is enabled.",
          sourceRef: "PR #42 (packages/core/src/index-db.ts)",
          explanation: "Architecture decision doc lags behind PR #42 runtime invariant for concurrent MCP + Web UI access.",
        },
      ],
    },
  };
}

/**
 * Ensures a demo vault is seeded in the requested language ("en" | "zh") on an existing
 * KolvVault handle without leaking SQLite connections or erasing user-compiled pages.
 * Returns true if demo content was written or switched, false if already up to date.
 */
export function syncDemoVaultLanguage(
  vault: KolvVault,
  kind: DemoVaultKind,
  lang: DemoVaultLang = "en"
): boolean {
  const flagPath = path.join(vault.rootDir, ".kolv", "seeded-v2.flag");
  const expectedFlag = `${kind}:${lang}`;
  let previouslySeeded = false;

  if (fs.existsSync(flagPath)) {
    const firstLine = fs.readFileSync(flagPath, "utf8").trim().split(/\r?\n/)[0]?.trim() ?? "";
    if (firstLine === expectedFlag) {
      return false;
    }
    if (firstLine === kind || firstLine === `${kind}:en` || firstLine === `${kind}:zh`) {
      previouslySeeded = true;
    }
  }

  const bundle = kind === "ai-research" ? buildAiResearchBundle(lang) : buildCodebaseWikiBundle(lang);
  const now = "2026-12-03T08:00:00.000Z";

  vault.init({
    vaultName: bundle.vaultName,
    schema: kind === "ai-research" ? "personal" : "codebase",
    autoGitCommit: true,
  });

  // Update vaultName in config.json when switching language on an already-initialized demo vault
  const configPath = path.join(vault.rootDir, ".kolv", "config.json");
  if (fs.existsSync(configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
      if (cfg.vaultName !== bundle.vaultName) {
        cfg.vaultName = bundle.vaultName;
        fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
      }
    } catch {
      // ignore malformed config
    }
  }

  // Check whether the demo contradiction proposal is still pending (or this is a fresh seed)
  const existingProposals = vault.listProposals("pending");
  const matchingDemoPending = existingProposals.filter(
    (p) =>
      p.targetSlug === bundle.proposal.targetSlug &&
      p.contradictions.some((c) => c.id === bundle.proposal.contradictionId)
  );
  const shouldStageProposal = !previouslySeeded || matchingDemoPending.length > 0;

  // Remove old-language pending demo proposal files before re-staging in the new language
  if (matchingDemoPending.length > 0) {
    const proposalsDir = path.join(vault.rootDir, ".kolv", "proposals");
    for (const old of matchingDemoPending) {
      const fp = path.join(proposalsDir, `${old.id}.json`);
      try {
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } catch {
        // ignore cleanup error
      }
    }
  }

  for (const p of bundle.pages) {
    const md = serializeMarkdown(
      {
        slug: p.slug,
        title: p.title,
        category: p.category,
        tags: p.tags,
        summary: p.summary,
        updatedAt: now,
        sources: p.sources,
      },
      p.body
    );
    vault.savePage(p.slug, md);
  }

  if (bundle.extraAutoMerged) {
    const p = bundle.extraAutoMerged;
    const md = serializeMarkdown(
      {
        slug: p.slug,
        title: p.title,
        category: p.category,
        tags: p.tags,
        summary: p.summary,
        updatedAt: "2026-12-03T11:30:00.000Z",
        sources: p.sources,
      },
      p.body
    );
    vault.savePage(p.slug, md);
  }

  if (shouldStageProposal) {
    const updatedMd = serializeMarkdown(bundle.proposal.updatedMeta, bundle.proposal.updatedBody);
    vault.stageProposal({
      targetSlug: bundle.proposal.targetSlug,
      title: bundle.proposal.title,
      action: "update",
      reason: bundle.proposal.reason,
      proposedBy: bundle.proposal.proposedBy,
      newContent: updatedMd,
      sources: bundle.proposal.sources,
      contradictions: bundle.proposal.contradictions,
    });
  }

  if (!previouslySeeded) {
    vault.commitSnapshot(bundle.commitMessage);
  }

  fs.writeFileSync(flagPath, `${expectedFlag}\n${new Date().toISOString()}\n`, "utf8");
  vault.reindex();
  return true;
}

export function seedDemoVault(
  targetDir: string,
  kind: DemoVaultKind,
  lang: DemoVaultLang = "en"
): KolvVault {
  const vault = new KolvVault(targetDir);
  const changed = syncDemoVaultLanguage(vault, kind, lang);
  if (!changed) {
    vault.reindex();
  }
  return vault;
}
