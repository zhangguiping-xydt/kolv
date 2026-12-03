import type { Citation, WikiPageMeta } from "./types.js";

export function slugify(input: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || "untitled";
}

export function extractWikiLinks(markdown: string): string[] {
  const links = new Set<string>();
  const regex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    const target = slugify(match[1]);
    if (target) links.add(target);
  }
  return Array.from(links);
}

export function extractCitations(markdown: string): Citation[] {
  const citations: Citation[] = [];
  const sectionMatch = markdown.match(/##\s+Sources(?:\s*&\s*Citations)?\s*\n([\s\S]*?)(?:\n##\s+|$)/i);
  if (!sectionMatch) return citations;

  const lines = sectionMatch[1].split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    // Format: - [^1] Source Name | Location | "Excerpt"
    const structured = line.match(/^[-*]\s+\[\^?([^\]]+)\]\s+([^|]+?)(?:\s*\|\s*([^|]+?))?(?:\s*\|\s*(.+))?$/);
    if (structured) {
      citations.push({
        id: structured[1].trim(),
        source: structured[2].trim(),
        location: (structured[3] ?? "section").trim(),
        excerpt: (structured[4] ?? "").trim().replace(/^["']|["']$/g, ""),
      });
    }
  }
  return citations;
}

export interface ParsedMarkdown {
  meta: Partial<WikiPageMeta>;
  body: string;
}

export function parseFrontmatter(raw: string): ParsedMarkdown {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: raw };
  }

  const yamlBlock = match[1];
  const body = match[2];
  const meta: Record<string, unknown> = {};

  let currentArrayKey: string | null = null;
  for (const rawLine of yamlBlock.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("- ") && currentArrayKey) {
      const arr = (meta[currentArrayKey] as string[]) ?? [];
      arr.push(stripQuotes(line.slice(2).trim()));
      meta[currentArrayKey] = arr;
      continue;
    }

    currentArrayKey = null;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim();

    if (val === "") {
      meta[key] = [];
      currentArrayKey = key;
    } else if (val.startsWith("[") && val.endsWith("]")) {
      const inner = val.slice(1, -1).trim();
      meta[key] = inner
        ? inner.split(",").map((s) => stripQuotes(s.trim())).filter(Boolean)
        : [];
    } else {
      meta[key] = stripQuotes(val);
    }
  }

  return {
    meta: {
      title: typeof meta.title === "string" ? meta.title : undefined,
      category: typeof meta.category === "string" ? meta.category : undefined,
      summary: typeof meta.summary === "string" ? meta.summary : undefined,
      updatedAt: typeof meta.updatedAt === "string" ? meta.updatedAt : undefined,
      tags: Array.isArray(meta.tags) ? (meta.tags as string[]) : [],
      sources: Array.isArray(meta.sources) ? (meta.sources as string[]) : [],
    },
    body,
  };
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function yamlEscape(s: string): string {
  if (/[:#\[\]{}",\n]/.test(s) || s.trim() !== s) {
    return JSON.stringify(s);
  }
  return s;
}

export function serializeMarkdown(meta: WikiPageMeta, body: string): string {
  const lines = [
    "---",
    `title: ${yamlEscape(meta.title)}`,
    `category: ${yamlEscape(meta.category)}`,
    `tags: [${meta.tags.map(yamlEscape).join(", ")}]`,
    `summary: ${yamlEscape(meta.summary)}`,
    `updatedAt: ${yamlEscape(meta.updatedAt)}`,
    `sources: [${meta.sources.map(yamlEscape).join(", ")}]`,
    "---",
    "",
    body.trimStart(),
  ];
  return lines.join("\n").trimEnd() + "\n";
}

export function inferTitleFromBody(body: string, fallbackSlug: string): string {
  const h1 = body.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim();
  return fallbackSlug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
