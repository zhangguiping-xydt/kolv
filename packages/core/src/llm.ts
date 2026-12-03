import type {
  AskResult,
  Citation,
  Contradiction,
  IngestedSource,
  KolvConfig,
  LLMProvider,
  WikiPage,
} from "./types.js";
import type { CodebaseSummary } from "./ingestors.js";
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
      body: JSON.stringify({
        model: model || "qwen2.5:7b",
        stream: false,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? null;
  }

  if (!apiKey) return null;

  if (provider === "openai") {
    const baseUrl = (runtime?.baseUrl ?? config.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI error ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? null;
  }

  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: model || "claude-3-5-sonnet-latest",
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${await res.text()}`);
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
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini error ${res.status}: ${await res.text()}`);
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
  runtime?: LLMRuntimeOptions
): Promise<CompiledCandidate[]> {
  const existingTitles = existingPages.map((p) => `[[${p.slug}]] (${p.title} - ${p.summary})`).join("\n");

  const systemPrompt = [
    "You are Kolv, a Local-First AI Knowledge Compiler.",
    `Vault schema: ${config.schema}.`,
    "Your job is to compile a raw source into 1 to 3 clean, interlinked, Obsidian-compatible Markdown wiki entries.",
    "Rules:",
    "1. Use [[slug]] wikilinks to connect to existing pages whenever relevant.",
    "2. Every key claim must have an inline citation [^1], [^2], etc., backed by a '## Sources & Citations' section in format: - [^1] Source Name | Location | \"Exact excerpt\"",
    "3. Compare carefully against existing pages. If the new source contradicts an existing claim, record it in `contradictions`.",
    "4. Output ONLY valid JSON matching: { \"pages\": [ { \"targetSlug\": string, \"title\": string, \"category\": string, \"tags\": string[], \"summary\": string, \"reason\": string, \"body\": string, \"contradictions\": [ { \"severity\": \"high\"|\"medium\", \"existingClaim\": string, \"newClaim\": string, \"sourceRef\": string, \"explanation\": string } ], \"citations\": [ { \"id\": string, \"source\": string, \"location\": string, \"excerpt\": string } ] } ] }",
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
  } catch {
    // Fall back gracefully to local heuristic compiler if LLM fails or returns malformed JSON
  }

  return compileLocallyHeuristic(source, existingPages, config);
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

  if (source.kind === "codebase" && source.metadata?.codebase) {
    return compileCodebaseLocally(source, source.metadata.codebase as CodebaseSummary, existingPages, now);
  }

  const cleanTitle = source.name.replace(/\.(md|txt|json|yaml)$/i, "").trim();
  const slug = slugify(cleanTitle);
  const existing = existingPages.find(
    (p) => p.slug === slug || p.title.toLowerCase() === cleanTitle.toLowerCase()
  );

  // Extract headings and key paragraphs
  const lines = source.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullets = lines
    .filter((l) => l.length > 24 && !l.startsWith("---"))
    .slice(0, 6);

  // Cross-link to existing vault pages whose title/slug words appear in this source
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

function compileCodebaseLocally(
  source: IngestedSource,
  cb: CodebaseSummary,
  existingPages: WikiPage[],
  now: string
): CompiledCandidate[] {
  const candidates: CompiledCandidate[] = [];
  const archSlug = slugify(`${cb.repoName}-architecture`);
  const existingArch = existingPages.find((p) => p.slug === archSlug);

  const moduleSlugs = cb.modules.slice(0, 4).map((m) => ({
    mod: m,
    slug: slugify(`${cb.repoName}-${m.dir.replace(/\//g, "-")}`),
  }));

  const archCitations: Citation[] = [
    {
      id: "1",
      source: cb.repoName,
      location: cb.manifests[0] || cb.rootPath,
      excerpt: `${cb.totalFiles} source files across ${cb.modules.length} modules`,
    },
  ];

  const archBody = [
    `# ${cb.repoName} Architecture`,
    "",
    `Living architecture overview compiled directly from \`${cb.rootPath}\` (${cb.totalFiles} source files). [^1]`,
    "",
    "## Tech Stack & Manifests",
    "",
    `- **Languages**: ${Object.entries(cb.languages).map(([ext, n]) => `\`${ext}\` (${n})`).join(", ") || "Mixed"}`,
    `- **Manifests**: ${cb.manifests.map((m) => `\`${m}\``).join(", ") || "None detected"}`,
    "",
    "## Core Modules",
    "",
    ...moduleSlugs.map(
      ({ mod, slug }) =>
        `- [[${slug}|${mod.dir}]] — ${mod.fileCount} files${mod.exports.length ? ` (exports: \`${mod.exports.slice(0, 4).join("`, `")}\`)` : ""}`
    ),
    "",
    "## Recent Engineering Activity",
    "",
    ...(cb.recentCommits.length
      ? cb.recentCommits.slice(0, 6).map((c) => `- \`${c}\``)
      : ["- No Git commits recorded yet."]),
    "",
    "## Sources & Citations",
    "",
    `- [^1] ${cb.repoName} | ${archCitations[0].location} | "${archCitations[0].excerpt}"`,
  ].join("\n");

  const archMeta = {
    slug: archSlug,
    title: `${cb.repoName} Architecture`,
    category: "Architecture",
    tags: ["codebase", "architecture", slugify(cb.repoName)],
    summary: `Living architecture map for ${cb.repoName} (${cb.totalFiles} files, ${cb.modules.length} modules).`,
    updatedAt: now,
    sources: [cb.rootPath],
  };

  candidates.push({
    targetSlug: archSlug,
    title: archMeta.title,
    category: archMeta.category,
    tags: archMeta.tags,
    summary: archMeta.summary,
    reason: `Compiled repository structure and module graph for ${cb.repoName}`,
    action: existingArch ? "update" : "create",
    newContent: serializeMarkdown(archMeta, archBody),
    contradictions: [],
    citations: archCitations,
    sources: [cb.rootPath],
  });

  // Also compile top 2 modules into dedicated interlinked pages
  for (const { mod, slug } of moduleSlugs.slice(0, 2)) {
    const existingMod = existingPages.find((p) => p.slug === slug);
    const modCitation: Citation = {
      id: "1",
      source: cb.repoName,
      location: mod.sampleFiles[0] || mod.dir,
      excerpt: `Module ${mod.dir} contains ${mod.fileCount} files exporting ${mod.exports.slice(0, 5).join(", ") || "internal helpers"}`,
    };
    const modBody = [
      `# Module: ${mod.dir}`,
      "",
      `Part of [[${archSlug}|${cb.repoName} Architecture]]. Contains **${mod.fileCount}** source files. [^1]`,
      "",
      "## Key Symbols & Exports",
      "",
      ...(mod.exports.length
        ? mod.exports.map((e) => `- \`${e}\``)
        : ["- Internal module implementation"]),
      "",
      "## Representative Files",
      "",
      ...mod.sampleFiles.map((f) => `- \`${f}\``),
      "",
      "## Sources & Citations",
      "",
      `- [^1] ${cb.repoName} | ${modCitation.location} | "${modCitation.excerpt}"`,
    ].join("\n");

    const modMeta = {
      slug,
      title: `Module: ${mod.dir}`,
      category: "Modules",
      tags: ["module", slugify(cb.repoName)],
      summary: `${mod.dir} module (${mod.fileCount} files) inside ${cb.repoName}.`,
      updatedAt: now,
      sources: [cb.rootPath],
    };

    candidates.push({
      targetSlug: slug,
      title: modMeta.title,
      category: modMeta.category,
      tags: modMeta.tags,
      summary: modMeta.summary,
      reason: `Compiled module interface and symbol summary for ${mod.dir}`,
      action: existingMod ? "update" : "create",
      newContent: serializeMarkdown(modMeta, modBody),
      contradictions: [],
      citations: [modCitation],
      sources: [cb.rootPath],
    });
  }

  return candidates;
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
  runtime?: LLMRuntimeOptions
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
    };
  }

  const systemPrompt = [
    "You are Kolv's grounded knowledge assistant.",
    "Answer strictly using the compiled wiki pages provided below.",
    "Cite sources inline using [[slug]] and bullet key takeaways clearly.",
    "If there is uncertainty or a known contradiction in the vault, call it out explicitly.",
  ].join("\n");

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
        referencedPages: pages.map((p) => ({ slug: p.slug, title: p.title, category: p.category })),
        providerUsed: provider,
      };
    }
  } catch {
    // Fall back to grounded local synthesis
  }

  // Local grounded synthesis
  const queryTerms = question
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .filter((w) => w.length >= 2);

  const highlights: string[] = [];
  for (const page of pages.slice(0, 4)) {
    const lines = page.body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 20 && !l.startsWith("#") && !l.startsWith("- [^"));
    const best =
      lines.find((l) => queryTerms.some((t) => l.toLowerCase().includes(t))) || lines[0] || page.summary;
    highlights.push(`- **[[${page.slug}|${page.title}]]**: ${best.replace(/^[-*]\s*/, "")}`);
  }

  const answer = [
    `Based on **${pages.length}** compiled entries in your vault:`,
    "",
    ...highlights,
    "",
    `> *Tip: Configure an OpenAI, Anthropic, Gemini, or local Ollama model in Settings for deeper multi-hop synthesis.*`,
  ].join("\n");

  return {
    answer,
    citations: citations.slice(0, 6),
    referencedPages: pages.map((p) => ({ slug: p.slug, title: p.title, category: p.category })),
    providerUsed: "local-heuristic",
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
