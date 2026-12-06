import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { KolvConfig, SearchHit, WikiPage } from "./types.js";
import {
  computeLocalSemanticVector,
  cosineSimilarity,
  embedText,
  tokenizeMixed,
  type EmbeddingRuntime,
} from "./embeddings.js";

function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export class KolvIndexDB {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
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

      CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
        slug UNINDEXED,
        title,
        category,
        tags,
        summary,
        body,
        tokenize = 'unicode61'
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

      CREATE TABLE IF NOT EXISTS source_hashes (
        origin TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        compiled_at TEXT NOT NULL
      );
    `);
  }

  rebuild(pages: WikiPage[]): void {
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM pages; DELETE FROM pages_fts; DELETE FROM edges;");

      const insertPage = this.db.prepare(`
        INSERT INTO pages (slug, title, category, tags_json, summary, body, updated_at, citation_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertFts = this.db.prepare(`
        INSERT INTO pages_fts (slug, title, category, tags, summary, body)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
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

      const validSlugs = new Set(pages.map((p) => p.slug));

      for (const page of pages) {
        insertPage.run(
          page.slug,
          page.title,
          page.category,
          JSON.stringify(page.tags),
          page.summary,
          page.body,
          page.updatedAt,
          page.citations.length
        );
        insertFts.run(
          page.slug,
          page.title,
          page.category,
          page.tags.join(" "),
          page.summary,
          page.body
        );

        const textForEmbed = `${page.title} ${page.title} ${page.tags.join(" ")} ${page.summary} ${page.body}`;
        const hash = contentHash(textForEmbed);
        const existing = getExistingVec.get(page.slug) as { model?: string; content_hash?: string } | undefined;

        // Preserve cached neural embedding if page content hasn't changed; otherwise write fresh local 384d vector
        if (!existing || existing.content_hash !== hash) {
          const vec = computeLocalSemanticVector(textForEmbed);
          const blob = new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
          upsertVec.run(page.slug, "local-hybrid-384d", vec.length, hash, blob);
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
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /**
   * Incrementally upgrades stored page vectors to real neural embeddings (OpenAI / Gemini / Ollama)
   * when configured, skipping pages whose hash + model already match.
   */
  async syncSemanticEmbeddings(
    pages: WikiPage[],
    config?: Partial<KolvConfig>,
    runtime?: EmbeddingRuntime
  ): Promise<{ embedded: number; cached: number; model: string }> {
    const getRow = this.db.prepare("SELECT model, content_hash FROM page_vectors_v2 WHERE slug = ?");
    const upsertVec = this.db.prepare(`
      INSERT OR REPLACE INTO page_vectors_v2 (slug, model, dim, content_hash, vector_blob)
      VALUES (?, ?, ?, ?, ?)
    `);

    let embedded = 0;
    let cached = 0;
    let activeModel = "local-hybrid-384d";

    for (const page of pages) {
      const textForEmbed = `${page.title}\n${page.summary}\nTags: ${page.tags.join(", ")}\n\n${page.body}`;
      const hash = contentHash(textForEmbed);
      const existing = getRow.get(page.slug) as { model?: string; content_hash?: string } | undefined;

      // Probe target embedding provider once for pages needing sync
      const desiredPrefix =
        runtime?.provider && runtime.provider !== "local-hybrid"
          ? `${runtime.provider}:`
          : config?.embeddingProvider && config.embeddingProvider !== "local-hybrid"
            ? `${config.embeddingProvider}:`
            : "local-hybrid";

      if (existing && existing.content_hash === hash && existing.model?.startsWith(desiredPrefix)) {
        cached++;
        activeModel = existing.model;
        continue;
      }

      const res = await embedText(textForEmbed, config, runtime);
      const blob = new Uint8Array(res.vector.buffer, res.vector.byteOffset, res.vector.byteLength);
      upsertVec.run(page.slug, res.model, res.dim, hash, blob);
      activeModel = res.model;
      embedded++;
    }

    return { embedded, cached, model: activeModel };
  }

  search(query: string, limit = 10): SearchHit[] {
    const qVec = computeLocalSemanticVector(query);
    return this.runHybridFusion(query, qVec, "local-hybrid-384d", limit);
  }

  async searchHybrid(
    query: string,
    limit = 10,
    config?: Partial<KolvConfig>,
    runtime?: EmbeddingRuntime,
    pages?: WikiPage[]
  ): Promise<{ hits: SearchHit[]; embeddingModel: string }> {
    if (pages && (runtime?.provider || config?.embeddingProvider)) {
      await this.syncSemanticEmbeddings(pages, config, runtime);
    }
    const qEmbed = await embedText(query, config, runtime);
    const hits = this.runHybridFusion(query, qEmbed.vector, qEmbed.model, limit);
    return { hits, embeddingModel: qEmbed.model };
  }

  private runHybridFusion(query: string, qVec: Float32Array, qModel: string, limit: number): SearchHit[] {
    const cleaned = tokenizeMixed(query);

    if (cleaned.length === 0) {
      const rows = this.db
        .prepare("SELECT slug, title, category, tags_json, summary FROM pages ORDER BY updated_at DESC LIMIT ?")
        .all(limit) as Array<Record<string, unknown>>;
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

    // 1. Lexical ranking (SQLite FTS5 BM25 + CJK bigram substring boost)
    const lexicalRank = new Map<string, { rank: number; snippet: string }>();
    const ftsTerms = new Set<string>();
    const cjkBigrams: string[] = [];
    for (const tok of cleaned) {
      ftsTerms.add(tok);
      if (/[\u4e00-\u9fff]{2,}/.test(tok)) {
        for (let i = 0; i < tok.length - 1; i++) {
          const bi = tok.slice(i, i + 2);
          ftsTerms.add(bi);
          cjkBigrams.push(bi);
        }
      }
    }
    const ftsQuery = Array.from(ftsTerms).map((t) => `"${t}"*`).join(" OR ");
    try {
      const ftsRows = this.db
        .prepare(`
          SELECT
            pages_fts.slug AS slug,
            snippet(pages_fts, 5, '<mark>', '</mark>', '...', 24) AS snippet,
            bm25(pages_fts, 1.0, 6.0, 2.0, 3.0, 4.0, 1.5) AS bm25_score
          FROM pages_fts
          WHERE pages_fts MATCH ?
          ORDER BY bm25_score ASC
          LIMIT 30
        `)
        .all(ftsQuery) as Array<Record<string, unknown>>;

      ftsRows.forEach((r, idx) => {
        lexicalRank.set(String(r.slug), { rank: idx + 1, snippet: String(r.snippet || "") });
      });
    } catch {
      // ignore malformed FTS query
    }

    // Boost exact Chinese bigram hits inside title/body (SQLite unicode61 doesn't segment Chinese words)
    const cjkHitBonus = new Map<string, number>();
    if (cjkBigrams.length > 0) {
      const likeStmt = this.db.prepare("SELECT slug FROM pages WHERE title LIKE ? OR body LIKE ?");
      for (const bi of cjkBigrams) {
        const pat = `%${bi}%`;
        const rows = likeStmt.all(pat, pat) as Array<{ slug: string }>;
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
      pageMeta.set(slug, {
        title: String(r.title),
        category: String(r.category),
        tags: JSON.parse(String(r.tags_json || "[]")) as string[],
        summary: String(r.summary),
      });

      let pVec: Float32Array;
      let model = String(r.model || "local-hybrid-384d");
      if (r.vector_blob && Number(r.dim) === qVec.length) {
        const rawBlob = r.vector_blob as Uint8Array;
        const aligned = new Uint8Array(rawBlob.byteLength);
        aligned.set(rawBlob);
        pVec = new Float32Array(aligned.buffer);
      } else if (qVec.length === 384) {
        pVec = computeLocalSemanticVector(`${r.title} ${r.summary} ${r.body}`);
        model = "local-hybrid-384d";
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
    vecScored.slice(0, 30).forEach((item, idx) => {
      vectorRank.set(item.slug, { rank: idx + 1, sim: item.sim, model: item.model });
    });

    // 3. Reciprocal Rank Fusion (RRF, k = 60)
    const K = 60;
    const allSlugs = new Set<string>([...lexicalRank.keys(), ...vectorRank.keys()]);
    const fused: SearchHit[] = [];

    for (const slug of allSlugs) {
      const meta = pageMeta.get(slug);
      if (!meta) continue;
      const lex = lexicalRank.get(slug);
      const vec = vectorRank.get(slug);
      const cjkBonus = (cjkHitBonus.get(slug) ?? 0) * 0.012;
      const rrfScore =
        (lex ? 1.15 / (K + lex.rank) : 0) +
        (vec ? 1.1 / (K + vec.rank) + vec.sim * 0.02 : 0) +
        cjkBonus;

      const matchMode: SearchHit["matchMode"] =
        lex && vec ? "hybrid" : lex ? "lexical" : "vector";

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
    return fused.slice(0, limit);
  }

  getNeighbors(slug: string, depth = 1): { slugs: string[]; edges: Array<{ source: string; target: string }> } {
    const visited = new Set<string>([slug]);
    let frontier = new Set<string>([slug]);
    const collectedEdges: Array<{ source: string; target: string }> = [];
    const seenEdges = new Set<string>();

    const stmt = this.db.prepare("SELECT source, target FROM edges WHERE source = ? OR target = ?");

    for (let d = 0; d < depth; d++) {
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

  close(): void {
    this.db.close();
  }
}
