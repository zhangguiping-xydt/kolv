import type {
  AskResult,
  Citation,
  CompileEvent,
  Contradiction,
  IngestedSource,
  KolvConfig,
  LLMProvider,
  WikiPage,
} from "./types.js";
import type { DeepCodebaseAnalysis, AnalyzedModule } from "./codebase-analyzer.js";
import type { EmbeddingRuntime } from "./embeddings.js";
import { serializeMarkdown, slugify } from "./markdown.js";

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

export interface LLMRuntimeOptions {
  apiKey?: string;
  provider?: LLMProvider;
  model?: string;
  baseUrl?: string;
  embedding?: EmbeddingRuntime;
}

function resolveApiKey(config: KolvConfig, runtime?: LLMRuntimeOptions): string | undefined {
  if (runtime?.apiKey) return runtime.apiKey;
  if (config.apiKeyEnv && process.env[config.apiKeyEnv]) return process.env[config.apiKeyEnv];
  const provider = runtime?.provider ?? config.provider;
  if (provider === "openai") return process.env.OPENAI_API_KEY;
  if (provider === "anthropic") return process.env.ANTHROPIC_API_KEY;
  if (provider === "gemini") return process.env.GEMINI_API_KEY;
  return undefined;
}

export async function testLLMConnection(
  config: KolvConfig,
  runtime?: LLMRuntimeOptions
): Promise<{ ok: boolean; provider: LLMProvider; model: string; latencyMs: number; message: string }> {
  const provider = runtime?.provider ?? config.provider;
  const model = runtime?.model ?? config.model;
  const t0 = Date.now();
  if (provider === "local-heuristic") {
    return { ok: true, provider, model: "local-heuristic", latencyMs: 1, message: "Offline zero-key compiler ready." };
  }
  try {
    const reply = await callLLM(
      config,
      "Reply with exactly: OK",
      "Ping",
      runtime
    );
    if (!reply) {
      return {
        ok: false,
        provider,
        model,
        latencyMs: Date.now() - t0,
        message: `Missing API key for provider "${provider}".`,
      };
    }
    return {
      ok: true,
      provider,
      model,
      latencyMs: Date.now() - t0,
      message: `Connected (${Date.now() - t0}ms): ${reply.trim().slice(0, 60)}`,
    };
  } catch (err) {
    const cause = err instanceof Error && err.cause ? ` (${String(err.cause)})` : "";
    return {
      ok: false,
      provider,
      model,
      latencyMs: Date.now() - t0,
      message: `${err instanceof Error ? err.message : String(err)}${cause}`,
    };
  }
}

async function callLLM(
  config: KolvConfig,
  systemPrompt: string,
  userPrompt: string,
  runtime?: LLMRuntimeOptions
): Promise<string | null> {
  const provider = runtime?.provider ?? config.provider;
  if (provider === "local-heuristic") return null;

  const apiKey = resolveApiKey(config, runtime);
  const model = runtime?.model ?? config.model;

  if (provider === "ollama") {
    const baseUrl = (runtime?.baseUrl ?? config.baseUrl ?? "http://localhost:11434").replace(/\/$/, "");
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: model || "qwen2.5:7b",
        stream: false,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? null;
  }

  if (!apiKey) {
    throw new Error(`No API key configured for ${provider}`);
  }

  if (provider === "openai") {
    const rawBase = (runtime?.baseUrl ?? config.baseUrl ?? "https://api.openai.com/v1").trim().replace(/\/$/, "");
    const baseUrl =
      /\/v\d+$/i.test(rawBase) || rawBase.includes("/chat/completions") || rawBase.includes("/responses")
        ? rawBase
        : `${rawBase}/v1`;

    const targetModel = model || "gpt-4o-mini";
    const isReasoningModel = /^(o[134]|gpt-[56]|codex)/i.test(targetModel) || /codex|sol|reason/i.test(targetModel);

    // 1. Try standard /chat/completions unless user explicitly pointed to /responses
    if (!baseUrl.endsWith("/responses")) {
      const chatEndpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
      const bodyPayload: Record<string, unknown> = {
        model: targetModel,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      };
      if (!isReasoningModel) bodyPayload.temperature = 0.2;

      const res = await fetch(chatEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify(bodyPayload),
      });

      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = data.choices?.[0]?.message?.content;
        if (text) return text;
      } else {
        const errBody = (await res.text()).slice(0, 260);
        // Auto-fallback to OpenAI Responses API (/v1/responses) for Codex / GPT-5 / GPT-6 proxies
        if (![400, 404, 405, 422, 501].includes(res.status)) {
          throw new Error(`OpenAI-compat HTTP ${res.status}: ${errBody}`);
        }
        const responsesEndpoint = baseUrl.replace(/\/chat\/completions$/, "") + "/responses";
        const respRes = await fetch(responsesEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(60_000),
          body: JSON.stringify({
            model: targetModel,
            instructions: systemPrompt,
            input: userPrompt,
          }),
        });
        if (!respRes.ok) {
          throw new Error(
            `OpenAI-compat HTTP ${res.status} (${errBody}) & /responses HTTP ${respRes.status}: ${(await respRes.text()).slice(0, 200)}`
          );
        }
        const respData = (await respRes.json()) as {
          output_text?: string;
          output?: Array<{ content?: Array<{ text?: string }> }>;
        };
        const respText =
          respData.output_text ||
          respData.output
            ?.flatMap((o) => o.content ?? [])
            .map((c) => c.text ?? "")
            .join("\n");
        if (respText) return respText;
      }
    } else {
      const respRes = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: targetModel,
          instructions: systemPrompt,
          input: userPrompt,
        }),
      });
      if (!respRes.ok) {
        throw new Error(`Responses API HTTP ${respRes.status}: ${(await respRes.text()).slice(0, 260)}`);
      }
      const respData = (await respRes.json()) as {
        output_text?: string;
        output?: Array<{ content?: Array<{ text?: string }> }>;
      };
      return (
        respData.output_text ||
        respData.output
          ?.flatMap((o) => o.content ?? [])
          .map((c) => c.text ?? "")
          .join("\n") ||
        null
      );
    }
  }

  if (provider === "anthropic") {
    const rawBase = (runtime?.baseUrl ?? config.baseUrl ?? "https://api.anthropic.com").trim().replace(/\/$/, "");
    const endpoint = rawBase.endsWith("/v1/messages") ? rawBase : `${rawBase}/v1/messages`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: model || "claude-3-5-sonnet-latest",
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    return data.content?.map((c) => c.text ?? "").join("\n") ?? null;
  }

  if (provider === "gemini") {
    const m = model || "gemini-2.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? null;
  }

  return null;
}

export async function compileSourceToCandidates(
  source: IngestedSource,
  existingPages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  onEvent?: (ev: CompileEvent) => void
): Promise<CompiledCandidate[]> {
  // Multi-pass DeepWiki-grade compilation pipeline for Git repositories / codebases
  if (source.kind === "codebase" && source.metadata?.codebase) {
    return compileCodebaseDeep(
      source,
      source.metadata.codebase as DeepCodebaseAnalysis,
      existingPages,
      config,
      runtime,
      onEvent
    );
  }

  const existingTitles = existingPages.map((p) => `[[${p.slug}]] (${p.title} - ${p.summary})`).join("\n");

  const systemPrompt = [
    "You are Kolv, a Local-First AI Knowledge Compiler.",
    `Vault schema: ${config.schema}.`,
    "Your job is to compile a raw source into 1 to 3 clean, interlinked, Obsidian-compatible Markdown wiki entries.",
    "Rules:",
    "1. Use [[slug]] wikilinks to connect to existing pages whenever relevant.",
    "2. Include a Mermaid diagram (```mermaid ... ```) whenever visualizing architecture, data flow, or concept hierarchy adds clarity.",
    "3. Every key claim must have an inline citation [^1], [^2], etc., backed by a '## Sources & Citations' section in format: - [^1] Source Name | Location | \"Exact excerpt\"",
    "4. Compare carefully against existing pages. If the new source contradicts an existing claim, record it in `contradictions`.",
    "5. Output ONLY valid JSON matching: { \"pages\": [ { \"targetSlug\": string, \"title\": string, \"category\": string, \"tags\": string[], \"summary\": string, \"reason\": string, \"body\": string, \"contradictions\": [ { \"severity\": \"high\"|\"medium\", \"existingClaim\": string, \"newClaim\": string, \"sourceRef\": string, \"explanation\": string } ], \"citations\": [ { \"id\": string, \"source\": string, \"location\": string, \"excerpt\": string } ] } ] }",
  ].join("\n");

  const userPrompt = [
    `Source Name: ${source.name}`,
    `Source Kind: ${source.kind}`,
    `Source Origin: ${source.origin}`,
    "",
    "Existing Vault Pages:",
    existingTitles || "(empty vault)",
    "",
    "Raw Source Content:",
    source.text.slice(0, 24_000),
  ].join("\n");

  try {
    const rawReply = await callLLM(config, systemPrompt, userPrompt, runtime);
    if (rawReply) {
      const jsonStr = extractJsonBlock(rawReply);
      const parsed = JSON.parse(jsonStr) as {
        pages?: Array<{
          targetSlug: string;
          title: string;
          category?: string;
          tags?: string[];
          summary?: string;
          reason?: string;
          body: string;
          contradictions?: Array<Omit<Contradiction, "id">>;
          citations?: Citation[];
        }>;
      };

      if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
        onEvent?.({
          stage: "synthesize",
          message: `✓ LLM (${runtime?.provider ?? config.provider}:${runtime?.model ?? config.model}) synthesized ${parsed.pages.length} structured wiki page(s).`,
          progress: 82,
        });
        const now = new Date().toISOString();
        return parsed.pages.map((p) => {
          const slug = slugify(p.targetSlug || p.title);
          const existing = existingPages.find((ep) => ep.slug === slug);
          const meta = {
            slug,
            title: p.title || slug,
            category: p.category || (config.schema === "codebase" ? "Architecture" : "Concepts"),
            tags: p.tags ?? [],
            summary: p.summary || `Compiled from ${source.name}`,
            updatedAt: now,
            sources: Array.from(new Set([...(existing?.sources ?? []), source.origin])),
          };
          const newContent = serializeMarkdown(meta, p.body);
          return {
            targetSlug: slug,
            title: meta.title,
            category: meta.category,
            tags: meta.tags,
            summary: meta.summary,
            reason: p.reason || `Compiled insights from ${source.name}`,
            action: existing ? "update" : "create",
            newContent,
            contradictions: (p.contradictions ?? []).map((c, idx) => ({
              id: `contra-${slug}-${idx + 1}`,
              ...c,
            })),
            citations: p.citations ?? [],
            sources: [source.origin],
          };
        });
      }
    }
  } catch (err) {
    onEvent?.({
      stage: "synthesize",
      message: `⚠ LLM error (${err instanceof Error ? err.message : String(err)}) — falling back to local heuristic compiler.`,
      progress: 75,
    });
  }

  return compileLocallyHeuristic(source, existingPages, config);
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
  onEvent?: (ev: CompileEvent) => void
): Promise<CompiledCandidate[]> {
  const emit = onEvent ?? (() => {});
  const now = new Date().toISOString();
  const candidates: CompiledCandidate[] = [];

  const archSlug = slugify(`${analysis.repoName}-architecture`);
  const onboardingSlug = slugify(`${analysis.repoName}-reading-guide`);
  const topModules = analysis.modules.slice(0, 5);
  const moduleSlugMap = new Map(
    topModules.map((m) => [m.key, slugify(`${analysis.repoName}-${m.key.replace(/\//g, "-")}`)])
  );

  // PASS 1: Global Architecture Overview + Mermaid Dependency Graph
  emit({
    stage: "synthesize",
    message: `Pass 1/3: Synthesizing global architecture & Mermaid topology for "${analysis.repoName}" (${analysis.totalFiles} files, ${analysis.moduleEdges.length} cross-module edges)...`,
    progress: 35,
  });

  let llmArchCommentary = "";
  let llmFailedReason: string | null = null;
  const activeProvider = runtime?.provider ?? config.provider;
  if (activeProvider !== "local-heuristic") {
    try {
      const llmReply = await callLLM(
        config,
        "You are a Principal Software Architect writing a concise, deeply insightful architectural overview (2 short paragraphs) for a DeepWiki-style codebase encyclopedia. Use plain Markdown without an H1 title.",
        `${analysis.renderedSnapshot}\n\nREADME:\n${analysis.readmeExcerpt.slice(0, 3000)}`,
        runtime
      );
      if (llmReply) {
        llmArchCommentary = llmReply.trim();
        emit({
          stage: "synthesize",
          message: `✓ LLM (${activeProvider}:${runtime?.model ?? config.model}) authored global architecture commentary.`,
          progress: 42,
        });
      }
    } catch (err) {
      llmFailedReason = err instanceof Error ? err.message : String(err);
      emit({
        stage: "synthesize",
        message: `⚠ LLM call failed (${llmFailedReason}) — continuing with static DeepWiki analysis.`,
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
      excerpt: `${analysis.totalFiles} source files (${analysis.totalLines.toLocaleString()} LOC) across ${analysis.modules.length} modules with ${analysis.moduleEdges.length} static dependency edges.`,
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

  const archBody = [
    `# ${analysis.repoName} — Living Architecture`,
    "",
    llmArchCommentary ||
      `Living repository encyclopedia compiled from \`${analysis.rootPath}\` covering **${analysis.totalFiles} source files** (**${analysis.totalLines.toLocaleString()} LOC**) across **${analysis.modules.length} modules**. [^1]`,
    "",
    "## System Dependency Topology",
    "",
    "```mermaid",
    analysis.architectureMermaid,
    "```",
    "",
    "## Execution & Module Interaction Flow",
    "",
    "```mermaid",
    analysis.executionMermaid,
    "```",
    "",
    "## Core Modules (Ranked by PageRank Centrality)",
    "",
    ...topModules.map((m) => {
      const mSlug = moduleSlugMap.get(m.key)!;
      const deps = m.dependsOn.length ? ` · depends on ${m.dependsOn.map((d) => `\`${d}\``).join(", ")}` : "";
      const exp = m.exports.length ? ` · exports \`${m.exports.slice(0, 4).join("`, `")}\`` : "";
      return `- [[${mSlug}|${m.key}]] (${m.fileCount} files, ${m.totalLines} LOC, PR ${m.pageRank})${exp}${deps}`;
    }),
    "",
    `See also [[${onboardingSlug}|Recommended Reading Path & Engineering History]] for top-centrality entrypoints. [^2]`,
    "",
    "## Sources & Citations",
    "",
    ...archCitations.map((c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`),
  ].join("\n");

  const archMeta = {
    slug: archSlug,
    title: `${analysis.repoName} Architecture`,
    category: "Architecture",
    tags: ["codebase", "architecture", "mermaid", slugify(analysis.repoName)],
    summary: `DeepWiki architecture map for ${analysis.repoName} (${analysis.totalFiles} files, ${analysis.modules.length} modules, PageRank-ranked).`,
    updatedAt: now,
    sources: [analysis.rootPath],
  };

  candidates.push({
    targetSlug: archSlug,
    title: archMeta.title,
    category: archMeta.category,
    tags: archMeta.tags,
    summary: archMeta.summary,
    reason: `Pass 1/3: Compiled global architecture, static dependency Mermaid graphs, and module centrality for ${analysis.repoName}`,
    action: existingArch ? "update" : "create",
    newContent: serializeMarkdown(archMeta, archBody),
    contradictions: archDrift,
    citations: archCitations,
    sources: [analysis.rootPath],
  });

  // PASS 2: Deep Module Encyclopedias (up to 5 modules ranked by PageRank)
  const moduleRuntime = llmFailedReason ? { ...runtime, provider: "local-heuristic" as const } : runtime;
  for (let i = 0; i < topModules.length; i++) {
    const mod = topModules[i];
    const mSlug = moduleSlugMap.get(mod.key)!;
    emit({
      stage: "synthesize",
      message: `Pass 2/3: Deep-compiling module "${mod.key}" (${i + 1}/${topModules.length}, ${mod.fileCount} files, PR=${mod.pageRank})...`,
      progress: 45 + Math.round(((i + 1) / Math.max(1, topModules.length)) * 38),
    });

    const modCandidate = await compileSingleModuleDeep(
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
    candidates.push(modCandidate);
  }

  // PASS 3: PageRank "Start Here" Reading Guide & Git Commit Evolution
  emit({
    stage: "contradiction",
    message: `Pass 3/3: Generating PageRank reading guide & checking stale-doc architectural drift...`,
    progress: 90,
  });

  const existingOnboarding = existingPages.find((p) => p.slug === onboardingSlug);
  const quickStartBlock = [
    "## Quick Start & Startup Commands (安装与启动)",
    "",
    ...(analysis.binCommands.length
      ? [`- **CLI Binaries**: ${analysis.binCommands.map((b) => `\`${b}\``).join(", ")}`]
      : []),
    ...(analysis.runScripts.length
      ? [
          "- **Package Scripts**:",
          ...analysis.runScripts.slice(0, 10).map((s) => `  - \`${s.name}\`: \`${s.command}\``),
        ]
      : []),
    ...(analysis.quickStartExcerpt ? ["", analysis.quickStartExcerpt] : []),
  ];

  const onboardingBody = [
    `# ${analysis.repoName} — Start Here, Quick Start & Reading Guide`,
    "",
    `Recommended engineering onboarding, installation/startup guide, and reading path for [[${archSlug}|${analysis.repoName} Architecture]], ordered by static import **PageRank centrality**. [^1]`,
    "",
    ...quickStartBlock,
    "",
    "## High-Centrality Files (Read in Order)",
    "",
    ...analysis.readingPath.map((item, idx) => {
      const mSlug = moduleSlugMap.get(item.moduleKey);
      const modRef = mSlug ? ` in [[${mSlug}|${item.moduleKey}]]` : ` in \`${item.moduleKey}\``;
      return `${idx + 1}. \`${item.relPath}\` (**PR ${item.pageRank}**)${modRef} — ${item.reason}`;
    }),
    "",
    "## Tech Stack & Build Manifests",
    "",
    `- **Languages**: ${Object.entries(analysis.languages).map(([ext, cnt]) => `\`${ext}\` (${cnt})`).join(", ") || "Mixed"}`,
    `- **Manifests**: ${analysis.manifests.map((m) => `\`${m}\``).join(", ") || "None"}`,
    "",
    "## Recent Git Evolution",
    "",
    ...(analysis.recentCommits.length
      ? analysis.recentCommits.slice(0, 10).map((c) => `- \`${c}\``)
      : ["- No Git commit history detected."]),
    "",
    "## Sources & Citations",
    "",
    `- [^1] ${analysis.repoName} | Static Import PageRank | "Computed across ${analysis.totalFiles} files and ${analysis.moduleEdges.length} inter-module dependency edges."`,
  ].join("\n");

  const onboardingMeta = {
    slug: onboardingSlug,
    title: `${analysis.repoName} Reading Guide`,
    category: "Onboarding",
    tags: ["reading-guide", "quickstart", "startup", "cli", "pagerank", "codebase", slugify(analysis.repoName)],
    summary: `PageRank-ordered reading guide and Git commit timeline for ${analysis.repoName}.`,
    updatedAt: now,
    sources: [analysis.rootPath],
  };

  candidates.push({
    targetSlug: onboardingSlug,
    title: onboardingMeta.title,
    category: onboardingMeta.category,
    tags: onboardingMeta.tags,
    summary: onboardingMeta.summary,
    reason: `Pass 3/3: Synthesized PageRank "Start Here" reading path and Git evolution timeline for ${analysis.repoName}`,
    action: existingOnboarding ? "update" : "create",
    newContent: serializeMarkdown(onboardingMeta, onboardingBody),
    contradictions: [],
    citations: [
      {
        id: "1",
        source: analysis.repoName,
        location: "Static Import PageRank",
        excerpt: `Computed across ${analysis.totalFiles} files and ${analysis.moduleEdges.length} inter-module dependency edges.`,
      },
    ],
    sources: [source.origin],
  });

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
): Promise<CompiledCandidate> {
  const existing = existingPages.find((p) => p.slug === slug);

  let llmNarrative = "";
  try {
    const fileContext = mod.topFiles
      .slice(0, 3)
      .map((f) => `### ${f.relPath} (${f.lines} LOC, PR=${f.pageRank})\n\`\`\`\n${f.excerpt.slice(0, 1200)}\n\`\`\``)
      .join("\n\n");
    const reply = await callLLM(
      config,
      "You are a staff engineer documenting a codebase module for a living wiki. Write 2 concise, deeply concrete paragraphs explaining this module's exact responsibility, data flow, and key design invariants based strictly on the provided source excerpts. No H1 header.",
      `Repository: ${analysis.repoName}\nModule: ${mod.key} (${mod.packageName ?? ""})\nExports: ${mod.exports.join(", ")}\nRoutes: ${mod.routes.join(", ")}\nDepends on: ${mod.dependsOn.join(", ")}\nUsed by: ${mod.dependedBy.join(", ")}\n\n${fileContext}`,
      runtime
    );
    if (reply) llmNarrative = reply.trim();
  } catch {
    // fallback gracefully
  }

  // Detect real stale-doc drift if previously documented exported symbols disappeared
  const contradictions: Contradiction[] = [];
  if (existing && mod.exports.length > 0) {
    const exportSectionMatch = existing.body.match(
      /##\s+Exported Public Interface\s*\n([\s\S]*?)(?=\n##\s+|$)/i
    );
    const scanText = exportSectionMatch ? exportSectionMatch[1] : "";
    const oldBackticks = Array.from(scanText.matchAll(/`([A-Z][A-Za-z0-9_]{3,})`/g)).map((m) => m[1]);
    const currentSet = new Set([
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
        existingClaim: `Existing wiki references symbols ${removed.slice(0, 3).map((s) => `\`${s}\``).join(", ")} in module ${mod.key}.`,
        newClaim: `Latest codebase scan exports ${mod.exports.slice(0, 5).map((s) => `\`${s}\``).join(", ")} (${removed.slice(0, 3).join(", ")} no longer detected).`,
        sourceRef: `${mod.entrypoints[0] || mod.key}`,
        explanation: `Architectural drift detected in ${mod.key}: previously documented symbols appear renamed or removed in current source tree.`,
      });
    }
  }

  const citations: Citation[] = mod.topFiles.slice(0, 2).map((f, idx) => ({
    id: String(idx + 1),
    source: f.relPath,
    location: `lines 1-${Math.min(75, f.lines)} (PR ${f.pageRank})`,
    excerpt: f.exports.length
      ? `Exports ${f.exports.slice(0, 5).join(", ")} (${f.lines} LOC)`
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
    `# Module: ${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}`,
    "",
    llmNarrative ||
      `Core subsystem of [[${archSlug}|${analysis.repoName} Architecture]] spanning **${mod.fileCount} files** (**${mod.totalLines.toLocaleString()} LOC**, PageRank centrality **${mod.pageRank}**). [^1]`,
    "",
    "## Module Dependency Map",
    "",
    "```mermaid",
    mod.mermaidDiagram,
    "```",
    "",
    "## Architectural Boundaries",
    "",
    `- **Entrypoints**: ${mod.entrypoints.map((e) => `\`${e}\``).join(", ") || "n/a"}`,
    `- **Depends On**: ${depLinks.length ? depLinks.join(", ") : "Leaf module (no internal workspace dependencies)"}`,
    `- **Depended By**: ${callerLinks.length ? callerLinks.join(", ") : "Top-level surface / entrypoint"}`,
    ...(mod.routes.length ? [`- **HTTP / API Routes**: ${mod.routes.map((r) => `\`${r}\``).join(", ")}`] : []),
    "",
    "## Exported Public Interface",
    "",
    ...(mod.exports.length
      ? mod.exports.slice(0, 14).map((s) => `- \`${s}\``)
      : ["- Internal implementation files"]),
    "",
    "## Key Files (PageRank Ordered)",
    "",
    ...mod.topFiles.map(
      (f, idx) =>
        `- \`${f.relPath}\` (${f.lines} LOC, PR ${f.pageRank})${f.exports.length ? ` — exports \`${f.exports.slice(0, 4).join("`, `")}\`` : ""}${idx === 0 ? " [^1]" : idx === 1 ? " [^2]" : ""}`
    ),
    "",
    "## Sources & Citations",
    "",
    ...citations.map((c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`),
  ].join("\n");

  const meta = {
    slug,
    title: `Module: ${mod.key}`,
    category: "Modules",
    tags: ["module", "mermaid", slugify(analysis.repoName), slugify(mod.key)],
    summary: `${mod.key}${mod.packageName ? ` (${mod.packageName})` : ""}: ${mod.fileCount} files, ${mod.totalLines} LOC, exports ${mod.exports.slice(0, 3).join(", ") || "internals"}.`,
    updatedAt: now,
    sources: [analysis.rootPath, ...mod.entrypoints],
  };

  return {
    targetSlug: slug,
    title: meta.title,
    category: meta.category,
    tags: meta.tags,
    summary: meta.summary,
    reason: `Pass 2/3: Deep-compiled module ${mod.key} with Mermaid dependency map, exports, and PageRank file analysis`,
    action: existing ? "update" : "create",
    newContent: serializeMarkdown(meta, body),
    contradictions,
    citations,
    sources: [analysis.rootPath],
  };
}

function detectCodebaseDrift(existingArch: WikiPage | undefined, analysis: DeepCodebaseAnalysis): Contradiction[] {
  if (!existingArch) return [];
  const oldFileMatch = existingArch.body.match(/\*\*(\d+)\s+source files\*\*/i);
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

/**
 * Deterministic, zero-API-key local knowledge compiler so Kolv works offline out of the box.
 */
function compileLocallyHeuristic(
  source: IngestedSource,
  existingPages: WikiPage[],
  config: KolvConfig
): CompiledCandidate[] {
  const now = new Date().toISOString();

  const cleanTitle = source.name.replace(/\.(md|txt|json|yaml|pdf)$/i, "").trim();
  const slug = slugify(cleanTitle);
  const existing = existingPages.find(
    (p) => p.slug === slug || p.title.toLowerCase() === cleanTitle.toLowerCase()
  );

  const lines = source.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullets = lines
    .filter((l) => l.length > 24 && !l.startsWith("---"))
    .slice(0, 6);

  const lowerText = source.text.toLowerCase();
  const matchedPages = existingPages
    .filter((p) => {
      if (p.slug === slug) return false;
      const keywords = [p.title.toLowerCase(), p.slug.replace(/-/g, " ")];
      return keywords.some((kw) => kw.length >= 4 && lowerText.includes(kw));
    })
    .slice(0, 5);

  const contradictions = detectLocalContradictions(source, existing ? [existing, ...matchedPages] : matchedPages);

  const excerpt = (bullets[0] || source.text.slice(0, 140)).replace(/\s+/g, " ").slice(0, 180);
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
      source: source.name,
      location,
      excerpt,
    },
  ];

  const relatedSection =
    matchedPages.length > 0
      ? `\n## Related Knowledge\n\n${matchedPages.map((p) => `- [[${p.slug}|${p.title}]] — ${p.summary}`).join("\n")}\n`
      : "";

  const contradictionNotice =
    contradictions.length > 0
      ? `\n> [!WARNING]\n> **Potential Contradiction Detected**: ${contradictions[0].explanation}\n`
      : "";

  const body = [
    `# ${cleanTitle}`,
    "",
    bullets[0] ? `${bullets[0]} [^1]` : `Compiled summary from ${source.name}. [^1]`,
    contradictionNotice,
    "## Key Takeaways",
    "",
    ...(bullets.length > 1
      ? bullets.slice(1).map((b, i) => `- ${b.replace(/^[-*#]+\s*/, "")} ${i === 0 ? "[^1]" : ""}`.trim())
      : [`- Ingested from \`${source.origin}\` using Kolv local compiler. [^1]`]),
    relatedSection,
    "## Sources & Citations",
    "",
    `- [^1] ${source.name} | ${citations[0].location} | "${excerpt.replace(/"/g, "'")}"`,
  ]
    .filter((x) => x !== undefined)
    .join("\n");

  const tags = extractKeywords(source.text, config.schema === "codebase" ? ["codebase"] : ["compiled"]);
  const meta = {
    slug: existing?.slug ?? slug,
    title: existing?.title ?? cleanTitle,
    category: existing?.category ?? (config.schema === "codebase" ? "Architecture" : "Concepts"),
    tags: Array.from(new Set([...(existing?.tags ?? []), ...tags])).slice(0, 6),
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
      newContent: serializeMarkdown(meta, body),
      contradictions,
      citations,
      sources: [source.origin],
    },
  ];
}

function detectLocalContradictions(source: IngestedSource, relatedPages: WikiPage[]): Contradiction[] {
  const results: Contradiction[] = [];
  const newLines = source.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 20);
  const negationPattern = /\b(not|never|deprecated|replaces|instead of|no longer|false|avoid|outdated)\b/i;

  for (const page of relatedPages.slice(0, 3)) {
    const existingSentences = page.body
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 25 && !s.startsWith("#") && !s.startsWith("- [^"));

    for (const newLine of newLines.slice(0, 12)) {
      if (!negationPattern.test(newLine)) continue;
      const newTokens = new Set(newLine.toLowerCase().match(/[a-z0-9_-]{4,}/g) ?? []);
      for (const oldSentence of existingSentences.slice(0, 10)) {
        const oldTokens = oldSentence.toLowerCase().match(/[a-z0-9_-]{4,}/g) ?? [];
        const overlap = oldTokens.filter((t) => newTokens.has(t));
        if (overlap.length >= 3 && !negationPattern.test(oldSentence)) {
          results.push({
            id: `contra-${page.slug}-${results.length + 1}`,
            severity: "high",
            existingClaim: oldSentence.slice(0, 220),
            newClaim: newLine.slice(0, 220),
            sourceRef: source.name,
            explanation: `New source "${source.name}" introduces a conflicting or deprecating claim regarding ${overlap.slice(0, 3).join(", ")} compared to [[${page.slug}]].`,
          });
          return results;
        }
      }
    }
  }
  return results;
}

export async function answerQuestionFromPages(
  question: string,
  pages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  meta?: { matchModes?: Map<string, string>; embeddingModel?: string }
): Promise<AskResult> {
  const provider = runtime?.provider ?? config.provider;
  const contextText = pages
    .map((p, idx) => `[Page ${idx + 1}: ${p.title} ([[${p.slug}]])]\n${p.body.slice(0, 3200)}`)
    .join("\n\n---\n\n");

  const citations: Citation[] = pages.flatMap((p) =>
    p.citations.length > 0
      ? p.citations.slice(0, 2)
      : [{ id: p.slug, source: p.title, location: `wiki/${p.slug}.md`, excerpt: p.summary }]
  );

  if (pages.length === 0) {
    return {
      answer: "No matching knowledge entries were found in this vault yet. Try compiling a document, URL, or codebase first.",
      citations: [],
      referencedPages: [],
      providerUsed: "local-heuristic",
      embeddingModel: meta?.embeddingModel,
    };
  }

  const systemPrompt = [
    "You are Kolv's grounded knowledge assistant.",
    "Answer strictly using the compiled wiki pages provided below.",
    "Cite sources inline using [[slug]] and bullet key takeaways clearly.",
    "If there is uncertainty or a known contradiction in the vault, call it out explicitly.",
  ].join("\n");

  const refPages = pages.map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    matchMode: meta?.matchModes?.get(p.slug) ?? "graph",
  }));

  let llmWarning: string | undefined;
  try {
    const llmAnswer = await callLLM(
      config,
      systemPrompt,
      `Question: ${question}\n\nCompiled Wiki Context:\n${contextText}`,
      runtime
    );
    if (llmAnswer) {
      return {
        answer: llmAnswer,
        citations: citations.slice(0, 6),
        referencedPages: refPages,
        providerUsed: provider,
        embeddingModel: meta?.embeddingModel,
      };
    }
  } catch (err) {
    llmWarning = `LLM (${provider}) failed: ${err instanceof Error ? err.message : String(err)} — showing local grounded synthesis.`;
  }

  const queryTerms = question
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .filter((w) => w.length >= 2);

  const highlights: string[] = [];
  for (const page of pages.slice(0, 4)) {
    const lines = page.body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length > 20 &&
          !l.startsWith("#") &&
          !l.startsWith("- [^") &&
          !l.startsWith("```") &&
          !/^\s*(flowchart|sequenceDiagram|subgraph|participant|end)\b/.test(l)
      );
    const best =
      lines.find((l) => queryTerms.some((t) => l.toLowerCase().includes(t))) || lines[0] || page.summary;
    highlights.push(`- **[[${page.slug}|${page.title}]]**: ${best.replace(/^[-*]\s*/, "")}`);
  }

  const answer = [
    `Based on **${pages.length}** compiled entries in your vault:`,
    "",
    ...highlights,
    "",
    `> *Tip: Configure OpenAI, Anthropic, Gemini, or local Ollama in Settings for neural embeddings & multi-hop LLM synthesis.*`,
  ].join("\n");

  return {
    answer,
    citations: citations.slice(0, 6),
    referencedPages: refPages,
    providerUsed: "local-heuristic",
    embeddingModel: meta?.embeddingModel,
    llmWarning,
  };
}

function extractJsonBlock(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) return raw.slice(start, end + 1);
  return raw;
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
