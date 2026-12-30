import { createHash } from "node:crypto";
import type { Citation, WikiPageMeta } from "./types.js";

const MAX_SLUG_BYTES = 180;

function normalizeSlugRaw(input: string): string {
  const normalized = input
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (!normalized) return "";
  if (Buffer.byteLength(normalized, "utf8") <= MAX_SLUG_BYTES) return normalized;

  const hash = createHash("sha256").update(normalized).digest("hex").slice(0, 8);
  let truncated = "";
  const budget = MAX_SLUG_BYTES - 9; // "-" + 8 hex chars
  for (const ch of normalized) {
    if (Buffer.byteLength(truncated + ch, "utf8") > budget) break;
    truncated += ch;
  }
  truncated = truncated.replace(/-+$/g, "") || "page";
  return `${truncated}-${hash}`;
}

export function slugify(input: string): string {
  return normalizeSlugRaw(input) || "untitled";
}

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (const line of lines) {
    const trimmed = line.trimStart();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed.slice(marker.length).trim() === "") {
        fenceChar = null;
        fenceLen = 0;
        continue;
      }
    }
    if (!fenceChar) out.push(line);
  }
  return out.join("\n");
}

function stripInlineCode(markdown: string): string {
  return markdown.replace(/(`+)[^\r\n]*?\1/g, "");
}

export function extractWikiLinks(markdown: string): string[] {
  const cleaned = stripInlineCode(stripFencedCodeBlocks(markdown));
  const links = new Set<string>();
  // Exclude Obsidian image/file embeds (![[...]]) and disallow newlines inside links
  const regex = /(?<!!)\[\[([^\]|#\r\n]+)(?:#[^\]|\r\n]+)?(?:\|[^\]\r\n]+)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    const target = normalizeSlugRaw(match[1]);
    if (target) links.add(target);
  }
  return Array.from(links);
}

export function extractCitations(markdown: string): Citation[] {
  const citations: Citation[] = [];
  const cleaned = stripFencedCodeBlocks(markdown);
  const lines = cleaned.split(/\r?\n/);
  let inSources = false;

  for (const rawLine of lines) {
    if (/^##\s+(?:Sources(?:\s*&\s*Citations)?|原文溯源引用|引用来源)\s*$/i.test(rawLine.trim())) {
      inSources = true;
      continue;
    }
    if (inSources && /^#{1,2}\s+/.test(rawLine.trim())) {
      break;
    }
    if (!inSources) continue;

    const line = rawLine.trim();
    // Linear O(N) parsing: - [^1] Source Name | Location | "Excerpt"
    const prefix = line.match(/^[-*]\s+\[\^?([^\]]+)\]\s+(.+)$/);
    if (!prefix) continue;

    const id = prefix[1].trim();
    const parts = prefix[2].split("|").map((p) => p.trim());
    const source = parts[0] ?? "";
    if (!source) continue;

    const location = parts.length >= 2 && parts[1] ? parts[1] : "section";
    const excerpt =
      parts.length >= 3
        ? parts
            .slice(2)
            .join(" | ")
            .trim()
            .replace(/^["']|["']$/g, "")
        : "";

    citations.push({ id, source, location, excerpt });
  }
  return citations;
}

export interface ParsedMarkdown {
  meta: Partial<WikiPageMeta>;
  body: string;
}

export function parseFrontmatter(raw: string): ParsedMarkdown {
  const normalizedRaw = raw.startsWith("\uFEFF") ? raw.slice(1) : raw;

  // Handle empty frontmatter: ---\n---\nbody
  const emptyMatch = normalizedRaw.match(/^---\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (emptyMatch) {
    return { meta: {}, body: emptyMatch[1] };
  }

  const match = normalizedRaw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: normalizedRaw };
  }

  const yamlBlock = match[1];
  const body = match[2];
  const meta: Record<string, unknown> = {};

  let currentArrayKey: string | null = null;
  let pendingEmptyKey: string | null = null;

  for (const rawLine of yamlBlock.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const isIndented = /^\s+/.test(rawLine);

    if (trimmed.startsWith("- ") && (currentArrayKey || pendingEmptyKey)) {
      const targetKey: string = currentArrayKey ?? pendingEmptyKey!;
      currentArrayKey = targetKey;
      pendingEmptyKey = null;
      const arr = Array.isArray(meta[targetKey]) ? (meta[targetKey] as string[]) : [];
      arr.push(unescapeYamlScalar(trimmed.slice(2).trim()));
      meta[targetKey] = arr;
      continue;
    }

    // Ignore indented nested YAML properties so they never overwrite top-level keys
    if (isIndented) continue;

    currentArrayKey = null;
    pendingEmptyKey = null;

    const colonIdx = rawLine.indexOf(":");
    if (colonIdx === -1) continue;

    const key = rawLine.slice(0, colonIdx).trim();
    const val = rawLine.slice(colonIdx + 1).trim();

    if (val === "") {
      meta[key] = "";
      pendingEmptyKey = key;
    } else if (val.startsWith("[") && val.endsWith("]")) {
      meta[key] = parseFlowArray(val.slice(1, -1));
    } else {
      meta[key] = unescapeYamlScalar(val);
    }
  }

  return {
    meta: {
      title: typeof meta.title === "string" ? meta.title : undefined,
      fileMetrics: typeof meta.fileMetrics === "string" ? meta.fileMetrics : undefined,
      sourceRevision: typeof meta.sourceRevision === "string" && /^(?:[a-f0-9]{16}|[a-f0-9]{64})$/.test(meta.sourceRevision)
        ? meta.sourceRevision : undefined,
      category: typeof meta.category === "string" ? meta.category : undefined,
      summary: typeof meta.summary === "string" ? meta.summary : undefined,
      updatedAt: typeof meta.updatedAt === "string" ? meta.updatedAt : undefined,
      tags: Array.isArray(meta.tags) ? (meta.tags as string[]) : [],
      sources: Array.isArray(meta.sources) ? (meta.sources as string[]) : [],
    },
    body,
  };
}

function parseFlowArray(inner: string): string[] {
  const items: string[] = [];
  let buf = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote === '"') {
      buf += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }
    if (quote === "'") {
      buf += ch;
      if (ch === "'") {
        if (inner[i + 1] === "'") {
          buf += inner[i + 1];
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === ",") {
      const val = unescapeYamlScalar(buf.trim());
      if (val !== "") items.push(val);
      buf = "";
    } else {
      buf += ch;
    }
  }

  const last = unescapeYamlScalar(buf.trim());
  if (last !== "") items.push(last);
  return items;
}

function unescapeYamlScalar(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === "string") return parsed;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function yamlEscape(s: string): string {
  if (
    s === "" ||
    /[:#\[\]{}",'\\\r\n]/.test(s) ||
    /^[-?!&*|>%@`]/.test(s) ||
    /^(?:true|false|null|~)$/i.test(s) ||
    s.trim() !== s
  ) {
    return JSON.stringify(s);
  }
  return s;
}

export function serializeMarkdown(meta: WikiPageMeta, body: string): string {
  const lines = [
    "---",
    ...(meta.fileMetrics ? ["fileMetrics: " + yamlEscape(meta.fileMetrics)] : []),
    ...(meta.sourceRevision ? ["sourceRevision: " + yamlEscape(meta.sourceRevision)] : []),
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

function markdownHash(markdown: string): string {
  return createHash("sha256").update(markdown.replace(/\r\n/g, "\n").trimEnd()).digest("hex");
}

export function serializeCompiledMarkdown(meta: WikiPageMeta, body: string): string {
  const markdown = serializeMarkdown(meta, body);
  return markdown.replace(/^---\n/, `---\nkolvHash: ${markdownHash(markdown)}\n`);
}

export function matchesCompiledMarkdown(markdown: string): boolean {
  const header = /^---\r?\nkolvHash: ([a-f0-9]{64})\r?\n/;
  const match = header.exec(markdown);
  return Boolean(match && match[1] === markdownHash(markdown.replace(header, "---\n")));
}

export function inferTitleFromBody(body: string, fallbackSlug: string): string {
  const cleaned = stripFencedCodeBlocks(body);
  const h1 = cleaned.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim();
  return fallbackSlug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
