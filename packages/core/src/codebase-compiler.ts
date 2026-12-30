import type {
  Citation,
  CompileEvent,
  Contradiction,
  IngestedSource,
  KolvConfig,
  LLMProvider,
  WikiPage,
} from "./types.js";
import { formatCodebaseCoverage, type DeepCodebaseAnalysis, type AnalyzedModule } from "./codebase-analyzer.js";
import { codebaseMetricsMarker, readCodebaseMetrics } from "./codebase-metrics.js";
import { serializeCompiledMarkdown, slugify } from "./markdown.js";
import { redactSecrets } from "./secrets.js";
import { LOCATION_TAG } from "./source-locations.js";
import {
  callLLM,
  resolveProviderSettings,
  safeTruncate,
  sanitizeErrorMessage,
  type LLMRuntimeOptions,
  type ResolvedProviderSettings,
} from "./llm-client.js";
import { disambiguateSlug, sanitizePipe, type CompiledCandidate, type CompileReport } from "./compile-candidate.js";

/**
 * Multi-pass DeepWiki-grade codebase compiler:
 * - Pass 1: Global architecture blueprint with static import Mermaid graph + PageRank reading path
 * - Pass 2: Deep module encyclopedias for top-5 highest-PageRank modules with per-module Mermaid diagrams + drift checks
 * - Pass 3: Engineering onboarding & recent commit evolution synthesis
 */
export async function compileCodebaseDeep(
  source: IngestedSource,
  analysis: DeepCodebaseAnalysis,
  existingPages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  onEvent?: (ev: CompileEvent) => void,
  reservedTargets?: ReadonlyMap<string, readonly string[]>,
  report?: CompileReport
): Promise<CompiledCandidate[]> {
  const emit = onEvent ?? (() => {});
  const now = new Date().toISOString();
  const candidates: CompiledCandidate[] = [];

  const archSlug = slugify(`${analysis.repoName}-architecture`);
  const onboardingSlug = slugify(`${analysis.repoName}-reading-guide`);
  const usedSlugs = new Set<string>([archSlug, onboardingSlug]);
  const existingLocations = existingPages.find((page) =>
    page.tags.includes(LOCATION_TAG) && page.sources.includes(analysis.rootPath)
  );
  if (existingLocations) usedSlugs.add(existingLocations.slug);
  const topModules = analysis.modules.slice(0, 5);
  const moduleSlugMap = new Map<string, string>();
  for (const m of topModules) {
    const baseModSlug = slugify(`${analysis.repoName}-${m.key.replace(/\//g, "-")}`);
    moduleSlugMap.set(m.key, disambiguateSlug(baseModSlug, usedSlugs));
  }

  const isZh = runtime?.language === "zh";

  // PASS 1: Global Architecture Overview + Mermaid Dependency Graph
  emit({
    stage: "synthesize",
    message: isZh
      ? `阶段 1/3：构建「${analysis.repoName}」全局架构与 Mermaid 依赖拓扑（${analysis.totalFiles} 文件，${analysis.moduleEdges.length} 条跨模块边）...`
      : `Pass 1/3: Synthesizing global architecture & Mermaid topology for "${analysis.repoName}" (${analysis.totalFiles} files, ${analysis.moduleEdges.length} cross-module edges)...`,
    progress: 35,
  });

  let llmArchCommentary = "";
  let llmFailedReason: string | null = null;
  let resolvedSettings: ResolvedProviderSettings | undefined;
  try {
    resolvedSettings = resolveProviderSettings(config, runtime);
  } catch (err) {
    llmFailedReason = err instanceof Error ? err.message : String(err);
  }

  if (resolvedSettings && resolvedSettings.provider !== "local-heuristic" && !llmFailedReason) {
    try {
      const llmReply = await callLLM(
        config,
        isZh
          ? "你是一位资深架构师，正在为 DeepWiki 风格的代码库活百科撰写简明深刻的全局架构总览（2 个精炼段落）。请全程使用简体中文（保留代码符号、路径与命令原样），不要输出 H1 标题。"
          : "You are a Principal Software Architect writing a concise, deeply insightful architectural overview (2 short paragraphs) for a DeepWiki-style codebase encyclopedia. Use plain Markdown without an H1 title.",
        `${analysis.renderedSnapshot}\n\nREADME:\n${safeTruncate(analysis.readmeExcerpt, 3000)}`,
        runtime
      );
      if (llmReply) {
        llmArchCommentary = llmReply.trim();
        emit({
          stage: "synthesize",
          message: isZh
            ? `✓ 大模型 (${resolvedSettings.provider}:${resolvedSettings.model}) 已生成全局架构解读。`
            : `✓ LLM (${resolvedSettings.provider}:${resolvedSettings.model}) authored global architecture commentary.`,
          progress: 42,
        });
      }
    } catch (err) {
      llmFailedReason = sanitizeErrorMessage(
        err instanceof Error ? err.message : String(err),
        resolvedSettings.apiKey
      );
      emit({
        stage: "synthesize",
        message: isZh
          ? `⚠ 大模型调用失败（${llmFailedReason}）— 自动切换为本地静态 DeepWiki 分析。`
          : `⚠ LLM call failed (${llmFailedReason}) — continuing with static DeepWiki analysis.`,
        progress: 42,
      });
    }
  }

  const existingArch = existingPages.find((p) => p.slug === archSlug);
  const archDrift = detectCodebaseDrift(existingArch, analysis);

  const archCitations: Citation[] = [
    {
      id: "1",
      source: analysis.repoName,
      location: analysis.manifests[0] || analysis.rootPath,
      excerpt: isZh
        ? `共扫描 ${analysis.totalFiles} 个源码文件（${analysis.totalLines.toLocaleString()} 行代码），覆盖 ${analysis.coverage.analyzedModules} 个模块与 ${analysis.moduleEdges.length} 条静态依赖边。`
        : `${analysis.totalFiles} source files (${analysis.totalLines.toLocaleString()} LOC) across ${analysis.coverage.analyzedModules} modules with ${analysis.moduleEdges.length} static dependency edges.`,
    },
    ...(analysis.readingPath[0]
      ? [
          {
            id: "2",
            source: analysis.readingPath[0].relPath,
            location: `PageRank ${analysis.readingPath[0].pageRank}`,
            excerpt: analysis.readingPath[0].reason,
          },
        ]
      : []),
  ];

  const metricsLine = codebaseMetricsMarker(analysis);
  const archStatsLine = isZh
    ? `代码库快照：共索引 **${analysis.totalFiles} 个源码文件**（**${analysis.totalLines.toLocaleString()} 行代码**），包含 **${analysis.coverage.analyzedModules} 个模块**与 **${analysis.moduleEdges.length} 条跨模块静态依赖边**。[^1]`
    : `Repository snapshot: **${analysis.totalFiles} source files** (**${analysis.totalLines.toLocaleString()} LOC**) across **${analysis.coverage.analyzedModules} modules** and **${analysis.moduleEdges.length} static cross-module edges**. [^1]`;
  const overviewSection = analysis.overviewExcerpt
    ? [isZh ? "## 项目简介" : "## Overview (项目简介)", "", analysis.overviewExcerpt, ""]
    : [];

  const archBody = [
    isZh ? `# ${analysis.repoName} — 架构总览` : `# ${analysis.repoName} — Living Architecture`,
    "",
    metricsLine,
    "",
    "> " + formatCodebaseCoverage(analysis.coverage, isZh ? "zh" : "en"),
    "",
    ...overviewSection,
    ...(llmArchCommentary ? [llmArchCommentary, "", archStatsLine] : [archStatsLine]),
    "",
    isZh ? "## 系统依赖拓扑图" : "## System Dependency Topology",
    "",
    "```mermaid",
    analysis.architectureMermaid,
    "```",
    "",
    ...(analysis.executionMermaid ? [
      isZh ? "## 静态跨模块调用点" : "## Static Cross-Module Call Sites",
      "",
      "```mermaid",
      analysis.executionMermaid,
      "```",
      "",
    ] : []),
    isZh ? "## 核心模块（按 PageRank 中心度排序）" : "## Core Modules (Ranked by PageRank Centrality)",
    "",
    ...(topModules.length > 0
      ? topModules.map((m) => {
          const mSlug = moduleSlugMap.get(m.key)!;
          const deps = m.dependsOn.length
            ? isZh
              ? ` · 依赖 ${m.dependsOn.map((d) => `\`${d}\``).join("、")}`
              : ` · depends on ${m.dependsOn.map((d) => `\`${d}\``).join(", ")}`
            : "";
          const exp = m.exports.length
            ? isZh
              ? ` · 导出 \`${m.exports.slice(0, 4).join("`, `")}\``
              : ` · exports \`${m.exports.slice(0, 4).join("`, `")}\``
            : "";
          return isZh
            ? `- [[${mSlug}|${m.key}]]（${m.fileCount} 文件，${m.totalLines} 行，PR ${m.pageRank}）${exp}${deps}`
            : `- [[${mSlug}|${m.key}]] (${m.fileCount} files, ${m.totalLines} LOC, PR ${m.pageRank})${exp}${deps}`;
        })
      : [isZh ? "- 当前目录下未识别到标准源码模块。" : "- No recognized source modules detected in this directory."]),
    "",
    isZh
      ? `另请参阅 [[${onboardingSlug}|快速上手、启动命令与核心文件阅读顺序]]。${analysis.readingPath.length > 0 ? " [^2]" : ""}`
      : `See also [[${onboardingSlug}|Recommended Reading Path & Engineering History]] for top-centrality entrypoints.${analysis.readingPath.length > 0 ? " [^2]" : ""}`,
    "",
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...archCitations.map((c) => `- [^${c.id}] ${sanitizePipe(c.source)} | ${sanitizePipe(c.location)} | "${sanitizePipe(c.excerpt).replace(/"/g, "'")}"`),
  ].join("\n");

  const firstOverviewSentence = analysis.overviewExcerpt
    ? analysis.overviewExcerpt.split(/\r?\n/)[0].slice(0, 220)
    : "";
  const archMeta = {
    slug: archSlug,
    title: isZh ? `${analysis.repoName} 架构总览` : `${analysis.repoName} Architecture`,
    category: isZh ? "架构总览" : "Architecture",
    tags: ["codebase", "architecture", "mermaid", slugify(analysis.repoName)],
    summary: firstOverviewSentence
      ? isZh
        ? `${firstOverviewSentence}（${analysis.totalFiles} 文件，${analysis.coverage.analyzedModules} 模块）。`
        : `${firstOverviewSentence} (${analysis.totalFiles} files, ${analysis.coverage.analyzedModules} modules).`
      : isZh
        ? `${analysis.repoName} DeepWiki 架构全景图（${analysis.totalFiles} 个文件，${analysis.coverage.analyzedModules} 个模块，按 PageRank 排序）。`
        : `DeepWiki architecture map for ${analysis.repoName} (${analysis.totalFiles} files, ${analysis.coverage.analyzedModules} modules, PageRank-ranked).`,
    updatedAt: now,
    fileMetrics: analysis.fileMetrics,
    sources: [...(existingArch?.sources ?? []).filter(root => root !== analysis.rootPath), analysis.rootPath],
  };

  candidates.push({
    targetSlug: archSlug,
    title: archMeta.title,
    category: archMeta.category,
    tags: archMeta.tags,
    summary: archMeta.summary,
    reason: `Pass 1/3: Compiled global architecture, static dependency Mermaid graphs, and module centrality for ${analysis.repoName}`,
    action: existingArch ? "update" : "create",
    newContent: serializeCompiledMarkdown(archMeta, archBody),
    contradictions: archDrift,
    citations: archCitations,
    sources: [analysis.rootPath],
  });

  // PASS 2: Deep Module Encyclopedias (up to 5 modules ranked by PageRank) with error circuit breaker
  let moduleRuntime: LLMRuntimeOptions | undefined = llmFailedReason
    ? { ...runtime, provider: "local-heuristic" as const }
    : runtime;
  let moduleFailure: string | undefined;
  for (let i = 0; i < topModules.length; i++) {
    const mod = topModules[i];
    const mSlug = moduleSlugMap.get(mod.key)!;
    const stepProgress = 45 + Math.round(((i + 1) / Math.max(1, topModules.length)) * 38);
    emit({
      stage: "synthesize",
      message: isZh
        ? `阶段 2/3：深度编译核心模块「${mod.key}」（${i + 1}/${topModules.length}，${mod.fileCount} 文件，PR=${mod.pageRank}）...`
        : `Pass 2/3: Deep-compiling module "${mod.key}" (${i + 1}/${topModules.length}, ${mod.fileCount} files, PR=${mod.pageRank})...`,
      progress: stepProgress,
    });

    const { candidate: modCandidate, llmError } = await compileSingleModuleDeep(
      analysis,
      mod,
      mSlug,
      archSlug,
      moduleSlugMap,
      existingPages,
      config,
      moduleRuntime,
      now
    );
    if (llmError) {
      moduleFailure ??= llmError;
      emit({
        stage: "synthesize",
        message: `⚠ Pass 2 LLM failed on "${mod.key}" (${llmError}) — switching remaining modules to static analysis.`,
        progress: stepProgress,
      });
      moduleRuntime = { ...runtime, provider: "local-heuristic" as const };
    }
    candidates.push(modCandidate);
  }

  // PASS 3: PageRank "Start Here" Reading Guide & Git Commit Evolution
  emit({
    stage: "contradiction",
    message: isZh
      ? `阶段 3/3：生成 PageRank 阅读与启动指南并检测架构漂移...`
      : `Pass 3/3: Generating PageRank reading guide & checking stale-doc architectural drift...`,
    progress: 90,
  });

  const existingOnboarding = existingPages.find((p) => p.slug === onboardingSlug);
  const quickStartBlock = [
    isZh ? "## 快速开始与启动命令" : "## Quick Start & Startup Commands (安装与启动)",
    "",
    ...(analysis.binCommands.length
      ? [`- **${isZh ? "CLI 入口命令" : "CLI Binaries"}**: ${analysis.binCommands.map((b) => `\`${b}\``).join(", ")}`]
      : []),
    ...(analysis.runScripts.length
      ? [
          `- **${isZh ? "常用脚本命令" : "Package Scripts"}**:`,
          ...analysis.runScripts.slice(0, 10).map((s) => `  - \`${s.name}\`: \`${s.command}\``),
        ]
      : []),
    ...(analysis.quickStartExcerpt ? ["", analysis.quickStartExcerpt] : []),
  ];

  const onboardingBody = [
    isZh ? `# ${analysis.repoName} — 快速上手与阅读指南` : `# ${analysis.repoName} — Start Here, Quick Start & Reading Guide`,
    "",
    isZh
      ? `[[${archSlug}|${analysis.repoName} 架构总览]] 的推荐工程入门路径、安装启动指南与核心文件阅读顺序（按静态依赖 **PageRank 中心度** 排序）。[^1]`
      : `Recommended engineering onboarding, installation/startup guide, and reading path for [[${archSlug}|${analysis.repoName} Architecture]], ordered by static import **PageRank centrality**. [^1]`,
    "",
    ...quickStartBlock,
    "",
    isZh ? "## 高中心度核心文件（建议按序阅读）" : "## High-Centrality Files (Read in Order)",
    "",
    ...(analysis.readingPath.length > 0
      ? analysis.readingPath.map((item, idx) => {
          const mSlug = moduleSlugMap.get(item.moduleKey);
          const modRef = mSlug
            ? isZh
              ? `（所属模块 [[${mSlug}|${item.moduleKey}]]）`
              : ` in [[${mSlug}|${item.moduleKey}]]`
            : isZh
              ? `（所属模块 \`${item.moduleKey}\`）`
              : ` in \`${item.moduleKey}\``;
          return `${idx + 1}. \`${item.relPath}\` (**PR ${item.pageRank}**)${modRef} — ${item.reason}`;
        })
      : [isZh ? "- 暂未排序出核心入口文件。" : "- No source entrypoints ranked yet."]),
    "",
    isZh ? "## 技术栈与构建清单" : "## Tech Stack & Build Manifests",
    "",
    `- **${isZh ? "编程语言" : "Languages"}**: ${Object.entries(analysis.languages).map(([ext, cnt]) => `\`${ext}\` (${cnt})`).join(", ") || (isZh ? "混合" : "Mixed")}`,
    `- **${isZh ? "构建清单" : "Manifests"}**: ${analysis.manifests.map((m) => `\`${m}\``).join(", ") || (isZh ? "无" : "None")}`,
    "",
    isZh ? "## 近期 Git 演进记录" : "## Recent Git Evolution",
    "",
    ...(analysis.recentCommits.length
      ? analysis.recentCommits.slice(0, 10).map((c) => `- \`${c}\``)
      : [isZh ? "- 未检测到 Git 提交记录。" : "- No Git commit history detected."]),
    "",
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    `- [^1] ${sanitizePipe(analysis.repoName)} | ${isZh ? "静态依赖 PageRank 分析" : "Static Import PageRank"} | "${
      isZh
        ? `基于 ${analysis.totalFiles} 个源码文件与 ${analysis.moduleEdges.length} 条跨模块依赖边计算得出。`
        : `Computed across ${analysis.totalFiles} files and ${analysis.moduleEdges.length} inter-module dependency edges.`
    }"`,
  ].join("\n");

  const onboardingMeta = {
    slug: onboardingSlug,
    title: isZh ? `${analysis.repoName} 阅读与启动指南` : `${analysis.repoName} Reading Guide`,
    category: isZh ? "快速上手" : "Onboarding",
    tags: ["reading-guide", "quickstart", "startup", "cli", "pagerank", "codebase", slugify(analysis.repoName)],
    summary: isZh
      ? `${analysis.repoName} 安装启动命令、核心文件 PageRank 阅读路径与近期 Git 演进记录。`
      : `PageRank-ordered reading guide and Git commit timeline for ${analysis.repoName}.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existingOnboarding?.sources ?? []), analysis.rootPath])),
  };

  candidates.push({
    targetSlug: onboardingSlug,
    title: onboardingMeta.title,
    category: onboardingMeta.category,
    tags: onboardingMeta.tags,
    summary: onboardingMeta.summary,
    reason: isZh
      ? `阶段 3/3：为 ${analysis.repoName} 生成 PageRank 阅读路径与 Git 演进记录`
      : `Pass 3/3: Synthesized PageRank "Start Here" reading path and Git evolution timeline for ${analysis.repoName}`,
    action: existingOnboarding ? "update" : "create",
    newContent: serializeCompiledMarkdown(onboardingMeta, onboardingBody),
    contradictions: [],
    citations: [
      {
        id: "1",
        source: analysis.repoName,
        location: isZh ? "静态依赖 PageRank 分析" : "Static Import PageRank",
        excerpt: isZh
          ? `基于 ${analysis.totalFiles} 个源码文件与 ${analysis.moduleEdges.length} 条跨模块依赖边计算得出。`
          : `Computed across ${analysis.totalFiles} files and ${analysis.moduleEdges.length} inter-module dependency edges.`,
      },
    ],
    sources: [analysis.rootPath],
  });

  const rows = analysis.sourceLocations;
  const paths = analysis.fileOnlyPaths ?? [];
  if (rows && (rows.length > 0 || paths.length > 0 || existingLocations)) {
    for (const page of existingPages) usedSlugs.add(page.slug);
    for (const [slug, origins] of reservedTargets ?? []) {
      if (!origins.includes(analysis.rootPath)) usedSlugs.add(slug);
    }
    const locationSlug = existingLocations?.slug ?? disambiguateSlug(slugify(`${analysis.repoName}-source-locations`), usedSlugs);
    const title = isZh ? `${analysis.repoName} 源码定位（编译快照）` : `${analysis.repoName} Source Locations (compile snapshot)`;
    const summary = rows.length === 0
      ? isZh ? "本次扫描未找到支持的函数或方法声明。" : "This scan found no supported function or method declarations."
      : isZh
        ? "静态提取的函数和方法声明，附附近标识符、行号和从说明中识别的主题词。"
        : "Static declarations with nearby identifiers, line numbers and vocabulary terms from documentation.";
    const meta = {
      slug: locationSlug,
      title,
      summary,
      updatedAt: now,
      sources: [analysis.rootPath],
      category: isZh ? "源码定位" : "Source Locations",
      tags: [LOCATION_TAG, "codebase", slugify(analysis.repoName)],
    };
    const calls = analysis.sourceCalls ?? [];
    const body = [`# ${title}`, "", summary, "", ...rows,
      ...(calls.length ? ["", isZh ? "## 跨文件调用（静态推断）" : "## Cross-file calls (static)", "", ...calls] : []),
      ...(paths.length ? ["", isZh ? "## 仅有路径的源码文件" : "## Source paths without indexed declarations", "",
        ...paths.map(file => "- File: `" + file + "`")] : []),
    ].join("\n");
    candidates.push({
      ...meta,
      targetSlug: locationSlug,
      reason: summary,
      action: existingLocations ? "update" : "create",
      newContent: serializeCompiledMarkdown(meta, redactSecrets(body)),
      contradictions: [],
      citations: [],
    });
  }

  // The pages below this point come from static analysis alone when the model
  // was unavailable, so they must not stand in for model-written pages.
  if ((runtime?.provider ?? config.provider) !== "local-heuristic") {
    const reason = llmFailedReason ?? moduleFailure;
    if (reason) report?.degraded?.(reason);
  }
  return candidates;
}

async function compileSingleModuleDeep(
  analysis: DeepCodebaseAnalysis,
  mod: AnalyzedModule,
  slug: string,
  archSlug: string,
  moduleSlugMap: Map<string, string>,
  existingPages: WikiPage[],
  config: KolvConfig,
  runtime: LLMRuntimeOptions | undefined,
  now: string
): Promise<{ candidate: CompiledCandidate; llmError?: string }> {
  const existing = existingPages.find((p) => p.slug === slug);
  const isZh = runtime?.language === "zh";

  let llmNarrative = "";
  let llmError: string | undefined;
  let apiKeyForScrub: string | undefined;
  try {
    const resolved = resolveProviderSettings(config, runtime);
    apiKeyForScrub = resolved.apiKey;
    if (resolved.provider !== "local-heuristic") {
      const fileContext = mod.topFiles
        .slice(0, 3)
        .map((f) => `### ${f.relPath} (${f.lines} LOC, PR=${f.pageRank})\n\`\`\`\n${safeTruncate(f.excerpt, 1200)}\n\`\`\``)
        .join("\n\n");
      const reply = await callLLM(
        config,
        isZh
          ? "你是一位资深工程师，正在为代码库活百科编写模块深度文档。请严格基于提供的源码摘录，用简体中文写 2 段简明具体的说明，阐明该模块的核心职责、数据流与关键设计约束（保留代码符号与路径原样，不要输出 H1 标题）。"
          : "You are a staff engineer documenting a codebase module for a living wiki. Write 2 concise, deeply concrete paragraphs explaining this module's exact responsibility, data flow, and key design invariants based strictly on the provided source excerpts. No H1 header.",
        `Repository: ${analysis.repoName}\nModule: ${mod.key} (${mod.packageName ?? ""})\nExports: ${mod.exports.join(", ")}\nRoutes: ${mod.routes.join(", ")}\nDepends on: ${mod.dependsOn.join(", ")}\nUsed by: ${mod.dependedBy.join(", ")}\n\n${fileContext}`,
        runtime
      );
      if (reply) llmNarrative = reply.trim();
    }
  } catch (err) {
    llmError = sanitizeErrorMessage(err instanceof Error ? err.message : String(err), apiKeyForScrub);
  }

  // Detect real stale-doc drift if previously documented exported symbols disappeared
  // Compares all listed symbols (including lowercase functions) against the module's FULL export set
  const contradictions: Contradiction[] = [];
  if (existing) {
    const exportSectionMatch = existing.body.match(
      /##\s+(?:Exported Public Interface|公开导出接口)\s*\n([\s\S]*?)(?=\n##\s+|$)/i
    );
    const scanText = exportSectionMatch ? exportSectionMatch[1] : "";
    const oldBackticks = Array.from(scanText.matchAll(/^-\s+`([A-Za-z_][A-Za-z0-9_]{2,})`/gm)).map((m) => m[1]);
    const currentSet = new Set([
      ...(mod.allExports ?? mod.exports),
      ...mod.exports,
      ...mod.topFiles.flatMap((f) => f.exports),
    ]);
    const removed = Array.from(new Set(oldBackticks)).filter(
      (sym) => !currentSet.has(sym) && !["PageRank", "SQLite", "FTS5", "Mermaid", "Markdown", "GitHub"].includes(sym)
    );
    if (removed.length >= 2) {
      contradictions.push({
        id: `drift-${slug}-1`,
        severity: "medium",
        existingClaim: isZh
          ? `现有文档在模块 ${mod.key} 中引用了符号 ${removed.slice(0, 3).map((s) => `\`${s}\``).join("、")}。`
          : `Existing wiki references symbols ${removed.slice(0, 3).map((s) => `\`${s}\``).join(", ")} in module ${mod.key}.`,
        newClaim: isZh
          ? mod.exports.length > 0
            ? `最新源码扫描导出 ${mod.exports.slice(0, 5).map((s) => `\`${s}\``).join("、")}（已未检测到 ${removed.slice(0, 3).join("、")}）。`
            : `最新源码扫描未在模块 ${mod.key} 中检测到公开导出（${removed.slice(0, 3).join("、")} 已移除）。`
          : mod.exports.length > 0
            ? `Latest codebase scan exports ${mod.exports.slice(0, 5).map((s) => `\`${s}\``).join(", ")} (${removed.slice(0, 3).join(", ")} no longer detected).`
            : `Latest codebase scan detected no public exports in module ${mod.key} (${removed.slice(0, 3).join(", ")} removed).`,
        sourceRef: `${mod.entrypoints[0] || mod.key}`,
        explanation: isZh
          ? `检测到模块 ${mod.key} 存在架构漂移：此前文档记录的部分导出符号已在最新源码中重命名或移除。`
          : `Architectural drift detected in ${mod.key}: previously documented symbols appear renamed or removed in current source tree.`,
      });
    }
  }

  const citations: Citation[] = mod.topFiles.slice(0, 2).map((f, idx) => ({
    id: String(idx + 1),
    source: f.relPath,
    location: isZh ? `第 1-${Math.min(75, f.lines)} 行 (PR ${f.pageRank})` : `lines 1-${Math.min(75, f.lines)} (PR ${f.pageRank})`,
    excerpt: f.exports.length
      ? isZh
        ? `导出符号 ${f.exports.slice(0, 5).join("、")}（共 ${f.lines} 行）`
        : `Exports ${f.exports.slice(0, 5).join(", ")} (${f.lines} LOC)`
      : isZh
        ? `核心模块文件（共 ${f.lines} 行）`
        : `Core module file (${f.lines} LOC)`,
  }));

  const depLinks = mod.dependsOn.map((d) => {
    const targetSlug = moduleSlugMap.get(d);
    return targetSlug ? `[[${targetSlug}|${d}]]` : `\`${d}\``;
  });
  const callerLinks = mod.dependedBy.map((d) => {
    const targetSlug = moduleSlugMap.get(d);
    return targetSlug ? `[[${targetSlug}|${d}]]` : `\`${d}\``;
  });

  const body = [
    isZh
      ? `# 模块：${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}`
      : `# Module: ${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}`,
    "",
    llmNarrative ||
      (isZh
        ? `[[${archSlug}|${analysis.repoName} 架构总览]] 的核心子系统，涵盖 **${mod.fileCount} 个源码文件**（**${mod.totalLines.toLocaleString()} 行代码**，PageRank 中心度 **${mod.pageRank}**）。${citations.length > 0 ? "[^1]" : ""}`
        : `Core subsystem of [[${archSlug}|${analysis.repoName} Architecture]] spanning **${mod.fileCount} files** (**${mod.totalLines.toLocaleString()} LOC**, PageRank centrality **${mod.pageRank}**).${citations.length > 0 ? " [^1]" : ""}`),
    "",
    isZh ? "## 模块依赖拓扑" : "## Module Dependency Map",
    "",
    "```mermaid",
    mod.mermaidDiagram,
    "```",
    "",
    isZh ? "## 架构边界" : "## Architectural Boundaries",
    "",
    `- **${isZh ? "入口文件" : "Entrypoints"}**: ${mod.entrypoints.map((e) => `\`${e}\``).join(", ") || (isZh ? "无" : "n/a")}`,
    `- **${isZh ? "依赖模块" : "Depends On"}**: ${
      depLinks.length
        ? depLinks.join(isZh ? "、" : ", ")
        : isZh
          ? "叶子模块（无内部工作区依赖）"
          : "Leaf module (no internal workspace dependencies)"
    }`,
    `- **${isZh ? "被依赖方" : "Depended By"}**: ${
      callerLinks.length
        ? callerLinks.join(isZh ? "、" : ", ")
        : isZh
          ? "顶层入口模块"
          : "Top-level surface / entrypoint"
    }`,
    ...(mod.routes.length
      ? [`- **${isZh ? "HTTP / API 路由" : "HTTP / API Routes"}**: ${mod.routes.map((r) => `\`${r}\``).join(", ")}`]
      : []),
    "",
    isZh ? "## 公开导出接口" : "## Exported Public Interface",
    "",
    ...(mod.exports.length
      ? mod.exports.slice(0, 14).map((s) => `- \`${s}\``)
      : [isZh ? "- 内部实现文件（无显式公开导出）" : "- Internal implementation files"]),
    "",
    isZh ? "## 核心文件（按 PageRank 排序）" : "## Key Files (PageRank Ordered)",
    "",
    ...(mod.topFiles.length > 0
      ? mod.topFiles.map(
          (f, idx) =>
            isZh
              ? `- \`${f.relPath}\`（${f.lines} 行，PR ${f.pageRank}）${f.exports.length ? ` — 导出 \`${f.exports.slice(0, 4).join("`, `")}\`` : ""}${idx === 0 ? " [^1]" : idx === 1 ? " [^2]" : ""}`
              : `- \`${f.relPath}\` (${f.lines} LOC, PR ${f.pageRank})${f.exports.length ? ` — exports \`${f.exports.slice(0, 4).join("`, `")}\`` : ""}${idx === 0 ? " [^1]" : idx === 1 ? " [^2]" : ""}`
        )
      : [isZh ? "- 暂未索引到源码文件。" : "- No source files indexed."]),
    ...(citations.length > 0
      ? [
          "",
          isZh ? "## 原文溯源引用" : "## Sources & Citations",
          "",
          ...citations.map((c) => `- [^${c.id}] ${sanitizePipe(c.source)} | ${sanitizePipe(c.location)} | "${sanitizePipe(c.excerpt).replace(/"/g, "'")}"`),
        ]
      : []),
  ].join("\n");

  const meta = {
    slug,
    title: isZh ? `模块：${mod.key}` : `Module: ${mod.key}`,
    category: isZh ? "核心模块" : "Modules",
    tags: ["module", "mermaid", slugify(analysis.repoName), slugify(mod.key)],
    summary: isZh
      ? `${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}：${mod.fileCount} 个文件，${mod.totalLines} 行代码，导出 ${mod.exports.slice(0, 3).join("、") || "内部实现"}。`
      : `${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}: ${mod.fileCount} files, ${mod.totalLines} LOC, exports ${mod.exports.slice(0, 3).join(", ") || "internals"}.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), analysis.rootPath, ...mod.entrypoints])),
  };

  return {
    llmError,
    candidate: {
      targetSlug: slug,
      title: meta.title,
      category: meta.category,
      tags: meta.tags,
      summary: meta.summary,
      reason: isZh
        ? `阶段 2/3：深度编译模块 ${mod.key}（含 Mermaid 依赖拓扑、导出接口与 PageRank 核心文件分析）`
        : `Pass 2/3: Deep-compiled module ${mod.key} with Mermaid dependency map, exports, and PageRank file analysis`,
      action: existing ? "update" : "create",
      newContent: serializeCompiledMarkdown(meta, body),
      contradictions,
      citations,
      sources: [analysis.rootPath],
    },
  };
}

function detectCodebaseDrift(existingArch: WikiPage | undefined, analysis: DeepCodebaseAnalysis): Contradiction[] {
  if (!existingArch) return [];
  const oldCount = readCodebaseMetrics(existingArch.body)?.files;
  if (!oldCount || Math.abs(analysis.totalFiles - oldCount) / oldCount < 0.25) return [];
  return [
    {
      id: "drift-arch-files-1",
      severity: "medium",
      existingClaim: `Previous architecture wiki documented ${oldCount} source files.`,
      newClaim: `Current analysis includes ${analysis.totalFiles} source files across ${analysis.coverage.analyzedModules} modules.`,
      sourceRef: analysis.rootPath,
      explanation: `Significant codebase expansion/refactor detected (${oldCount} → ${analysis.totalFiles} files). Review updated Mermaid topology before committing.`,
    },
  ];
}

export interface CompileCostEstimate {
  provider: LLMProvider;
  modulesToCompile: number;
  llmCalls: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedUsd: number;
}

/**
 * Estimates LLM token usage and approximate USD cost before deep-compiling a codebase
 * so developers can see cost transparency upfront (always $0 for local-heuristic / Ollama).
 */
export function estimateCodebaseCompileCost(
  analysis: DeepCodebaseAnalysis,
  provider: LLMProvider
): CompileCostEstimate {
  const modulesToCompile = Math.min(5, analysis.modules.length);
  if (provider === "local-heuristic") {
    return {
      provider,
      modulesToCompile,
      llmCalls: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      estimatedUsd: 0,
    };
  }
  const llmCalls = 1 + modulesToCompile; // Pass 1 architecture + Pass 2 top modules
  const archChars = Math.min(8000, analysis.renderedSnapshot.length + analysis.readmeExcerpt.length);
  const modChars = analysis.modules
    .slice(0, modulesToCompile)
    .reduce((sum, m) => sum + Math.min(5000, 800 + m.topFiles.length * 650), 0);
  const estimatedInputTokens = Math.ceil((archChars + modChars) / 4);
  const estimatedOutputTokens = 700 + modulesToCompile * 550;

  // Approximate blended per-1M token pricing for default lightweight models (USD)
  const rates: Record<LLMProvider, { inPerM: number; outPerM: number }> = {
    "local-heuristic": { inPerM: 0, outPerM: 0 },
    ollama: { inPerM: 0, outPerM: 0 },
    openai: { inPerM: 0.15, outPerM: 0.6 },
    gemini: { inPerM: 0.1, outPerM: 0.4 },
    anthropic: { inPerM: 3.0, outPerM: 15.0 },
  };
  const r = rates[provider] ?? rates.openai;
  const usd = (estimatedInputTokens / 1_000_000) * r.inPerM + (estimatedOutputTokens / 1_000_000) * r.outPerM;

  return {
    provider,
    modulesToCompile,
    llmCalls,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedUsd: Number(usd.toFixed(4)),
  };
}
