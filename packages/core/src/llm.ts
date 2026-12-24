import type {
  Citation,
  CompileEvent,
  Contradiction,
  IngestedSource,
  KolvConfig,
  LLMProvider,
  WikiPage,
} from "./types.js";
import type { DeepCodebaseAnalysis, AnalyzedModule } from "./codebase-analyzer.js";
import { tokenizeMixed } from "./embeddings.js";
import { parseFrontmatter, serializeCompiledMarkdown, slugify } from "./markdown.js";
import { redactSecrets } from "./memory-distiller.js";
import { LOCATION_TAG } from "./source-locations.js";
import { FACTS, statementSection } from "./living-knowledge.js";
import { termSection } from "./business-terms.js";
import {
  callLLM,
  formatFriendlyLlmError,
  resolveProviderSettings,
  safeTruncate,
  sanitizeErrorMessage,
  type LLMRuntimeOptions,
  type ResolvedProviderSettings,
} from "./llm-client.js";

export * from "./llm-client.js";
export * from "./qa.js";

export interface CompiledCandidate {
  targetSlug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  reason: string;
  action: "create" | "update";
  newContent: string;
  contradictions: Contradiction[];
  citations: Citation[];
  sources: string[];
}

// Bump when the compiler's prompts or heuristics change, so that unchanged
// sources are compiled again.
export const COMPILER_REVISION = "2026-12-16.1";

export interface CompileReport {
  /** A model was configured but could not produce the page, so the local compiler stood in. */
  degraded?: (reason: string) => void;
}

function asNonEmptyString(val: unknown): string | undefined {
  if (typeof val === "string") {
    const t = val.trim();
    return t.length > 0 ? t : undefined;
  }
  return undefined;
}

function normalizeStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val
      .map((item) => (typeof item === "string" ? item.trim() : typeof item === "number" ? String(item) : ""))
      .filter(Boolean);
  }
  if (typeof val === "string") {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function sanitizeContradictions(val: unknown, slug: string): Contradiction[] {
  if (!Array.isArray(val)) return [];
  const out: Contradiction[] = [];
  for (const item of val) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const existingClaim = asNonEmptyString(obj.existingClaim);
    const newClaim = asNonEmptyString(obj.newClaim);
    const explanation = asNonEmptyString(obj.explanation);
    if (!existingClaim || !newClaim || !explanation) continue;
    const severity = obj.severity === "high" ? "high" : "medium";
    out.push({
      id: `contra-${slug}-${out.length + 1}`,
      severity,
      existingClaim,
      newClaim,
      sourceRef: asNonEmptyString(obj.sourceRef) ?? "compiled-source",
      explanation,
    });
  }
  return out;
}

// The model picks the page to rewrite and reports its own conflicts. Two
// checks do not depend on it: a page written from other sources is not
// replaced on the model's word alone, and the source is compared with the
// page it rewrites by the same detector the local compiler uses.
function applyIndependentGates(
  candidates: CompiledCandidate[],
  source: IngestedSource,
  existingPages: WikiPage[],
  isZh: boolean
): void {
  for (const candidate of candidates) {
    const existing = existingPages.find((page) => page.slug === candidate.targetSlug);
    if (!existing) continue;
    const gates: Contradiction[] = [];
    if (!existing.sources.includes(source.origin)) {
      gates.push({
        id: `gate-origin-${candidate.targetSlug}`,
        severity: "high",
        existingClaim: existing.sources.join(", "),
        newClaim: source.origin,
        sourceRef: source.name,
        explanation: isZh
          ? `这一页由其他来源写成，「${source.name}」是第一次改写它，需要人工确认。`
          : `This page was written from other sources and "${source.name}" rewrites it for the first time. Confirm the replacement.`,
      });
    }
    for (const found of detectLocalContradictions(source, [existing])) {
      const repeated = candidate.contradictions.some(
        (reported) => reported.existingClaim === found.existingClaim && reported.newClaim === found.newClaim
      );
      if (!repeated) gates.push({ ...found, id: `gate-local-${found.id}` });
    }
    candidate.contradictions.push(...gates);
  }
}

function sanitizeCitations(val: unknown): Citation[] {
  if (!Array.isArray(val)) return [];
  const out: Citation[] = [];
  for (const item of val) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const source = asNonEmptyString(obj.source);
    if (!source) continue;
    out.push({
      id: asNonEmptyString(obj.id) ?? String(out.length + 1),
      source,
      location: asNonEmptyString(obj.location) ?? "section",
      excerpt: asNonEmptyString(obj.excerpt) ?? "",
    });
  }
  return out;
}

function disambiguateSlug(base: string, used: Set<string>): string {
  let slug = base;
  if (used.has(slug)) {
    let idx = 2;
    while (used.has(`${base}-${idx}`)) idx++;
    slug = `${base}-${idx}`;
  }
  used.add(slug);
  return slug;
}

export async function compileSourceToCandidates(
  source: IngestedSource,
  existingPages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  onEvent?: (ev: CompileEvent) => void,
  reservedTargets?: ReadonlyMap<string, readonly string[]>,
  report?: CompileReport
): Promise<CompiledCandidate[]> {
  let lastProgress = 0;
  const emitMonotonic = (ev: CompileEvent) => {
    const clamped = Math.max(lastProgress, Math.min(99, ev.progress));
    lastProgress = clamped;
    onEvent?.({ ...ev, progress: clamped });
  };

  // Multi-pass DeepWiki-grade compilation pipeline for Git repositories / codebases
  if (source.kind === "codebase" && source.metadata?.codebase) {
    return compileCodebaseDeep(
      source,
      source.metadata.codebase as DeepCodebaseAnalysis,
      existingPages,
      config,
      runtime,
      emitMonotonic,
      reservedTargets,
      report
    );
  }

  const existingTitles = existingPages.map((p) => `[[${p.slug}]] (${p.title} - ${p.summary})`).join("\n");

  // Surface full body excerpts of the top 3 most relevant existing pages so incremental updates
  // preserve every uncontradicted fact (owners, timelines, unchanged decisions) instead of dropping them.
  const sourceTerms = extractContentTerms(`${source.name}\n${source.text.slice(0, 4000)}`);
  const relevantExistingContext = existingPages
    .map((p) => {
      const pageTerms = extractContentTerms(`${p.title} ${p.summary} ${p.body.slice(0, 2000)}`);
      let overlap = 0;
      for (const term of sourceTerms) {
        if (pageTerms.has(term)) overlap++;
      }
      return { page: p, overlap };
    })
    .filter((item) => item.overlap >= 2 || existingPages.length <= 3)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 3)
    .map(({ page: p }) => `### Existing Page [[${p.slug}]] (${p.title})\n${safeTruncate(p.body, 3200)}`)
    .join("\n\n");

  const isZh = runtime?.language === "zh";
  const citationsHeading = isZh ? "## 原文溯源引用" : "## Sources & Citations";
  const systemPrompt = [
    "You are Kolv, a Local-First AI Knowledge Compiler.",
    `Vault schema: ${config.schema}.`,
    "Your job is to compile a raw source into 1 focused, high-signal, Obsidian-compatible Markdown wiki entry (concise, <= 700 words; split into 2 entries only if the source covers genuinely distinct topics).",
    ...(isZh
      ? ["Language requirement: Write all titles, headings, summaries, explanations, and Markdown prose in Simplified Chinese (简体中文). Keep code symbols, file paths, CLI commands, and [[slug]] identifiers intact."]
      : []),
    "Rules:",
    "1. Use [[slug]] wikilinks to connect to existing pages whenever relevant.",
    "2. Include a compact Mermaid diagram (```mermaid ... ```) only when visualizing architecture or flow adds clear value.",
    `3. Every key claim must have an inline citation [^1], [^2], etc., backed by a '${citationsHeading}' section in format: - [^1] Source Name | Location | "Exact excerpt"`,
    "4. Compare carefully against Existing Page Contents below. When updating an existing page, PRESERVE all non-conflicting facts, owners, timelines, and unchanged decisions verbatim; ONLY update or supersede claims directly contradicted by the new source, and record every conflict in `contradictions`.",
    "5. Output ONLY valid JSON matching: { \"pages\": [ { \"targetSlug\": string, \"title\": string, \"category\": string, \"tags\": string[], \"summary\": string, \"reason\": string, \"body\": string, \"contradictions\": [ { \"severity\": \"high\"|\"medium\", \"existingClaim\": string, \"newClaim\": string, \"sourceRef\": string, \"explanation\": string } ], \"citations\": [ { \"id\": string, \"source\": string, \"location\": string, \"excerpt\": string } ] } ] }",
  ].join("\n");

  // Strip visual HTML wrappers, image tags, and badge markdown noise before sending to LLM
  // so long READMEs / web docs compile rapidly without burning tokens on decorative markup.
  const cleanedSourceText = source.text
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<(?:div|p|a|img|br|hr|span|center)\b[^>]*>/gi, "")
    .replace(/<\/(?:div|p|a|span|center)>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const userPrompt = [
    `Source Name: ${source.name}`,
    `Source Kind: ${source.kind}`,
    `Source Origin: ${source.origin}`,
    "",
    "Existing Vault Pages:",
    existingTitles || "(empty vault)",
    ...(relevantExistingContext ? ["", "Relevant Existing Page Contents (preserve non-conflicting facts when updating):", relevantExistingContext] : []),
    "",
    "Raw Source Content:",
    safeTruncate(cleanedSourceText || source.text, 12_000),
  ].join("\n");

  let resolvedSettings: ResolvedProviderSettings | undefined;
  let failure: string | undefined;
  try {
    resolvedSettings = resolveProviderSettings(config, runtime);
    const rawReply = await callLLM(config, systemPrompt, userPrompt, runtime);
    if (rawReply) {
      const jsonStr = extractJsonBlock(rawReply);
      const parsed = JSON.parse(jsonStr) as unknown;

      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const rawPages = (parsed as { pages?: unknown }).pages;
        if (Array.isArray(rawPages) && rawPages.length > 0) {
          const now = new Date().toISOString();
          const usedSlugs = new Set<string>();
          const candidates: CompiledCandidate[] = [];

          for (const entry of rawPages) {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
            const p = entry as Record<string, unknown>;
            const rawBody = asNonEmptyString(p.body);
            if (!rawBody) continue;

            const cleanBody = parseFrontmatter(rawBody).body.trim();
            if (!cleanBody) continue;

            const rawTitle = asNonEmptyString(p.title);
            const rawSlugInput = asNonEmptyString(p.targetSlug) ?? rawTitle ?? source.name;
            const slug = disambiguateSlug(slugify(rawSlugInput), usedSlugs);
            const existing = existingPages.find((ep) => ep.slug === slug);

            const meta = {
              slug,
              sourceRevision: source.contentHash,
              title: rawTitle ?? existing?.title ?? slug,
              category: asNonEmptyString(p.category) ?? (config.schema === "codebase" ? "Architecture" : "Concepts"),
              tags: normalizeStringArray(p.tags).slice(0, 10),
              summary: asNonEmptyString(p.summary) ?? `Compiled from ${source.name}`,
              updatedAt: now,
              sources: Array.from(new Set([...(existing?.sources ?? []), source.origin])),
            };
            const newContent = serializeCompiledMarkdown(meta, cleanBody);
            candidates.push({
              targetSlug: slug,
              title: meta.title,
              category: meta.category,
              tags: meta.tags,
              summary: meta.summary,
              reason: asNonEmptyString(p.reason) ?? `Compiled insights from ${source.name}`,
              action: existing ? "update" : "create",
              newContent,
              contradictions: sanitizeContradictions(p.contradictions, slug),
              citations: sanitizeCitations(p.citations),
              sources: [source.origin],
            });
          }

          if (candidates.length > 0) {
            applyIndependentGates(candidates, source, existingPages, isZh);
            emitMonotonic({
              stage: "synthesize",
              message: isZh
                ? `✓ 大模型 (${resolvedSettings.provider}:${resolvedSettings.model}) 已生成 ${candidates.length} 篇结构化百科词条。`
                : `✓ LLM (${resolvedSettings.provider}:${resolvedSettings.model}) synthesized ${candidates.length} structured wiki page(s).`,
              progress: 82,
            });
            return candidates;
          }
        }
      }
    }
  } catch (err) {
    const friendly = formatFriendlyLlmError(
      resolvedSettings?.provider ?? config.provider,
      err instanceof Error ? err.message : String(err),
      isZh,
      resolvedSettings?.apiKey
    );
    failure = friendly;
    emitMonotonic({
      stage: "synthesize",
      message: isZh
        ? `⚠ ${friendly}（已自动切换本地快速编译结果）`
        : `⚠ ${friendly} — falling back to local heuristic compiler.`,
      progress: 75,
    });
  }

  // The model was asked for this page and did not deliver one.
  if ((runtime?.provider ?? config.provider) !== "local-heuristic") {
    report?.degraded?.(failure ?? "The model returned no usable page.");
  }
  return compileLocallyHeuristic(source, existingPages, config, isZh, reservedTargets);
}

/**
 * Multi-pass DeepWiki-grade codebase compiler:
 * - Pass 1: Global architecture blueprint with static import Mermaid graph + PageRank reading path
 * - Pass 2: Deep module encyclopedias for top-5 highest-PageRank modules with per-module Mermaid diagrams + drift checks
 * - Pass 3: Engineering onboarding & recent commit evolution synthesis
 */
async function compileCodebaseDeep(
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
        ? `共扫描 ${analysis.totalFiles} 个源码文件（${analysis.totalLines.toLocaleString()} 行代码），覆盖 ${analysis.modules.length} 个模块与 ${analysis.moduleEdges.length} 条静态依赖边。`
        : `${analysis.totalFiles} source files (${analysis.totalLines.toLocaleString()} LOC) across ${analysis.modules.length} modules with ${analysis.moduleEdges.length} static dependency edges.`,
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

  const metricsLine = `<!-- kolv-metrics: files=${analysis.totalFiles} modules=${analysis.modules.length} -->`;
  const archStatsLine = isZh
    ? `代码库快照：共索引 **${analysis.totalFiles} 个源码文件**（**${analysis.totalLines.toLocaleString()} 行代码**），包含 **${analysis.modules.length} 个核心模块**与 **${analysis.moduleEdges.length} 条跨模块静态依赖边**。[^1]`
    : `Repository snapshot: **${analysis.totalFiles} source files** (**${analysis.totalLines.toLocaleString()} LOC**) across **${analysis.modules.length} modules** and **${analysis.moduleEdges.length} static cross-module edges**. [^1]`;
  const overviewSection = analysis.overviewExcerpt
    ? [isZh ? "## 项目简介" : "## Overview (项目简介)", "", analysis.overviewExcerpt, ""]
    : [];

  const archBody = [
    isZh ? `# ${analysis.repoName} — 架构总览` : `# ${analysis.repoName} — Living Architecture`,
    "",
    metricsLine,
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
        ? `${firstOverviewSentence}（${analysis.totalFiles} 文件，${analysis.modules.length} 模块）。`
        : `${firstOverviewSentence} (${analysis.totalFiles} files, ${analysis.modules.length} modules).`
      : isZh
        ? `${analysis.repoName} DeepWiki 架构全景图（${analysis.totalFiles} 个文件，${analysis.modules.length} 个模块，按 PageRank 排序）。`
        : `DeepWiki architecture map for ${analysis.repoName} (${analysis.totalFiles} files, ${analysis.modules.length} modules, PageRank-ranked).`,
    updatedAt: now,
    sources: Array.from(new Set([...(existingArch?.sources ?? []), analysis.rootPath])),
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

function sanitizePipe(s: string): string {
  return s.replace(/\r?\n/g, " ").replace(/\|/g, "/").trim();
}

function detectCodebaseDrift(existingArch: WikiPage | undefined, analysis: DeepCodebaseAnalysis): Contradiction[] {
  if (!existingArch) return [];
  const markerMatch = existingArch.body.match(/<!--\s*kolv-metrics:\s*files=(\d+)\s+modules=(\d+)\s*-->/i);
  const oldFileMatch = markerMatch ?? existingArch.body.match(/\*\*(\d+)\s+source files\*\*/i);
  if (oldFileMatch) {
    const oldCount = Number(oldFileMatch[1]);
    if (oldCount > 0 && Math.abs(analysis.totalFiles - oldCount) / oldCount >= 0.25) {
      return [
        {
          id: "drift-arch-files-1",
          severity: "medium",
          existingClaim: `Previous architecture wiki documented ${oldCount} source files.`,
          newClaim: `Current repository contains ${analysis.totalFiles} source files across ${analysis.modules.length} modules.`,
          sourceRef: analysis.rootPath,
          explanation: `Significant codebase expansion/refactor detected (${oldCount} → ${analysis.totalFiles} files). Review updated Mermaid topology before committing.`,
        },
      ];
    }
  }
  return [];
}

function stripFencedCodeForScan(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) out.push(line);
  }
  return out.join("\n");
}

/**
 * Deterministic, zero-API-key local knowledge compiler so Kolv works offline out of the box.
 */
function compileLocallyHeuristic(
  source: IngestedSource,
  existingPages: WikiPage[],
  config: KolvConfig,
  isZh = false,
  reservedTargets?: ReadonlyMap<string, readonly string[]>
): CompiledCandidate[] {
  const now = new Date().toISOString();

  const rawCleanTitle = source.name.replace(/\.(md|txt|json|yaml|pdf)$/i, "").trim();
  const statements = statementSection(source.text, isZh);
  const glossary = termSection(source.text, isZh, source.name);
  const baseSlug = slugify(rawCleanTitle || source.name);
  const targets = reservedTargets ?? new Map(existingPages.map((page) => [page.slug, page.sources]));
  const previous = Array.from(targets).find(([, origins]) => origins.includes(source.origin));
  const slug = previous?.[0] ?? disambiguateSlug(baseSlug, new Set(targets.keys()));
  const cleanTitle = rawCleanTitle || slug;
  const existing = existingPages.find((page) => page.slug === slug);

  const plainLines = stripFencedCodeForScan(source.text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = plainLines
    .filter(
      (l) =>
        l.length > 24 &&
        !l.startsWith("---") &&
        !/^#{1,6}\s+/.test(l) &&
        !/^(?:`{3,}|~{3,})/.test(l) &&
        !/^<[a-zA-Z!/]/.test(l) &&
        !/^\[!\[/.test(l) &&
        !/^!\[/.test(l)
    )
    .slice(0, 6);

  const lowerText = source.text.toLowerCase();
  const matchedPages = existingPages
    .filter((p) => {
      if (p.slug === slug || p.tags.includes(FACTS) || p.tags.includes("kolv-lesson")) return false;
      const keywords = [p.title.toLowerCase(), p.slug.replace(/-/g, " ")];
      return keywords.some((kw) => kw.length >= 4 && lowerText.includes(kw));
    })
    .slice(0, 5);

  const contradictions = detectLocalContradictions(source, existing ? [existing, ...matchedPages] : matchedPages);

  const excerpt = sanitizePipe((bullets[0] || plainLines[0] || source.text.slice(0, 140)).replace(/\s+/g, " ")).slice(0, 180);
  const pageMatch = source.text.match(/\[Page\s+(\d+\/\d+)\]/i);
  const tsMatch = source.text.match(/\[(\d+:\d{2})\]/);
  const location =
    source.kind === "pdf"
      ? `Page ${pageMatch?.[1] ?? "1"}`
      : source.kind === "youtube"
        ? `Timestamp ${tsMatch?.[1] ?? "0:00"}`
        : source.kind === "bilibili" || source.kind === "github-pr" || source.kind === "github-repo" || source.kind === "url"
          ? source.origin
          : "lines 1-40";
  const citations: Citation[] = [
    {
      id: "1",
      source: sanitizePipe(source.name) || slug,
      location: sanitizePipe(location),
      excerpt,
    },
  ];

  const relatedSection =
    matchedPages.length > 0
      ? `\n${isZh ? "## 关联知识词条" : "## Related Knowledge"}\n\n${matchedPages.map((p) => `- [[${p.slug}|${p.title}]] — ${p.summary}`).join("\n")}\n`
      : "";

  const contradictionNotice =
    contradictions.length > 0
      ? `\n> [!WARNING]\n> **${isZh ? "检测到潜在矛盾冲突" : "Potential Contradiction Detected"}**: ${contradictions[0].explanation}\n`
      : "";

  const body = [
    `# ${cleanTitle}`,
    "",
    bullets[0]
      ? `${bullets[0]} [^1]`
      : isZh
        ? `从「${source.name}」自动编译生成的摘要。[^1]`
        : `Compiled summary from ${source.name}. [^1]`,
    contradictionNotice,
    isZh ? "## 核心要点" : "## Key Takeaways",
    "",
    ...(bullets.length > 1
      ? bullets.slice(1).map((b, i) => `- ${b.replace(/^[-*#]+\s*/, "")} ${i === 0 ? "[^1]" : ""}`.trim())
      : [
          isZh
            ? `- 已通过 Kolv 本地编译器从 \`${source.origin}\` 抽取整理。[^1]`
            : `- Ingested from \`${source.origin}\` using Kolv local compiler. [^1]`,
        ]),
    statements,
    ...(glossary ? [glossary] : []),
    relatedSection,
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    `- [^1] ${citations[0].source} | ${citations[0].location} | "${excerpt.replace(/"/g, "'")}"`,
  ]
    .filter((x) => x !== undefined)
    .join("\n");

  const tags = extractKeywords(source.text, config.schema === "codebase" ? ["codebase"] : ["compiled"]);
  const meta = {
    slug: existing?.slug ?? slug,
    sourceRevision: source.contentHash,
    title: existing?.title ?? cleanTitle,
    category: existing?.category ?? (config.schema === "codebase" ? (isZh ? "架构总览" : "Architecture") : (isZh ? "知识词条" : "Concepts")),
    tags: Array.from(new Set([
      ...(statements ? [FACTS] : []),
      ...[...(existing?.tags ?? []), ...tags].filter(t => t !== FACTS && t !== "kolv-lesson"),
    ])).slice(0, 6),
    summary: excerpt.slice(0, 140),
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), source.origin])),
  };

  return [
    {
      targetSlug: meta.slug,
      title: meta.title,
      category: meta.category,
      tags: meta.tags,
      summary: meta.summary,
      reason: existing
        ? `Updated entry with new material from ${source.name}`
        : `Compiled new wiki entry from ${source.name}`,
      action: existing ? "update" : "create",
      newContent: serializeCompiledMarkdown(meta, body),
      contradictions,
      citations,
      sources: [source.origin],
    },
  ];
}

const CONTRADICTION_STOPWORDS = new Set([
  "this", "that", "with", "from", "have", "were", "will", "would", "there", "their", "about",
  "which", "when", "what", "into", "more", "than", "also", "been", "being", "using", "based",
  "does", "dont", "should", "could", "they", "them", "these", "those", "very", "just", "only",
  "因为", "所以", "可以", "我们", "他们", "这个", "那个", "已经", "使用", "进行", "通过",
]);

function extractContentTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const tok of tokenizeMixed(text)) {
    if (CONTRADICTION_STOPWORDS.has(tok)) continue;
    if (/[\u4e00-\u9fff]/.test(tok)) {
      if (tok.length >= 2) {
        out.add(tok);
        for (let i = 0; i < tok.length - 1; i++) {
          const bi = tok.slice(i, i + 2);
          if (!CONTRADICTION_STOPWORDS.has(bi)) out.add(bi);
        }
      }
    } else if (tok.length >= 4) {
      out.add(tok);
    }
  }
  return out;
}

const negationPattern =
  /\b(not|never|deprecated|replaces|instead of|no longer|false|avoid|outdated)\b|(不再|已废弃|弃用|替代|替换为|改为|避免|过时|并非|错误)/i;

// Compare one measured value only when the entire surrounding statement
// (including qualifiers and units) agrees. A version or a date isn't a count.
const numberWords = "zero one two three four five six seven eight nine ten".split(" ");
function quantity(claim: string) {
  const text = claim.toLowerCase().replace(/\s+/g, " ").replace(/[.!。！]$/, "");
  const match = /(?<![\w.+-])(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?= (?:times|seconds|minutes|hours|days|bytes)\b|\s*(?:次|秒|分钟|小时|天|字节))/.exec(text);
  if (!match) return;
  const word = numberWords.indexOf(match[1]);
  const value = word === -1 ? Number(match[1]) : word;
  const key = text.slice(0, match.index) + "#" + text.slice(match.index + match[0].length);
  return { key, value };
}

const actionStem = (term: string) => term.replace(/ies$/, "y").replace(/(?:ing|s)$/, "");
function negatedAction(claim: string) {
  // "never drops X while retrying X" negates dropping, not retrying.
  const verb = /\b(?:never|does not|do not|avoid)\s+([a-z]+)\b/i.exec(claim)?.[1].toLowerCase();
  if (!verb || /^(?:be|have|use|allow|support|require|need|fail|stop|disable)$/.test(verb)) return;
  return actionStem(verb);
}

export function detectLocalContradictions(source: IngestedSource, relatedPages: WikiPage[]): Contradiction[] {
  const results: Contradiction[] = [];
  const clauses = (text: string) => stripFencedCodeForScan(text)
    .split(/(?<=[.!?。！？])\s+|[;；\n]+|,\s+(?=only\b)|\s+while\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 10 && !s.startsWith("#") && !s.startsWith("- [^"));
  const changes = [...new Set(clauses(source.text))].flatMap((line) => {
    const amount = quantity(line);
    const negated = negationPattern.test(line);
    return amount || negated ? [{ line, amount, negated }] : [];
  });
  if (!changes.length) return results;

  for (const page of relatedPages.slice(0, 3)) {
    // Index the page once instead of truncating both sides or comparing
    // every source line to every sentence.
    const claims = new Map<string, Set<string>>();
    const byTerm = new Map<string, string[]>();
    const amounts = new Map<string, { value: number; claim: string }>();
    for (const old of new Set(clauses(page.body))) {
      if (negationPattern.test(old)) continue;
      const amount = quantity(old);
      if (amount) amounts.set(amount.key, { value: amount.value, claim: old });
      const terms = extractContentTerms(old);
      claims.set(old, terms);
      for (const term of terms) {
        if (!byTerm.has(term)) byTerm.set(term, []);
        byTerm.get(term)!.push(old);
      }
    }

    for (const { line, amount, negated } of changes) {
      let conflict: string | undefined;
      const prior = amount && amounts.get(amount.key);
      if (prior && prior.value !== amount.value) conflict = prior.claim;
      if (!conflict && negated) {
        const terms = extractContentTerms(line);
        const action = negatedAction(line);
        const counts = new Map<string, number>();
        for (const term of terms) {
          for (const old of byTerm.get(term) ?? []) counts.set(old, (counts.get(old) ?? 0) + 1);
        }
        for (const [old, count] of counts) {
          if (count < 2) continue;
          const oldTerms = claims.get(old)!;
          if (count < 3 && ![...oldTerms].some((term) => /[\u4e00-\u9fff]/.test(term) && terms.has(term))) continue;
          if (action && ![...oldTerms].some((term) => actionStem(term) === action)) continue;
          conflict = old;
          break;
        }
      }
      if (!conflict) continue;
      results.push({
        id: `contra-${page.slug}-${results.length + 1}`,
        severity: "high",
        existingClaim: conflict.slice(0, 220),
        newClaim: line.slice(0, 220),
        sourceRef: source.name,
        explanation: `New source "${source.name}" may contradict the recorded claim in [[${page.slug}]].`,
      });
      if (results.length >= 5) return results;
    }
  }
  return results;
}

/**
 * Extracts valid JSON from an LLM response without being fooled by inner markdown
 * code fences (like ```mermaid ... ``` inside a JSON string field).
 */
export function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  // 1. Direct JSON parse (most common when model obeys "Output ONLY valid JSON")
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // continue
  }

  // 2. Strip ONLY outer wrapping ```json ... ``` fence (anchored at start & end)
  const outerFence = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*)\r?\n```\s*$/i);
  if (outerFence) {
    const inner = outerFence[1].trim();
    try {
      JSON.parse(inner);
      return inner;
    } catch {
      // continue to balanced scan on inner
    }
  }

  // 3. String-aware balanced `{ ... }` scanner (ignores braces/fences inside quoted strings)
  let searchFrom = 0;
  while (searchFrom < trimmed.length) {
    const start = trimmed.indexOf("{", searchFrom);
    if (start === -1) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end !== -1) {
      const candidate = trimmed.slice(start, end + 1);
      try {
        JSON.parse(candidate);
        return candidate;
      } catch {
        // try next `{`
      }
    }
    searchFrom = start + 1;
  }

  return trimmed;
}

function extractKeywords(text: string, seed: string[]): string[] {
  const stop = new Set([
    "this", "that", "with", "from", "have", "were", "will", "would", "there", "their", "about",
    "which", "when", "what", "into", "more", "than", "also", "been", "being", "using", "based",
  ]);
  const counts = new Map<string, number>();
  for (const match of text.toLowerCase().matchAll(/\b[a-z][a-z0-9-]{3,18}\b/g)) {
    const word = match[0];
    if (stop.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([w]) => w);
  return Array.from(new Set([...seed, ...top]));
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
