import type {
  Citation,
  CompileEvent,
  Contradiction,
  IngestedSource,
  KolvConfig,
  WikiPage,
} from "./types.js";
import type { DeepCodebaseAnalysis } from "./codebase-analyzer.js";
import { compileCodebaseDeep } from "./codebase-compiler.js";
import { disambiguateSlug, sanitizePipe, type CompiledCandidate, type CompileReport } from "./compile-candidate.js";
import { tokenizeMixed } from "./embeddings.js";
import { parseFrontmatter, serializeCompiledMarkdown, slugify } from "./markdown.js";
import { FACTS, statementSection } from "./living-knowledge.js";
import { termSection } from "./business-terms.js";
import {
  callLLM,
  formatFriendlyLlmError,
  resolveProviderSettings,
  safeTruncate,
  type LLMRuntimeOptions,
  type ResolvedProviderSettings,
} from "./llm-client.js";

export * from "./llm-client.js";
export * from "./qa.js";
export type { CompiledCandidate, CompileReport } from "./compile-candidate.js";
export { estimateCodebaseCompileCost, type CompileCostEstimate } from "./codebase-compiler.js";

// Bump when the compiler's prompts or heuristics change, so that unchanged
// sources are compiled again.
export const COMPILER_REVISION = "2026-12-16.1";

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
