import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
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
import { refreshProjectHistory } from "./project-history.js";
import { LOCATION_TAG } from "./source-locations.js";
import { formatCodebaseCoverage, type DeepCodebaseAnalysis } from "./codebase-analyzer.js";
import { KolvIndexDB } from "./index-db.js";
import {
  extractCitations,
  extractWikiLinks,
  inferTitleFromBody,
  matchesCompiledMarkdown,
  parseFrontmatter,
  serializeMarkdown,
  slugify,
} from "./markdown.js";
import { computeLineDiff } from "./diff.js";
import { knowledgeLines, knowledgeState, recall, checkLesson, statusConflicts } from "./living-knowledge.js";
import { codeRevisions } from "./lesson-code.js";
import { appendTelemetryEvent, estimateTokens, estimateVaultRawTokens } from "./memory-compiler.js";
import { ingestInput } from "./ingestors.js";
import {
  answerQuestionFromPages,
  compileSourceToCandidates,
  detectLocalContradictions,
  COMPILER_REVISION,
  type LLMRuntimeOptions,
} from "./llm.js";
import { resolveProviderSettings } from "./llm-client.js";

function writeFileAtomic(filePath: string, content: string, exclusive = false): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`);
  const mode = fs.statSync(filePath, { throwIfNoEntry: false })?.mode;
  try {
    fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode });
    if (exclusive) fs.linkSync(tmpPath, filePath);
    else fs.renameSync(tmpPath, filePath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

// The root of the Git work tree that contains `dir`, when there is one. A
// repository kept in the home directory itself manages dotfiles; it is not a
// project, so every folder under it still counts as standing alone.
export function workTreeRoot(dir: string): string | undefined {
  const home = os.homedir();
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    if (current === home || path.dirname(current) === current) return undefined;
    // An empty .git directory in a shared parent must not combine unrelated
    // vaults. Linked worktrees and submodules use a gitdir file instead.
    const marker = path.join(current, ".git");
    const stat = fs.statSync(marker, { throwIfNoEntry: false });
    if (stat?.isDirectory() && fs.existsSync(path.join(marker, "HEAD"))) return current;
    if (stat?.isFile() && stat.size <= 4096) {
      const gitDir = /^gitdir: (.+)$/.exec(fs.readFileSync(marker, "utf8").trimEnd())?.[1];
      if (gitDir && fs.existsSync(path.resolve(current, gitDir, "HEAD"))) return current;
    }
  }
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
      fs.writeFileSync(gitignorePath, ".kolv/index.sqlite*\n.kolv/telemetry.jsonl\n.DS_Store\n.*.tmp-*\n", "utf8");
    }

    // A vault kept inside a project stays part of that project. Creating a
    // repository here would nest one Git repository inside another.
    if (
      config.autoGitCommit &&
      !fs.existsSync(path.join(this.rootDir, ".git")) &&
      !workTreeRoot(path.dirname(this.rootDir))
    ) {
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
        sourceRevision: meta.sourceRevision,
        fileMetrics: meta.fileMetrics,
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
   * Compares sorted wiki/ paths, file identity, timestamps and size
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
        parts.push([path.relative(this.wikiDir, f), st.size, st.mtimeMs, st.ctimeMs, st.ino].join(":"));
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
    writeFileAtomic(filePath, rawMarkdown.trimEnd() + "\n");
    this.reindex();
    if (commitMessage) {
      this.tryGitCommit(commitMessage);
    }
    const page = this.getPage(cleanSlug);
    if (!page) throw new Error(`Failed to reload saved page: ${cleanSlug}`);
    return page;
  }

  search(query: string, limit = 10, state = this.knowledge()): SearchHit[] {
    if (!Number.isFinite(limit) || limit <= 0) return [];
    // Lesson bodies are available through condition-checked recall only.
    const blocked = new Set([...state.blocked, ...state.lessons.map((l) => l.slug)]);
    return this.getDB()
      .search(query, limit + blocked.size)
      .filter((h) => !blocked.has(h.slug))
      .slice(0, limit);
  }

  knowledge(pending?: ReviewProposal[]) {
    this.refreshIfStale();
    const pages = this.listPages();
    const origins = new Set(this.getDB().listSourceOrigins());
    const missing = new Set<string>();
    // Only probe paths previously ingested locally, never arbitrary wiki links.
    for (const page of pages) {
      const snapshot =
        !page.sourceRevision && (page.tags.includes("codebase") || page.tags.includes("module"));
      if (
        !snapshot &&
        page.sources.some(
          (origin) => path.isAbsolute(origin) && origins.has(origin) && !fs.existsSync(origin)
        )
      ) {
        missing.add(page.slug);
      }
    }
    return knowledgeState(pages, pending ?? this.listProposals("pending"), missing, codeRevisions(pages, origins));
  }

  lessonCodeRevision() {
    return codeRevisions(this.listPages(), new Set(this.getDB().listSourceOrigins()));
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
      const ingested = await ingestInput(input, {
        language: isZh ? "zh" : "en",
        sourceCache: this.getDB().sourceCache(options?.force),
      });
      for (const source of ingested) {
        if (source.kind !== "codebase") continue;
        const { coverage } = source.metadata?.codebase as DeepCodebaseAnalysis;
        emit({
          stage: "scan", progress: 14,
          message: `${source.name} — ${formatCodebaseCoverage(coverage, isZh ? "zh" : "en")}`,
          detail: { coverage, source: source.name },
        });
      }
      allSources.push(...ingested);
    }

    let processedSources = 0;
    let skippedSources = 0;
    const proposals: ReviewProposal[] = [];
    const autoMerged: CompileResult["autoMerged"] = [];
    const heldForReview: ReviewProposal[] = [];
    // Sources the configured model could not compile. They are reported, not
    // recorded, so nothing stands in for them and the next run tries again.
    const failedSources: CompileResult["failedSources"] = [];
    const reservedTargets = new Map(existingPages.map((page) => [page.slug, page.sources]));
    const earlier = this.listProposals("pending");
    for (const pending of earlier) {
      if (!reservedTargets.has(pending.targetSlug)) reservedTargets.set(pending.targetSlug, pending.sources);
    }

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

      // A source counts as unchanged only for the same compiler. The provider,
      // the model and the compiler revision each change what a page would say.
      const provider = options?.runtime?.provider ?? config.provider;
      let model: string;
      try {
        model = resolveProviderSettings(config, options?.runtime).model;
      } catch {
        model = options?.runtime?.model ?? config.model ?? "";
      }
      const effectiveHash = createHash("sha256")
        .update(JSON.stringify([source.contentHash, isZh ? "zh" : "en", provider, model, COMPILER_REVISION]))
        .digest("hex");
      const previous = earlier.filter((prior) =>
        prior.compilerRevision && prior.sources.length === 1 && prior.sources[0] === source.origin
      );
      const supersede = (prior: ReviewProposal, replacement: string) => {
        const old = this.getProposal(prior.id);
        if (old?.status === "pending" && !old.supersededBy) {
          old.supersededBy = replacement;
          writeFileAtomic(this.resolveProposalPath(old.id), JSON.stringify(old, null, 2) + "\n");
        }
      };

      // Even a cached empty scan may have pending drafts from an older compiler.
      // Retire those drafts without regenerating pages or invoking the model.
      const analysis = source.metadata?.codebase as DeepCodebaseAnalysis | undefined;
      if (source.kind === "codebase" && analysis?.sourceLocations?.length === 0 &&
          !analysis.fileOnlyPaths?.length && !existingPages.some(page =>
            page.tags.includes(LOCATION_TAG) && page.sources.includes(source.origin))) {
        for (const prior of previous) {
          if (typeof prior.newContent === "string" && parseFrontmatter(prior.newContent).meta.tags?.[0] === LOCATION_TAG) {
            supersede(prior, `scan-${effectiveHash}`);
          }
        }
      }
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

      let degradedReason: string | undefined;
      const candidates = await compileSourceToCandidates(
        source,
        existingPages,
        config,
        options?.runtime,
        emit,
        reservedTargets,
        {
          degraded: (reason) => {
            degradedReason = reason;
          },
        }
      );

      emit({
        stage: "stage",
        message: isZh
          ? `正在暂存 ${candidates.length} 篇编译词条并执行矛盾冲突门禁检查...`
          : `Staging ${candidates.length} compiled proposal(s) & checking contradiction gates...`,
        progress: Math.max(94, Math.min(98, baseProgress + 20)),
      });

      for (const c of candidates) {
        // A local stand-in never replaces a page. It is offered for review
        // only when it creates a page that does not exist yet.
        if (degradedReason && c.action !== "create") continue;
        const proposal = this.stageProposal({
          targetSlug: c.targetSlug,
          title: c.title,
          action: c.action,
          reason: degradedReason
            ? isZh
              ? `⚠ 模型调用失败，这是本地编译器的待审结果（${degradedReason}）`
              : `⚠ The model call failed; this is a local result awaiting review (${degradedReason})`
            : c.reason,
          proposedBy: degradedReason ? "local-heuristic" : provider,
          compilerRevision: effectiveHash,
          newContent: c.newContent,
          contradictions: c.contradictions,
          citations: c.citations,
          sources: c.sources,
        });

        reservedTargets.set(proposal.targetSlug, proposal.sources);
        for (const prior of previous) {
          if (prior.targetSlug === proposal.targetSlug) supersede(prior, proposal.id);
        }

        // Smart Auto-Merge: clean updates merge straight into wiki/ with Git snapshot; contradictions always stop for human review
        if (autoMergeClean && !degradedReason && proposal.contradictions.length === 0) {
          const accepted = this.applyProposal(proposal.id);
          proposals.push(accepted.proposal);
          autoMerged.push({
            proposalId: accepted.proposal.id,
            slug: accepted.page.slug,
            title: accepted.page.title,
            action: accepted.proposal.action,
          });
          existingPages = this.listPages();
        } else {
          proposals.push(proposal);
          heldForReview.push(proposal);
        }
      }

      if (degradedReason) {
        // Nothing is recorded for this source, so the next run asks the model again.
        failedSources.push({ source: source.name, reason: degradedReason });
        continue;
      }
      this.getDB().setSourceHash(source.origin, effectiveHash);
      processedSources++;
    }

    await refreshProjectHistory(this, allSources.filter(s => s.kind === "codebase").map(s => s.origin));

    const failedNote = failedSources.length
      ? isZh
        ? ` ${failedSources.length} 个源因模型调用失败未编译，下次运行重试。`
        : ` ${failedSources.length} source(s) were not compiled because the model call failed; they are retried next run.`
      : "";
    const doneMsg = (
      autoMergeClean
        ? isZh
          ? `编译完成：自动合入 ${autoMerged.length} 篇无冲突百科，拦截 ${heldForReview.length} 处矛盾待审（跳过 ${skippedSources} 个未变更源）。`
          : `Compilation complete: ${autoMerged.length} clean page(s) auto-merged, ${heldForReview.length} contradiction(s) held for review (${skippedSources} unchanged skipped).`
        : isZh
          ? `编译完成：已暂存 ${proposals.length} 条提案至 Diff 审核箱（跳过 ${skippedSources} 个未变更源）。`
          : `Compilation complete: ${proposals.length} proposal(s) staged in Review Inbox (${skippedSources} unchanged skipped).`
    ) + failedNote;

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
        failedSources: failedSources.length,
      },
    });

    return { processedSources, skippedSources, proposals, autoMerged, heldForReview, failedSources };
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
    learningKey?: string;
    compilerRevision?: string;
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
    const existing = this.getPage(slug);
    const oldContent = existing?.rawMarkdown ?? "";
    const diff = computeLineDiff(oldContent, params.newContent);
    const contradictions = [
      ...(params.contradictions ?? []),
      ...statusConflicts(slug, params.newContent, this.listPages()),
    ];
    if (existing && matchesCompiledMarkdown(params.newContent) && !matchesCompiledMarkdown(oldContent)) {
      contradictions.push({
        id: `local-edits-${slug}`,
        severity: "high",
        existingClaim: "The current page has local edits or no recorded compiler fingerprint.",
        newClaim: "The generated update would replace the current page.",
        sourceRef: slug,
        explanation: "Review and preserve any manual changes before accepting this update.",
      });
    }

    const proposal: ReviewProposal = {
      compilerRevision: params.compilerRevision,
      id: params.learningKey ? "learn-" + params.learningKey : `prop-${randomUUID().slice(0, 8)}`,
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
      contradictions,
      citations: params.citations ?? extractCitations(params.newContent),
      sources: params.sources ?? [],
    };

    writeFileAtomic(
      this.resolveProposalPath(proposal.id),
      JSON.stringify(proposal, null, 2) + "\n",
      !!params.learningKey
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
    // Agent-authored bodies no longer carry the compiler's source-line section.
    const mergedTags = Array.from(new Set([...(existing?.tags ?? []), ...incomingTags]))
      .filter((t) => t !== "kolv-evidence")
      .slice(0, 32);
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
        if (normalized.supersededBy) continue;
        if (
          normalized.status === "pending" &&
          (!status || status === "pending") &&
          typeof normalized.newContent === "string"
        ) {
          // A different source may have been approved since this draft was
          // staged. Recheck before displaying it or trusting it in a pack.
          normalized.contradictions = [
            ...normalized.contradictions.filter((c) => !c.id?.startsWith("state-")),
            ...statusConflicts(normalized.targetSlug, normalized.newContent, this.listPages()),
          ];
        }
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
    options?: { force?: boolean; onlySafe?: boolean }
  ) {
    const result = this.applyProposal(id, editedContent, options);
    if (result.page.tags.includes(LOCATION_TAG)) void refreshProjectHistory(this, result.page.sources);
    return result;
  }

  private applyProposal(
    id: string,
    editedContent?: string,
    options?: { force?: boolean; onlySafe?: boolean }
  ): { proposal: ReviewProposal; page: WikiPage } {
    this.refreshIfStale();
    const file = this.resolveProposalPath(id);
    if (!fs.existsSync(file)) throw new Error(`Proposal not found: ${id}`);
    const proposal = JSON.parse(fs.readFileSync(file, "utf8")) as ReviewProposal;

    if (proposal.supersededBy) throw new Error("Stale proposal replaced by " + proposal.supersededBy);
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
    if (proposal.id.startsWith("learn-") && options?.onlySafe)
      throw new Error("Review test lessons individually.");
    if (options?.onlySafe && statusConflicts(proposal.targetSlug, finalContent, this.listPages()).length) {
      throw new Error("A newly accepted source disagrees. Review this proposal separately.");
    }
    if (
      [proposal.newContent, finalContent].some((raw) =>
        parseFrontmatter(raw).meta.tags?.includes("kolv-lesson")
      )
    ) {
      checkLesson(finalContent, proposal.targetSlug, this.listPages(), this.knowledge().blocked,
        this.lessonCodeRevision(), proposal.newContent, proposal.id.startsWith("learn-"));
    }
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
    const state = this.knowledge();
    const report = recall(state, question);
    const lines = knowledgeLines(
      report,
      runtime?.language === "zh" || (!runtime?.language && /\p{Script=Han}/u.test(question))
    );
    if (lines.length) {
      const sources = new Set([
        ...report.topics.flatMap((t) => t.evidence.map((e) => e.slug)),
        ...report.lessons.map((l) => l.slug),
        ...report.lessons.flatMap((l) => l.learnedAliases?.map((t) => t.slug) ?? []),
      ]);
      const referenced = this.listPages().filter((p) => sources.has(p.slug));
      return {
        answer: lines.join("\n\n"),
        providerUsed: "local-heuristic",
        referencedPages: referenced.map(({ slug, title, category }) => ({ slug, title, category })),
        citations: referenced
          .filter((p) => !state.blocked.has(p.slug))
          .map((p, i) => ({
            id: String(i + 1),
            source: p.title,
            location: "wiki/" + p.slug + ".md",
            excerpt: lines.filter((line) => line.includes("[[" + p.slug + "]]")).join("\n"),
          }))
          .filter((c) => c.excerpt),
      };
    }
    const allVaultPages = this.listPages().filter((p) => !p.tags.includes("kolv-lesson") && !state.blocked.has(p.slug));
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
      .filter((p): p is WikiPage => !!p && !p.tags.includes("kolv-lesson") && !state.blocked.has(p.slug))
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
