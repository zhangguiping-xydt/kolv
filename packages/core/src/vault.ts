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
import { appendTelemetryEvent, estimateTokens, estimateVaultRawTokens } from "./memory-compiler.js";
import { ingestInput } from "./ingestors.js";
import {
  answerQuestionFromPages,
  compileSourceToCandidates,
  detectLocalContradictions,
  type LLMRuntimeOptions,
} from "./llm.js";

function writeFileAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`);
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, filePath);
}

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
  private indexed = false;
  private wikiFingerprint: string | null = null;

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
    writeFileAtomic(this.configPath, JSON.stringify(next, null, 2) + "\n");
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
    files.sort((a, b) => a.localeCompare(b));

    const usedSlugs = new Set<string>();
    const parsedPages: WikiPage[] = [];
    for (const filePath of files) {
      const rawMarkdown = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(this.wikiDir, filePath).replace(/\\/g, "/");
      const baseSlug = slugify(rel.replace(/\.md$/i, "").replace(/\//g, "-"));
      let slug = baseSlug;
      if (usedSlugs.has(slug)) {
        let suffix = 2;
        while (usedSlugs.has(`${baseSlug}-${suffix}`)) {
          suffix++;
        }
        slug = `${baseSlug}-${suffix}`;
      }
      usedSlugs.add(slug);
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

    for (const page of parsedPages) {
      page.backlinks = Array.from(backlinkMap.get(page.slug) ?? []);
    }

    this.indexed = false;
    this.getDB().rebuild(parsedPages);

    this.pageCache.clear();
    for (const page of parsedPages) {
      this.pageCache.set(page.slug, page);
    }
    this.wikiFingerprint = this.computeWikiFingerprint();
    this.indexed = true;
    return parsedPages;
  }

  /**
   * Lightweight staleness check: compares sorted wiki/ file paths + mtimeMs + size
   * without reading file contents or acquiring a SQLite write lock when unchanged.
   * Returns true if a reindex was performed.
   */
  refreshIfStale(): boolean {
    if (!this.indexed) {
      this.reindex();
      return true;
    }
    const nextFp = this.computeWikiFingerprint();
    if (nextFp !== this.wikiFingerprint) {
      this.reindex();
      return true;
    }
    return false;
  }

  private computeWikiFingerprint(): string {
    if (!fs.existsSync(this.wikiDir)) return "";
    const files: string[] = [];
    this.collectMarkdownFiles(this.wikiDir, files);
    files.sort((a, b) => a.localeCompare(b));
    const parts: string[] = [];
    for (const f of files) {
      try {
        const st = fs.statSync(f);
        parts.push(`${path.relative(this.wikiDir, f)}:${st.size}:${Math.trunc(st.mtimeMs)}`);
      } catch {
        // file removed concurrently
      }
    }
    return parts.join("|");
  }

  private ensureIndexed(): void {
    if (!this.indexed) {
      this.reindex();
    }
  }

  listPages(): WikiPage[] {
    this.ensureIndexed();
    return Array.from(this.pageCache.values()).sort((a, b) => a.title.localeCompare(b.title));
  }

  getPage(slug: string): WikiPage | null {
    this.ensureIndexed();
    return this.pageCache.get(slugify(slug)) ?? null;
  }

  savePage(slug: string, rawMarkdown: string, commitMessage?: string): WikiPage {
    this.refreshIfStale();
    const cleanSlug = slugify(slug);
    const existing = this.pageCache.get(cleanSlug);
    const resolvedWikiDir = path.resolve(this.wikiDir);
    let filePath = path.resolve(this.wikiDir, `${cleanSlug}.md`);
    if (existing?.path) {
      const existingResolved = path.resolve(existing.path);
      if (existingResolved.startsWith(resolvedWikiDir + path.sep)) {
        filePath = existingResolved;
      }
    }
    if (!filePath.startsWith(resolvedWikiDir + path.sep)) {
      throw new Error(`Invalid wiki page path for slug: ${slug}`);
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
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
    this.ensureIndexed();
    return this.getDB().search(query, limit);
  }

  getNeighbors(slug: string, depth = 1): { pages: WikiPage[]; edges: Array<{ source: string; target: string }> } {
    this.ensureIndexed();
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
      contradictionCount += Array.isArray(prop.contradictions) ? prop.contradictions.length : 0;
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
        degree: page.links.filter((l) => l !== page.slug && validSlugs.has(l)).length + page.backlinks.length,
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
    this.refreshIfStale();
    const emit = options?.onEvent ?? (() => {});
    const isZh = options?.runtime?.language === "zh";
    const autoMergeClean = options?.autoMergeClean ?? false;
    const config = this.getConfig();
    let existingPages = this.listPages();

    emit({
      stage: "scan",
      message: isZh ? `正在扫描 ${inputs.length} 个输入源...` : `Scanning ${inputs.length} input source(s)...`,
      progress: 10,
    });

    const allSources = [];
    for (const input of inputs) {
      const ingested = await ingestInput(input, { language: isZh ? "zh" : "en" });
      allSources.push(...ingested);
    }

    let processedSources = 0;
    let skippedSources = 0;
    const proposals: ReviewProposal[] = [];
    const autoMerged: CompileResult["autoMerged"] = [];
    const heldForReview: ReviewProposal[] = [];
    const sourceProposalIds = new Map<string, { origin: string; contentHash: string; ids: string[]; mergedAny: boolean }>();

    for (let idx = 0; idx < allSources.length; idx++) {
      const source = allSources[idx];
      const baseProgress = 15 + Math.round((idx / Math.max(1, allSources.length)) * 75);

      emit({
        stage: "hash",
        message: isZh
          ? `校验增量内容哈希：「${source.name}」...`
          : `Checking incremental content hash for "${source.name}"...`,
        progress: baseProgress,
      });

      const effectiveHash = isZh ? `${source.contentHash}:zh` : source.contentHash;
      const prevHash = this.getDB().getSourceHash(source.origin);
      if (!options?.force && prevHash === effectiveHash) {
        skippedSources++;
        continue;
      }

      emit({
        stage: "extract",
        message: isZh
          ? `正在从「${source.name}」抽取核心概念、符号与原文引用...`
          : `Extracting concepts, symbols & citations from "${source.name}"...`,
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
        message: isZh
          ? `正在暂存 ${candidates.length} 篇编译词条并执行矛盾冲突门禁检查...`
          : `Staging ${candidates.length} compiled proposal(s) & checking contradiction gates...`,
        progress: Math.max(94, Math.min(98, baseProgress + 20)),
      });

      const trackedIds: string[] = [];
      let mergedAny = false;

      for (const c of candidates) {
        const cleanTarget = slugify(c.targetSlug);
        const supersededIds = new Set(
          this.listProposals("pending")
            .filter((p) => p.targetSlug === cleanTarget)
            .map((p) => p.id)
        );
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

        if (supersededIds.size > 0) {
          for (let k = proposals.length - 1; k >= 0; k--) {
            if (supersededIds.has(proposals[k].id)) proposals.splice(k, 1);
          }
          for (let k = heldForReview.length - 1; k >= 0; k--) {
            if (supersededIds.has(heldForReview[k].id)) heldForReview.splice(k, 1);
          }
        }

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
          mergedAny = true;
          existingPages = this.listPages();
        } else {
          proposals.push(proposal);
          heldForReview.push(proposal);
          trackedIds.push(proposal.id);
        }
      }

      sourceProposalIds.set(`${idx}:${source.origin}`, {
        origin: source.origin,
        contentHash: effectiveHash,
        ids: trackedIds,
        mergedAny,
      });
      processedSources++;
    }

    const survivingPendingIds = new Set(heldForReview.map((p) => p.id));
    for (const entry of sourceProposalIds.values()) {
      const hasSurvivingProposal = entry.ids.some((id) => survivingPendingIds.has(id));
      if (entry.mergedAny || hasSurvivingProposal || entry.ids.length === 0) {
        this.getDB().setSourceHash(entry.origin, entry.contentHash);
      }
    }

    const doneMsg = autoMergeClean
      ? isZh
        ? `编译完成：自动合入 ${autoMerged.length} 篇无冲突百科，拦截 ${heldForReview.length} 处矛盾待审（跳过 ${skippedSources} 个未变更源）。`
        : `Compilation complete: ${autoMerged.length} clean page(s) auto-merged, ${heldForReview.length} contradiction(s) held for review (${skippedSources} unchanged skipped).`
      : isZh
        ? `编译完成：已暂存 ${proposals.length} 条提案至 Diff 审核箱（跳过 ${skippedSources} 个未变更源）。`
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

  private resolveProposalPath(id: string): string {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      throw new Error(`Invalid proposal id: ${String(id)}`);
    }
    const baseDir = path.resolve(this.proposalsDir);
    const resolved = path.resolve(baseDir, `${id}.json`);
    if (!resolved.startsWith(baseDir + path.sep)) {
      throw new Error(`Invalid proposal path: ${id}`);
    }
    return resolved;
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
    this.refreshIfStale();
    fs.mkdirSync(this.proposalsDir, { recursive: true });
    const slug = slugify(params.targetSlug);
    // Deduplicate using real directory entries (never untrusted JSON .id)
    for (const file of fs.readdirSync(this.proposalsDir).filter((f) => f.endsWith(".json"))) {
      const fullPath = path.resolve(this.proposalsDir, file);
      if (!fullPath.startsWith(path.resolve(this.proposalsDir) + path.sep)) continue;
      try {
        const prev = JSON.parse(fs.readFileSync(fullPath, "utf8")) as ReviewProposal;
        if (prev.status === "pending" && prev.targetSlug === slug) {
          fs.rmSync(fullPath, { force: true });
        }
      } catch {
        // skip corrupted file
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

    writeFileAtomic(
      this.resolveProposalPath(proposal.id),
      JSON.stringify(proposal, null, 2) + "\n"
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
    this.refreshIfStale();
    const rawSlug = params.slug?.trim() || params.title?.trim() || "";
    if (!rawSlug) {
      throw new Error("Proposal requires a non-empty slug or title");
    }
    const cleanBody = parseFrontmatter(params.body ?? "").body.trim();
    if (!cleanBody) {
      throw new Error("Proposal body cannot be empty");
    }
    if (cleanBody.length > 200_000) {
      throw new Error("Proposal body exceeds maximum length (200,000 characters)");
    }

    const slug = slugify(rawSlug);
    const existing = this.getPage(slug);
    const now = new Date().toISOString();
    const resolvedTitle = params.title?.trim() || existing?.title || slug;
    const resolvedCategory = params.category?.trim() || existing?.category || "Agent Learnings";
    const resolvedAgent = params.agentName?.trim() || "MCP Coding Agent";
    const resolvedSource = params.sourceRef?.trim() || resolvedAgent;
    const resolvedReason = params.reason?.trim() || `Proposed update by ${resolvedAgent}`;
    const incomingTags = (params.tags ?? ["mcp", "agent"])
      .map((t) => (typeof t === "string" ? t.trim() : ""))
      .filter(Boolean);
    const mergedTags = Array.from(new Set([...(existing?.tags ?? []), ...incomingTags])).slice(0, 32);
    const mergedSources = Array.from(new Set([...(existing?.sources ?? []), resolvedSource]));

    const newContent = serializeMarkdown(
      {
        slug,
        title: resolvedTitle,
        category: resolvedCategory,
        tags: mergedTags,
        summary: params.summary?.trim() || resolvedReason,
        updatedAt: now,
        sources: mergedSources,
      },
      cleanBody
    );

    const contradictions = existing
      ? detectLocalContradictions(
          {
            id: `agent-${slug}`,
            kind: "note",
            name: resolvedTitle,
            origin: resolvedSource,
            contentHash: "",
            text: cleanBody,
          },
          [existing]
        )
      : [];

    return this.stageProposal({
      targetSlug: slug,
      title: resolvedTitle,
      reason: resolvedReason,
      proposedBy: resolvedAgent,
      newContent,
      contradictions,
      sources: [resolvedSource],
    });
  }

  listProposals(status?: "pending" | "accepted" | "rejected"): ReviewProposal[] {
    if (!fs.existsSync(this.proposalsDir)) return [];
    const files = fs.readdirSync(this.proposalsDir).filter((f) => f.endsWith(".json"));
    const items: ReviewProposal[] = [];
    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.proposalsDir, file), "utf8")) as unknown;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const parsed = raw as Partial<ReviewProposal>;
        if (
          typeof parsed.id !== "string" ||
          typeof parsed.targetSlug !== "string" ||
          typeof parsed.status !== "string" ||
          typeof parsed.createdAt !== "string"
        ) {
          continue;
        }
        const normalized: ReviewProposal = {
          ...(parsed as ReviewProposal),
          contradictions: Array.isArray(parsed.contradictions) ? parsed.contradictions : [],
          citations: Array.isArray(parsed.citations) ? parsed.citations : [],
          sources: Array.isArray(parsed.sources) ? parsed.sources : [],
          diffLines: Array.isArray(parsed.diffLines) ? parsed.diffLines : [],
          stats:
            parsed.stats && typeof parsed.stats === "object"
              ? parsed.stats
              : { additions: 0, deletions: 0 },
        };
        if (!status || normalized.status === status) items.push(normalized);
      } catch {
        // skip corrupted proposal
      }
    }
    return items.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  }

  getProposal(id: string): ReviewProposal | null {
    let file: string;
    try {
      file = this.resolveProposalPath(id);
    } catch {
      return null;
    }
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8")) as ReviewProposal;
  }

  acceptProposal(
    id: string,
    editedContent?: string,
    options?: { force?: boolean }
  ): { proposal: ReviewProposal; page: WikiPage } {
    this.refreshIfStale();
    const file = this.resolveProposalPath(id);
    if (!fs.existsSync(file)) throw new Error(`Proposal not found: ${id}`);
    const proposal = JSON.parse(fs.readFileSync(file, "utf8")) as ReviewProposal;

    if (proposal.status !== "pending") {
      throw new Error(`Proposal ${id} is already ${proposal.status}`);
    }

    if (!options?.force) {
      const currentRaw = this.getPage(proposal.targetSlug)?.rawMarkdown ?? "";
      const normCurrent = currentRaw.replace(/\r\n/g, "\n").trimEnd();
      const normExpected = (proposal.oldContent ?? "").replace(/\r\n/g, "\n").trimEnd();
      if (normCurrent !== normExpected) {
        throw new Error(
          `Stale proposal ${id}: page "${proposal.targetSlug}" was modified after this proposal was staged. Re-compile or pass force: true to overwrite.`
        );
      }
    }

    const finalContent = editedContent ?? proposal.newContent;
    if (editedContent !== undefined) {
      const recomputed = computeLineDiff(proposal.oldContent ?? "", finalContent);
      proposal.diffLines = recomputed.lines;
      proposal.stats = { additions: recomputed.additions, deletions: recomputed.deletions };
      proposal.citations = extractCitations(finalContent);
    }

    const page = this.savePage(
      proposal.targetSlug,
      finalContent,
      `kolv(${proposal.action}): ${proposal.title} [${id}]`
    );

    proposal.status = "accepted";
    proposal.newContent = finalContent;
    writeFileAtomic(file, JSON.stringify(proposal, null, 2) + "\n");
    return { proposal, page };
  }

  rejectProposal(id: string): ReviewProposal {
    const file = this.resolveProposalPath(id);
    if (!fs.existsSync(file)) throw new Error(`Proposal not found: ${id}`);
    const proposal = JSON.parse(fs.readFileSync(file, "utf8")) as ReviewProposal;
    if (proposal.status !== "pending") {
      throw new Error(`Proposal ${id} is already ${proposal.status}`);
    }
    proposal.status = "rejected";
    writeFileAtomic(file, JSON.stringify(proposal, null, 2) + "\n");
    return proposal;
  }

  async ask(question: string, runtime?: LLMRuntimeOptions): Promise<AskResult> {
    this.refreshIfStale();
    const allVaultPages = this.listPages();
    const { hits, embeddingModel } = await this.getDB().searchHybrid(
      question,
      5,
      this.getConfig(),
      runtime?.embedding,
      allVaultPages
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

    const result = await answerQuestionFromPages(question, pages, this.getConfig(), runtime, {
      matchModes,
      embeddingModel,
      allVaultPages,
    });
    const usedContextTokens = pages.reduce((sum, p) => sum + estimateTokens(p.body), 0);
    const { estimatedRawTokens } = estimateVaultRawTokens(this);
    appendTelemetryEvent(this.rootDir, {
      source: "web-ask",
      tool: "kolv_ask",
      query: question,
      returnedTokens: usedContextTokens,
      baselineTokens: estimatedRawTokens,
      hitSlugs: pages.map((p) => p.slug),
    });
    return result;
  }

  async syncEmbeddings(runtime?: LLMRuntimeOptions) {
    return this.getDB().syncSemanticEmbeddings(this.listPages(), this.getConfig(), runtime?.embedding);
  }

  getGitHistory(limit = 10): Array<{ hash: string; date: string; message: string }> {
    if (!fs.existsSync(path.join(this.rootDir, ".git"))) return [];
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 10)));
    try {
      const out = execFileSync(
        "git",
        ["log", "-n", String(safeLimit), "--pretty=format:%h|%ad|%s", "--date=short"],
        {
          cwd: this.rootDir,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 10_000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        }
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

  commitSnapshot(message: string): void {
    this.tryGitCommit(message);
  }

  private tryGitCommit(message: string): void {
    const config = this.getConfig();
    if (!config.autoGitCommit) return;
    if (!fs.existsSync(path.join(this.rootDir, ".git"))) return;
    const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    try {
      execFileSync("git", ["add", "--", "wiki"], {
        cwd: this.rootDir,
        stdio: "ignore",
        timeout: 10_000,
        env: gitEnv,
      });
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Kolv Compiler",
          "-c",
          "user.email=kolv@local",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--no-verify",
          "--only",
          "-m",
          message,
          "--",
          "wiki",
        ],
        {
          cwd: this.rootDir,
          stdio: "ignore",
          timeout: 10_000,
          env: gitEnv,
        }
      );
    } catch {
      // nothing to commit or git unavailable
    }
  }

  getCompiledSourceRoots(): string[] {
    const origins = this.getDB().listSourceOrigins();
    const dirs = new Set<string>();
    for (const origin of origins) {
      if (/^https?:\/\//i.test(origin) || origin.startsWith("note://")) continue;
      try {
        if (!fs.existsSync(origin)) continue;
        const st = fs.statSync(origin);
        dirs.add(st.isDirectory() ? origin : path.dirname(origin));
      } catch {
        // ignore missing paths
      }
    }
    return Array.from(dirs);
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
