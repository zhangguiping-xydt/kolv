import type { KolvConfig } from "./types.js";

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
 */
export function tokenizeMixed(text: string): string[] {
  const spaced = text
    .toLowerCase()
    .replace(/([\u4e00-\u9fff])([a-z0-9])/gi, "$1 $2")
    .replace(/([a-z0-9])([\u4e00-\u9fff])/gi, "$1 $2")
    .replace(/[^\p{L}\p{N}_-]+/gu, " ");
  return spaced.split(/\s+/).filter((t) => t.length >= 2);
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
  const sign = (h & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

export function normalizeVector(vec: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function resolveEmbeddingConfig(
  config?: Partial<KolvConfig>,
  runtime?: EmbeddingRuntime
): { provider: EmbeddingProvider; model: string; apiKey?: string; baseUrl?: string } {
  const provider: EmbeddingProvider =
    runtime?.provider ??
    config?.embeddingProvider ??
    (config?.provider === "openai" || config?.provider === "gemini" || config?.provider === "ollama"
      ? config.provider
      : "local-hybrid");

  const apiKey =
    runtime?.apiKey ??
    (provider === "openai"
      ? process.env.OPENAI_API_KEY
      : provider === "gemini"
        ? process.env.GEMINI_API_KEY
        : undefined);

  const defaultModel =
    provider === "openai"
      ? "text-embedding-3-small"
      : provider === "gemini"
        ? "text-embedding-004"
        : provider === "ollama"
          ? "nomic-embed-text"
          : "local-hybrid-384d";

  return {
    provider,
    model: runtime?.model || config?.embeddingModel || defaultModel,
    apiKey,
    baseUrl: runtime?.baseUrl || config?.baseUrl,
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
  const clipped = text.slice(0, 8000);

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
        const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
        const arr = data.data?.[0]?.embedding;
        if (Array.isArray(arr) && arr.length > 0) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: `openai:${resolved.model}`, dim: vec.length, isNeural: true };
        }
      }
    } catch {
      // fall through gracefully
    }
  }

  if (resolved.provider === "gemini" && resolved.apiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolved.model)}:embedContent?key=${encodeURIComponent(resolved.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: { parts: [{ text: clipped }] } }),
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { embedding?: { values?: number[] } };
        const arr = data.embedding?.values;
        if (Array.isArray(arr) && arr.length > 0) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: `gemini:${resolved.model}`, dim: vec.length, isNeural: true };
        }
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
        const data = (await res.json()) as { embedding?: number[] };
        const arr = data.embedding;
        if (Array.isArray(arr) && arr.length > 0) {
          const vec = normalizeVector(Float32Array.from(arr));
          return { vector: vec, model: `ollama:${resolved.model}`, dim: vec.length, isNeural: true };
        }
      }
    } catch {
      // fall through gracefully
    }
  }

  const localVec = computeLocalSemanticVector(clipped);
  return {
    vector: localVec,
    model: "local-hybrid-384d",
    dim: localVec.length,
    isNeural: false,
  };
}
