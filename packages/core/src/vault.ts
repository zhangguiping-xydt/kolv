import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import type {
  AskResult,
  CompileEvent,
  CompileInput,
  CompileResult,
  Contradiction,
  Citation,
  GraphEdge,
  GraphNode,
  KnowledgeGraph,
  KolvConfig,
  ReviewProposal,
  SearchHit,
  VaultSchema,
  WikiPage,
} from "./types.js";
import { KolvIndexDB } from "./index-db.js";
import {
  extractCitations,
  extractWikiLinks,
  inferTitleFromBody,
  parseFrontmatter,
  serializeMarkdown,
  slugify,
} from "./markdown.js";
import { computeLineDiff } from "./diff.js";
import { ingestInput } from "./ingestors.js";
import { answerQuestionFromPages, compileSourceToCandidates, type LLMRuntimeOptions } from "./llm.js";

export class KolvVault {
  readonly rootDir: string;
  readonly rawDir: string;
  readonly wikiDir: string;
  readonly metaDir: string;
  readonly proposalsDir: string;
  readonly configPath: string;
  readonly dbPath: string;

  private db: KolvIndexDB | null = null;
  private pageCache = new Map<string, WikiPage>();

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    this.rawDir = path.join(this.rootDir, "raw");
    this.wikiDir = path.join(this.rootDir, "wiki");
    this.metaDir = path.join(this.rootDir, ".kolv");
    this.proposalsDir = path.join(this.metaDir, "proposals");
    this.configPath = path.join(this.metaDir, "config.json");
    this.dbPath = path.join(this.metaDir, "index.sqlite");
  }

  init(options?: { vaultName?: string; schema?: VaultSchema; autoGitCommit?: boolean }): KolvConfig {
    fs.mkdirSync(this.rawDir, { recursive: true });
    fs.mkdirSync(this.wikiDir, { recursive: true });
    fs.mkdirSync(this.proposalsDir, { recursive: true });

    let config: KolvConfig;
    if (fs.existsSync(this.configPath)) {
      config = this.getConfig();
    } else {
      config = {
        vaultName: options?.vaultName ?? path.basename(this.rootDir),
        schema: options?.schema ?? "personal",
        provider: "local-heuristic",
        model: "gpt-4o-mini",
        autoGitCommit: options?.autoGitCommit ?? true,
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
    }

    const gitignorePath = path.join(this.rootDir, ".gitignore");
    if (!fs.existsSync(gitignorePath)) {
      fs.writeFileSync(gitignorePath, ".kolv/index.sqlite*\n.DS_Store\n", "utf8");
    }

    if (config.autoGitCommit && !fs.existsSync(path.join(this.rootDir, ".git"))) {
      try {
        execFileSync("git", ["init"], { cwd: this.rootDir, stdio: "ignore" });
      } catch {
        // git unavailable
      }
    }

    this.reindex();
    return config;
  }

  getConfig(): KolvConfig {
    if (!fs.existsSync(this.configPath)) {
      return this.init();
    }
    return JSON.parse(fs.readFileSync(this.configPath, "utf8")) as KolvConfig;
  }

  updateConfig(patch: Partial<KolvConfig>): KolvConfig {
    const next = { ...this.getConfig(), ...patch };
    fs.mkdirSync(this.metaDir, { recursive: true });
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2) + "\n", "utf8");
    return next;
  }

  private getDB(): KolvIndexDB {
    if (!this.db) {
      fs.mkdirSync(this.metaDir, { recursive: true });
      this.db = new KolvIndexDB(this.dbPath);
    }
    return this.db;
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  reindex(): WikiPage[] {
    fs.mkdirSync(this.wikiDir, { recursive: true });
    const files: string[] = [];
    this.collectMarkdownFiles(this.wikiDir, files);

    const parsedPages: WikiPage[] = [];
    for (const filePath of files) {
      const rawMarkdown = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(this.wikiDir, filePath).replace(/\\/g, "/");
      const slug = slugify(rel.replace(/\.md$/i, "").replace(/\//g, "-"));
      const { meta, body } = parseFrontmatter(rawMarkdown);
      const title = meta.title || inferTitleFromBody(body, slug);
      const links = extractWikiLinks(body);
      const citations = extractCitations(body);

      parsedPages.push({
        slug,
        title,
        category: meta.category || "General",
        tags: meta.tags ?? [],
        summary: meta.summary || body.replace(/^#.*$/gm, "").trim().slice(0, 140),
        updatedAt: meta.updatedAt || fs.statSync(filePath).mtime.toISOString(),
        sources: meta.sources ?? [],
        path: filePath,
        body,
        rawMarkdown,
        links,
        backlinks: [],
        citations,
      });
    }

    // Compute backlinks
    const backlinkMap = new Map<string, Set<string>>();
    const slugSet = new Set(parsedPages.map((p) => p.slug));
    for (const page of parsedPages) {
      for (const target of page.links) {
        if (slugSet.has(target) && target !== page.slug) {
          const set = backlinkMap.get(target) ?? new Set<string>();
          set.add(page.slug);
          backlinkMap.set(target, set);
        }
      }
    }

    this.pageCache.clear();
    for (const page of parsedPages) {
      page.backlinks = Array.from(backlinkMap.get(page.slug) ?? []);
      this.pageCache.set(page.slug, page);
    }

    this.getDB().rebuild(parsedPages);
    return parsedPages;
  }

  listPages(): WikiPage[] {
    if (this.pageCache.size === 0) {
      this.reindex();
    }
    return Array.from(this.pageCache.values()).sort((a, b) => a.title.localeCompare(b.title));
  }

  getPage(slug: string): WikiPage | null {
    if (this.pageCache.size === 0) {
      this.reindex();
    }
    return this.pageCache.get(slugify(slug)) ?? null;
  }

  savePage(slug: string, rawMarkdown: string, commitMessage?: string): WikiPage {
    const cleanSlug = slugify(slug);
    const filePath = path.join(this.wikiDir, `${cleanSlug}.md`);
    fs.mkdirSync(this.wikiDir, { recursive: true });
    fs.writeFileSync(filePath, rawMarkdown.trimEnd() + "\n", "utf8");
    this.reindex();
    if (commitMessage) {
      this.tryGitCommit(commitMessage);
    }
    const page = this.getPage(cleanSlug);
    if (!page) throw new Error(`Failed to reload saved page: ${cleanSlug}`);
    return page;
  }

  search(query: string, limit = 10): SearchHit[] {
    if (this.pageCache.size === 0) this.reindex();
    return this.getDB().search(query, limit);
  }

  getNeighbors(slug: string, depth = 1): { pages: WikiPage[]; edges: Array<{ source: string; target: string }> } {
    if (this.pageCache.size === 0) this.reindex();
    const { slugs, edges } = this.getDB().getNeighbors(slugify(slug), depth);
    const pages = slugs.map((s) => this.pageCache.get(s)).filter((p): p is WikiPage => Boolean(p));
    return { pages, edges };
  }

  getGraph(): KnowledgeGraph {
    const pages = this.listPages();
    const proposals = this.listProposals("pending");
    const pendingBySlug = new Map<string, ReviewProposal[]>();
    let contradictionCount = 0;

    for (const prop of proposals) {
      const arr = pendingBySlug.get(prop.targetSlug) ?? [];
      arr.push(prop);
      pendingBySlug.set(prop.targetSlug, arr);
      contradictionCount += prop.contradictions.length;
    }

    const validSlugs = new Set(pages.map((p) => p.slug));
    const edgeSet = new Map<string, GraphEdge>();

    for (const page of pages) {
      for (const target of page.links) {
        if (target === page.slug || !validSlugs.has(target)) continue;
        const key = `${page.slug}->${target}`;
        if (!edgeSet.has(key)) {
          edgeSet.set(key, { source: page.slug, target, weight: 1 });
        }
      }
    }

    const nodes: GraphNode[] = pages.map((page) => {
      const pending = pendingBySlug.get(page.slug) ?? [];
      return {
        id: page.slug,
        slug: page.slug,
        title: page.title,
        category: page.category,
        tags: page.tags,
        summary: page.summary,
        degree: page.links.filter((l) => validSlugs.has(l)).length + page.backlinks.length,
        citationCount: page.citations.length,
        hasPendingProposal: pending.length > 0,
        hasContradiction: pending.some((p) => p.contradictions.length > 0),
      };
    });

    return {
      nodes,
      edges: Array.from(edgeSet.values()),
      stats: {
        pageCount: nodes.length,
        edgeCount: edgeSet.size,
        citationCount: pages.reduce((acc, p) => acc + p.citations.length, 0),
        pendingProposals: proposals.length,
        contradictionCount,
      },
    };
  }

  async compile(
    inputs: CompileInput[],
    options?: {
      force?: boolean;
      autoMergeClean?: boolean;
      runtime?: LLMRuntimeOptions;
      onEvent?: (event: CompileEvent) => void;
    }
  ): Promise<CompileResult> {
    const emit = options?.onEvent ?? (() => {});
    const autoMergeClean = options?.autoMergeClean ?? false;
    const config = this.getConfig();
    const existingPages = this.listPages();

    emit({ stage: "scan", message: `Scanning ${inputs.length} input source(s)...`, progress: 10 });

    const allSources = [];
    for (const input of inputs) {
      const ingested = await ingestInput(input);
      allSources.push(...ingested);
    }

    let processedSources = 0;
    let skippedSources = 0;
    const proposals: ReviewProposal[] = [];
    const autoMerged: CompileResult["autoMerged"] = [];
    const heldForReview: ReviewProposal[] = [];

    for (let idx = 0; idx < allSources.length; idx++) {
      const source = allSources[idx];
      const baseProgress = 15 + Math.round((idx / Math.max(1, allSources.length)) * 75);

      emit({
        stage: "hash",
        message: `Checking incremental content hash for "${source.name}"...`,
        progress: baseProgress,
      });

      const prevHash = this.getDB().getSourceHash(source.origin);
      if (!options?.force && prevHash === source.contentHash) {
        skippedSources++;
        continue;
      }

      emit({
        stage: "extract",
        message: `Extracting concepts, symbols & citations from "${source.name}"...`,
        progress: Math.min(92, baseProgress + 10),
      });

      const candidates = await compileSourceToCandidates(
        source,
        existingPages,
        config,
        options?.runtime,
        emit
      );

      emit({
        stage: "stage",
        message: `Staging ${candidates.length} compiled proposal(s) & checking contradiction gates...`,
        progress: Math.max(94, Math.min(98, baseProgress + 20)),
      });

      for (const c of candidates) {
        const proposal = this.stageProposal({
          targetSlug: c.targetSlug,
          title: c.title,
          action: c.action,
          reason: c.reason,
          proposedBy: options?.runtime?.provider ?? config.provider,
          newContent: c.newContent,
          contradictions: c.contradictions,
          citations: c.citations,
          sources: c.sources,
        });

        // Smart Auto-Merge: clean updates merge straight into wiki/ with Git snapshot; contradictions always stop for human review
        if (autoMergeClean && proposal.contradictions.length === 0) {
          const accepted = this.acceptProposal(proposal.id);
          proposals.push(accepted.proposal);
          autoMerged.push({
            proposalId: accepted.proposal.id,
            slug: accepted.page.slug,
            title: accepted.page.title,
            action: accepted.proposal.action,
          });
        } else {
          proposals.push(proposal);
          heldForReview.push(proposal);
        }
      }

      this.getDB().setSourceHash(source.origin, source.contentHash);
      processedSources++;
    }

    const doneMsg = autoMergeClean
      ? `Compilation complete: ${autoMerged.length} clean page(s) auto-merged, ${heldForReview.length} contradiction(s) held for review (${skippedSources} unchanged skipped).`
      : `Compilation complete: ${proposals.length} proposal(s) staged in Review Inbox (${skippedSources} unchanged skipped).`;

    emit({
      stage: "done",
      message: doneMsg,
      progress: 100,
      detail: {
        processedSources,
        skippedSources,
        proposalCount: proposals.length,
        autoMergedCount: autoMerged.length,
        heldForReviewCount: heldForReview.length,
      },
    });

    return { processedSources, skippedSources, proposals, autoMerged, heldForReview };
  }

  stageProposal(params: {
    targetSlug: string;
    title: string;
    action?: "create" | "update" | "deprecate";
    reason: string;
    proposedBy: string;
    newContent: string;
    contradictions?: Contradiction[];
    citations?: Citation[];
    sources?: string[];
  }): ReviewProposal {
    fs.mkdirSync(this.proposalsDir, { recursive: true });
    const slug = slugify(params.targetSlug);
    // Deduplicate: replace any older pending proposal targeting the exact same wiki page
    for (const prev of this.listProposals("pending")) {
      if (prev.targetSlug === slug) {
        try {
          fs.rmSync(path.join(this.proposalsDir, `${prev.id}.json`), { force: true });
        } catch {
          // ignore
        }
      }
    }
    const existing = this.getPage(slug);
    const oldContent = existing?.rawMarkdown ?? "";
    const diff = computeLineDiff(oldContent, params.newContent);

    const proposal: ReviewProposal = {
      id: `prop-${randomUUID().slice(0, 8)}`,
      title: params.title,
      targetSlug: slug,
      action: params.action ?? (existing ? "update" : "create"),
      reason: params.reason,
      proposedBy: params.proposedBy,
      createdAt: new Date().toISOString(),
      status: "pending",
      oldContent,
      newContent: params.newContent,
      diffLines: diff.lines,
      stats: {
        additions: diff.additions,
        deletions: diff.deletions,
      },
      contradictions: params.contradictions ?? [],
      citations: params.citations ?? extractCitations(params.newContent),
      sources: params.sources ?? [],
    };

    fs.writeFileSync(
      path.join(this.proposalsDir, `${proposal.id}.json`),
      JSON.stringify(proposal, null, 2) + "\n",
      "utf8"
    );
    return proposal;
  }

  proposeFromAgent(params: {
    slug: string;
    title: string;
    category?: string;
    tags?: string[];
    summary?: string;
    body: string;
    reason: string;
    agentName?: string;
    sourceRef?: string;
  }): ReviewProposal {
    const slug = slugify(params.slug || params.title);
    const existing = this.getPage(slug);
    const now = new Date().toISOString();
    const newContent = serializeMarkdown(
      {
        slug,
        title: params.title || existing?.title || slug,
        category: params.category || existing?.category || "Agent Learnings",
        tags: Array.from(new Set([...(existing?.tags ?? []), ...(params.tags ?? ["mcp", "agent"])])),
        summary: params.summary || params.reason,
        updatedAt: now,
        sources: Array.from(new Set([...(existing?.sources ?? []), params.sourceRef || params.agentName || "mcp-agent"])),
      },
      params.body
    );

    return this.stageProposal({
      targetSlug: slug,
      title: params.title,
      reason: params.reason,
      proposedBy: params.agentName || "MCP Coding Agent",
      newContent,
      sources: [params.sourceRef || params.agentName || "mcp-agent"],
    });
  }

  listProposals(status?: "pending" | "accepted" | "rejected"): ReviewProposal[] {
    if (!fs.existsSync(this.proposalsDir)) return [];
    const files = fs.readdirSync(this.proposalsDir).filter((f) => f.endsWith(".json"));
    const items: ReviewProposal[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(this.proposalsDir, file), "utf8")) as ReviewProposal;
        if (!status || parsed.status === status) items.push(parsed);
      } catch {
        // skip corrupted proposal
      }
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getProposal(id: string): ReviewProposal | null {
    const file = path.join(this.proposalsDir, `${id}.json`);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8")) as ReviewProposal;
  }

  acceptProposal(id: string, editedContent?: string): { proposal: ReviewProposal; page: WikiPage } {
    const proposal = this.getProposal(id);
    if (!proposal) throw new Error(`Proposal not found: ${id}`);

    const finalContent = editedContent ?? proposal.newContent;
    const page = this.savePage(
      proposal.targetSlug,
      finalContent,
      `kolv(${proposal.action}): ${proposal.title} [${proposal.id}]`
    );

    proposal.status = "accepted";
    proposal.newContent = finalContent;
    fs.writeFileSync(path.join(this.proposalsDir, `${proposal.id}.json`), JSON.stringify(proposal, null, 2) + "\n", "utf8");
    return { proposal, page };
  }

  rejectProposal(id: string): ReviewProposal {
    const proposal = this.getProposal(id);
    if (!proposal) throw new Error(`Proposal not found: ${id}`);
    proposal.status = "rejected";
    fs.writeFileSync(path.join(this.proposalsDir, `${proposal.id}.json`), JSON.stringify(proposal, null, 2) + "\n", "utf8");
    return proposal;
  }

  async ask(question: string, runtime?: LLMRuntimeOptions): Promise<AskResult> {
    const { hits, embeddingModel } = await this.getDB().searchHybrid(
      question,
      5,
      this.getConfig(),
      runtime?.embedding,
      this.listPages()
    );
    const matchModes = new Map<string, string>();
    const seedSlugs = hits.map((h) => {
      matchModes.set(h.slug, h.matchMode ?? "hybrid");
      return h.slug;
    });
    const expanded = new Set<string>(seedSlugs);

    for (const slug of seedSlugs.slice(0, 2)) {
      const { pages } = this.getNeighbors(slug, 1);
      for (const p of pages.slice(0, 2)) {
        if (!matchModes.has(p.slug)) matchModes.set(p.slug, "graph");
        expanded.add(p.slug);
      }
    }

    const pages = Array.from(expanded)
      .map((s) => this.getPage(s))
      .filter((p): p is WikiPage => Boolean(p))
      .slice(0, 6);

    return answerQuestionFromPages(question, pages, this.getConfig(), runtime, {
      matchModes,
      embeddingModel,
    });
  }

  async syncEmbeddings(runtime?: LLMRuntimeOptions) {
    return this.getDB().syncSemanticEmbeddings(this.listPages(), this.getConfig(), runtime?.embedding);
  }

  getGitHistory(limit = 10): Array<{ hash: string; date: string; message: string }> {
    try {
      const out = execFileSync(
        "git",
        ["log", `-n`, String(limit), "--pretty=format:%h|%ad|%s", "--date=short"],
        { cwd: this.rootDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
      );
      return out
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [hash, date, ...rest] = line.split("|");
          return { hash, date, message: rest.join("|") };
        });
    } catch {
      return [];
    }
  }

  private tryGitCommit(message: string): void {
    const config = this.getConfig();
    if (!config.autoGitCommit) return;
    if (!fs.existsSync(path.join(this.rootDir, ".git"))) return;
    try {
      execFileSync("git", ["add", "wiki"], { cwd: this.rootDir, stdio: "ignore" });
      execFileSync(
        "git",
        ["-c", "user.name=Kolv Compiler", "-c", "user.email=kolv@local", "commit", "-m", message],
        { cwd: this.rootDir, stdio: "ignore" }
      );
    } catch {
      // nothing to commit or git unavailable
    }
  }

  private collectMarkdownFiles(dir: string, acc: string[]): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        this.collectMarkdownFiles(full, acc);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        acc.push(full);
      }
    }
  }
}
