export interface VaultListItem {
  id: string;
  label: string;
  kind: "demo-research" | "demo-codebase" | "workspace";
  dir: string;
  schema: "personal" | "codebase" | "team-sop";
  stats: GraphStats;
}

export interface GraphStats {
  pageCount: number;
  edgeCount: number;
  citationCount: number;
  pendingProposals: number;
  contradictionCount: number;
}

export interface GraphNode {
  id: string;
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  degree: number;
  citationCount: number;
  hasPendingProposal?: boolean;
  hasContradiction?: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: GraphStats;
}

export interface WikiPageMeta {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  updatedAt: string;
}

export interface PageListItem extends WikiPageMeta {
  linkCount: number;
  backlinkCount: number;
  citationCount: number;
}

export interface Citation {
  id: string;
  source: string;
  location: string;
  excerpt: string;
}

export interface WikiPage extends WikiPageMeta {
  path: string;
  body: string;
  rawMarkdown: string;
  links: string[];
  backlinks: string[];
  citations: Citation[];
  sources: string[];
}

export interface DiffLine {
  type: "context" | "added" | "removed";
  oldLine?: number;
  newLine?: number;
  content: string;
}

export interface Contradiction {
  id: string;
  severity: "high" | "medium";
  existingClaim: string;
  newClaim: string;
  sourceRef: string;
  explanation: string;
}

export interface ReviewProposal {
  id: string;
  title: string;
  targetSlug: string;
  action: "create" | "update" | "deprecate";
  reason: string;
  proposedBy: string;
  createdAt: string;
  status: "pending" | "accepted" | "rejected";
  oldContent: string;
  newContent: string;
  diffLines: DiffLine[];
  stats: { additions: number; deletions: number };
  contradictions: Contradiction[];
  citations: Citation[];
  sources: string[];
}

export interface KolvConfig {
  vaultName: string;
  schema: "personal" | "codebase" | "team-sop";
  provider: "local-heuristic" | "openai" | "anthropic" | "gemini" | "ollama";
  model: string;
  baseUrl?: string;
  embeddingProvider?: "local-hybrid" | "openai" | "gemini" | "ollama";
  embeddingModel?: string;
  autoGitCommit: boolean;
  createdAt?: string;
}

export interface VaultState {
  vaultId: string;
  dir: string;
  config: KolvConfig;
  graph: KnowledgeGraph;
  pages: PageListItem[];
  proposals: ReviewProposal[];
  gitHistory: Array<{ hash: string; date: string; message: string }>;
}

export interface CompileSummaryPayload {
  processedSources: number;
  skippedSources: number;
  proposals: ReviewProposal[];
  autoMerged?: Array<{ proposalId: string; slug: string; title: string; action: string }>;
  heldForReview?: ReviewProposal[];
}

export interface AskResponse {
  answer: string;
  citations: Citation[];
  referencedPages: Array<{ slug: string; title: string; category: string; matchMode?: string }>;
  providerUsed: string;
  embeddingModel?: string;
  llmWarning?: string;
}

export interface RuntimeConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  embeddingProvider: "local-hybrid" | "openai" | "gemini" | "ollama";
  embeddingModel: string;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function toRuntimePayload(runtime: RuntimeConfig, language?: "zh" | "en") {
  const sameProvider = runtime.embeddingProvider === runtime.provider;
  const allowEmbedCreds =
    runtime.embeddingProvider !== "local-hybrid" &&
    (sameProvider || runtime.provider === "local-heuristic");
  const activeLanguage: "zh" | "en" =
    language ??
    (typeof document !== "undefined" && document.documentElement.lang.toLowerCase().startsWith("zh")
      ? "zh"
      : "en");

  return {
    provider: runtime.provider,
    model: runtime.model.trim() || undefined,
    apiKey: runtime.apiKey.trim() || undefined,
    baseUrl: runtime.baseUrl.trim() || undefined,
    language: activeLanguage,
    embedding: {
      provider: runtime.embeddingProvider,
      model: runtime.embeddingModel.trim() || undefined,
      apiKey: allowEmbedCreds ? runtime.apiKey.trim() || undefined : undefined,
      baseUrl: allowEmbedCreds ? runtime.baseUrl.trim() || undefined : undefined,
    },
  };
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw.trim()) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim()) return parsed.error;
      if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message;
    } catch {
      // non-JSON error body
    }
    return `HTTP ${res.status}: ${raw.trim().slice(0, 180)}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res));
  }
  const raw = await res.text();
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ApiError(res.status, `Invalid JSON response from server`);
  }
}

export interface EnvironmentProviderStatus {
  detected: Array<{
    provider: string;
    model: string;
    source: "env" | "ollama" | "local-heuristic";
    envVar?: string;
  }>;
  recommended: {
    provider: string;
    model: string;
    source: "env" | "ollama" | "local-heuristic";
    envVar?: string;
  };
  ollamaModels: string[];
}

export interface DiscoveredSource {
  id: string;
  kind: "obsidian" | "git-repo" | "docs-folder";
  name: string;
  path: string;
  approxFiles: number;
  suggestedSchema: "personal" | "codebase";
  sourceHint: string;
  lastModifiedMs: number;
}

export interface LocalDiscoveryResult {
  candidates: DiscoveredSource[];
  scannedRoots: string[];
  privacyNote: string;
}

export const api = {
  getEnvStatus: (signal?: AbortSignal) =>
    req<EnvironmentProviderStatus>("/api/env-status", { signal }),
  discoverSources: (signal?: AbortSignal, includeUserFolders = false) =>
    req<LocalDiscoveryResult>(
      `/api/discover${includeUserFolders ? "?includeUserFolders=1" : ""}`,
      { signal }
    ),
  pickFolder: () =>
    req<{ path: string | null; name?: string; suggestedSchema?: "personal" | "codebase"; cancelled?: boolean }>(
      "/api/pick-folder",
      { method: "POST", body: JSON.stringify({}) }
    ),
  listVaults: (lang?: "zh" | "en", signal?: AbortSignal) =>
    req<{ defaultVaultId: string; vaults: VaultListItem[] }>(
      lang ? `/api/vaults?lang=${encodeURIComponent(lang)}` : "/api/vaults",
      { signal }
    ),
  openVault: (dir: string, schema: "personal" | "codebase" = "personal", vaultName?: string) =>
    req<{ id: string; label: string; dir: string }>("/api/vaults/open", {
      method: "POST",
      body: JSON.stringify({ dir, schema, ...(vaultName ? { vaultName } : {}) }),
    }),
  getState: (vaultId: string, lang?: "zh" | "en", signal?: AbortSignal) =>
    req<VaultState>(
      `/api/state?vault=${encodeURIComponent(vaultId)}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}`,
      { signal }
    ),
  getPage: (vaultId: string, slug: string, signal?: AbortSignal) =>
    req<{ page: WikiPage }>(
      `/api/pages/${encodeURIComponent(slug)}?vault=${encodeURIComponent(vaultId)}`,
      { signal }
    ),
  savePage: (vaultId: string, slug: string, rawMarkdown: string) =>
    req<{ page: WikiPage; graph: KnowledgeGraph }>(
      `/api/pages/${encodeURIComponent(slug)}?vault=${encodeURIComponent(vaultId)}`,
      { method: "PUT", body: JSON.stringify({ rawMarkdown }) }
    ),
  search: (vaultId: string, q: string, signal?: AbortSignal) =>
    req<{
      hits: Array<{
        slug: string;
        title: string;
        category: string;
        summary: string;
        snippet: string;
        matchMode?: "hybrid" | "lexical" | "vector";
      }>;
    }>(`/api/search?vault=${encodeURIComponent(vaultId)}&q=${encodeURIComponent(q)}`, { signal }),
  compile: (
    vaultId: string,
    inputs: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>,
    runtime?: ReturnType<typeof toRuntimePayload>
  ) =>
    req<{
      result: { processedSources: number; skippedSources: number; proposals: ReviewProposal[] };
      events: Array<{ stage: string; message: string; progress: number }>;
      graph: KnowledgeGraph;
    }>(`/api/compile?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ inputs, force: true, runtime }),
    }),
  compileStream: async (
    vaultId: string,
    inputs: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>,
    runtime: ReturnType<typeof toRuntimePayload> | undefined,
    onProgress: (ev: { stage: string; message: string; progress: number; timestamp?: string }) => void,
    autoMergeClean = true,
    signal?: AbortSignal
  ): Promise<{ result: CompileSummaryPayload; graph: KnowledgeGraph }> => {
    const res = await fetch(`/api/compile/stream?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inputs, force: true, autoMergeClean, runtime }),
      signal,
    });
    if (!res.ok) {
      throw new ApiError(res.status, await readErrorMessage(res));
    }
    if (!res.body) {
      throw new ApiError(res.status, "Server did not return a readable SSE stream");
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalPayload: { result: CompileSummaryPayload; graph: KnowledgeGraph } | null = null;

    const processFrame = (rawFrame: string) => {
      const lines = rawFrame.split(/\r?\n/);
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (!line || line.startsWith(":")) continue;
        if (line.startsWith("event:")) {
          eventName = line.slice("event:".length).trim() || "message";
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).replace(/^ /, ""));
        }
      }
      if (dataLines.length === 0) return;
      const rawData = dataLines.join("\n");
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(rawData) as Record<string, unknown>;
      } catch {
        throw new Error(`Malformed SSE frame payload (${eventName})`);
      }
      if (eventName === "progress") {
        onProgress(data as { stage: string; message: string; progress: number; timestamp?: string });
      } else if (eventName === "complete") {
        finalPayload = data as { result: CompileSummaryPayload; graph: KnowledgeGraph };
      } else if (eventName === "error") {
        throw new Error(typeof data.error === "string" ? data.error : "Compilation stream failed");
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? "";
        for (const frame of frames) processFrame(frame);
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const frame of buffer.split(/\r?\n\r?\n/)) {
          if (frame.trim()) processFrame(frame);
        }
      }
      if (!finalPayload) throw new Error("Compilation stream closed without completion frame");
      return finalPayload;
    } catch (err) {
      await reader.cancel().catch(() => {});
      throw err;
    } finally {
      reader.releaseLock();
    }
  },
  testConnection: (vaultId: string, runtime: ReturnType<typeof toRuntimePayload>, signal?: AbortSignal) =>
    req<{ ok: boolean; provider: string; model: string; latencyMs: number; message: string }>(
      `/api/test-connection?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({ runtime }), signal }
    ),
  acceptAllProposals: (vaultId: string, onlySafe = false) =>
    req<{
      acceptedCount: number;
      acceptedSlugs: string[];
      failed?: Array<{ id: string; targetSlug: string; error: string }>;
      graph: KnowledgeGraph;
    }>(`/api/proposals/accept-all?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ onlySafe }),
    }),
  acceptProposal: (vaultId: string, id: string, options?: { editedContent?: string; force?: boolean }) =>
    req<{ proposal: ReviewProposal; page: WikiPage; graph: KnowledgeGraph }>(
      `/api/proposals/${encodeURIComponent(id)}/accept?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify(options ?? {}) }
    ),
  rejectProposal: (vaultId: string, id: string) =>
    req<{ proposal: ReviewProposal; graph: KnowledgeGraph }>(
      `/api/proposals/${encodeURIComponent(id)}/reject?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({}) }
    ),
  ask: (
    vaultId: string,
    question: string,
    runtime?: ReturnType<typeof toRuntimePayload>,
    signal?: AbortSignal
  ) =>
    req<AskResponse>(`/api/ask?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ question, runtime }),
      signal,
    }),
  updateConfig: (vaultId: string, patch: Partial<KolvConfig>) =>
    req<{ config: KolvConfig }>(`/api/config?vault=${encodeURIComponent(vaultId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  getMcpConfig: (vaultId: string, signal?: AbortSignal) =>
    req<{ vaultDir: string; claudeCodeCmd: string; jsonConfig: string }>(
      `/api/mcp-config?vault=${encodeURIComponent(vaultId)}`,
      { signal }
    ),
};
