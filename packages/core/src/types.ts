export type VaultSchema = "personal" | "codebase" | "team-sop";

export type LLMProvider =
  | "local-heuristic"
  | "openai"
  | "anthropic"
  | "gemini"
  | "ollama";

export interface KolvConfig {
  vaultName: string;
  schema: VaultSchema;
  provider: LLMProvider;
  model: string;
  embeddingProvider?: "local-hybrid" | "openai" | "gemini" | "ollama";
  embeddingModel?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  autoGitCommit: boolean;
  createdAt: string;
}

export interface Citation {
  id: string;
  source: string;
  location: string;
  excerpt: string;
}

export interface WikiPageMeta {
  slug: string;
  /** Content digest of the ingested source, independent of the page timestamp. */
  sourceRevision?: string;
  /** Accepted architecture snapshot only. Opaque path IDs and measured line counts. */
  fileMetrics?: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  updatedAt: string;
  sources: string[];
}

export interface WikiPage extends WikiPageMeta {
  path: string;
  body: string;
  rawMarkdown: string;
  links: string[];
  backlinks: string[];
  citations: Citation[];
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
  stats: {
    pageCount: number;
    edgeCount: number;
    citationCount: number;
    pendingProposals: number;
    contradictionCount: number;
  };
}

export interface DiffLine {
  type: "context" | "added" | "removed";
  oldLine?: number;
  newLine?: number;
  content: string;
}

export interface Contradiction {
  /** Explicit topic under review, when this is a change to an effective setting. */
  topic?: string;
  id: string;
  severity: "high" | "medium";
  existingClaim: string;
  newClaim: string;
  sourceRef: string;
  explanation: string;
}

export interface ReviewProposal {
  supersededBy?: string;
  compilerRevision?: string;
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
  stats: {
    additions: number;
    deletions: number;
  };
  contradictions: Contradiction[];
  citations: Citation[];
  sources: string[];
}

export interface SearchHit {
  slug: string;
  title: string;
  category: string;
  summary: string;
  snippet: string;
  score: number;
  tags: string[];
  matchMode?: "hybrid" | "lexical" | "vector";
  semanticScore?: number;
  embeddingModel?: string;
}

export interface IngestedSource {
  id: string;
  kind:
    | "markdown"
    | "text"
    | "pdf"
    | "url"
    | "youtube"
    | "bilibili"
    | "github-pr"
    | "github-repo"
    | "codebase"
    | "note";
  name: string;
  origin: string;
  contentHash: string;
  text: string;
  metadata?: Record<string, unknown>;
}

export interface CompileInput {
  kind: "path" | "url" | "text" | "codebase" | "file-base64";
  value: string;
  title?: string;
  filename?: string;
}

export interface CompileEvent {
  stage: "scan" | "hash" | "extract" | "synthesize" | "contradiction" | "stage" | "done";
  message: string;
  progress: number;
  timestamp?: string;
  detail?: Record<string, unknown>;
}

export interface CompileResult {
  processedSources: number;
  skippedSources: number;
  proposals: ReviewProposal[];
  autoMerged: Array<{ proposalId: string; slug: string; title: string; action: "create" | "update" | "deprecate" }>;
  heldForReview: ReviewProposal[];
  /** Sources the configured model could not compile. Nothing was recorded for them, so a later run tries again. */
  failedSources: Array<{ source: string; reason: string }>;
}

export interface AskResult {
  answer: string;
  citations: Citation[];
  referencedPages: Array<{ slug: string; title: string; category: string; matchMode?: string }>;
  providerUsed: LLMProvider;
  embeddingModel?: string;
  llmWarning?: string;
}
