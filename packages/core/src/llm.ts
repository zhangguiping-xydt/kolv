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
import { tokenizeMixed, type EmbeddingRuntime } from "./embeddings.js";
import { parseFrontmatter, serializeMarkdown, slugify } from "./markdown.js";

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
  language?: "zh" | "en";
  embedding?: EmbeddingRuntime;
}

const DEFAULT_PROVIDER_MODELS: Record<LLMProvider, string> = {
  "local-heuristic": "local-heuristic",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.5-flash",
  ollama: "qwen2.5:7b",
};

const DEFAULT_PROVIDER_ORIGINS: Partial<Record<LLMProvider, string>> = {
  openai: "https://api.openai.com",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
  ollama: "http://localhost:11434",
};

const MAX_LLM_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_ERROR_SNIPPET_BYTES = 8 * 1024;

function safeTruncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = maxChars;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return text.slice(0, end);
}

function sanitizeErrorMessage(raw: string, apiKey?: string): string {
  let msg = raw.replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]");
  if (apiKey && apiKey.length >= 4) {
    msg = msg.split(apiKey).join("[REDACTED]");
  }
  return msg;
}

/**
 * Formats upstream LLM provider errors into concise, human-readable messages
 * without leaking API keys or dumping truncated raw JSON payloads.
 */
export function formatFriendlyLlmError(
  provider: LLMProvider | string,
  raw: string,
  isZh: boolean,
  apiKey?: string
): string {
  const clean = sanitizeErrorMessage(raw, apiKey).replace(/\s+/g, " ").trim();
  if (/no credits remaining|insufficient_quota|credit_balance|HTTP 429|rate[_ ]limit/i.test(clean)) {
    return isZh
      ? `${provider} API 额度不足或触发限流（HTTP 429），可在右上角「系统设置」切换其他模型或本地 Ollama`
      : `${provider} API quota exceeded or rate-limited (HTTP 429) — switch provider or local Ollama in Settings`;
  }
  if (/invalid_api_key|incorrect api key|authentication|unauthorized|HTTP 401|HTTP 403/i.test(clean)) {
    return isZh
      ? `${provider} API Key 无效或无权限（HTTP 401/403），请检查「系统设置」中的密钥`
      : `${provider} API key is invalid or unauthorized (HTTP 401/403) — check your key in Settings`;
  }
  if (/ECONNREFUSED|ENOTFOUND|fetch failed|network error/i.test(clean)) {
    return isZh
      ? `无法连接到 ${provider} 服务，请检查网络、代理或确认本地 Ollama 已启动`
      : `Could not connect to ${provider} — check network/proxy or ensure local Ollama is running`;
  }
  if (/TimeoutError|timed out|aborted due to timeout/i.test(clean)) {
    return isZh
      ? `${provider} 响应超时，请稍后重试或切换更快的模型`
      : `${provider} request timed out — please retry or switch to a faster model`;
  }
  // Extract JSON "message" field if present instead of dumping raw JSON braces
  const jsonMsgMatch = clean.match(/"message"\s*:\s*"([^"]{4,160})"/);
  if (jsonMsgMatch?.[1]) {
    return `${provider}: ${jsonMsgMatch[1]}`;
  }
  return clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;
}

function parseOptionalHttpUrl(raw?: string): URL | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid LLM baseUrl: ${trimmed}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported LLM baseUrl protocol: ${parsed.protocol}`);
  }
  return parsed;
}

export interface ResolvedProviderSettings {
  provider: LLMProvider;
  model: string;
  apiKey?: string;
  baseUrl?: URL;
}

export function resolveProviderSettings(
  config: KolvConfig,
  runtime?: LLMRuntimeOptions
): ResolvedProviderSettings {
  const provider = runtime?.provider ?? config.provider;
  const sameAsConfigProvider = provider === config.provider;

  const explicitModel = runtime?.model?.trim() || (sameAsConfigProvider ? config.model?.trim() : "");
  const rawModel = explicitModel || DEFAULT_PROVIDER_MODELS[provider];
  const model = provider === "gemini" ? rawModel.replace(/^models\//i, "") : rawModel;

  const configUrl = sameAsConfigProvider ? parseOptionalHttpUrl(config.baseUrl) : undefined;
  const runtimeUrl = parseOptionalHttpUrl(runtime?.baseUrl);
  const baseUrl = runtimeUrl ?? configUrl;

  // Guard against server env API key exfiltration when an untrusted runtime.baseUrl
  // redirects traffic to an origin other than config.baseUrl or the provider's official host.
  const defaultOrigin = DEFAULT_PROVIDER_ORIGINS[provider];
  const runtimeOverridesToUnknownOrigin =
    Boolean(runtimeUrl) &&
    runtimeUrl!.origin !== configUrl?.origin &&
    runtimeUrl!.origin !== defaultOrigin;

  let apiKey = runtime?.apiKey?.trim() || undefined;
  if (!apiKey && !runtimeOverridesToUnknownOrigin) {
    if (sameAsConfigProvider && config.apiKeyEnv && process.env[config.apiKeyEnv]) {
      apiKey = process.env[config.apiKeyEnv];
    } else if (provider === "openai") {
      apiKey = process.env.OPENAI_API_KEY;
    } else if (provider === "anthropic") {
      apiKey = process.env.ANTHROPIC_API_KEY;
    } else if (provider === "gemini") {
      apiKey = process.env.GEMINI_API_KEY;
    }
  }

  return { provider, model, apiKey, baseUrl };
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        if (remaining <= 0) {
          await reader.cancel().catch(() => {});
          break;
        }
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(slice);
        total += slice.byteLength;
        if (total >= maxBytes) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return Buffer.from(combined.buffer, combined.byteOffset, combined.byteLength).toString("utf8");
}

async function parseJsonResponse<T>(res: Response, providerLabel: string): Promise<T> {
  const raw = await readBoundedText(res, MAX_LLM_RESPONSE_BYTES);
  try {
    return JSON.parse(raw) as T;
  } catch {
    const ct = res.headers.get("content-type") || "unknown";
    throw new Error(`Expected JSON from ${providerLabel} (content-type: ${ct}), got: ${raw.slice(0, 140)}`);
  }
}

function joinNonEmptyTexts(parts: Array<string | undefined | null> | undefined): string | null {
  if (!parts || parts.length === 0) return null;
  const joined = parts
    .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
    .join("\n")
    .trim();
  return joined.length > 0 ? joined : null;
}

function buildOpenAiEndpoints(baseUrl?: URL): {
  isExplicitResponses: boolean;
  chatUrl: string;
  responsesUrl: string;
} {
  const base = baseUrl ? new URL(baseUrl.toString()) : new URL("https://api.openai.com/v1");
  const cleanPath = base.pathname.replace(/\/+$/, "");

  const isExplicitResponses = /\/responses$/i.test(cleanPath);
  const isExplicitChat = /\/chat\/completions$/i.test(cleanPath);

  if (isExplicitResponses) {
    const chatUrl = new URL(base.toString());
    chatUrl.pathname = cleanPath.replace(/\/responses$/i, "/chat/completions");
    return { isExplicitResponses: true, chatUrl: chatUrl.toString(), responsesUrl: base.toString() };
  }

  if (isExplicitChat) {
    const respUrl = new URL(base.toString());
    respUrl.pathname = cleanPath.replace(/\/chat\/completions$/i, "/responses");
    return { isExplicitResponses: false, chatUrl: base.toString(), responsesUrl: respUrl.toString() };
  }

  const versionedPath = /\/v\d+$/i.test(cleanPath) ? cleanPath : `${cleanPath}/v1`;
  const chatUrl = new URL(base.toString());
  chatUrl.pathname = `${versionedPath}/chat/completions`;
  const respUrl = new URL(base.toString());
  respUrl.pathname = `${versionedPath}/responses`;
  return { isExplicitResponses: false, chatUrl: chatUrl.toString(), responsesUrl: respUrl.toString() };
}

function buildAnthropicEndpoint(baseUrl?: URL): string {
  const base = baseUrl ? new URL(baseUrl.toString()) : new URL("https://api.anthropic.com");
  const cleanPath = base.pathname.replace(/\/+$/, "");
  if (/\/messages$/i.test(cleanPath)) {
    base.pathname = cleanPath;
  } else if (/\/v\d+$/i.test(cleanPath)) {
    base.pathname = `${cleanPath}/messages`;
  } else {
    base.pathname = `${cleanPath}/v1/messages`;
  }
  return base.toString();
}

function buildGeminiEndpoint(model: string, baseUrl?: URL): string {
  const base = baseUrl ? new URL(baseUrl.toString()) : new URL("https://generativelanguage.googleapis.com");
  const cleanPath = base.pathname.replace(/\/+$/, "");
  const cleanModel = encodeURIComponent(model.replace(/^models\//i, ""));
  if (cleanPath.includes(":generateContent")) {
    base.pathname = cleanPath;
  } else if (/\/v\d+(?:beta)?$/i.test(cleanPath)) {
    base.pathname = `${cleanPath}/models/${cleanModel}:generateContent`;
  } else {
    base.pathname = `${cleanPath}/v1beta/models/${cleanModel}:generateContent`;
  }
  return base.toString();
}

function isReasoningStyleModel(targetModel: string): boolean {
  const bare = (targetModel.split("/").pop() || targetModel).trim();
  return /^(o[134](?:[-.]|$)|gpt-[56](?:[-.]|$)|codex)/i.test(bare) || /\b(?:codex|reasoner|reasoning)\b/i.test(bare);
}

export async function testLLMConnection(
  config: KolvConfig,
  runtime?: LLMRuntimeOptions
): Promise<{ ok: boolean; provider: LLMProvider; model: string; latencyMs: number; message: string }> {
  const t0 = Date.now();
  let resolved: ResolvedProviderSettings;
  try {
    resolved = resolveProviderSettings(config, runtime);
  } catch (err) {
    return {
      ok: false,
      provider: runtime?.provider ?? config.provider,
      model: runtime?.model ?? config.model,
      latencyMs: Date.now() - t0,
      message: err instanceof Error ? err.message : String(err),
    };
  }

  if (resolved.provider === "local-heuristic") {
    return {
      ok: true,
      provider: resolved.provider,
      model: "local-heuristic",
      latencyMs: 1,
      message: runtime?.language === "zh" ? "内置零密钥本地编译引擎已就绪。" : "Offline zero-key compiler ready.",
    };
  }

  try {
    const reply = await callLLM(config, "Reply with exactly: OK", "Ping", runtime);
    if (!reply) {
      return {
        ok: false,
        provider: resolved.provider,
        model: resolved.model,
        latencyMs: Date.now() - t0,
        message:
          runtime?.language === "zh"
            ? `模型 ${resolved.provider} (${resolved.model}) 返回了空内容，请检查模型名是否正确。`
            : `Provider "${resolved.provider}" returned an empty response for model "${resolved.model}".`,
      };
    }
    return {
      ok: true,
      provider: resolved.provider,
      model: resolved.model,
      latencyMs: Date.now() - t0,
      message:
        runtime?.language === "zh"
          ? `连接成功（${Date.now() - t0}ms）：${reply.trim().slice(0, 60)}`
          : `Connected (${Date.now() - t0}ms): ${reply.trim().slice(0, 60)}`,
    };
  } catch (err) {
    const cause = err instanceof Error && err.cause ? ` (${String(err.cause)})` : "";
    const rawMsg = `${err instanceof Error ? err.message : String(err)}${cause}`;
    return {
      ok: false,
      provider: resolved.provider,
      model: resolved.model,
      latencyMs: Date.now() - t0,
      message: formatFriendlyLlmError(resolved.provider, rawMsg, runtime?.language === "zh", resolved.apiKey),
    };
  }
}

export async function callLLM(
  config: KolvConfig,
  systemPrompt: string,
  userPrompt: string,
  runtime?: LLMRuntimeOptions
): Promise<string | null> {
  const resolved = resolveProviderSettings(config, runtime);
  const { provider, model: targetModel, apiKey, baseUrl } = resolved;
  if (provider === "local-heuristic") return null;

  if (provider === "ollama") {
    const endpointBase = (baseUrl?.toString() ?? "http://localhost:11434").replace(/\/$/, "");
    const res = await fetch(`${endpointBase}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: targetModel,
        stream: false,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await readBoundedText(res, MAX_ERROR_SNIPPET_BYTES);
      throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 220)}`);
    }
    const data = await parseJsonResponse<{ message?: { content?: string } }>(res, "Ollama");
    return joinNonEmptyTexts([data.message?.content]);
  }

  if (!apiKey) {
    throw new Error(`No API key configured for ${provider}`);
  }

  if (provider === "openai") {
    const { isExplicitResponses, chatUrl, responsesUrl } = buildOpenAiEndpoints(baseUrl);
    const isReasoningModel = isReasoningStyleModel(targetModel);

    const callResponses = async (url: string): Promise<string | null> => {
      const respRes = await fetch(url, {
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
        const errBody = await readBoundedText(respRes, MAX_ERROR_SNIPPET_BYTES);
        throw new Error(`Responses API HTTP ${respRes.status}: ${errBody.slice(0, 260)}`);
      }
      const respData = await parseJsonResponse<{
        output_text?: string;
        output?: Array<{ content?: Array<{ text?: string }> }>;
      }>(respRes, "OpenAI Responses API");
      return (
        joinNonEmptyTexts([respData.output_text]) ??
        joinNonEmptyTexts(respData.output?.flatMap((o) => (o.content ?? []).map((c) => c.text)))
      );
    };

    if (isExplicitResponses) {
      return callResponses(responsesUrl);
    }

    const bodyPayload: Record<string, unknown> = {
      model: targetModel,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
    if (!isReasoningModel) bodyPayload.temperature = 0.2;

    const res = await fetch(chatUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify(bodyPayload),
    });

    if (res.ok) {
      const data = await parseJsonResponse<{
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      }>(res, "OpenAI");
      const rawContent = data.choices?.[0]?.message?.content;
      if (typeof rawContent === "string") return joinNonEmptyTexts([rawContent]);
      if (Array.isArray(rawContent)) return joinNonEmptyTexts(rawContent.map((p) => p?.text));
      return null;
    }

    const errBody = (await readBoundedText(res, MAX_ERROR_SNIPPET_BYTES)).slice(0, 260);
    if (![400, 404, 405, 422, 501].includes(res.status)) {
      throw new Error(`OpenAI-compat HTTP ${res.status}: ${errBody}`);
    }

    // Auto-fallback to OpenAI Responses API (/v1/responses) for Codex / GPT-5 / GPT-6 proxies
    try {
      return await callResponses(responsesUrl);
    } catch (respErr) {
      const msg = respErr instanceof Error ? respErr.message : String(respErr);
      throw new Error(`OpenAI-compat HTTP ${res.status} (${errBody}) & ${msg}`);
    }
  }

  if (provider === "anthropic") {
    const endpoint = buildAnthropicEndpoint(baseUrl);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: targetModel,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const errBody = await readBoundedText(res, MAX_ERROR_SNIPPET_BYTES);
      throw new Error(`Anthropic HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    }
    const data = await parseJsonResponse<{ content?: Array<{ type?: string; text?: string }> }>(res, "Anthropic");
    return joinNonEmptyTexts(data.content?.map((c) => (c.type === "text" || !c.type ? c.text : undefined)));
  }

  if (provider === "gemini") {
    const endpoint = buildGeminiEndpoint(targetModel, baseUrl);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      }),
    });
    if (!res.ok) {
      const errBody = await readBoundedText(res, MAX_ERROR_SNIPPET_BYTES);
      throw new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    }
    const data = await parseJsonResponse<{
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    }>(res, "Gemini");
    return joinNonEmptyTexts(data.candidates?.[0]?.content?.parts?.map((p) => (p.thought ? undefined : p.text)));
  }

  return null;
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
  onEvent?: (ev: CompileEvent) => void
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
      emitMonotonic
    );
  }

  const existingTitles = existingPages.map((p) => `[[${p.slug}]] (${p.title} - ${p.summary})`).join("\n");

  const isZh = runtime?.language === "zh";
  const systemPrompt = [
    "You are Kolv, a Local-First AI Knowledge Compiler.",
    `Vault schema: ${config.schema}.`,
    "Your job is to compile a raw source into 1 to 3 clean, interlinked, Obsidian-compatible Markdown wiki entries.",
    ...(isZh
      ? ["Language requirement: Write all titles, headings, summaries, explanations, and Markdown prose in Simplified Chinese (简体中文). Keep code symbols, file paths, CLI commands, and [[slug]] identifiers intact."]
      : []),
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
    safeTruncate(source.text, 24_000),
  ].join("\n");

  let resolvedSettings: ResolvedProviderSettings | undefined;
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
              title: rawTitle ?? existing?.title ?? slug,
              category: asNonEmptyString(p.category) ?? (config.schema === "codebase" ? "Architecture" : "Concepts"),
              tags: normalizeStringArray(p.tags).slice(0, 10),
              summary: asNonEmptyString(p.summary) ?? `Compiled from ${source.name}`,
              updatedAt: now,
              sources: Array.from(new Set([...(existing?.sources ?? []), source.origin])),
            };
            const newContent = serializeMarkdown(meta, cleanBody);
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
            emitMonotonic({
              stage: "synthesize",
              message: `✓ LLM (${resolvedSettings.provider}:${resolvedSettings.model}) synthesized ${candidates.length} structured wiki page(s).`,
              progress: 82,
            });
            return candidates;
          }
        }
      }
    }
  } catch (err) {
    const cleanErr = sanitizeErrorMessage(err instanceof Error ? err.message : String(err), resolvedSettings?.apiKey);
    emitMonotonic({
      stage: "synthesize",
      message: `⚠ LLM error (${cleanErr}) — falling back to local heuristic compiler.`,
      progress: 75,
    });
  }

  return compileLocallyHeuristic(source, existingPages, config, isZh);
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
  const usedSlugs = new Set<string>([archSlug, onboardingSlug]);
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
    isZh ? "## 模块调用与执行流" : "## Execution & Module Interaction Flow",
    "",
    "```mermaid",
    analysis.executionMermaid,
    "```",
    "",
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
    newContent: serializeMarkdown(archMeta, archBody),
    contradictions: archDrift,
    citations: archCitations,
    sources: [analysis.rootPath],
  });

  // PASS 2: Deep Module Encyclopedias (up to 5 modules ranked by PageRank) with error circuit breaker
  let moduleRuntime: LLMRuntimeOptions | undefined = llmFailedReason
    ? { ...runtime, provider: "local-heuristic" as const }
    : runtime;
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
    newContent: serializeMarkdown(onboardingMeta, onboardingBody),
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
      newContent: serializeMarkdown(meta, body),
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
  isZh = false
): CompiledCandidate[] {
  const now = new Date().toISOString();

  const rawCleanTitle = source.name.replace(/\.(md|txt|json|yaml|pdf)$/i, "").trim();
  const slug = slugify(rawCleanTitle || source.name);
  const cleanTitle = rawCleanTitle || slug;
  const existing = existingPages.find(
    (p) => p.slug === slug || p.title.toLowerCase() === cleanTitle.toLowerCase()
  );

  const plainLines = stripFencedCodeForScan(source.text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = plainLines
    .filter((l) => l.length > 24 && !l.startsWith("---") && !/^#{1,6}\s+/.test(l) && !/^(?:`{3,}|~{3,})/.test(l))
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
    title: existing?.title ?? cleanTitle,
    category: existing?.category ?? (config.schema === "codebase" ? (isZh ? "架构总览" : "Architecture") : (isZh ? "知识词条" : "Concepts")),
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

export function detectLocalContradictions(source: IngestedSource, relatedPages: WikiPage[]): Contradiction[] {
  const results: Contradiction[] = [];
  const newLines = stripFencedCodeForScan(source.text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 10);
  const negationPattern =
    /\b(not|never|deprecated|replaces|instead of|no longer|false|avoid|outdated)\b|(不再|已废弃|弃用|替代|替换为|改为|避免|过时|并非|错误)/i;

  for (const page of relatedPages.slice(0, 3)) {
    const existingSentences = stripFencedCodeForScan(page.body)
      .split(/(?<=[.!?。！？])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 14 && !s.startsWith("#") && !s.startsWith("- [^"));

    for (const newLine of newLines.slice(0, 16)) {
      if (!negationPattern.test(newLine)) continue;
      const newTokens = extractContentTerms(newLine);
      if (newTokens.size < 2) continue;

      for (const oldSentence of existingSentences.slice(0, 12)) {
        if (negationPattern.test(oldSentence)) continue;
        const oldTokens = extractContentTerms(oldSentence);
        const overlap = Array.from(oldTokens).filter((t) => newTokens.has(t));
        const threshold = overlap.some((t) => /[\u4e00-\u9fff]/.test(t)) ? 2 : 3;
        if (overlap.length >= threshold) {
          results.push({
            id: `contra-${page.slug}-${results.length + 1}`,
            severity: "high",
            existingClaim: oldSentence.slice(0, 220),
            newClaim: newLine.slice(0, 220),
            sourceRef: source.name,
            explanation: `New source "${source.name}" introduces a conflicting or deprecating claim regarding ${overlap.slice(0, 3).join(", ")} compared to [[${page.slug}]].`,
          });
          if (results.length >= 5) return results;
          break;
        }
      }
    }
  }
  return results;
}

const QA_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "how", "what", "why", "when", "where",
  "are", "was", "were", "can", "does", "do", "is", "to", "in", "of", "on", "at", "by", "an",
  "怎么", "如何", "什么", "为什么", "是否", "可以", "请问",
]);

const QA_INTENT_EXPANSIONS: Array<{ pattern: RegExp; extra: string[] }> = [
  {
    pattern: /(启动|运行|安装|部署|开启|怎么用|上手|快速开始|start|startup|install|quickstart|onboard|launch|setup|run)/i,
    extra: ["start", "startup", "install", "quick start", "onboard", "dev", "run", "gateway", "serve", "cli"],
  },
  {
    pattern: /(架构|模块|依赖|拓扑|结构|architecture|module|dependency|topology|design)/i,
    extra: ["architecture", "module", "dependency", "core", "layer"],
  },
  {
    pattern: /(是什么|干什么|做什么|介绍|简介|用途|概述|what is|about|overview|summary|explain)/i,
    extra: ["overview", "项目简介", "open-source", "assistant", "platform", "compiler", "framework", "architecture"],
  },
  {
    pattern: /(配置|环境|密钥|config|env|setting|key|token)/i,
    extra: ["config", "env", "api", "port", "setting"],
  },
];

function extractQueryMatchTerms(question: string): string[] {
  const terms = new Set<string>();
  for (const tok of tokenizeMixed(question)) {
    if (QA_STOPWORDS.has(tok)) continue;
    terms.add(tok);
    if (/[\u4e00-\u9fff]{2,}/.test(tok)) {
      for (let i = 0; i < tok.length - 1; i++) {
        const bi = tok.slice(i, i + 2);
        if (!QA_STOPWORDS.has(bi)) terms.add(bi);
      }
    }
  }
  for (const exp of QA_INTENT_EXPANSIONS) {
    if (exp.pattern.test(question)) {
      for (const word of exp.extra) terms.add(word);
    }
  }
  return Array.from(terms);
}

/**
 * Compacts Mermaid boilerplate and prioritizes query-relevant Markdown sections so
 * critical sections (e.g. Core Modules, Quick Start scripts) are never truncated away.
 */
function buildGroundedPageContext(page: WikiPage, queryTerms: string[], maxChars = 3600): string {
  // Replace bulky mermaid blocks with a 1-line placeholder to preserve token budget for prose & commands
  const compacted = page.body.replace(/```mermaid[\s\S]*?```/gi, "[Mermaid diagram omitted for brevity]");
  if (compacted.length <= maxChars) return compacted;

  const sections = compacted.split(/(?=^##\s+)/m);
  if (sections.length <= 1) return safeTruncate(compacted, maxChars);

  const scored = sections.map((sec, idx) => {
    const lower = sec.toLowerCase();
    let hits = idx === 0 ? 1 : 0; // slight preference for intro
    for (const term of queryTerms) {
      if (lower.includes(term)) hits += 2;
    }
    return { sec, idx, hits };
  });

  scored.sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  const chosen: Array<{ sec: string; idx: number }> = [];
  let used = 0;
  for (const item of scored) {
    if (used + item.sec.length <= maxChars || chosen.length === 0) {
      chosen.push({ sec: item.sec, idx: item.idx });
      used += item.sec.length;
    }
    if (used >= maxChars) break;
  }
  chosen.sort((a, b) => a.idx - b.idx);
  return safeTruncate(chosen.map((c) => c.sec.trim()).join("\n\n"), maxChars);
}

function collectDeduplicatedCitations(pages: WikiPage[], answerText?: string, limit = 6): Citation[] {
  const orderedPages = answerText
    ? [...pages].sort((a, b) => {
        const aRef = answerText.includes(`[[${a.slug}`) ? 1 : 0;
        const bRef = answerText.includes(`[[${b.slug}`) ? 1 : 0;
        return bRef - aRef;
      })
    : pages;

  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const p of orderedPages) {
    const list =
      p.citations.length > 0
        ? p.citations.slice(0, 2)
        : [{ id: p.slug, source: p.title, location: `wiki/${p.slug}.md`, excerpt: p.summary }];
    for (const c of list) {
      const key = `${c.source}\0${c.location}\0${c.excerpt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...c, id: String(out.length + 1) });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

const GREETING_OR_HELP_RE =
  /^(?:hi+|hello+|hey+|yo+|hola|morning|good\s+(?:morning|afternoon|evening)|help|who\s+are\s+you|what\s+can\s+you\s+do|你好|您好|嗨|哈喽|早安|晚上好|在吗|你是谁|你能做什么|你能干嘛|怎么用|介绍一下|有什么内容|帮我看看)[!?！？。.,\s]*$/i;

export async function answerQuestionFromPages(
  question: string,
  pages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  meta?: { matchModes?: Map<string, string>; embeddingModel?: string; allVaultPages?: WikiPage[] }
): Promise<AskResult> {
  const isZh = runtime?.language === "zh" || (!runtime?.language && /[\u4e00-\u9fff]/.test(question));
  const vaultPages = meta?.allVaultPages && meta.allVaultPages.length > 0 ? meta.allVaultPages : pages;
  const isGreeting = GREETING_OR_HELP_RE.test(question.trim());

  // Handle greetings / casual small-talk warmly instead of returning an empty-search error
  if (isGreeting) {
    const overviewPages = vaultPages.slice(0, 5);
    const resolved = resolveProviderSettings(config, runtime);
    if (resolved.provider !== "local-heuristic") {
      try {
        const toc = overviewPages.map((p) => `- [[${p.slug}|${p.title}]]: ${p.summary}`).join("\n");
        const reply = await callLLM(
          config,
          isZh
            ? "你是 Kolv 本地 AI 记忆助手。请自然、简短地用简体中文回应用户的问候，并结合当前知识库已有的核心内容，友好地提示他可以怎么开始提问或操作（保留 [[slug|标题]] 链接）。"
            : "You are Kolv, a friendly local-first AI memory assistant. Respond naturally and concisely to the user's greeting and briefly highlight what is in their current vault using [[slug|title]] links.",
          `User said: "${question}"\nVault: ${config.vaultName} (${vaultPages.length} pages)\nTop memories:\n${toc || "(empty)"}`,
          runtime
        );
        if (reply?.trim()) {
          return {
            answer: reply.trim(),
            citations: [],
            referencedPages: overviewPages.map((p) => ({
              slug: p.slug,
              title: p.title,
              category: p.category,
            })),
            providerUsed: resolved.provider,
            embeddingModel: meta?.embeddingModel,
          };
        }
      } catch {
        // fall through to warm local greeting
      }
    }

    const tocLines = overviewPages.map((p) => `- **[[${p.slug}|${p.title}]]**${p.summary ? ` — ${p.summary}` : ""}`);
    const greetingBody =
      vaultPages.length > 0
        ? isZh
          ? [
              `你好！我是 **Kolv**，你的本地 AI 记忆助手。`,
              "",
              `当前 **「${config.vaultName}」** 已经记住 **${vaultPages.length} 篇**内容，包括：`,
              "",
              ...tocLines,
              "",
              `你可以直接问我其中任何模块或概念、把文件/网页链接直接丢进输入框让我记住，或者去左侧 **「连接 AI」** 一键同步给 Claude Code / Cursor。`,
            ].join("\n")
          : [
              `Hi! I'm **Kolv**, your local AI memory assistant.`,
              "",
              `**${config.vaultName}** currently holds **${vaultPages.length} memories**, including:`,
              "",
              ...tocLines,
              "",
              `Ask me anything about these topics, drop a file or paste a URL to learn new material, or head to **Connect AI** to sync with Claude Code / Cursor.`,
            ].join("\n")
        : isZh
          ? `你好！我是 **Kolv**，你的本地 AI 记忆助手。当前记忆库还是空的——点左下角 **「+ 添加项目或资料」**，或直接把文件拖进来、粘贴网页链接，我就能帮你整理并记住它们。`
          : `Hi! I'm **Kolv**, your local AI memory assistant. This vault is empty right now — click **+ Add Folder or Repo**, drop a file, or paste a URL to get started.`;

    return {
      answer: greetingBody,
      citations: [],
      referencedPages: overviewPages.map((p) => ({
        slug: p.slug,
        title: p.title,
        category: p.category,
      })),
      providerUsed: "local-heuristic",
      embeddingModel: meta?.embeddingModel,
    };
  }

  if (pages.length === 0) {
    // Truly empty vault
    if (vaultPages.length === 0) {
      return {
        answer: isZh
          ? "当前记忆库还没有内容——你可以点击左下角 **「+ 添加项目或资料」**，或者直接把 PDF/文档拖进来、粘贴网页链接。"
          : "This memory vault is empty yet — click **+ Add Folder or Repo**, drag in a file, or paste a URL to learn it.",
        citations: [],
        referencedPages: [],
        providerUsed: "local-heuristic",
        embeddingModel: meta?.embeddingModel,
      };
    }

    // Vault HAS pages, but no exact lexical/vector hit: if LLM is configured, still answer naturally using vault overview
    const fallbackPages = vaultPages.slice(0, 4);
    const resolved = resolveProviderSettings(config, runtime);
    if (resolved.provider !== "local-heuristic") {
      try {
        const overviewCtx = fallbackPages
          .map((p, i) => `[Page ${i + 1}: ${p.title} ([[${p.slug}]])]\n${p.summary}\n${p.body.slice(0, 1200)}`)
          .join("\n\n---\n\n");
        const reply = await callLLM(
          config,
          isZh
            ? "你是 Kolv 本地 AI 记忆助手。用户的提问没有精确命中某个特定词条，请基于下面提供的知识库概览自然地回答；如果库里确实没有对应信息，请坦诚说明并引导用户换个关键词或导入相关资料。"
            : "You are Kolv, a local AI memory assistant. The user's query had no exact search hit; answer helpfully using the vault overview below, and be transparent if the topic isn't covered yet.",
          `Question: ${question}\n\nVault Overview:\n${overviewCtx}`,
          runtime
        );
        if (reply?.trim()) {
          return {
            answer: reply.trim(),
            citations: [],
            referencedPages: fallbackPages.map((p) => ({
              slug: p.slug,
              title: p.title,
              category: p.category,
            })),
            providerUsed: resolved.provider,
            embeddingModel: meta?.embeddingModel,
          };
        }
      } catch {
        // fall through to helpful local guidance
      }
    }

    const listLines = vaultPages
      .slice(0, 6)
      .map((p) => `- **[[${p.slug}|${p.title}]]**${p.summary ? ` — ${p.summary}` : ""}`);
    return {
      answer: isZh
        ? [
            `我在 **「${config.vaultName}」** 现有的 ${vaultPages.length} 篇记忆中，没有直接匹配到与「${question}」相关的词条。`,
            "",
            `当前库里主要包含以下主题（点击可直接查看，或用其中关键词提问）：`,
            "",
            ...listLines,
            "",
            `> *提示：目前使用的是零配置本地检索模式；在右上角「设置」中填入大模型 API 或本地 Ollama 后，即可支持自由自然语言对话。*`,
          ].join("\n")
        : [
            `I didn't find an exact match for "${question}" across the ${vaultPages.length} memories in **${config.vaultName}**.`,
            "",
            `Here is what's currently in this vault (click any entry to read, or ask using related keywords):`,
            "",
            ...listLines,
            "",
            `> *Tip: You're in zero-config local search mode. Add an LLM API key or local Ollama in Settings for full conversational answers.*`,
          ].join("\n"),
      citations: [],
      referencedPages: [],
      providerUsed: "local-heuristic",
      embeddingModel: meta?.embeddingModel,
    };
  }

  const queryTerms = extractQueryMatchTerms(question);
  const contextText = pages
    .map((p, idx) => `[Page ${idx + 1}: ${p.title} ([[${p.slug}]])]\n${buildGroundedPageContext(p, queryTerms, 3600)}`)
    .join("\n\n---\n\n");

  const systemPrompt = [
    "You are Kolv's grounded knowledge assistant.",
    "Answer strictly using the compiled wiki pages provided below.",
    "Cite sources inline using [[slug]] and bullet key takeaways clearly.",
    "If there is uncertainty or a known contradiction in the vault, call it out explicitly.",
    ...(isZh ? ["Reply in Simplified Chinese (简体中文), keeping code symbols, commands, file paths, and [[slug]] links intact."] : []),
  ].join("\n");

  const refPages = pages.map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    matchMode: meta?.matchModes?.get(p.slug) ?? "graph",
  }));

  let llmWarning: string | undefined;
  let resolvedProvider: LLMProvider = runtime?.provider ?? config.provider;
  let apiKeyForScrub: string | undefined;
  try {
    const resolved = resolveProviderSettings(config, runtime);
    resolvedProvider = resolved.provider;
    apiKeyForScrub = resolved.apiKey;
    const llmAnswer = await callLLM(
      config,
      systemPrompt,
      `Question: ${question}\n\nCompiled Wiki Context:\n${contextText}`,
      runtime
    );
    if (llmAnswer) {
      return {
        answer: llmAnswer,
        citations: collectDeduplicatedCitations(pages, llmAnswer, 6),
        referencedPages: refPages,
        providerUsed: resolvedProvider,
        embeddingModel: meta?.embeddingModel,
      };
    }
    if (resolvedProvider !== "local-heuristic") {
      llmWarning = isZh
        ? `${resolvedProvider} 返回了空内容，已自动回退为本地词条检索回答。`
        : `LLM (${resolvedProvider}) returned an empty response — showing local grounded synthesis.`;
    }
  } catch (err) {
    const friendly = formatFriendlyLlmError(
      resolvedProvider,
      err instanceof Error ? err.message : String(err),
      isZh,
      apiKeyForScrub
    );
    llmWarning = isZh
      ? `${friendly}（当前已自动展示本地检索结果）`
      : `${friendly} — showing local grounded synthesis.`;
  }

  const wantsCommands = /(启动|运行|安装|部署|开启|怎么用|命令|start|startup|install|quickstart|onboard|launch|run|cli)/i.test(question);
  const wantsOverview = /(是什么|干什么|做什么|介绍|简介|用途|概述|what is|about|overview)/i.test(question);
  const highlights: string[] = [];
  for (let pIdx = 0; pIdx < Math.min(pages.length, 4); pIdx++) {
    const page = pages[pIdx];
    const noMermaid = page.body.replace(/```mermaid[\s\S]*?```/gi, "");
    const rawLines = noMermaid.split(/\r?\n/);
    const candidates: Array<{ text: string; heading: string; isCommand: boolean; isShell: boolean; order: number }> = [];
    let currentHeading = "";
    let inShellFence = false;
    let inOtherFence = false;

    for (let li = 0; li < rawLines.length; li++) {
      const trimmed = rawLines[li].trim();
      if (/^```(?:bash|sh|zsh|shell|console|powershell)/i.test(trimmed)) {
        inShellFence = true;
        continue;
      }
      if (/^```/.test(trimmed)) {
        if (inShellFence) inShellFence = false;
        else inOtherFence = !inOtherFence;
        continue;
      }
      if (inOtherFence || !trimmed) continue;
      if (inShellFence) {
        if (!trimmed.startsWith("#") && trimmed.length >= 6) {
          candidates.push({ text: `\`${trimmed}\``, heading: currentHeading, isCommand: true, isShell: true, order: li });
        }
        continue;
      }
      if (/^#{1,4}\s+/.test(trimmed)) {
        currentHeading = trimmed.replace(/^#{1,4}\s+/, "").trim();
        continue;
      }
      if (trimmed.startsWith("- [^") || trimmed.startsWith("<!--") || trimmed.length < 12) {
        continue;
      }
      const isScriptBullet = /^[-*]\s+`[^`]+`\s*:\s*`[^`]+`/.test(trimmed);
      candidates.push({ text: trimmed, heading: currentHeading, isCommand: isScriptBullet, isShell: false, order: li });
    }

    const scored = candidates.map((c) => {
      const lower = c.text.toLowerCase();
      const headLower = c.heading.toLowerCase();
      let textHits = 0;
      let headHits = 0;
      for (const term of queryTerms) {
        if (lower.includes(term)) textHits += 2;
        if (headLower.includes(term)) headHits += 1.5;
      }
      let score = textHits + Math.min(3, headHits);
      if (wantsCommands && c.isCommand) score += c.isShell ? 4.5 : 3;
      if (wantsCommands && /(quick\s*start|install|startup|安装|启动)/i.test(c.heading)) score += 2.5;
      if (wantsOverview && /(overview|项目简介|about|intro)/i.test(c.heading)) score += 6;
      return { ...c, score };
    });

    scored.sort((a, b) => b.score - a.score || a.order - b.order);

    const hasHighValueCommands = wantsCommands && scored.some((s) => s.isCommand && s.score >= 5);
    const maxSnippets =
      wantsCommands && (pIdx === 0 || hasHighValueCommands)
        ? 4
        : pIdx === 0
          ? 2
          : 1;
    const picked: typeof scored = [];
    const seenText = new Set<string>();
    for (const item of scored) {
      if (picked.length >= maxSnippets) break;
      if (picked.length > 0 && item.score <= 0) break;
      const clean = item.text.replace(/^[-*]\s+/, "");
      if (seenText.has(clean)) continue;
      seenText.add(clean);
      picked.push(item);
    }

    const cleanSnippet = (raw: string) =>
      raw
        .replace(/^[-*]\s+/, "")
        .replace(/\s*\[\^\d+\]/g, "")
        .trim();

    if (picked.length === 0) {
      highlights.push(`- **[[${page.slug}|${page.title}]]**：${page.summary}`);
    } else if (picked.length === 1) {
      highlights.push(`- **[[${page.slug}|${page.title}]]**：${cleanSnippet(picked[0].text)}`);
    } else {
      highlights.push(`- **[[${page.slug}|${page.title}]]**`);
      for (const item of picked) {
        const prefix = item.heading ? `*(${item.heading})* ` : "";
        highlights.push(`  - ${prefix}${cleanSnippet(item.text)}`);
      }
    }
  }

  const answer = [
    isZh
      ? `基于知识库中 **${pages.length}** 篇已编译词条：`
      : `Based on **${pages.length}** compiled entries in your vault:`,
    "",
    ...highlights,
    "",
    isZh
      ? `> *提示：可在右上角「系统设置」中配置 OpenAI、Anthropic、Gemini 或本地 Ollama，启用神经向量与大模型多跳综合推理。*`
      : `> *Tip: Configure OpenAI, Anthropic, Gemini, or local Ollama in Settings for neural embeddings & multi-hop LLM synthesis.*`,
  ].join("\n");

  return {
    answer,
    citations: collectDeduplicatedCitations(pages, answer, 6),
    referencedPages: refPages,
    providerUsed: "local-heuristic",
    embeddingModel: meta?.embeddingModel,
    llmWarning,
  };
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

export interface DetectedProviderInfo {
  provider: LLMProvider;
  model: string;
  source: "env" | "ollama" | "local-heuristic";
  envVar?: string;
}

export interface EnvironmentProviderStatus {
  detected: DetectedProviderInfo[];
  recommended: DetectedProviderInfo;
  ollamaModels: string[];
}

/**
 * Safely detects available LLM providers from process environment variables and
 * any locally running Ollama daemon (strictly loopback, 600ms timeout).
 * Never exposes or returns API key values.
 */
export async function detectLocalEnvironmentProviders(options?: {
  probeOllama?: boolean;
}): Promise<EnvironmentProviderStatus> {
  const detected: DetectedProviderInfo[] = [];

  if (process.env.OPENAI_API_KEY?.trim()) {
    detected.push({
      provider: "openai",
      model: DEFAULT_PROVIDER_MODELS.openai,
      source: "env",
      envVar: "OPENAI_API_KEY",
    });
  }
  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    detected.push({
      provider: "anthropic",
      model: DEFAULT_PROVIDER_MODELS.anthropic,
      source: "env",
      envVar: "ANTHROPIC_API_KEY",
    });
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    detected.push({
      provider: "gemini",
      model: DEFAULT_PROVIDER_MODELS.gemini,
      source: "env",
      envVar: "GEMINI_API_KEY",
    });
  }

  let ollamaModels: string[] = [];
  if (options?.probeOllama !== false) {
    try {
      const res = await fetch("http://127.0.0.1:11434/api/tags", {
        signal: AbortSignal.timeout(600),
      });
      if (res.ok) {
        const data = (await res.json()) as { models?: Array<{ name?: string }> };
        ollamaModels = (data.models ?? [])
          .map((m) => (typeof m?.name === "string" ? m.name.trim() : ""))
          .filter(Boolean)
          .slice(0, 12);
        if (ollamaModels.length > 0) {
          const preferred =
            ollamaModels.find((m) => !/embed|nomic|bge|mxbai/i.test(m)) ?? ollamaModels[0];
          detected.push({
            provider: "ollama",
            model: preferred,
            source: "ollama",
          });
        }
      } else {
        await res.body?.cancel().catch(() => {});
      }
    } catch {
      // Ollama not running locally
    }
  }

  const recommended: DetectedProviderInfo = detected[0] ?? {
    provider: "local-heuristic",
    model: "local-heuristic",
    source: "local-heuristic",
  };

  return { detected, recommended, ollamaModels };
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
