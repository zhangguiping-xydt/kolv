import { DatabaseSync } from "node:sqlite";
import type { SearchHit, WikiPage } from "./types.js";

const VEC_DIM = 256;

/**
 * Deterministic, zero-dependency local semantic feature hashing (word tokens + char trigrams + CJK bigrams).
 * Enables hybrid FTS5 + cosine vector Reciprocal Rank Fusion (RRF) with zero native C++ binaries.
 */
export function computeLocalVector(text: string): Float32Array {
  const vec = new Float32Array(VEC_DIM);
  const normalized = text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ");
  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);

  for (const token of tokens) {
    // Full token weight (higher)
    addFeature(vec, `w:${token}`, 2.0);
    // Character trigrams for fuzzy English / code identifiers
    if (token.length >= 4 && /^[a-z0-9]+$/.test(token)) {
      for (let i = 0; i <= token.length - 3; i++) {
        addFeature(vec, `t:${token.slice(i, i + 3)}`, 0.75);
      }
    }
    // CJK character unigrams + bigrams for Chinese/Japanese semantic overlap
    if (/[\u4e00-\u9fff]/.test(token)) {
      for (let i = 0; i < token.length; i++) {
        addFeature(vec, `c:${token[i]}`, 1.0);
        if (i + 1 < token.length) {
          addFeature(vec, `b:${token.slice(i, i + 2)}`, 1.8);
        }
      }
    }
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < VEC_DIM; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < VEC_DIM; i++) vec[i] /= norm;
  }
  return vec;
}

function addFeature(vec: Float32Array, feature: string, weight: number): void {
  // FNV-1a 32-bit hash
  let h = 2166136261;
  for (let i = 0; i < feature.length; i++) {
    h ^= feature.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = (h >>> 0) % VEC_DIM;
  const sign = (h & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

function cosineDot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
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

      CREATE TABLE IF NOT EXISTS page_vectors (
        slug TEXT PRIMARY KEY,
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
      this.db.exec("DELETE FROM pages; DELETE FROM pages_fts; DELETE FROM page_vectors; DELETE FROM edges;");

      const insertPage = this.db.prepare(`
        INSERT INTO pages (slug, title, category, tags_json, summary, body, updated_at, citation_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertFts = this.db.prepare(`
        INSERT INTO pages_fts (slug, title, category, tags, summary, body)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const insertVec = this.db.prepare(`
        INSERT INTO page_vectors (slug, vector_blob) VALUES (?, ?)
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

        const vec = computeLocalVector(`${page.title} ${page.title} ${page.tags.join(" ")} ${page.summary} ${page.body}`);
        const blob = new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
        insertVec.run(page.slug, blob);

        for (const target of page.links) {
          if (target !== page.slug && validSlugs.has(target)) {
            insertEdge.run(page.slug, target, 1);
          }
        }
      }

      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /**
   * Hybrid retrieval combining SQLite FTS5 BM25 + Local 256-dim Vector Cosine Similarity via Reciprocal Rank Fusion (RRF).
   */
  search(query: string, limit = 10): SearchHit[] {
    const cleaned = query
      .trim()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .split(/\s+/)
      .filter(Boolean);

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
      }));
    }

    // 1. Lexical ranking (FTS5 BM25)
    const lexicalRank = new Map<string, { rank: number; snippet: string }>();
    const ftsQuery = cleaned.map((t) => `"${t}"*`).join(" OR ");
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

    // 2. Semantic Vector ranking (cosine similarity over SQLite page_vectors)
    const qVec = computeLocalVector(query);
    const vecRows = this.db
      .prepare(`
        SELECT p.slug, p.title, p.category, p.tags_json, p.summary, v.vector_blob
        FROM pages p
        JOIN page_vectors v ON v.slug = p.slug
      `)
      .all() as Array<Record<string, unknown>>;

    const pageMeta = new Map<
      string,
      { title: string; category: string; tags: string[]; summary: string }
    >();
    const vecScored: Array<{ slug: string; sim: number }> = [];

    for (const r of vecRows) {
      const slug = String(r.slug);
      pageMeta.set(slug, {
        title: String(r.title),
        category: String(r.category),
        tags: JSON.parse(String(r.tags_json || "[]")) as string[],
        summary: String(r.summary),
      });
      const rawBlob = r.vector_blob as Uint8Array;
      const aligned = new Uint8Array(rawBlob.byteLength);
      aligned.set(rawBlob);
      const pVec = new Float32Array(aligned.buffer);
      const sim = cosineDot(qVec, pVec);
      if (sim > 0.08) {
        vecScored.push({ slug, sim });
      }
    }

    vecScored.sort((a, b) => b.sim - a.sim);
    const vectorRank = new Map<string, { rank: number; sim: number }>();
    vecScored.slice(0, 30).forEach((item, idx) => {
      vectorRank.set(item.slug, { rank: idx + 1, sim: item.sim });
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
      const rrfScore =
        (lex ? 1.2 / (K + lex.rank) : 0) +
        (vec ? 1.0 / (K + vec.rank) + vec.sim * 0.015 : 0);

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
