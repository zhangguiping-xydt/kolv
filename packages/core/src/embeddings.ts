import type { KolvConfig } from "./types.js";
import { redactSecrets } from "./secrets.js";

export type EmbeddingProvider = "local-hybrid" | "openai" | "gemini" | "ollama";

export interface EmbeddingRuntime {
  provider?: EmbeddingProvider;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface EmbeddingResult {
  vector: Float32Array;
  model: string;
  dim: number;
  isNeural: boolean;
}

const LOCAL_DIM = 384;
export const LOCAL_EMBEDDING_MODEL = "local-hybrid-384d-v2";

/**
 * Lightweight domain synonym buckets so offline fallback still bridges cross-phrasing & bilingual queries.
 */
const CONCEPT_GROUPS: string[][] = [
  ["sqlite", "fts5", "wal", "database", "db", "storage", "数据库", "存储", "锁", "sqlite_busy", "concurrency", "并发"],
  ["rag", "retrieval", "search", "bm25", "vector", "embedding", "rrf", "检索", "向量", "搜索", "语义"],
  ["mcp", "agent", "claude", "cursor", "codex", "tool", "memory", "智能体", "记忆", "代理"],
  ["diff", "git", "review", "commit", "rollback", "pr", "audit", "审核", "回滚", "快照"],
  ["contradiction", "conflict", "stale", "outdated", "drift", "矛盾", "冲突", "过时"],
  ["graph", "wikilink", "backlink", "node", "edge", "mermaid", "architecture", "图谱", "双链", "架构"],
  ["markdown", "obsidian", "vault", "local", "sovereignty", "privacy", "本地", "隐私", "笔记"],
  ["compiler", "compile", "ingest", "pdf", "youtube", "bilibili", "codebase", "编译", "解析", "代码库"],
  ["start", "startup", "quickstart", "run", "launch", "serve", "dev", "install", "setup", "cli", "command", "script", "gateway", "启动", "运行", "安装", "命令", "入门"],
];

const TOKEN_TO_GROUP = new Map<string, number>();
CONCEPT_GROUPS.forEach((group, idx) => {
  for (const term of group) TOKEN_TO_GROUP.set(term, idx);
});

/**
 * Splits mixed CJK + ASCII queries without spaces (e.g. "怎么启动openclaw" -> ["怎么启动", "openclaw"]).
 * Preserves single CJK characters and common tech tokens like c++ / c# / f#.
 */
export function tokenizeMixed(text: string): string[] {
  const lowered = text.toLowerCase();
  const specialTech = Array.from(lowered.matchAll(/(?:^|[\s,.;:()[\]{}"'`])([cf]\+\+|[cf]#)(?=$|[\s,.;:()[\]{}"'`])/g)).map(
    (m) => m[1]
  );

  const spaced = lowered
    .replace(/([\u4e00-\u9fff])([a-z0-9_-])/gi, "$1 $2")
    .replace(/([a-z0-9_-])([\u4e00-\u9fff])/gi, "$1 $2")
    .replace(/[^\p{L}\p{N}_-]+/gu, " ");

  const tokens = spaced
    .split(/\s+/)
    .filter((t) => t.length >= 2 || /^[\u4e00-\u9fff]$/.test(t));

  return specialTech.length > 0 ? Array.from(new Set([...tokens, ...specialTech])) : tokens;
}

/**
 * Deterministic 384-dim local semantic vector combining lexical tokens, char trigrams, CJK bigrams,
 * and bilingual concept-cluster projections (zero native binaries, sub-millisecond).
 */
export function computeLocalSemanticVector(text: string): Float32Array {
  const vec = new Float32Array(LOCAL_DIM);
  const tokens = tokenizeMixed(text);

  for (const token of tokens) {
    addHash(vec, `w:${token}`, 2.0);
    const groupIdx = TOKEN_TO_GROUP.get(token);
    if (groupIdx !== undefined) {
      // Shared concept bucket bridges EN/ZH & synonym phrasing
      addHash(vec, `concept:${groupIdx}`, 2.6);
    }

    if (token.length >= 4 && /^[a-z0-9_-]+$/.test(token)) {
      for (let i = 0; i <= token.length - 3; i++) {
        addHash(vec, `t:${token.slice(i, i + 3)}`, 0.7);
      }
    }

    if (/[\u4e00-\u9fff]/.test(token)) {
      for (let i = 0; i < token.length; i++) {
        const ch = token[i];
        addHash(vec, `c:${ch}`, 1.0);
        const chGroup = TOKEN_TO_GROUP.get(ch);
        if (chGroup !== undefined) addHash(vec, `concept:${chGroup}`, 2.2);
        if (i + 1 < token.length) {
          const bi = token.slice(i, i + 2);
          addHash(vec, `b:${bi}`, 1.9);
          const biGroup = TOKEN_TO_GROUP.get(bi);
          if (biGroup !== undefined) addHash(vec, `concept:${biGroup}`, 2.6);
        }
      }
    }
  }

  return normalizeVector(vec);
}

function addHash(vec: Float32Array, feature: string, weight: number): void {
  let h = 2166136261;
  for (let i = 0; i < feature.length; i++) {
    h ^= feature.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = (h >>> 0) % vec.length;
  // Independent avalanche mix for sign so even vec.length (384) has unbiased +/- polarity across all indices
  const h2 = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  const sign = ((h2 >>> 31) & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

export function normalizeVector(vec: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    if (!Number.isFinite(v)) {
      vec[i] = 0;
      continue;
    }
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (Number.isFinite(norm) && norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    const bv = b[i];
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!Number.isFinite(denom) || denom <= 0) return 0;
  const sim = dot / denom;
  return Number.isFinite(sim) ? sim : 0;
}

function safeTruncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = maxChars;
  const code = text.charCodeAt(end - 1);
  // Avoid splitting a UTF-16 high surrogate at the cut boundary
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return text.slice(0, end);
}

function isValidFiniteNumberArray(arr: unknown): arr is number[] {
  return Array.isArray(arr) && arr.length > 0 && arr.every((v) => typeof v === "number" && Number.isFinite(v));
}

export interface ResolvedEmbeddingConfig {
  provider: EmbeddingProvider;
  model: string;
  fullModel: string;
  apiKey?: string;
  baseUrl?: string;
}

const OFFICIAL_EMBEDDING_ORIGINS: Record<string, string[]> = {
  openai: ["https://api.openai.com"],
  gemini: ["https://generativelanguage.googleapis.com"],
  ollama: ["http://127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434"],
};

function parseOptionalHttpUrl(raw?: string): URL | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function resolveEmbeddingConfig(
  config?: Partial<KolvConfig>,
  runtime?: EmbeddingRuntime
): ResolvedEmbeddingConfig {
  const provider: EmbeddingProvider =
    runtime?.provider ??
    config?.embeddingProvider ??
    (config?.provider === "openai" || config?.provider === "gemini" || config?.provider === "ollama"
      ? config.provider
      : "local-hybrid");

  const sameAsLlmProvider = provider === config?.provider;
  const envFromConfig = sameAsLlmProvider && config?.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined;

  const runtimeUrl = parseOptionalHttpUrl(runtime?.baseUrl);
  const configUrl = sameAsLlmProvider ? parseOptionalHttpUrl(config?.baseUrl) : null;
  const officialOrigins = OFFICIAL_EMBEDDING_ORIGINS[provider] ?? [];

  // Security: never attach server env API keys when a runtime baseUrl redirects to an unknown or cleartext-downgraded origin
  const runtimeOverridesToUnknownOrigin = Boolean(
    runtime?.baseUrl?.trim() &&
      (!runtimeUrl ||
        (runtimeUrl.origin !== configUrl?.origin &&
          !officialOrigins.includes(runtimeUrl.origin.toLowerCase())))
  );

  // A key belongs to the host it was issued for: an environment key is only
  // attached when the effective endpoint is one of the provider's official hosts.
  const effectiveUrl = runtimeUrl ?? configUrl;
  const leavesOfficialHost = Boolean(effectiveUrl) && !officialOrigins.includes(effectiveUrl!.origin.toLowerCase());

  const envFallback =
    provider === "openai"
      ? process.env.OPENAI_API_KEY
      : provider === "gemini"
        ? process.env.GEMINI_API_KEY
        : undefined;

  const explicitKey = runtime?.apiKey?.trim() || undefined;
  const apiKey =
    explicitKey ?? (runtimeOverridesToUnknownOrigin || leavesOfficialHost ? undefined : envFromConfig || envFallback);

  const defaultModel =
    provider === "openai"
      ? "text-embedding-3-small"
      : provider === "gemini"
        ? "text-embedding-004"
        : provider === "ollama"
          ? "nomic-embed-text"
          : LOCAL_EMBEDDING_MODEL;

  const rawModel = runtime?.model?.trim() || config?.embeddingModel?.trim() || defaultModel;
  const model = provider === "gemini" ? rawModel.replace(/^models\//i, "") : rawModel;
  const fullModel = provider === "local-hybrid" ? LOCAL_EMBEDDING_MODEL : `${provider}:${model}`;

  // Only accept valid http(s) URLs and only inherit config.baseUrl for the same provider
  const baseUrl = runtimeUrl?.toString().replace(/\/$/, "") || configUrl?.toString().replace(/\/$/, "");

  return {
    provider,
    model,
    fullModel,
    apiKey,
    baseUrl,
  };
}

/**
 * Generates a real neural dense embedding when OpenAI / Gemini / Ollama is available,
 * and falls back seamlessly to local 384-dim semantic hashing when offline or unconfigured.
 */
export async function embedText(
  text: string,
  config?: Partial<KolvConfig>,
  runtime?: EmbeddingRuntime
): Promise<EmbeddingResult> {
  const resolved = resolveEmbeddingConfig(config, runtime);
  const leavesMachine = resolved.provider === "openai" || resolved.provider === "gemini";
  const clipped = safeTruncate(leavesMachine ? redactSecrets(text) : text, resolved.provider === "gemini" ? 5000 : 8000);

  if (resolved.provider === "openai" && resolved.apiKey) {
    try {
      const base = (resolved.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({ model: resolved.model, input: clipped }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: Array<{ embedding?: unknown }> };
        const arr = data.data?.[0]?.embedding;
        if (isValidFiniteNumberArray(arr)) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: resolved.fullModel, dim: vec.length, isNeural: true };
        }
      } else {
        await res.body?.cancel().catch(() => {});
      }
    } catch {
      // fall through gracefully
    }
  }

  if (resolved.provider === "gemini" && resolved.apiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolved.model)}:embedContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": resolved.apiKey,
          },
          body: JSON.stringify({ content: { parts: [{ text: clipped }] } }),
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { embedding?: { values?: unknown } };
        const arr = data.embedding?.values;
        if (isValidFiniteNumberArray(arr)) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: resolved.fullModel, dim: vec.length, isNeural: true };
        }
      } else {
        await res.body?.cancel().catch(() => {});
      }
    } catch {
      // fall through gracefully
    }
  }

  if (resolved.provider === "ollama") {
    try {
      const base = (resolved.baseUrl || "http://localhost:11434").replace(/\/$/, "");
      const res = await fetch(`${base}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: resolved.model, prompt: clipped }),
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { embedding?: unknown };
        const arr = data.embedding;
        if (isValidFiniteNumberArray(arr)) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: resolved.fullModel, dim: vec.length, isNeural: true };
        }
      } else {
        await res.body?.cancel().catch(() => {});
      }
    } catch {
      // fall through gracefully
    }
  }

  const localVec = computeLocalSemanticVector(clipped);
  return {
    vector: localVec,
    model: LOCAL_EMBEDDING_MODEL,
    dim: localVec.length,
    isNeural: false,
  };
}
