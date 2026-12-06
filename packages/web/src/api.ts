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

export interface PageListItem {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  updatedAt: string;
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

export interface WikiPage extends PageListItem {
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
  autoGitCommit: boolean;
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

export function toRuntimePayload(runtime: RuntimeConfig) {
  return {
    provider: runtime.provider,
    model: runtime.model || undefined,
    apiKey: runtime.apiKey || undefined,
    baseUrl: runtime.baseUrl || undefined,
    embedding: {
      provider: runtime.embeddingProvider,
      model: runtime.embeddingModel || undefined,
      apiKey: runtime.apiKey || undefined,
      baseUrl: runtime.baseUrl || undefined,
    },
  };
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  listVaults: () => req<{ defaultVaultId: string; vaults: VaultListItem[] }>("/api/vaults"),
  openVault: (dir: string, schema: "personal" | "codebase" = "personal") =>
    req<{ id: string; label: string; dir: string }>("/api/vaults/open", {
      method: "POST",
      body: JSON.stringify({ dir, schema }),
    }),
  getState: (vaultId: string) => req<VaultState>(`/api/state?vault=${encodeURIComponent(vaultId)}`),
  getPage: (vaultId: string, slug: string) =>
    req<{ page: WikiPage }>(`/api/pages/${encodeURIComponent(slug)}?vault=${encodeURIComponent(vaultId)}`),
  savePage: (vaultId: string, slug: string, rawMarkdown: string) =>
    req<{ page: WikiPage; graph: KnowledgeGraph }>(
      `/api/pages/${encodeURIComponent(slug)}?vault=${encodeURIComponent(vaultId)}`,
      { method: "PUT", body: JSON.stringify({ rawMarkdown }) }
    ),
  search: (vaultId: string, q: string) =>
    req<{
      hits: Array<{
        slug: string;
        title: string;
        category: string;
        summary: string;
        snippet: string;
        matchMode?: "hybrid" | "lexical" | "vector";
      }>;
    }>(`/api/search?vault=${encodeURIComponent(vaultId)}&q=${encodeURIComponent(q)}`),
  compile: (
    vaultId: string,
    inputs: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>,
    runtime?: { provider?: string; model?: string; apiKey?: string; baseUrl?: string }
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
    runtime: { provider?: string; model?: string; apiKey?: string; baseUrl?: string; embedding?: { provider?: string; model?: string; apiKey?: string; baseUrl?: string } } | undefined,
    onProgress: (ev: { stage: string; message: string; progress: number; timestamp?: string }) => void,
    autoMergeClean = true
  ): Promise<{ result: CompileSummaryPayload; graph: KnowledgeGraph }> => {
    const res = await fetch(`/api/compile/stream?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inputs, force: true, autoMergeClean, runtime }),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Stream HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalPayload: { result: CompileSummaryPayload; graph: KnowledgeGraph } | null = null;

    const processFrame = (frame: string) => {
      const eventMatch = frame.match(/^event:\s*(.+)$/m);
      const dataMatch = frame.match(/^data:\s*(.+)$/m);
      if (!eventMatch || !dataMatch) return;
      const eventName = eventMatch[1].trim();
      const data = JSON.parse(dataMatch[1]);
      if (eventName === "progress") {
        onProgress(data);
      } else if (eventName === "complete") {
        finalPayload = data;
      } else if (eventName === "error") {
        throw new Error(data.error || "Compilation stream failed");
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) processFrame(frame);
    }
    if (buffer.trim()) processFrame(buffer);
    if (!finalPayload) throw new Error("Compilation stream closed without completion frame");
    return finalPayload;
  },
  testConnection: (vaultId: string, runtime: ReturnType<typeof toRuntimePayload>) =>
    req<{ ok: boolean; provider: string; model: string; latencyMs: number; message: string }>(
      `/api/test-connection?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({ runtime }) }
    ),
  acceptAllProposals: (vaultId: string, onlySafe = false) =>
    req<{ acceptedCount: number; acceptedSlugs: string[]; graph: KnowledgeGraph }>(
      `/api/proposals/accept-all?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({ onlySafe }) }
    ),
  acceptProposal: (vaultId: string, id: string) =>
    req<{ proposal: ReviewProposal; page: WikiPage; graph: KnowledgeGraph }>(
      `/api/proposals/${encodeURIComponent(id)}/accept?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({}) }
    ),
  rejectProposal: (vaultId: string, id: string) =>
    req<{ proposal: ReviewProposal; graph: KnowledgeGraph }>(
      `/api/proposals/${encodeURIComponent(id)}/reject?vault=${encodeURIComponent(vaultId)}`,
      { method: "POST", body: JSON.stringify({}) }
    ),
  ask: (
    vaultId: string,
    question: string,
    runtime?: { provider?: string; model?: string; apiKey?: string; baseUrl?: string; embedding?: { provider?: string; model?: string; apiKey?: string; baseUrl?: string } }
  ) =>
    req<AskResponse>(`/api/ask?vault=${encodeURIComponent(vaultId)}`, {
      method: "POST",
      body: JSON.stringify({ question, runtime }),
    }),
  updateConfig: (vaultId: string, patch: Partial<KolvConfig>) =>
    req<{ config: KolvConfig }>(`/api/config?vault=${encodeURIComponent(vaultId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  getMcpConfig: (vaultId: string) =>
    req<{ vaultDir: string; claudeCodeCmd: string; jsonConfig: string }>(
      `/api/mcp-config?vault=${encodeURIComponent(vaultId)}`
    ),
};
