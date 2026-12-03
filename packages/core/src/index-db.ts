import { DatabaseSync } from "node:sqlite";
import type { SearchHit, WikiPage } from "./types.js";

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
      }));
    }

    const ftsQuery = cleaned.map((t) => `"${t}"*`).join(" OR ");
    try {
      const rows = this.db
        .prepare(`
          SELECT
            p.slug,
            p.title,
            p.category,
            p.tags_json,
            p.summary,
            snippet(pages_fts, 5, '<mark>', '</mark>', '...', 24) AS snippet,
            bm25(pages_fts, 1.0, 6.0, 2.0, 3.0, 4.0, 1.5) AS rank
          FROM pages_fts
          JOIN pages p ON p.slug = pages_fts.slug
          WHERE pages_fts MATCH ?
          ORDER BY rank ASC
          LIMIT ?
        `)
        .all(ftsQuery, limit) as Array<Record<string, unknown>>;

      if (rows.length > 0) {
        return rows.map((r) => ({
          slug: String(r.slug),
          title: String(r.title),
          category: String(r.category),
          summary: String(r.summary),
          snippet: String(r.snippet || r.summary),
          score: Math.abs(Number(r.rank ?? 1)),
          tags: JSON.parse(String(r.tags_json || "[]")) as string[],
        }));
      }
    } catch {
      // Fall through to LIKE fallback
    }

    const likePattern = `%${query.trim()}%`;
    const fallbackRows = this.db
      .prepare(`
        SELECT slug, title, category, tags_json, summary
        FROM pages
        WHERE title LIKE ? OR summary LIKE ? OR body LIKE ? OR tags_json LIKE ?
        LIMIT ?
      `)
      .all(likePattern, likePattern, likePattern, likePattern, limit) as Array<Record<string, unknown>>;

    return fallbackRows.map((r) => ({
      slug: String(r.slug),
      title: String(r.title),
      category: String(r.category),
      summary: String(r.summary),
      snippet: String(r.summary),
      score: 0.5,
      tags: JSON.parse(String(r.tags_json || "[]")) as string[],
    }));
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
