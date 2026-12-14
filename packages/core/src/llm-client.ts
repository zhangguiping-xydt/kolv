import type { KolvConfig, LLMProvider } from "./types.js";
import type { EmbeddingRuntime } from "./embeddings.js";
import { redactSecrets } from "./secrets.js";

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

export function safeTruncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = maxChars;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return text.slice(0, end);
}

export function sanitizeErrorMessage(raw: string, apiKey?: string): string {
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
  /** An environment key exists but stays unused because the request would leave the provider's official host. */
  withheldEnvKey?: boolean;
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

  // A key belongs to the host it was issued for. A runtime baseUrl may only
  // redirect a request to an origin the vault already trusts, and an
  // environment key is only attached to the provider's official host.
  const defaultOrigin = DEFAULT_PROVIDER_ORIGINS[provider];
  const runtimeOverridesToUnknownOrigin =
    Boolean(runtimeUrl) &&
    runtimeUrl!.origin !== configUrl?.origin &&
    runtimeUrl!.origin !== defaultOrigin;
  const leavesOfficialHost = Boolean(baseUrl) && baseUrl!.origin !== defaultOrigin;

  let apiKey = runtime?.apiKey?.trim() || undefined;
  let withheldEnvKey = false;
  if (!apiKey && !runtimeOverridesToUnknownOrigin) {
    const envName =
      sameAsConfigProvider && config.apiKeyEnv
        ? config.apiKeyEnv
        : ({ openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY" } as Partial<
            Record<LLMProvider, string>
          >)[provider];
    const envKey = envName ? process.env[envName] : undefined;
    if (envKey) {
      if (leavesOfficialHost) withheldEnvKey = true;
      else apiKey = envKey;
    }
  }

  return { provider, model, apiKey, baseUrl, withheldEnvKey };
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
  // Prompts carry text from local sources. No secret leaves the machine with them.
  userPrompt = redactSecrets(userPrompt);

  if (provider === "ollama") {
    const endpointBase = (baseUrl?.toString() ?? "http://localhost:11434").replace(/\/$/, "");
    const res = await fetch(`${endpointBase}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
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
    throw new Error(
      resolved.withheldEnvKey
        ? `The environment API key for ${provider} is not sent to ${baseUrl?.host ?? "a custom base URL"}. Save a key for this endpoint in Settings, or use the provider's official base URL.`
        : `No API key configured for ${provider}`,
    );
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
        signal: AbortSignal.timeout(90_000),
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
      signal: AbortSignal.timeout(90_000),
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
      signal: AbortSignal.timeout(90_000),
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
      signal: AbortSignal.timeout(90_000),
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
