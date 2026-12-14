import React, { createContext, useContext, useEffect, useState } from "react";

export type Locale = "en" | "zh";

export const EN = {
  brandSubtitle: "AI Knowledge Compiler",
  activeVault: "Active Vault",
  navGraph: "Knowledge Graph",
  navWiki: "Wiki Explorer",
  navMemory: "Agent Memory",
  navInbox: "Review Inbox",
  navCompile: "Compile & Ask",
  filterPlaceholder: "Filter compiled wiki...",
  mcpConnect: "Use & Connect AI",
  systemSettings: "System & Model Settings",
  settingsShort: "Settings",
  localFirstBadge: "Local-First · Plain Markdown",
  booting: "Booting Kolv local SQLite FTS5 & Knowledge Graph...",
  loading: "Loading...",
  schemaPrefix: "schema",

  // Demo Vault friendly display names
  demoResearchLabel: "AI Systems Research (Demo)",
  demoCodebaseLabel: "Kolv Codebase Wiki (Demo)",

  // Graph View
  nodes: "Nodes",
  wikilinks: "Wikilinks",
  citations: "Citations",
  contradictionAlertSingular: "1 Contradiction Alert · Review Diff",
  contradictionAlertPlural: "{n} Contradiction Alerts · Review Diff",
  graphHint: "Drop PDF / Markdown here to grow live · Click any node",
  pendingContradictionOnNode: "Pending contradiction detected on this node.",
  openWikiEntry: "Open Wiki Entry",
  diffBtn: "Diff",

  // Wiki View
  selectWikiHint: "Select a compiled wiki entry from the sidebar or knowledge graph.",
  savedCommitted: "Saved & Git committed",
  cancel: "Cancel",
  committing: "Committing...",
  saveAndCommit: "Save & Git Commit",
  editMarkdown: "Edit Markdown",
  sourceCitations: "Source Citations",
  noCitations: "No structured citations attached yet.",
  outgoingLinks: "Outgoing Links",
  backlinks: "Backlinks",
  none: "None",
  noBacklinks: "No incoming links yet",
  obsidianCompat: "Obsidian-compatible plain Markdown",

  // Mermaid
  mermaidTitle: "mermaid · architecture diagram",
  code: "Code",
  diagram: "Diagram",
  copy: "Copy",
  copied: "Copied",
  renderingMermaid: "Rendering Mermaid diagram...",
  zoomOut: "Zoom Out",
  zoomIn: "Zoom In",
  resetZoom: "Reset Zoom",
  downloadSvg: "Download SVG",

  // Review Inbox
  reviewInbox: "Review Inbox",
  pending: "Pending",
  all: "All",
  inboxZeroTitle: "Inbox Zero!",
  inboxZeroDesc: "All compiled knowledge diffs have been reviewed.",
  selectProposalHint: "Select a proposal on the left to inspect its Git-style Markdown diff.",
  contradictionBadge: "Contradiction",
  contradictionBanner: "CONTRADICTION DETECTED",
  existingClaim: "Existing Vault Claim",
  newClaim: "New Incoming Claim",
  reject: "Reject",
  acceptAndCommit: "Accept & Commit",
  acceptAllSafe: "Accept Safe",
  acceptAllBtn: "Accept All",
  toastAcceptedBatch: "Accepted & committed {n} proposal(s) to Git",
  verdictSafeTitle: "AI Verdict · Safe to Accept",
  verdictSafeBody: "No conflicts with existing knowledge. Pure additive/refresh update backed by automatic Git rollback.",
  verdictConflictTitle: "AI Verdict · Recommended to Accept Newer Source",
  verdictConflictBody: "Newer source supersedes an older or drifted claim. Review the red/green comparison below — click Accept to update, or Reject to keep your original note.",
  actionCreate: "create",
  actionUpdate: "update",
  actionDeprecate: "deprecate",
  statusAccepted: "accepted",
  statusRejected: "rejected",

  // Compile & Ask
  compilerTitle: "Knowledge Compiler",
  compilerDesc: "Drop PDFs, paste YouTube / Bilibili / GitHub PR URLs, or point to a local Git repo.",
  sampleCompile: "1-Click Sample",
  tabFile: "PDF / File",
  tabUrl: "URL / Video / PR",
  tabRepo: "Git Repo",
  tabNote: "Raw Note",
  titlePlaceholderRepo: "Optional repository display name",
  titlePlaceholderUrl: "Optional custom title (auto-detected from YouTube / Bilibili / GitHub)",
  titlePlaceholderDefault: "Optional entry title",
  dropTitle: "Drop a PDF, Markdown, or text file here — or click to browse",
  dropSub: "PDFs are parsed page-by-page locally with exact [Page N] citations",
  fileReadySub: "Ready for page-level extraction & citation pinning",
  notePlaceholder: "Paste paper excerpts, meeting notes, architecture thoughts, or Claude/Cursor findings...",
  urlPlaceholder: "https://github.com/owner/repo/pull/42  |  youtube.com/watch?v=...  |  bilibili.com/video/BV...",
  repoPlaceholder: "/Users/you/projects/my-repo",
  autoDetected: "Auto-detected",
  parserGhPr: "GitHub PR / Issue Parser",
  parserGhRepo: "GitHub Repository Parser",
  parserYoutube: "YouTube Transcript Parser",
  parserBili: "Bilibili Video Parser",
  parserWeb: "Web Article Extractor",
  pillGh: "GitHub PR / Issue / Repo",
  pillYt: "YouTube Captions",
  pillBili: "Bilibili BV Video",
  compileBtn: "Compile & Stage Diff Proposal",
  compilingBtn: "Streaming Compilation ({p}%)...",
  streamReady: "Ready. Real-time SSE pipeline stages diffs into Review Inbox — never silently mutates your notes.",
  sseConnected: "Connected to Kolv SSE compiler stream...",
  inspectStaged: "Inspect {n} staged diff proposal(s) in Review Inbox",

  askTitle: "Ask Compiled Vault",
  askDesc: "Hybrid SQLite FTS5 + semantic vector RRF (neural / 384d local) + 1-hop graph expansion.",
  askPlaceholder: "Ask your compiled wiki (e.g. 'Why SQLite FTS5?')",
  askBtn: "Ask",
  askEmpty: "Ask a question to synthesize grounded answers from your linked wiki pages.",
  groundedAnswer: "Grounded Answer",
  referencedEntries: "Referenced Wiki Entries (Retrieval Provenance)",
  underlyingEvidence: "Underlying Evidence",
  suggestedQ1: "Why compiled wiki instead of stateless RAG?",
  suggestedQ2: "How does the MCP bridge prevent agent memory drift?",
  suggestedQ3: "How does SQLite FTS5 + Git work?",

  // Modals
  mcpModalTitle: "Use Your Knowledge · Connect AI",
  mcpModalDesc: "Pack focused context for any chat AI (ChatGPT, Claude, Gemini) or auto-connect coding agents via MCP.",
  claudeCodeCli: "Claude Code (1-line CLI)",
  genericMcpConfig: "Cursor / Claude Desktop / Generic MCP",
  mcpToolsLabel: "8 Built-in MCP Tools:",

  settingsModalTitle: "System Settings · Models, Embeddings & Vaults",
  llmProviderLabel: "LLM Compiler Provider",
  optLocalCompiler: "Local Zero-Key Compiler (Offline Heuristic)",
  optOpenai: "OpenAI / OpenAI-Compatible (DeepSeek, OpenRouter)",
  optAnthropic: "Anthropic (Claude)",
  optGemini: "Google Gemini",
  optOllama: "Local Ollama (100% Air-Gapped)",
  modelLabel: "Model",
  apiKeyLabel: "API Key (saved locally)",
  apiKeyNotNeeded: "Not needed",
  baseUrlLabel: "Custom Base URL (optional)",
  embeddingSectionLabel: "Semantic Search Engine",
  optEmbedLocal: "Built-in Local Search (Zero-Key)",
  optEmbedOllama: "Ollama Local Neural (Air-Gapped)",
  optEmbedOpenai: "OpenAI / Compatible Embeddings",
  optEmbedGemini: "Google Gemini Embeddings",
  openLocalVaultLabel: "Open or Create Local Obsidian/Markdown Vault",
  schemaPersonal: "Personal",
  schemaCodebase: "Codebase",
  openLocalVaultBtn: "Open Local Folder as Kolv Vault",
  openingVaultBtn: "Opening Vault...",

  // Toasts
  toastNotCompiled: "Entry [[{slug}]] has not been compiled yet.",
  toastSaved: "Saved wiki/{slug}.md & recorded Git snapshot",
  toastAccepted: "Accepted & Git committed wiki/{slug}.md",
  toastRejected: "Proposal rejected",
  toastOpened: "Opened local vault: {label}",
  toastCompiled: "Compilation staged in Review Inbox",
  toastCompiling: "Compiling into Kolv...",
  toastAutoMerged: "Auto-merged {merged} page(s) into wiki · {held} conflict(s) held for review",
  toastModelUnavailable: "{failed} source(s) were not compiled because the model call failed. They are retried on the next run.",
  testConnectionBtn: "Test Model Connection",
  testingConnectionBtn: "Testing...",
  settingsSavedHint: "Saved locally to ~/.kolv/credentials.json (0600, never sent to Git).",
  clearKeyBtn: "Clear Key",
  saveSettingsBtn: "Save & Close",
  toastSettingsSaved: "Settings saved for this session",

  // Cmd+K & Drag-Drop & Smart Auto-Merge
  cmdkTrigger: "Quick actions & search...",
  cmdkPlaceholder: "Search wiki, paste a URL to compile, or run a command...",
  cmdkCompileUrl: "Compile URL into vault",
  cmdkSectionPages: "Wiki Entries",
  cmdkSectionActions: "Quick Actions",
  cmdkNoResults: "No matching entries or commands.",
  dropOverlayTitle: "Drop to compile into Kolv",
  dropOverlaySub: "PDFs, Markdown & text files auto-compile with Smart Auto-Merge (contradictions stop for review)",
  smartAutoMergeOn: "Smart Auto-Merge: ON (halt only on conflicts)",
  smartAutoMergeOff: "Strict Review: stage all diffs",
  autoMergedCta: "{n} clean page(s) auto-merged into Wiki — Open latest",
  forceOverwrite: "Force Overwrite",
  bootError: "Failed to connect to Kolv local server",
  retryBtn: "Retry",
  fileEmpty: "File \"{name}\" is empty (0 bytes).",
  fileTooLarge: "File \"{name}\" exceeds the 25 MB upload limit.",
  fileReadError: "Failed to read \"{name}\" (folders and unreadable files are not supported).",
  toastAcceptedPartial: "Accepted {n} proposal(s); {failed} failed (stale or conflicted).",
  mcpLoadError: "Failed to load MCP configuration.",
  clipboardFailed: "Clipboard copy unavailable — select and copy manually.",
  staleConflictHint: "This page changed after the proposal was staged. Re-compile or force overwrite.",
  remoteUpdateBanner: "This page was updated on disk while you were editing.",
  reloadLatest: "Reload latest",
  keepMyDraft: "Keep my draft",
  unsavedLeaveConfirm: "You have unsaved Markdown edits. Discard them and navigate away?",
  toggleCitationsPanel: "Citations & Links",
  graphEmptyTitle: "This vault has no compiled wiki entries yet",
  graphEmptyDesc: "Switch to Compile & Ask or drop a PDF / Markdown file to build your knowledge graph.",
  // Onboarding & Local Source Discovery
  importLocalSourcesBtn: "Import Local Sources",
  onboardingTitle: "Import Local Repositories & Notes (Opt-In)",
  onboardingSubtitle: "Choose which folders to compile into your local Markdown knowledge brain. Nothing is scanned automatically.",
  onboardingPrivacyBanner: "100% Local-First · Nothing selected by default · Only checked folders are read when you click Compile · Auto-skips .env, secrets & hidden files",
  onboardingScanning: "Checking registered Obsidian vaults & local Git repositories...",
  onboardingEmpty: "No Obsidian vaults or Git repositories found in common developer folders. Add any folder path below.",
  onboardingBadgeObsidian: "Obsidian Vault",
  onboardingBadgeRepo: "Git Repo",
  onboardingBadgeDocs: "Docs Folder",
  onboardingBadgeFolder: "Custom Folder",
  onboardingScanUserFoldersBtn: "Also scan Documents / Desktop / Downloads for .md, .pdf & .txt folders",
  onboardingScanUserFoldersDone: "Scanned Documents / Desktop / Downloads (metadata only)",
  onboardingCustomPlaceholder: "/Users/you/projects/my-repo or /Users/you/notes",
  onboardingAddFolderBtn: "Add",
  browseFolderBtn: "Browse...",
  browsingFolderBtn: "Opening...",
  onboardingModeLabel: "Target Vault Strategy",
  onboardingModeSeparate: "Dedicated vault per source (Recommended — keeps code & notes separate)",
  onboardingModeCurrent: "Compile into current active vault",
  onboardingSkipBtn: "Skip, explore demos first",
  onboardingCompileBtn: "Compile {n} Selected Source(s)",
  onboardingCompilingBtn: "Compiling ({done}/{total})...",
  onboardingSelectHint: "Check 1 or more folders above to begin, or skip to explore the built-in demo vaults.",
  onboardingToastDone: "Compiled {n} local source(s) into Kolv",
  memTitle: "Self-Improving Agent Memory Compiler",
  memSubtitle: "Compile token-budgeted Context Packs for Claude Code, Cursor & Codex, sync rules, and auto-distill lessons from Git fixes and local coding sessions.",
  memKpiSaved: "Tokens Saved",
  memKpiCompression: "Wiki Compression",
  memKpiRecalls: "Agent Recalls",
  memKpiGuardrails: "Gotchas & ADRs",
  memKpiDrift: "Code Drift",
  memCheckDrift: "Check Git Drift",
  memCheckingDrift: "Checking...",
  memDriftClean: "Up to date",
  memDriftStale: "{n} stale page(s)",
  memDriftNoRepo: "No linked Git repo",
  memPackTitle: "Task Context Pack & Multi-Harness Sync",
  memPackDesc: "Assemble a token-budgeted context pack prioritizing relevant modules, Gotchas/ADRs, and active contradiction warnings.",
  memTaskPlaceholder: "Describe your current coding or research task (e.g. 'Fix OAuth token refresh race condition')...",
  memBudgetLabel: "Token Budget",
  memFormatLabel: "Target Harness",
  memCompilePackBtn: "Compile Context Pack",
  memCompilingPack: "Compiling...",
  memCopyPack: "Copy Pack",
  memCopiedPack: "Copied",
  memSyncTargetLabel: "Sync directly into local repo",
  memSyncBtn: "Write to {file}",
  memSyncing: "Writing...",
  memSyncDone: "Synced to {file}",
  memPackSavedLine: "Baseline {base} → Pack {pack} tokens (Saved {pct}%)",
  memIncludedPages: "Included Memory ({n})",
  memReasonSearch: "Top Match",
  memReasonGotcha: "Gotcha / ADR",
  memReasonNeighbor: "Graph Neighbor",
  memReasonContradiction: "Conflict",
  memDistillTitle: "Auto-Distill Work Exhaust → Diff Gate",
  memDistillDesc: "Zero maintenance tax: extract real bug fixes and user corrections from Git history or local AI sessions, then approve via Diff Inbox.",
  memDistillGitTab: "Git Fix History",
  memDistillSessionTab: "AI Agent Sessions",
  memGitRepoPlaceholder: "Local Git repository path...",
  memGitCommitsLabel: "Recent commits",
  memDistillGitBtn: "Distill Git Lessons",
  memDistilling: "Distilling...",
  memScanSessionsBtn: "Scan Local Claude / Codex Sessions",
  memScanningSessions: "Scanning...",
  memSessionsPrivacy: "Metadata-only scan of ~/.claude/projects & ~/.codex/sessions. API keys & tokens are scrubbed locally before staging.",
  memNoSessions: "No local Claude Code or Codex CLI sessions found on this machine.",
  memDistillSessionsBtn: "Distill Selected ({n}) → Diff Inbox",
  memOpenInboxNow: "Review in Diff Inbox →",
  memHotTitle: "Hot Recalled Memories & Live Telemetry",
  memHotEmpty: "No MCP or Context Pack recalls yet. Compile a Context Pack on the left or connect Claude Code / Cursor via MCP.",
  memRecallsUnit: "{n} hits",
  memRecentFeed: "Recent Recall Events",
} as const;

export type I18nKey = keyof typeof EN;

export const ZH: Record<I18nKey, string> = {
  brandSubtitle: "AI 知识编译器",
  activeVault: "当前知识库",
  navGraph: "知识图谱",
  navWiki: "百科文档",
  navMemory: "Agent 记忆",
  navInbox: "Diff 审核箱",
  navCompile: "导入与问答",
  filterPlaceholder: "筛选已编译词条...",
  mcpConnect: "使用与连接 AI",
  systemSettings: "系统与模型设置",
  settingsShort: "系统设置",
  localFirstBadge: "本地优先 · 纯 Markdown",
  booting: "正在启动 Kolv 本地 SQLite FTS5 与知识图谱...",
  loading: "加载中...",
  schemaPrefix: "模式",

  demoResearchLabel: "AI 系统论文库（演示）",
  demoCodebaseLabel: "Kolv 代码库活百科（演示）",

  // Graph View
  nodes: "个节点",
  wikilinks: "条双链",
  citations: "条引用",
  contradictionAlertSingular: "1 处矛盾冲突告警 · 审核 Diff",
  contradictionAlertPlural: "{n} 处矛盾冲突告警 · 审核 Diff",
  graphHint: "拖入 PDF / Markdown 原地生长图谱 · 点击节点查看详情",
  pendingContradictionOnNode: "该节点存在待审核的观点/架构矛盾冲突。",
  openWikiEntry: "打开百科词条",
  diffBtn: "审 Diff",

  // Wiki View
  selectWikiHint: "请从左侧列表或知识图谱中选择一篇已编译的百科词条。",
  savedCommitted: "已保存并生成 Git 快照",
  cancel: "取消",
  committing: "提交中...",
  saveAndCommit: "保存并提交 Git",
  editMarkdown: "编辑 Markdown",
  sourceCitations: "原文溯源引用",
  noCitations: "暂未附加结构化原文引用。",
  outgoingLinks: "引用出链",
  backlinks: "反向链接",
  none: "无",
  noBacklinks: "暂无其他页面链入",
  obsidianCompat: "100% 兼容 Obsidian 纯 Markdown",

  // Mermaid
  mermaidTitle: "mermaid · 架构拓扑图",
  code: "源码",
  diagram: "图表",
  copy: "复制",
  copied: "已复制",
  renderingMermaid: "正在渲染 Mermaid 架构图...",
  zoomOut: "缩小",
  zoomIn: "放大",
  resetZoom: "重置缩放",
  downloadSvg: "下载 SVG",

  // Review Inbox
  reviewInbox: "Diff 审核箱",
  pending: "待审核",
  all: "全部",
  inboxZeroTitle: "待审队列已清空！",
  inboxZeroDesc: "所有 AI 编译产出的知识变更 Diff 均已审核完毕。",
  selectProposalHint: "请在左侧选择一条变更提案，查看 Git 风格红绿 Diff。",
  contradictionBadge: "矛盾冲突",
  contradictionBanner: "检测到矛盾冲突",
  existingClaim: "现有知识库观点",
  newClaim: "新来源冲突观点",
  reject: "拒绝",
  acceptAndCommit: "通过并提交 Git",
  acceptAllSafe: "通过无冲突",
  acceptAllBtn: "全部通过",
  toastAcceptedBatch: "已批量通过并提交 {n} 条变更到 Git",
  verdictSafeTitle: "AI 建议 · 可放心直接通过",
  verdictSafeBody: "与现有知识库无任何冲突，属于常规新增或同步更新（已自动生成 Git 快照，随时可回滚）。",
  verdictConflictTitle: "AI 建议 · 推荐采纳新来源",
  verdictConflictBody: "新资料/最新代码更新了旧结论或修复了文档过时。确认下方对比无误直接点「通过」，若想保留旧笔记则点「拒绝」。",
  actionCreate: "新增",
  actionUpdate: "更新",
  actionDeprecate: "废弃",
  statusAccepted: "已合入",
  statusRejected: "已拒绝",

  // Compile & Ask
  compilerTitle: "知识编译器",
  compilerDesc: "拖入 PDF/笔记、粘贴 YouTube / B站 / GitHub PR 链接，或指向本地 Git 代码库。",
  sampleCompile: "一键体验编译",
  tabFile: "PDF / 文件",
  tabUrl: "链接 / 视频 / PR",
  tabRepo: "Git 代码库",
  tabNote: "纯文本笔记",
  titlePlaceholderRepo: "可选：自定义代码库显示名称",
  titlePlaceholderUrl: "可选：自定义标题（自动抓取 YouTube / B站 / GitHub 标题）",
  titlePlaceholderDefault: "可选：词条标题",
  dropTitle: "拖拽 PDF、Markdown 或文本文件到这里，或点击选择",
  dropSub: "PDF 会在本地逐页提取，并生成精确的 [Page N] 页码溯源引用",
  fileReadySub: "已就绪，支持按页提取与精准引用溯源",
  notePlaceholder: "粘贴论文摘录、会议纪要、架构思考或 Claude/Cursor 踩坑记录...",
  urlPlaceholder: "https://github.com/owner/repo/pull/42  |  youtube.com/watch?v=...  |  bilibili.com/video/BV...",
  repoPlaceholder: "/Users/you/projects/my-repo",
  autoDetected: "自动识别解析器",
  parserGhPr: "GitHub PR / Issue 解析器",
  parserGhRepo: "GitHub 仓库解析器",
  parserYoutube: "YouTube 字幕解析器",
  parserBili: "B站（Bilibili）视频解析器",
  parserWeb: "网页正文提取器",
  pillGh: "GitHub PR / Issue / 仓库",
  pillYt: "YouTube 字幕",
  pillBili: "B站 BV 视频",
  compileBtn: "编译并生成待审 Diff",
  compilingBtn: "正在流式编译 ({p}%)...",
  streamReady: "就绪。SSE 实时编译流会把变更暂存到 Diff 审核箱，绝不静默覆盖你的笔记。",
  sseConnected: "已连接 Kolv SSE 实时编译流...",
  inspectStaged: "前往 Diff 审核箱查看 {n} 条待审变更",

  askTitle: "知识库溯源问答",
  askDesc: "SQLite FTS5 全文 + 语义向量 RRF（神经/本地 384 维）+ 1-hop 双链图谱联合检索。",
  askPlaceholder: "向已编译知识库提问（例如：SQLite FTS5 和 Git 如何协作？）",
  askBtn: "提问",
  askEmpty: "输入问题，基于你的双链活百科生成带原文溯源的回答。",
  groundedAnswer: "溯源综合回答",
  referencedEntries: "命中百科词条（检索来源标注）",
  underlyingEvidence: "底层原文证据",
  suggestedQ1: "为什么用编译型百科代替传统切块 RAG？",
  suggestedQ2: "MCP 如何防止 AI 编程助手记忆漂移？",
  suggestedQ3: "数据库 并发 存储 和 SQLite FTS5 是怎么设计的？",

  // Modals
  mcpModalTitle: "使用与连接 AI",
  mcpModalDesc: "一键打包高密度上下文带给任意网页 AI（ChatGPT / Claude / 豆包 / Gemini），或自动接入 Claude Code / Cursor / Codex。",
  claudeCodeCli: "Claude Code（一行命令接入）",
  genericMcpConfig: "Cursor / Claude Desktop / 通用 MCP 配置",
  mcpToolsLabel: "内置 8 个 MCP 工具：",

  settingsModalTitle: "系统设置 · 模型、语义向量与本地知识库",
  llmProviderLabel: "大语言模型引擎（编译与问答）",
  optLocalCompiler: "本地零 Key 编译器（离线启发式）",
  optOpenai: "OpenAI / 兼容接口（DeepSeek、OpenRouter 等）",
  optAnthropic: "Anthropic（Claude）",
  optGemini: "Google Gemini",
  optOllama: "本地 Ollama（100% 离线内网可用）",
  modelLabel: "模型名称",
  apiKeyLabel: "API Key（本机加密权限保存）",
  apiKeyNotNeeded: "本地模式无需填写",
  baseUrlLabel: "自定义 Base URL（可选）",
  embeddingSectionLabel: "语义检索引擎",
  optEmbedLocal: "内置本地语义检索（免密钥）",
  optEmbedOllama: "Ollama 本地神经向量（离线内网）",
  optEmbedOpenai: "OpenAI / 兼容向量接口",
  optEmbedGemini: "Google Gemini 向量接口",
  openLocalVaultLabel: "打开或新建本地 Obsidian / Markdown 知识库",
  schemaPersonal: "个人知识库",
  schemaCodebase: "代码库活百科",
  openLocalVaultBtn: "作为 Kolv 知识库打开本地目录",
  openingVaultBtn: "正在打开...",

  // Toasts
  toastNotCompiled: "词条 [[{slug}]] 尚未编译生成。",
  toastSaved: "已保存 wiki/{slug}.md 并记录 Git 快照",
  toastAccepted: "已通过并提交 Git：wiki/{slug}.md",
  toastRejected: "已拒绝该变更提案",
  toastOpened: "已打开本地知识库：{label}",
  toastCompiled: "编译完成，变更已暂存至 Diff 审核箱",
  toastCompiling: "正在编译入库，请稍候...",
  toastAutoMerged: "已自动合入 {merged} 篇无冲突百科 · {held} 处矛盾待审核",
  toastModelUnavailable: "{failed} 个源因模型调用失败未编译，下次运行时重试。",
  testConnectionBtn: "测试模型连通性",
  testingConnectionBtn: "测试中...",
  settingsSavedHint: "点「保存并关闭」存至本机 ~/.kolv/credentials.json（仅本人可读、不进 Git），重启不丢。",
  clearKeyBtn: "清空 Key",
  saveSettingsBtn: "保存并关闭",
  toastSettingsSaved: "系统设置已保存",

  // Cmd+K & Drag-Drop & Smart Auto-Merge
  cmdkTrigger: "搜索词条 / 命令...",
  cmdkPlaceholder: "搜索百科、直接粘贴 URL 编译，或执行快捷命令...",
  cmdkCompileUrl: "立即编译此链接到知识库",
  cmdkSectionPages: "百科词条",
  cmdkSectionActions: "快捷操作",
  cmdkNoResults: "未找到匹配的词条或命令。",
  dropOverlayTitle: "松手立即编译进 Kolv",
  dropOverlaySub: "PDF、Markdown 与文本将智能自动合入（仅在发现矛盾冲突时弹窗审核）",
  smartAutoMergeOn: "智能自动合入：开（仅冲突时拦截）",
  smartAutoMergeOff: "严格审核模式：全部进 Diff 箱",
  autoMergedCta: "已自动合入 {n} 篇无冲突百科 — 点击查看最新词条",
  forceOverwrite: "强制覆盖提交",
  bootError: "无法连接 Kolv 本地服务",
  retryBtn: "重试",
  fileEmpty: "文件“{name}”为空（0 字节）。",
  fileTooLarge: "文件“{name}”超过 25 MB 上传上限。",
  fileReadError: "无法读取“{name}”（不支持直接拖入文件夹或无权限文件）。",
  toastAcceptedPartial: "已通过 {n} 项，另有 {failed} 项失败（页面已过期或冲突）。",
  mcpLoadError: "加载 MCP 配置失败。",
  clipboardFailed: "当前环境不支持一键复制，请手动选中复制。",
  staleConflictHint: "该页面在提案生成后已被修改，建议重新编译或点击强制覆盖。",
  remoteUpdateBanner: "你在编辑期间，该页面在磁盘上已被后台编译更新。",
  reloadLatest: "加载最新版本",
  keepMyDraft: "保留当前草稿",
  unsavedLeaveConfirm: "当前有未保存的 Markdown 修改，确认放弃并离开吗？",
  toggleCitationsPanel: "引用与双链",
  graphEmptyTitle: "当前知识库尚无已编译词条",
  graphEmptyDesc: "前往「导入与问答」或直接拖入 PDF / Markdown 文件，即可生成交互式知识图谱。",
  // Onboarding & Local Source Discovery
  importLocalSourcesBtn: "导入本地资料",
  onboardingTitle: "导入本地代码库与笔记（自主勾选）",
  onboardingSubtitle: "仅列出高信噪比候选目录供你挑选，绝不会静默扫描你的电脑。勾选后立即编译为专属图谱。",
  onboardingPrivacyBanner: "100% 本地优先 · 默认全部不勾选 · 仅在点击「开始编译」后读取所选目录 · 自动跳过 .env、密钥与隐藏文件",
  onboardingScanning: "正在轻量探测已注册的 Obsidian 知识库与常见 Git 代码库...",
  onboardingEmpty: "未在常见开发目录或 Obsidian 配置中发现候选目录，你也可以在下方直接添加任意本地文件夹。",
  onboardingBadgeObsidian: "Obsidian 知识库",
  onboardingBadgeRepo: "Git 代码库",
  onboardingBadgeDocs: "文档目录",
  onboardingBadgeFolder: "自定义目录",
  onboardingScanUserFoldersBtn: "同时探测「文稿 / 桌面 / 下载」里的文档目录（仅统计 .md / .pdf / .txt）",
  onboardingScanUserFoldersDone: "已探测「文稿 / 桌面 / 下载」中的文档目录（仅统计文件数，未读内容）",
  onboardingCustomPlaceholder: "/Users/you/projects/my-repo 或 /Users/you/my-notes",
  onboardingAddFolderBtn: "添加",
  browseFolderBtn: "选择文件夹",
  browsingFolderBtn: "打开中...",
  onboardingModeLabel: "入库方式",
  onboardingModeSeparate: "为每个选中项创建独立知识库（推荐，避免代码与个人笔记混杂）",
  onboardingModeCurrent: "合并编译进当前打开的知识库",
  onboardingSkipBtn: "暂不导入，先逛演示库",
  onboardingCompileBtn: "开始编译选中项 ({n})",
  onboardingCompilingBtn: "正在编译 ({done}/{total})...",
  onboardingSelectHint: "勾选上方 1 个或多个目录即可开始编译，或先跳过体验内置演示库。",
  onboardingToastDone: "已成功编译 {n} 项本地资料进入 Kolv",
  memTitle: "可进化 Agent 记忆编译器",
  memSubtitle: "为 Claude Code、Cursor 与 Codex 按 Token 预算编译精准上下文，一键同步规则文件，并从 Git 修复历史与本地 Agent 会话自动蒸馏防踩坑记忆。",
  memKpiSaved: "累计节省 Token",
  memKpiCompression: "知识压缩率",
  memKpiRecalls: "Agent 召回次数",
  memKpiGuardrails: "踩坑与架构决策",
  memKpiDrift: "代码漂移检测",
  memCheckDrift: "检测代码漂移",
  memCheckingDrift: "检测中...",
  memDriftClean: "文档已同步",
  memDriftStale: "{n} 篇可能过时",
  memDriftNoRepo: "未关联 Git 仓库",
  memPackTitle: "任务级上下文打包 & 多工具规则同步",
  memPackDesc: "按任务与 Token 预算精准装配相关模块、必读踩坑规则与冲突警告，彻底告别塞满上万 Token 仍反复踩坑。",
  memTaskPlaceholder: "输入当前要处理的开发或研究任务（例如：排查 OAuth 刷新锁冲突 / 优化 SQLite 并发）...",
  memBudgetLabel: "Token 预算",
  memFormatLabel: "目标 Agent 格式",
  memCompilePackBtn: "编译精准上下文包",
  memCompilingPack: "编译中...",
  memCopyPack: "复制上下文",
  memCopiedPack: "已复制",
  memSyncTargetLabel: "一键写入本地仓库规则文件",
  memSyncBtn: "写入 {file}",
  memSyncing: "写入中...",
  memSyncDone: "已同步至 {file}",
  memPackSavedLine: "原始基线 {base} → 精准包 {pack} tokens（节省 {pct}%）",
  memIncludedPages: "已装配记忆词条 ({n})",
  memReasonSearch: "核心命中",
  memReasonGotcha: "踩坑 / 决策",
  memReasonNeighbor: "图谱关联",
  memReasonContradiction: "冲突警报",
  memDistillTitle: "工作副产物自动蒸馏 → Diff 审核箱",
  memDistillDesc: "零维护税：自动从 Git 历史修复提交或本地 Claude Code / Codex 会话中提炼踩坑经验与永久规则，经你审核后入库。",
  memDistillGitTab: "Git 修复历史",
  memDistillSessionTab: "本地 Agent 会话",
  memGitRepoPlaceholder: "输入或选择本地 Git 仓库路径...",
  memGitCommitsLabel: "扫描最近提交数",
  memDistillGitBtn: "蒸馏 Git 踩坑记忆",
  memDistilling: "蒸馏中...",
  memScanSessionsBtn: "扫描本地 Claude / Codex 会话",
  memScanningSessions: "扫描中...",
  memSessionsPrivacy: "仅读取 ~/.claude/projects 与 ~/.codex/sessions 元数据；提取前会在本地自动脱敏所有 API Key 与密钥。",
  memNoSessions: "当前机器未检测到本地 Claude Code 或 Codex CLI 会话记录。",
  memDistillSessionsBtn: "蒸馏所选会话 ({n}) → 审核箱",
  memOpenInboxNow: "立即前往 Diff 审核箱 →",
  memHotTitle: "高频命中记忆与实时召回遥测",
  memHotEmpty: "暂无 MCP 或上下文包召回记录。可在左侧编译一次上下文包，或通过底部 MCP 接入 Claude Code / Cursor。",
  memRecallsUnit: "命中 {n} 次",
  memRecentFeed: "近期召回事件流",
};

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = { en: EN, zh: ZH };

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  toggleLocale: () => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem("kolv_locale");
    if (saved === "zh" || saved === "en") return saved;
    if (navigator.language.toLowerCase().startsWith("zh")) return "zh";
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const setLocale = (loc: Locale) => {
    setLocaleState(loc);
    try {
      window.localStorage.setItem("kolv_locale", loc);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title =
      locale === "zh"
        ? "Kolv — 本地优先 AI 知识编译器"
        : "Kolv — Local-First AI Knowledge Compiler";
  }, [locale]);

  const toggleLocale = () => setLocale(locale === "zh" ? "en" : "zh");

  const t = (key: I18nKey, vars?: Record<string, string | number>): string => {
    let text = DICTIONARIES[locale][key] ?? EN[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };

  return (
    <I18nContext.Provider value={{ locale, setLocale, toggleLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

const CATEGORY_ZH_MAP: Record<string, string> = {
  Paradigms: "范式演进",
  Architecture: "架构总览",
  Critique: "痛点剖析",
  Infrastructure: "基础设施",
  Modules: "核心模块",
  "Agent Infra": "Agent 协议",
  "UX & Trust": "交互与信任",
  Verification: "矛盾验证",
  Principles: "设计原则",
  ADR: "架构决策 (ADR)",
  Gotchas: "踩坑记录",
  Optimization: "性能优化",
  Concepts: "核心概念",
  Onboarding: "快速上手",
  Retrieval: "混合检索",
  Workflow: "工作流",
  Ecosystem: "生态集成",
  Philosophy: "设计哲学",
  Notes: "笔记",
};

export function localizeCategory(cat: string, locale: Locale): string {
  if (locale !== "zh") return cat;
  return CATEGORY_ZH_MAP[cat] ?? cat;
}

export function localizeMatchMode(mode: string, locale: Locale): string {
  if (locale !== "zh") return mode;
  const map: Record<string, string> = {
    hybrid: "混合检索",
    lexical: "全文命中",
    vector: "语义向量",
    graph: "图谱关联",
  };
  return map[mode.toLowerCase()] ?? mode;
}

export function localizeSeverity(sev: string, locale: Locale): string {
  if (locale !== "zh") return sev.toUpperCase();
  return sev.toLowerCase() === "high" ? "高危冲突" : "中度冲突";
}

export function localizeSourceHint(hint: string, locale: Locale): string {
  if (locale !== "zh") return hint;
  const map: Record<string, string> = {
    "Obsidian Vault": "Obsidian 知识库",
    "Current Workspace": "当前工作区",
    Codebase: "代码库",
    "Docs / Notes": "文档 / 笔记",
  };
  return map[hint] ?? hint;
}
