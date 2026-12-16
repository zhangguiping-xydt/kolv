import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { FileFacts, SourceCache } from "./source-calls.js";
import type { KolvConfig, SearchHit, WikiPage } from "./types.js";
import {
  computeLocalSemanticVector,
  cosineSimilarity,
  embedText,
  LOCAL_EMBEDDING_MODEL,
  resolveEmbeddingConfig,
  tokenizeMixed,
  type EmbeddingRuntime,
} from "./embeddings.js";

function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * Single canonical text representation for embedding & content hashing across rebuild(),
 * syncSemanticEmbeddings(), and fallback local-vector scoring so cached neural embeddings
 * are never invalidated by template drift.
 */
function buildPageEmbedText(page: {
  title: string;
  summary: string;
  tags: string[];
  body: string;
}): string {
  return `${page.title}\n${page.summary}\nTags: ${page.tags.join(", ")}\n\n${page.body}`;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, "\\$&");
}

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 10;
  if (limit <= 0) return 0;
  return Math.min(100, Math.floor(limit));
}

export class KolvIndexDB {
  private db: DatabaseSync;
  private readonly hasFts5: boolean;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    try {
      // Even the first module probe can contend with WAL recovery when
      // watch, CLI and MCP processes open the same vault simultaneously.
      this.db.exec("PRAGMA busy_timeout = 5000");
      this.hasFts5 = Boolean(this.db.prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'").get());
      this.initSchema();
    } catch (err) {
      try {
        this.db.close();
      } catch {
        // ignore close failure
      }
      throw err;
    }
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pages (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        summary TEXT NOT NULL,
        body TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        citation_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS page_vectors_v2 (
        slug TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        dim INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        vector_blob BLOB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS edges (
        source TEXT NOT NULL,
        target TEXT NOT NULL,
        weight INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (source, target)
      );

      CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target);

      CREATE TABLE IF NOT EXISTS source_hashes (
        origin TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        compiled_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS source_files (
        root TEXT NOT NULL, file TEXT NOT NULL, digest TEXT NOT NULL, facts TEXT NOT NULL,
        PRIMARY KEY (root,file)
      );
    `);
    if (this.hasFts5) {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
          slug UNINDEXED, title, category, tags, summary, body, tokenize = 'unicode61'
        );
      `);
    }
  }

  rebuild(pages: WikiPage[]): void {
    let inTx = false;
    this.db.exec("BEGIN IMMEDIATE");
    inTx = true;
    try {
      // Reopening a vault and accepting a single proposal should leave the
      // other FTS rows untouched. Edges can change on either endpoint.
      const validSlugs = new Set(pages.map((p) => p.slug));
      const stored = new Set(this.db.prepare("SELECT slug FROM pages").all().map(r => String(r.slug)));
      const indexed = this.hasFts5
        ? new Set(this.db.prepare("SELECT slug FROM pages_fts").all().map(r => String(r.slug)))
        : undefined;
      const remove = this.db.prepare("DELETE FROM pages WHERE slug = ?");
      const removeFts = this.hasFts5 ? this.db.prepare("DELETE FROM pages_fts WHERE slug = ?") : undefined;
      for (const slug of stored) if (!validSlugs.has(slug)) remove.run(slug);
      if (indexed) for (const slug of indexed) if (!validSlugs.has(slug)) removeFts!.run(slug);
      this.db.exec("DELETE FROM edges;");

      const insertPage = this.db.prepare(`
        INSERT INTO pages (slug, title, category, tags_json, summary, body, updated_at, citation_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          title=excluded.title, category=excluded.category, tags_json=excluded.tags_json,
          summary=excluded.summary, body=excluded.body, updated_at=excluded.updated_at,
          citation_count=excluded.citation_count
        WHERE (title,category,tags_json,summary,body,updated_at,citation_count) IS NOT
          (excluded.title,excluded.category,excluded.tags_json,excluded.summary,excluded.body,
           excluded.updated_at,excluded.citation_count)
      `);
      const insertFts = this.hasFts5 ? this.db.prepare(`
        INSERT INTO pages_fts (slug, title, category, tags, summary, body)
        VALUES (?, ?, ?, ?, ?, ?)
      `) : undefined;
      const getExistingVec = this.db.prepare(`
        SELECT model, content_hash FROM page_vectors_v2 WHERE slug = ?
      `);
      const upsertVec = this.db.prepare(`
        INSERT OR REPLACE INTO page_vectors_v2 (slug, model, dim, content_hash, vector_blob)
        VALUES (?, ?, ?, ?, ?)
      `);
      const insertEdge = this.db.prepare(`
        INSERT OR REPLACE INTO edges (source, target, weight)
        VALUES (?, ?, ?)
      `);

      for (const page of pages) {
        const { changes } = insertPage.run(
          page.slug,
          page.title,
          page.category,
          JSON.stringify(page.tags),
          page.summary,
          page.body,
          page.updatedAt,
          page.citations.length
        );
        if (insertFts && (changes || !indexed?.has(page.slug))) {
          if (indexed?.has(page.slug)) removeFts!.run(page.slug);
          insertFts.run(page.slug, page.title, page.category, page.tags.join(" "), page.summary, page.body);
        }

        const textForEmbed = buildPageEmbedText(page);
        const hash = contentHash(textForEmbed);
        const existing = getExistingVec.get(page.slug) as { model?: string; content_hash?: string } | undefined;

        // Preserve cached neural embeddings whenever canonical content_hash is unchanged;
        // refresh local vectors if content changed or local hash algorithm version bumped.
        const isOutdatedLocal =
          existing?.model?.startsWith("local-hybrid") && existing.model !== LOCAL_EMBEDDING_MODEL;
        if (!existing || existing.content_hash !== hash || isOutdatedLocal) {
          const vec = computeLocalSemanticVector(textForEmbed);
          const blob = new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
          upsertVec.run(page.slug, LOCAL_EMBEDDING_MODEL, vec.length, hash, blob);
        }

        for (const target of page.links) {
          if (target !== page.slug && validSlugs.has(target)) {
            insertEdge.run(page.slug, target, 1);
          }
        }
      }

      // Prune vectors for deleted pages
      const storedSlugs = this.db.prepare("SELECT slug FROM page_vectors_v2").all() as Array<{ slug: string }>;
      const delVec = this.db.prepare("DELETE FROM page_vectors_v2 WHERE slug = ?");
      for (const row of storedSlugs) {
        if (!validSlugs.has(row.slug)) delVec.run(row.slug);
      }

      this.db.exec("COMMIT");
      inTx = false;
    } catch (err) {
      if (inTx) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          // do not mask original error
        }
      }
      throw err;
    }
  }

  /**
   * Incrementally upgrades stored page vectors to real neural embeddings (OpenAI / Gemini / Ollama)
   * when configured, skipping pages whose hash + exact model already match.
   */
  async syncSemanticEmbeddings(
    pages: WikiPage[],
    config?: Partial<KolvConfig>,
    runtime?: EmbeddingRuntime
  ): Promise<{ embedded: number; cached: number; model: string }> {
    const resolved = resolveEmbeddingConfig(config, runtime);
    const targetFullModel = resolved.fullModel;
    const wantsNeural = resolved.provider !== "local-hybrid";

    const getRow = this.db.prepare("SELECT model, content_hash FROM page_vectors_v2 WHERE slug = ?");
    const upsertVec = this.db.prepare(`
      INSERT OR REPLACE INTO page_vectors_v2 (slug, model, dim, content_hash, vector_blob)
      VALUES (?, ?, ?, ?, ?)
    `);

    let embedded = 0;
    let cached = 0;
    let activeModel = targetFullModel;

    for (const page of pages) {
      const textForEmbed = buildPageEmbedText(page);
      const hash = contentHash(textForEmbed);
      const existing = getRow.get(page.slug) as { model?: string; content_hash?: string } | undefined;

      if (existing && existing.content_hash === hash && existing.model === targetFullModel) {
        cached++;
        activeModel = existing.model;
        continue;
      }

      const res = await embedText(textForEmbed, config, runtime);
      if (wantsNeural && !res.isNeural) {
        // Circuit breaker: neural provider failed/unavailable — stop retrying remaining pages
        // and preserve any previously cached vectors rather than overwriting them with fallback.
        activeModel = LOCAL_EMBEDDING_MODEL;
        break;
      }

      const blob = new Uint8Array(res.vector.buffer, res.vector.byteOffset, res.vector.byteLength);
      upsertVec.run(page.slug, res.model, res.dim, hash, blob);
      activeModel = res.model;
      embedded++;
    }

    return { embedded, cached, model: activeModel };
  }

  search(query: string, limit = 10): SearchHit[] {
    const qVec = computeLocalSemanticVector(query);
    return this.runHybridFusion(query, qVec, LOCAL_EMBEDDING_MODEL, limit);
  }

  async searchHybrid(
    query: string,
    limit = 10,
    config?: Partial<KolvConfig>,
    runtime?: EmbeddingRuntime,
    pages?: WikiPage[]
  ): Promise<{ hits: SearchHit[]; embeddingModel: string }> {
    const resolved = resolveEmbeddingConfig(config, runtime);
    if (pages && resolved.provider !== "local-hybrid") {
      await this.syncSemanticEmbeddings(pages, config, runtime);
    }
    const qEmbed = await embedText(query, config, runtime);
    const hits = this.runHybridFusion(query, qEmbed.vector, qEmbed.model, limit);
    return { hits, embeddingModel: qEmbed.model };
  }

  private runHybridFusion(query: string, qVec: Float32Array, qModel: string, limit: number): SearchHit[] {
    const safeLimit = normalizeLimit(limit);
    if (safeLimit === 0) return [];

    // Only dump recent pages when the user explicitly sent an empty browse query
    if (query.trim().length === 0) {
      const rows = this.db
        .prepare("SELECT slug, title, category, tags_json, summary FROM pages ORDER BY updated_at DESC LIMIT ?")
        .all(safeLimit) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        slug: String(r.slug),
        title: String(r.title),
        category: String(r.category),
        summary: String(r.summary),
        snippet: String(r.summary),
        score: 1,
        tags: JSON.parse(String(r.tags_json || "[]")) as string[],
        matchMode: "lexical",
        embeddingModel: qModel,
      }));
    }

    const cleaned = tokenizeMixed(query);
    if (cleaned.length === 0) return [];

    const candidateCap = Math.max(30, safeLimit * 3);

    // 1. Lexical ranking (SQLite FTS5 BM25 + CJK bigram substring boost)
    const lexicalRank = new Map<string, { rank: number; snippet: string }>();
    const ftsTerms = new Set<string>();
    const cjkBigramSet = new Set<string>();
    const cjkSingleSet = new Set<string>();

    for (const tok of cleaned) {
      if (ftsTerms.size < 32) ftsTerms.add(tok);
      if (/^[\u4e00-\u9fff]$/.test(tok) && cjkSingleSet.size < 8) {
        cjkSingleSet.add(tok);
      } else if (/[\u4e00-\u9fff]{2,}/.test(tok)) {
        for (let i = 0; i < tok.length - 1; i++) {
          const bi = tok.slice(i, i + 2);
          if (/^[\u4e00-\u9fff]{2}$/.test(bi)) {
            if (ftsTerms.size < 32) ftsTerms.add(bi);
            if (cjkBigramSet.size < 16) cjkBigramSet.add(bi);
          }
        }
      }
    }

    const ftsQuery = Array.from(ftsTerms)
      .map((t) => `"${t.replace(/"/g, '""')}"*`)
      .join(" OR ");
    try {
      const ftsRows = this.hasFts5 ? this.db
        .prepare(`
          SELECT
            pages_fts.slug AS slug,
            snippet(pages_fts, 5, '<mark>', '</mark>', '...', 24) AS snippet,
            bm25(pages_fts, 1.0, 6.0, 2.0, 3.0, 4.0, 1.5) AS bm25_score
          FROM pages_fts
          WHERE pages_fts MATCH ?
          ORDER BY bm25_score ASC
          LIMIT ?
        `)
        .all(ftsQuery, candidateCap) as Array<Record<string, unknown>> : [];

      ftsRows.forEach((r, idx) => {
        lexicalRank.set(String(r.slug), { rank: idx + 1, snippet: String(r.snippet || "") });
      });
    } catch {
      // ignore malformed FTS query
    }

    // Substring match for CJK bigrams/singles (and special tech tokens like c++/c#)
    // because SQLite unicode61 does not segment Chinese phrases or index punctuation tokens.
    const cjkHitBonus = new Map<string, number>();
    const likeTerms = !this.hasFts5
      ? Array.from(ftsTerms)
      : cjkBigramSet.size > 0
        ? Array.from(cjkBigramSet)
        : [...cjkSingleSet, ...cleaned.filter((term) => /[+#]/.test(term)).slice(0, 4)];

    if (likeTerms.length > 0) {
      const likeStmt = this.db.prepare(
        "SELECT slug FROM pages WHERE title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\' OR tags_json LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'"
      );
      for (const term of likeTerms) {
        const pat = `%${escapeLike(term)}%`;
        const rows = likeStmt.all(pat, pat, pat, pat) as Array<{ slug: string }>;
        for (const r of rows) {
          cjkHitBonus.set(r.slug, (cjkHitBonus.get(r.slug) ?? 0) + 1);
        }
      }
    }

    // 2. Semantic Vector ranking (cosine similarity against stored embeddings)
    const vecRows = this.db
      .prepare(`
        SELECT p.slug, p.title, p.category, p.tags_json, p.summary, p.body, v.model, v.dim, v.vector_blob
        FROM pages p
        LEFT JOIN page_vectors_v2 v ON v.slug = p.slug
      `)
      .all() as Array<Record<string, unknown>>;

    const pageMeta = new Map<
      string,
      { title: string; category: string; tags: string[]; summary: string }
    >();
    const vecScored: Array<{ slug: string; sim: number; model: string }> = [];

    for (const r of vecRows) {
      const slug = String(r.slug);
      const tags = JSON.parse(String(r.tags_json || "[]")) as string[];
      const title = String(r.title);
      const summary = String(r.summary);
      pageMeta.set(slug, {
        title,
        category: String(r.category),
        tags,
        summary,
      });

      let pVec: Float32Array;
      let model = String(r.model || LOCAL_EMBEDDING_MODEL);
      const rawBlob = r.vector_blob;
      const expectedBytes = qVec.length * 4;

      if (
        rawBlob instanceof Uint8Array &&
        model === qModel &&
        Number(r.dim) === qVec.length &&
        rawBlob.byteLength === expectedBytes
      ) {
        const aligned = new Uint8Array(rawBlob.byteLength);
        aligned.set(rawBlob);
        pVec = new Float32Array(aligned.buffer);
      } else if (qModel === LOCAL_EMBEDDING_MODEL) {
        pVec = computeLocalSemanticVector(
          buildPageEmbedText({ title, summary, tags, body: String(r.body || "") })
        );
        model = LOCAL_EMBEDDING_MODEL;
      } else {
        continue;
      }

      const sim = cosineSimilarity(qVec, pVec);
      if (sim > 0.16) {
        vecScored.push({ slug, sim, model });
      }
    }

    vecScored.sort((a, b) => b.sim - a.sim);
    const vectorRank = new Map<string, { rank: number; sim: number; model: string }>();
    vecScored.slice(0, candidateCap).forEach((item, idx) => {
      vectorRank.set(item.slug, { rank: idx + 1, sim: item.sim, model: item.model });
    });

    // 3. Reciprocal Rank Fusion (RRF, k = 60)
    const K = 60;
    const isLocalHashVec = qModel === LOCAL_EMBEDDING_MODEL;
    const lexWeight = isLocalHashVec ? 1.35 : 1.15;
    const vecWeight = isLocalHashVec ? 0.72 : 1.1;
    const simWeight = isLocalHashVec ? 0.004 : 0.006;

    // Specific Latin/ASCII identifiers (e.g. "openclaw", "sqlite", "mcp") that match slug/title directly
    const latinEntities = cleaned.filter((t) => /^[a-z0-9][a-z0-9._+#-]{2,}$/.test(t));

    const allSlugs = new Set<string>([
      ...lexicalRank.keys(),
      ...vectorRank.keys(),
      ...cjkHitBonus.keys(),
    ]);
    const fused: SearchHit[] = [];

    for (const slug of allSlugs) {
      const meta = pageMeta.get(slug);
      if (!meta) continue;
      const lex = lexicalRank.get(slug);
      const vec = vectorRank.get(slug);
      const cjkHits = cjkHitBonus.get(slug) ?? 0;
      const cjkBonus =
        cjkHits > 0 && likeTerms.length > 0
          ? Math.min(0.018, (cjkHits / likeTerms.length) * 0.018)
          : 0;

      let entityBonus = 0;
      if (latinEntities.length > 0) {
        const slugLower = slug.toLowerCase();
        const titleLower = meta.title.toLowerCase();
        let matchedEntities = 0;
        for (const ent of latinEntities) {
          if (slugLower.includes(ent) || titleLower.includes(ent)) {
            matchedEntities++;
          }
        }
        if (matchedEntities > 0) {
          entityBonus = Math.min(0.01, (matchedEntities / latinEntities.length) * 0.01);
        }
      }

      const rrfScore =
        (lex ? lexWeight / (K + lex.rank) : 0) +
        (vec ? vecWeight / (K + vec.rank) + vec.sim * simWeight : 0) +
        cjkBonus +
        entityBonus;

      const hasLexical = Boolean(lex) || cjkHits > 0;
      const matchMode: SearchHit["matchMode"] =
        hasLexical && vec ? "hybrid" : hasLexical ? "lexical" : "vector";

      fused.push({
        slug,
        title: meta.title,
        category: meta.category,
        summary: meta.summary,
        snippet: lex?.snippet || meta.summary,
        score: Number(rrfScore.toFixed(5)),
        tags: meta.tags,
        matchMode,
        semanticScore: vec ? Number(vec.sim.toFixed(3)) : undefined,
        embeddingModel: vec?.model ?? qModel,
      });
    }

    fused.sort((a, b) => b.score - a.score);
    return fused.slice(0, safeLimit);
  }

  getNeighbors(slug: string, depth = 1): { slugs: string[]; edges: Array<{ source: string; target: string }> } {
    const exists = this.db.prepare("SELECT 1 FROM pages WHERE slug = ?").get(slug);
    if (!exists) return { slugs: [], edges: [] };

    const safeDepth = Math.max(0, Math.min(5, Math.floor(Number(depth) || 0)));
    const visited = new Set<string>([slug]);
    let frontier = new Set<string>([slug]);
    const collectedEdges: Array<{ source: string; target: string }> = [];
    const seenEdges = new Set<string>();

    const stmt = this.db.prepare("SELECT source, target FROM edges WHERE source = ? OR target = ?");

    for (let d = 0; d < safeDepth; d++) {
      const next = new Set<string>();
      for (const node of frontier) {
        const rows = stmt.all(node, node) as Array<{ source: string; target: string }>;
        for (const row of rows) {
          const edgeKey = `${row.source}->${row.target}`;
          if (!seenEdges.has(edgeKey)) {
            seenEdges.add(edgeKey);
            collectedEdges.push(row);
          }
          if (!visited.has(row.source)) {
            visited.add(row.source);
            next.add(row.source);
          }
          if (!visited.has(row.target)) {
            visited.add(row.target);
            next.add(row.target);
          }
        }
      }
      frontier = next;
      if (frontier.size === 0) break;
    }

    return { slugs: Array.from(visited), edges: collectedEdges };
  }

  sourceCache(force = false): SourceCache {
    const db = this.db;
    const pending = new Map<string, Map<string, [string, string]>>();
    const read = this.db.prepare("SELECT facts FROM source_files WHERE root=? AND file=? AND digest=?");
    const write = this.db.prepare("INSERT OR REPLACE INTO source_files VALUES (?,?,?,?)");
    const all = this.db.prepare("SELECT file FROM source_files WHERE root=?");
    const remove = this.db.prepare("DELETE FROM source_files WHERE root=? AND file=?");
    return {
      load(root, file, digest) {
        if (force) return;
        const row = read.get(root, file, digest);
        if (typeof row?.facts !== "string") return;
        try {
          const f = JSON.parse(row.facts) as FileFacts;
          if (
            Array.isArray(f.rows) &&
            f.rows.length <= 256 &&
            f.rows.every((row) => typeof row === "string") &&
            Array.isArray(f.imports) && f.imports.every((m) => typeof m === "string") &&
            Array.isArray(f.calls) &&
            f.calls.length <= 4096 &&
            f.calls.every(
              (c) =>
                typeof c?.module === "string" &&
                typeof c.name === "string" &&
                Number.isInteger(c.from) &&
                Number.isInteger(c.line),
            ) &&
            Array.isArray(f.exports)
          )
            return f;
        } catch {
          /* reparse an unreadable cache entry */
        }
      },
      save(root, file, digest, facts) {
        if (!pending.has(root)) pending.set(root, new Map());
        pending.get(root)!.set(file, [digest, JSON.stringify(facts)]);
      },
      prune(root, files) {
        const stale = all.all(root).filter(({ file }) => typeof file === "string" && !files.has(file));
        const changes = pending.get(root);
        if (!changes && !stale.length) return;
        db.exec("BEGIN IMMEDIATE");
        try {
          for (const [file, [digest, facts]] of changes ?? []) write.run(root, file, digest, facts);
          for (const { file } of stale) remove.run(root, file);
          db.exec("COMMIT");
          pending.delete(root);
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    };
  }

  getSourceHash(origin: string): string | null {
    const row = this.db
      .prepare("SELECT content_hash FROM source_hashes WHERE origin = ?")
      .get(origin) as { content_hash?: string } | undefined;
    return row?.content_hash ?? null;
  }

  setSourceHash(origin: string, contentHash: string): void {
    this.db
      .prepare("INSERT OR REPLACE INTO source_hashes (origin, content_hash, compiled_at) VALUES (?, ?, ?)")
      .run(origin, contentHash, new Date().toISOString());
  }

  listSourceOrigins(): string[] {
    const rows = this.db.prepare("SELECT origin FROM source_hashes").all() as Array<{ origin?: string }>;
    return rows.map((r) => r.origin).filter((v): v is string => typeof v === "string" && v.length > 0);
  }

  close(): void {
    this.db.close();
  }
}
