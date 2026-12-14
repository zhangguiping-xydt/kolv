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
  failedSources?: Array<{ source: string; reason: string }>;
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

export interface PublicSavedCredentials {
  configured: boolean;
  provider?: string;
  model?: string;
  baseUrl?: string;
  hasApiKey: boolean;
  apiKeyPreview?: string;
  embeddingProvider?: "local-hybrid" | "openai" | "gemini" | "ollama";
  embeddingModel?: string;
  updatedAt?: string;
  filePath: string;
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

export interface MemoryTelemetryEvent {
  ts: string;
  source: "mcp" | "context-pack" | "web-ask" | "cli";
  tool: string;
  query?: string;
  returnedTokens: number;
  baselineTokens: number;
  tokensSaved: number;
  hitSlugs: string[];
}

export interface GitDiffDriftReport {
  repoRoot: string;
  baseRef: string;
  changedFiles: string[];
  impactedPages: Array<{
    slug: string;
    title: string;
    matchedModules: string[];
    changedFiles: string[];
  }>;
}

export interface MemoryHealthReport {
  totalPages: number;
  gotchaAndAdrCount: number;
  architectureCount: number;
  pendingProposals: number;
  activeContradictions: number;
  compiledWikiTokens: number;
  estimatedRawTokens: number;
  compressionRatio: number;
  totalRecalls: number;
  mcpRecalls: number;
  contextPackRuns: number;
  cumulativeTokensSaved: number;
  estimatedUsdSaved: number;
  hotMemories: Array<{ slug: string; title: string; category: string; hits: number; lastUsedAt: string }>;
  recentEvents: MemoryTelemetryEvent[];
  linkedRepos: string[];
  driftReport: GitDiffDriftReport | null;
}

export type HarnessFormat = "markdown" | "claude" | "cursor" | "agents";

interface Evidence {
  topic: string;
  slug: string;
  value: string;
  line: number;
  phase: "current" | "retired" | "planned" | "default";
}

export interface ChangeImpact {
  entry?: { location: string; symbol: string };
  checks: {
    location: string;
    symbol: string;
    reason: "caller" | "callee" | "typed-use" | "parallel" | "named" | "task-match";
    at?: number;
  }[];
  withheld?: "stale" | "ambiguous" | "unavailable" | "low-confidence";
}

export interface KnowledgeRecall {
  observationId?: string;
  conditionMismatch?: boolean;
  sourceHint?: { file: string; symbol: string; line: number };
  requiredKeys?: string[];
  ambiguousAlias?: boolean;
  topics: {
    topic: string;
    status: Evidence["phase"] | "conflict" | "review";
    current?: string;
    defaultValue?: string;
    sources: number;
    planned: string[];
    fulfilled: string[];
    evidence: Evidence[];
  }[];
  lessons: {
    slug?: string;
    topic?: string;
    agent?: string;
    solution: string;
    when?: Record<string, string>;
    verification?: string;
    evidence?: string[];
    aliases?: string[];
    learnedAliases?: { name: string; alias: string; slug: string; line: number }[];
    code?: string[];
  }[];
  stale: { slug: string; topic: string }[];
  past?: (Evidence & { changedBy: string; proposedAt: string })[];
}

export interface ContextPackResult {
  mode: "brief" | "full";
  retrieval?: "lexical" | "intent" | "semantic";
  task: string;
  format: HarnessFormat;
  language: "zh" | "en";
  maxTokens: number;
  packTokens: number;
  baselineTokens: number;
  tokensSaved: number;
  compressionPercent: number;
  includedPages: Array<{
    slug: string;
    title: string;
    category: string;
    reason: "search" | "gotcha" | "neighbor" | "contradiction";
    tokens: number;
  }>;
  activeWarnings: Array<{
    targetSlug: string;
    severity: "high" | "medium";
    summary: string;
  }>;
  content: string;
}

export interface DiscoveredAgentSession {
  id: string;
  harness: "claude-code" | "codex";
  project: string;
  path: string;
  sizeBytes: number;
  updatedAt: string;
  preview: string;
}

export const api = {
  getEnvStatus: (signal?: AbortSignal) =>
    req<EnvironmentProviderStatus>("/api/env-status", { signal }),
  getSavedCredentials: (signal?: AbortSignal) =>
    req<PublicSavedCredentials>("/api/credentials", { signal }),
  saveCredentials: (payload: {
    provider: string;
    model?: string;
    baseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    embeddingProvider?: "local-hybrid" | "openai" | "gemini" | "ollama";
    embeddingModel?: string;
  }) =>
    req<PublicSavedCredentials>("/api/credentials", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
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
  getMemoryHealth: (vaultId: string, options?: { checkDrift?: boolean; repoDir?: string; signal?: AbortSignal }) => {
    const params = new URLSearchParams({ vault: vaultId });
    if (options?.checkDrift) params.set("drift", "1");
    if (options?.repoDir) params.set("repo", options.repoDir);
    return req<MemoryHealthReport>(`/api/memory/health?${params.toString()}`, { signal: options?.signal });
  },
  rateMemory: (vaultId: string, id: string, rating: string) =>
    req<{saved:boolean}>("/api/memory/rate?vault="+encodeURIComponent(vaultId), {
      method: "POST", body: JSON.stringify({id,rating}),
    }),
  impact: (vaultId: string, task: string, signal: AbortSignal, when?: Record<string, string>) =>
    req<ChangeImpact>(`/api/memory/impact?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ task, when }),
      signal,
    }),
  recallMemory: (vaultId: string, task: string, signal: AbortSignal, details: boolean, when?: Record<string, string>) =>
    req<KnowledgeRecall>(`/api/memory/recall?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ task, when, details }),
      signal,
    }),
  buildContextPack: (
    vaultId: string,
    payload: { task: string; when?: Record<string, string>; maxTokens: number; language: "zh" | "en"; format: HarnessFormat; mode?: "brief" | "full"; retrieval?: "auto" | "semantic" | "lexical"; intent?: { description: string; symbols?: string[] } }
  ) =>
    req<ContextPackResult>(`/api/memory/context-pack?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  syncHarness: (
    vaultId: string,
    payload: { targetDir: string; harness: "claude" | "cursor" | "agents"; content: string }
  ) =>
    req<{ harness: string; targetFile: string; created: boolean; updated: boolean; bytesWritten: number }>(
      `/api/memory/sync-harness?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  distillGit: (
    vaultId: string,
    payload: { repoDir: string; maxCommits: number; autoMergeClean?: boolean; runtime?: ReturnType<typeof toRuntimePayload> }
  ) =>
    req<{
      repoDir: string;
      repoName: string;
      scannedCommits: number;
      selectedLessons: number;
      autoMerged: boolean;
      mergedSlug?: string;
      proposal: ReviewProposal | null;
      message: string;
      graph: KnowledgeGraph;
    }>(`/api/memory/distill-git?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listAgentSessions: (signal?: AbortSignal) =>
    req<{ sessions: DiscoveredAgentSession[] }>("/api/memory/sessions", { signal }),
  distillSessions: (
    vaultId: string,
    payload: { sessionPaths: string[]; autoMergeClean?: boolean; runtime?: ReturnType<typeof toRuntimePayload> }
  ) =>
    req<{
      scannedSessions: number;
      extractedSignals: number;
      providerUsed: string;
      modelUsed?: string;
      llmWarning?: string;
      autoMerged: boolean;
      mergedSlug?: string;
      proposal: ReviewProposal | null;
      message: string;
      graph: KnowledgeGraph;
    }>(`/api/memory/distill-sessions?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  previewCitation: (vaultId: string, payload: { source: string; location: string; excerpt?: string; indexed?: boolean }) =>
    req<{
      found: boolean;
      binary?: boolean;
      filePath?: string;
      targetLine?: number;
      totalLines?: number;
      lines?: Array<{ line: number; text: string; highlight: boolean }>;
    }>(`/api/citation-preview?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  revealSource: (vaultId: string, payload: { source: string; location: string }) =>
    req<{ ok: boolean; filePath?: string }>(`/api/reveal-source?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  attachProject: (
    vaultId: string,
    payload: { targetDir: string; targets?: Array<"claude" | "cursor" | "agents">; language?: "zh" | "en" }
  ) =>
    req<{
      ok: boolean;
      targetDir: string;
      vaultDir: string;
      writtenFiles: string[];
      includedPages: number;
    }>(`/api/attach-project?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getMcpConfig: (vaultId: string, signal?: AbortSignal) =>
    req<{ vaultDir: string; claudeCodeCmd: string; codexCliCmd?: string; jsonConfig: string }>(
      `/api/mcp-config?vault=${encodeURIComponent(vaultId)}`,
      { signal }
    ),
};
