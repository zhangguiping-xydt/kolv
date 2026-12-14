import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import type { CompileInput, IngestedSource } from "./types.js";
import { analyzeCodebaseDeep, resolveEffectiveRepoRoot, type DeepCodebaseAnalysis } from "./codebase-analyzer.js";
import type { SourceCache } from "./source-calls.js";
import { isGlossaryFile } from "./business-terms.js";
import { redactSecrets } from "./secrets.js";

const IGNORED_DIRS = new Set([
  ".git",
  ".kolv",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".turbo",
  "target",
  "vendor",
  "__pycache__",
  ".venv",
  "venv",
  "coverage",
]);

const TEXT_EXTENSIONS = new Set([".md", ".mdx", ".txt", ".json", ".yaml", ".yml", ".toml", ".csv"]);

const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_JSON_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_TEXT_FILE_BYTES = 512 * 1024; // 512 KB
const MAX_DIR_FILES = 200;
const MAX_DIR_DEPTH = 12;

const RESERVED_GITHUB_PATHS = new Set([
  "topics",
  "orgs",
  "settings",
  "features",
  "marketplace",
  "explore",
  "sponsors",
  "collections",
  "apps",
  "users",
  "enterprises",
  "pricing",
  "about",
  "security",
  "login",
  "signup",
  "notifications",
  "pulls",
  "issues",
  "search",
  "trending",
  "site",
  "customer-stories",
  "solutions",
]);

const ALLOWED_YT_CAPTION_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "m.youtube.com",
  "video.google.com",
  "timedtext.youtube.com",
]);

export function sha256(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, link-local,
 * RFC1918 private, CGNAT, unspecified, or IPv4-mapped private ranges.
 */
export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
    if (ip.startsWith("ff")) return true; // multicast
    // IPv4-mapped IPv6: ::ffff:a.b.c.d or ::ffff:xxxx:yyyy
    const v4MappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4MappedDotted) return isBlockedIp(v4MappedDotted[1]);
    const v4MappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4MappedHex) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      return isBlockedIp(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    return false;
  }
  return true;
}

export async function assertSafeHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked non-HTTP(S) URL protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error(`Blocked internal/local host: ${host}`);
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error(`Blocked private/loopback IP address: ${host}`);
    }
    return parsed;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`DNS resolution failed for host: ${host}`);
  }
  if (addresses.length === 0) {
    throw new Error(`No DNS records found for host: ${host}`);
  }
  for (const addr of addresses) {
    if (isBlockedIp(addr.address)) {
      throw new Error(`Blocked URL resolving to private/internal IP (${host} -> ${addr.address})`);
    }
  }
  return parsed;
}

function readFilePrefixUtf8(filePath: string, maxBytes: number): string {
  const fd = fs.openSync(filePath, "r");
  try {
    const stat = fs.fstatSync(fd);
    const toRead = Math.min(stat.size, maxBytes);
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

// Every source passes here before it reaches a page, a prompt or an index.
// Content hashes still describe the untouched input, so change detection does
// not depend on what was removed.
export async function ingestInput(
  input: CompileInput,
  options?: { language?: "en" | "zh"; sourceCache?: SourceCache }
): Promise<IngestedSource[]> {
  const sources = await readInput(input, options);
  return sources.map((source) => ({ ...source, name: redactSecrets(source.name), text: redactSecrets(source.text) }));
}

async function readInput(
  input: CompileInput,
  options?: { language?: "en" | "zh"; sourceCache?: SourceCache }
): Promise<IngestedSource[]> {
  const lang = options?.language ?? "en";
  if (input.kind === "text") {
    // Leading whitespace is semantic in Markdown (indented code, source lines).
    const text = input.value.trimEnd();
    const name = input.title?.trim() || "Quick Note";
    return [
      {
        id: `note-${sha256(name + text)}`,
        kind: "note",
        name,
        origin: `note://${name}`,
        contentHash: sha256(text),
        text,
      },
    ];
  }

  if (input.kind === "file-base64") {
    const filename = path.basename(input.filename || input.title || "uploaded-file.txt");
    const ext = path.extname(filename).toLowerCase();
    const rawVal = input.value.trim();
    const stripped = rawVal.replace(/^data:[^;,]+(?:;[^;,]+)*;base64,/i, "").replace(/\s+/g, "");
    if (!stripped || !/^[A-Za-z0-9+/]*={0,2}$/.test(stripped) || stripped.length % 4 !== 0) {
      throw new Error(`Invalid base64 payload for file "${filename}"`);
    }
    const approxBytes = Math.floor((stripped.length * 3) / 4);
    if (approxBytes > MAX_PDF_BYTES) {
      throw new Error(`Uploaded file "${filename}" exceeds maximum allowed size (${MAX_PDF_BYTES / (1024 * 1024)} MB)`);
    }
    const buf = Buffer.from(stripped, "base64");
    if (buf.byteLength > MAX_PDF_BYTES) {
      throw new Error(`Uploaded file "${filename}" exceeds maximum allowed size`);
    }
    if (ext === ".pdf") {
      return [await ingestPdfBuffer(buf, input.title?.trim() || filename, `upload://${filename}`)];
    }
    // Reject binary uploads (containing NUL bytes) for non-PDF text ingestion
    const probeLen = Math.min(buf.byteLength, 8192);
    for (let i = 0; i < probeLen; i++) {
      if (buf[i] === 0) {
        throw new Error(`Unsupported binary file "${filename}". Upload PDF, Markdown, or plain text files.`);
      }
    }
    const text = buf.subarray(0, MAX_TEXT_FILE_BYTES).toString("utf8").slice(0, isGlossaryFile(filename) ? 200_001 : 80_000);
    return [
      {
        id: `upload-${sha256(filename + text)}`,
        kind: ext === ".md" || ext === ".mdx" ? "markdown" : "text",
        name: input.title?.trim() || filename,
        origin: `upload://${filename}`,
        contentHash: sha256(text),
        text,
      },
    ];
  }

  if (input.kind === "url") {
    return [await ingestSmartUrl(input.value.trim(), input.title)];
  }

  if (input.kind === "codebase") {
    return [ingestCodebase(input.value, input.title, lang, options?.sourceCache)];
  }

  // kind === "path"
  const resolved = path.resolve(input.value);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return [await ingestFile(resolved)];
  }

  const effectiveDir = resolveEffectiveRepoRoot(resolved);
  const codebaseMarkers = [".git", "package.json", "Cargo.toml", "go.mod", "pyproject.toml", "pom.xml"];
  if (codebaseMarkers.some((m) => fs.existsSync(path.join(effectiveDir, m)))) {
    return [ingestCodebase(effectiveDir, input.title, lang, options?.sourceCache)];
  }

  const filePaths: string[] = [];
  walkFiles(resolved, (filePath) => {
    if (filePaths.length >= MAX_DIR_FILES) return false;
    const ext = path.extname(filePath).toLowerCase();
    if (TEXT_EXTENSIONS.has(ext) || ext === ".pdf") {
      filePaths.push(filePath);
    }
    return filePaths.length < MAX_DIR_FILES;
  });

  const sources: IngestedSource[] = [];
  for (const fp of filePaths) {
    try {
      sources.push(await ingestFile(fp));
    } catch {
      // skip corrupt or unreadable individual files instead of aborting the batch
    }
  }
  return sources;
}

async function ingestFile(filePath: string): Promise<IngestedSource> {
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  const stat = fs.statSync(filePath);
  if (ext === ".pdf") {
    if (stat.size > MAX_PDF_BYTES) {
      throw new Error(`PDF "${name}" exceeds ${MAX_PDF_BYTES / (1024 * 1024)} MB size limit`);
    }
    const buf = fs.readFileSync(filePath);
    return ingestPdfBuffer(buf, name, filePath);
  }
  const raw = readFilePrefixUtf8(filePath, MAX_TEXT_FILE_BYTES);
  return {
    id: `file-${sha256(filePath)}`,
    kind: ext === ".md" || ext === ".mdx" ? "markdown" : "text",
    name,
    origin: filePath,
    contentHash: sha256(raw),
    text: raw.slice(0, isGlossaryFile(name) ? 200_001 : 80_000),
  };
}

export async function ingestPdfBuffer(
  buf: Uint8Array | Buffer,
  name: string,
  origin: string
): Promise<IngestedSource> {
  if (buf.byteLength > MAX_PDF_BYTES) {
    throw new Error(`PDF "${name}" exceeds ${MAX_PDF_BYTES / (1024 * 1024)} MB limit`);
  }
  const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await getDocumentProxy(data);
    const { totalPages, text: pages } = await extractText(pdf, { mergePages: false });
    const pageList = Array.isArray(pages) ? pages : [String(pages)];
    const formatted = pageList
      .map((pageText, idx) => ({ idx, trimmed: String(pageText ?? "").trim() }))
      .filter((p) => p.trimmed.length > 0)
      .map((p) => `[Page ${p.idx + 1}/${totalPages}]\n${p.trimmed}`)
      .join("\n\n")
      .slice(0, 80_000);

    return {
      id: `pdf-${sha256(origin)}`,
      kind: "pdf",
      name,
      origin,
      contentHash: sha256(data),
      text: formatted || `(PDF "${name}" contained no extractable text layers)`,
      metadata: { totalPages, pageCount: pageList.length },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse PDF "${name}": ${msg}`);
  } finally {
    const destroyable = pdf as { destroy?: () => Promise<void> } | null;
    if (destroyable && typeof destroyable.destroy === "function") {
      try {
        await destroyable.destroy();
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

/**
 * Smart URL router: validates URL safety first, then auto-detects GitHub PR/Issue/Repo,
 * YouTube, Bilibili, PDF, or general web pages using strict hostname/path parsing.
 */
async function ingestSmartUrl(url: string, explicitTitle?: string): Promise<IngestedSource> {
  const parsed = await assertSafeHttpUrl(url);
  const host = parsed.hostname.toLowerCase();
  const pathSegs = parsed.pathname.split("/").filter(Boolean);

  // 1. GitHub PR / Issue / Repo (strict owner/repo grammar, exclude reserved paths)
  if (host === "github.com" || host === "www.github.com") {
    const owner = pathSegs[0] ?? "";
    const rawRepo = (pathSegs[1] ?? "").replace(/\.git$/i, "");
    const validOwner = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) && !RESERVED_GITHUB_PATHS.has(owner.toLowerCase());
    const validRepo =
      /^[A-Za-z0-9._-]{1,100}$/.test(rawRepo) && rawRepo !== "." && rawRepo !== "..";

    if (validOwner && validRepo) {
      if (
        pathSegs.length >= 4 &&
        (pathSegs[2] === "pull" || pathSegs[2] === "issues") &&
        /^\d+$/.test(pathSegs[3])
      ) {
        return ingestGitHubPrOrIssue(owner, rawRepo, pathSegs[2], Number(pathSegs[3]), url);
      }
      if (pathSegs.length === 2) {
        return ingestGitHubRepo(owner, rawRepo, url);
      }
    }
  }

  // 2. YouTube Video (strict hostname match + searchParams.get("v"))
  if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = pathSegs[0] ?? null;
    } else if (pathSegs[0] === "watch") {
      videoId = parsed.searchParams.get("v");
    } else if (["shorts", "live", "embed"].includes(pathSegs[0] ?? "")) {
      videoId = pathSegs[1] ?? null;
    }
    if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return ingestYouTube(videoId, url, explicitTitle);
    }
  }

  // 3. Bilibili Video (strict hostname match)
  if (host === "bilibili.com" || host === "www.bilibili.com" || host === "m.bilibili.com") {
    const biliMatch = parsed.pathname.match(/^\/video\/(BV[0-9A-Za-z]+)/i);
    if (biliMatch) {
      return ingestBilibili(biliMatch[1], url, explicitTitle);
    }
  }

  return ingestGenericUrl(url, explicitTitle);
}

interface SafeFetchResponse {
  status: number;
  ok: boolean;
  contentType: string;
  bytes: Uint8Array;
  finalUrl: string;
}

/**
 * SSRF-safe, redirect-validated, byte-bounded HTTP fetcher whose timeout covers
 * BOTH connection headers AND full response body streaming.
 */
async function safeFetchBytes(
  rawUrl: string,
  options: { headers?: Record<string, string>; timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {}
): Promise<SafeFetchResponse> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxBytes = options.maxBytes ?? MAX_HTML_BYTES;
  const maxRedirects = options.maxRedirects ?? 5;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = rawUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const validated = await assertSafeHttpUrl(currentUrl);
      const res = await fetch(validated.toString(), {
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "User-Agent": "Kolv-Knowledge-Compiler/0.1",
          ...(options.headers ?? {}),
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error(`HTTP ${res.status} redirect without Location header`);
        }
        if (hop === maxRedirects) {
          throw new Error(`Too many redirects (>${maxRedirects}) fetching ${rawUrl}`);
        }
        currentUrl = new URL(location, validated).toString();
        continue;
      }

      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return { status: res.status, ok: false, contentType, bytes: new Uint8Array(0), finalUrl: validated.toString() };
      }

      const contentLength = Number(res.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`Response from ${validated.hostname} exceeds max size limit (${Math.round(maxBytes / (1024 * 1024))} MB)`);
      }

      if (!res.body) {
        return { status: res.status, ok: true, contentType, bytes: new Uint8Array(0), finalUrl: validated.toString() };
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > maxBytes) {
              await reader.cancel().catch(() => {});
              throw new Error(`Response stream from ${validated.hostname} exceeded ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
            }
            chunks.push(value);
          }
        }
      } finally {
        reader.releaseLock();
      }

      const combined = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.byteLength;
      }
      return { status: res.status, ok: true, contentType, bytes: combined, finalUrl: validated.toString() };
    }
    throw new Error(`Too many redirects fetching ${rawUrl}`);
  } finally {
    clearTimeout(timer);
  }
}

async function safeFetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number; data?: T }> {
  const res = await safeFetchBytes(url, { headers, maxBytes: MAX_JSON_BYTES });
  if (!res.ok) return { ok: false, status: res.status };
  const text = Buffer.from(res.bytes.buffer, res.bytes.byteOffset, res.bytes.byteLength).toString("utf8");
  return { ok: true, status: res.status, data: JSON.parse(text) as T };
}

async function ingestGitHubPrOrIssue(
  owner: string,
  repo: string,
  kind: string,
  number: number,
  url: string
): Promise<IngestedSource> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);
  const endpoint =
    kind === "pull"
      ? `https://api.github.com/repos/${safeOwner}/${safeRepo}/pulls/${number}`
      : `https://api.github.com/repos/${safeOwner}/${safeRepo}/issues/${number}`;

  const res = await safeFetchJson<{
    title?: string;
    body?: string;
    state?: string;
    user?: { login?: string };
    created_at?: string;
    merged_at?: string;
    labels?: Array<{ name?: string }>;
  }>(endpoint, headers);
  if (!res.ok || !res.data) throw new Error(`GitHub API ${res.status} for ${owner}/${repo}#${number}`);
  const item = res.data;

  let filesSection = "";
  if (kind === "pull") {
    try {
      const filesRes = await safeFetchJson<
        Array<{ filename: string; status: string; additions: number; deletions: number }>
      >(`https://api.github.com/repos/${safeOwner}/${safeRepo}/pulls/${number}/files?per_page=25`, headers);
      if (filesRes.ok && Array.isArray(filesRes.data)) {
        filesSection =
          "\n## Changed Files\n" +
          filesRes.data.map((f) => `- \`${f.filename}\` (${f.status}: +${f.additions}/-${f.deletions})`).join("\n");
      }
    } catch {
      // ignore optional files fetch failure
    }
  }

  let commentsSection = "";
  try {
    const cRes = await safeFetchJson<Array<{ user?: { login?: string }; body?: string }>>(
      `https://api.github.com/repos/${safeOwner}/${safeRepo}/issues/${number}/comments?per_page=15`,
      headers
    );
    if (cRes.ok && Array.isArray(cRes.data) && cRes.data.length > 0) {
      commentsSection =
        "\n## Discussion & Decisions\n" +
        cRes.data
          .map((c) => `- **@${c.user?.login ?? "user"}**: ${(c.body ?? "").replace(/\s+/g, " ").slice(0, 400)}`)
          .join("\n");
    }
  } catch {
    // ignore optional comments failure
  }

  const labelStr = (item.labels ?? []).map((l) => l.name).filter(Boolean).join(", ");
  const title = `${owner}/${repo} ${kind === "pull" ? "PR" : "Issue"} #${number}: ${item.title ?? "Untitled"}`;
  const text = [
    `# ${title}`,
    `Author: @${item.user?.login ?? "unknown"} | State: ${item.state ?? "unknown"}${item.merged_at ? ` (merged ${item.merged_at.slice(0, 10)})` : ""}`,
    labelStr ? `Labels: ${labelStr}` : "",
    "",
    "## Description",
    (item.body || "(no description)").slice(0, 18_000),
    filesSection,
    commentsSection,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    id: `gh-pr-${sha256(url)}`,
    kind: "github-pr",
    name: title,
    origin: url,
    contentHash: sha256(text),
    text,
    metadata: { owner, repo, number, kind },
  };
}

async function ingestGitHubRepo(owner: string, repo: string, url: string): Promise<IngestedSource> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);

  const repoRes = await safeFetchJson<{
    full_name?: string;
    description?: string;
    language?: string;
    stargazers_count?: number;
    topics?: string[];
    default_branch?: string;
  }>(`https://api.github.com/repos/${safeOwner}/${safeRepo}`, headers);
  if (!repoRes.ok || !repoRes.data) throw new Error(`GitHub API ${repoRes.status} for ${owner}/${repo}`);
  const meta = repoRes.data;

  let readme = "";
  try {
    const rRes = await safeFetchJson<{ content?: string }>(
      `https://api.github.com/repos/${safeOwner}/${safeRepo}/readme`,
      headers
    );
    if (rRes.ok && rRes.data?.content) {
      readme = Buffer.from(rRes.data.content, "base64").toString("utf8").slice(0, 24_000);
    }
  } catch {
    // ignore
  }

  let topTree = "";
  try {
    const tRes = await safeFetchJson<Array<{ name: string; type: string }>>(
      `https://api.github.com/repos/${safeOwner}/${safeRepo}/contents`,
      headers
    );
    if (tRes.ok && Array.isArray(tRes.data)) {
      topTree = tRes.data.map((e) => `- ${e.type === "dir" ? "📁" : "📄"} ${e.name}`).join("\n");
    }
  } catch {
    // ignore
  }

  const title = `GitHub Repo: ${meta.full_name ?? `${owner}/${repo}`}`;
  const text = [
    `# ${title}`,
    meta.description ? `Description: ${meta.description}` : "",
    `Primary Language: ${meta.language ?? "Mixed"} | Stars: ${meta.stargazers_count ?? 0}`,
    meta.topics?.length ? `Topics: ${meta.topics.join(", ")}` : "",
    "",
    "## Top-Level Structure",
    topTree || "(unavailable)",
    "",
    "## README",
    readme || "(no README found)",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    id: `gh-repo-${sha256(url)}`,
    kind: "github-repo",
    name: title,
    origin: url,
    contentHash: sha256(text),
    text,
    metadata: { owner, repo, stars: meta.stargazers_count },
  };
}

/**
 * Extracts a balanced JSON object starting after a marker (e.g. `ytInitialPlayerResponse =`)
 * without failing when string values inside the JSON contain `};`.
 */
function extractBalancedJsonObject(source: string, marker: string): string | null {
  const markerIdx = source.indexOf(marker);
  if (markerIdx === -1) return null;
  const start = source.indexOf("{", markerIdx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  const maxEnd = Math.min(source.length, start + 2_000_000);

  for (let i = start; i < maxEnd; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function ingestYouTube(videoId: string, url: string, explicitTitle?: string): Promise<IngestedSource> {
  const pageUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const res = await safeFetchBytes(pageUrl, {
    headers: { "Accept-Language": "en-US,en;q=0.9" },
    maxBytes: MAX_HTML_BYTES,
  });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const html = Buffer.from(res.bytes.buffer, res.bytes.byteOffset, res.bytes.byteLength).toString("utf8");

  const titleMatch = html.match(/<title>([^<]{1,300})<\/title>/i);
  const title =
    explicitTitle?.trim() ||
    decodeEntities((titleMatch?.[1] || `YouTube ${videoId}`).replace(/\s*-\s*YouTube$/i, "").trim());

  let description = "";
  let transcript = "";

  const playerJsonStr = extractBalancedJsonObject(html, "ytInitialPlayerResponse");
  if (playerJsonStr) {
    try {
      const player = JSON.parse(playerJsonStr) as {
        videoDetails?: { shortDescription?: string; author?: string; lengthSeconds?: string };
        captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Array<{ baseUrl: string; languageCode?: string }> } };
      };
      description = player.videoDetails?.shortDescription ?? "";
      const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      const preferred = tracks.find((t) => t.languageCode?.startsWith("en") || t.languageCode?.startsWith("zh")) ?? tracks[0];
      if (preferred?.baseUrl) {
        // Strict allowlist check on caption URL extracted from remote HTML
        const capUrl = new URL(preferred.baseUrl);
        if (capUrl.protocol === "https:" && ALLOWED_YT_CAPTION_HOSTS.has(capUrl.hostname.toLowerCase())) {
          const capRes = await safeFetchBytes(capUrl.toString(), { maxBytes: 2 * 1024 * 1024 });
          if (capRes.ok) {
            const xml = Buffer.from(capRes.bytes.buffer, capRes.bytes.byteOffset, capRes.bytes.byteLength).toString("utf8");
            const segs: string[] = [];

            // Format 1: classic <text start="12.34">...</text>
            for (const m of xml.matchAll(/<text\s+[^>]*start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/g)) {
              const rawSec = Number(m[1]);
              if (!Number.isFinite(rawSec) || rawSec < 0) continue;
              const secs = Math.floor(rawSec);
              const ts = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
              const clean = decodeEntities(stripTagsLinear(m[2]).replace(/\s+/g, " ").trim());
              if (clean) segs.push(`[${ts}] ${clean}`);
            }

            // Format 2: srv3 <p t="12340" d="...">...</p>
            if (segs.length === 0) {
              for (const m of xml.matchAll(/<p\s+[^>]*t="(\d+)"[^>]*>([\s\S]*?)<\/p>/g)) {
                const ms = Number(m[1]);
                if (!Number.isFinite(ms) || ms < 0) continue;
                const secs = Math.floor(ms / 1000);
                const ts = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
                const clean = decodeEntities(stripTagsLinear(m[2]).replace(/\s+/g, " ").trim());
                if (clean) segs.push(`[${ts}] ${clean}`);
              }
            }

            transcript = segs.join("\n").slice(0, 32_000);
          }
        }
      }
    } catch {
      // fallback to basic metadata
    }
  }

  const text = [
    `# YouTube: ${title}`,
    `URL: ${url} | Video ID: ${videoId}`,
    description ? `\n## Description\n${description.slice(0, 4000)}` : "",
    transcript ? `\n## Transcript\n${transcript}` : "\n## Transcript\n(No public captions available; compiled from video metadata.)",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    id: `yt-${videoId}`,
    kind: "youtube",
    name: title,
    origin: url,
    contentHash: sha256(text),
    text,
    metadata: { videoId, hasTranscript: transcript.length > 0 },
  };
}

async function ingestBilibili(bvid: string, url: string, explicitTitle?: string): Promise<IngestedSource> {
  const apiRes = await safeFetchJson<{
    code: number;
    message?: string;
    data?: {
      title?: string;
      desc?: string;
      tname?: string;
      duration?: number;
      owner?: { name?: string };
      pages?: Array<{ page: number; part: string; duration: number }>;
    };
  }>(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
    Referer: "https://www.bilibili.com/",
  });
  if (!apiRes.ok || !apiRes.data) throw new Error(`Bilibili API HTTP ${apiRes.status}`);
  const payload = apiRes.data;
  if (payload.code !== 0 || !payload.data) {
    throw new Error(`Bilibili API error: ${payload.message || payload.code}`);
  }

  const d = payload.data;
  const title = explicitTitle?.trim() || d.title || `Bilibili ${bvid}`;
  const chapters =
    d.pages && d.pages.length > 1
      ? "\n## Chapters / Parts\n" + d.pages.map((p) => `- P${p.page}: ${p.part} (${p.duration}s)`).join("\n")
      : "";

  const text = [
    `# Bilibili: ${title}`,
    `URL: ${url} | BVID: ${bvid} | UP主: ${d.owner?.name ?? "unknown"} | 分区: ${d.tname ?? "n/a"} | 时长: ${d.duration ?? 0}s`,
    "",
    "## Video Description",
    d.desc || "(no description)",
    chapters,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    id: `bili-${bvid}`,
    kind: "bilibili",
    name: title,
    origin: url,
    contentHash: sha256(text),
    text,
    metadata: { bvid, uploader: d.owner?.name },
  };
}

/**
 * Linear O(N) removal of `<tagName ...>...</tagName>` blocks (no regex backtracking).
 */
function stripHtmlBlockLinear(html: string, tagName: string): string {
  const lower = html.toLowerCase();
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}`;
  let out = "";
  let pos = 0;

  while (pos < html.length) {
    const start = lower.indexOf(openToken, pos);
    if (start === -1) {
      out += html.slice(pos);
      break;
    }
    const nextChar = lower[start + openToken.length];
    if (nextChar && !/[\s>/]/.test(nextChar)) {
      out += html.slice(pos, start + openToken.length);
      pos = start + openToken.length;
      continue;
    }
    out += html.slice(pos, start) + " ";
    const endTag = lower.indexOf(closeToken, start + openToken.length);
    if (endTag === -1) break; // unclosed block tag -> drop remainder safely
    const closeGt = lower.indexOf(">", endTag + closeToken.length);
    pos = closeGt === -1 ? html.length : closeGt + 1;
  }
  return out;
}

function stripHtmlCommentsLinear(html: string): string {
  let out = "";
  let pos = 0;
  while (pos < html.length) {
    const start = html.indexOf("<!--", pos);
    if (start === -1) {
      out += html.slice(pos);
      break;
    }
    out += html.slice(pos, start);
    const end = html.indexOf("-->", start + 4);
    if (end === -1) break;
    pos = end + 3;
  }
  return out;
}

function stripTagsLinear(input: string): string {
  let out = "";
  let inTag = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "<") {
      inTag = true;
      out += " ";
    } else if (ch === ">" && inTag) {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return out;
}

export function extractTextFromHtml(html: string): { title: string | null; text: string } {
  let cleaned = stripHtmlCommentsLinear(html);
  for (const tag of ["script", "style", "svg", "noscript"]) {
    cleaned = stripHtmlBlockLinear(cleaned, tag);
  }

  let title: string | null = null;
  const lower = cleaned.toLowerCase();
  const titleOpen = lower.indexOf("<title");
  if (titleOpen !== -1) {
    const titleStart = lower.indexOf(">", titleOpen);
    const titleClose = titleStart !== -1 ? lower.indexOf("</title>", titleStart + 1) : -1;
    if (titleStart !== -1 && titleClose !== -1) {
      title = decodeEntities(stripTagsLinear(cleaned.slice(titleStart + 1, titleClose)).replace(/\s+/g, " ").trim()) || null;
    }
  }

  const withBreaks = cleaned
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article|blockquote)>/gi, "\n");
  const plain = stripTagsLinear(withBreaks)
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text: decodeEntities(plain).slice(0, 60_000) };
}

async function ingestGenericUrl(url: string, explicitTitle?: string): Promise<IngestedSource> {
  const res = await safeFetchBytes(url, { maxBytes: MAX_PDF_BYTES });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }

  const ct = res.contentType;
  if (ct.includes("application/pdf") || (res.bytes.length >= 4 && res.bytes[0] === 0x25 && res.bytes[1] === 0x50 && res.bytes[2] === 0x44 && res.bytes[3] === 0x46)) {
    const fallbackName = path.basename(new URL(res.finalUrl).pathname) || "remote.pdf";
    return ingestPdfBuffer(res.bytes, explicitTitle?.trim() || fallbackName, url);
  }

  const isTextLike =
    !ct ||
    ct.startsWith("text/") ||
    ct.includes("html") ||
    ct.includes("json") ||
    ct.includes("xml") ||
    ct.includes("javascript");
  if (!isTextLike) {
    throw new Error(`Unsupported binary Content-Type "${ct}" at ${url}`);
  }

  const rawText = Buffer.from(
    res.bytes.buffer,
    res.bytes.byteOffset,
    Math.min(res.bytes.byteLength, MAX_HTML_BYTES)
  ).toString("utf8");

  if (ct.includes("text/plain") || ct.includes("text/markdown") || ct.includes("application/json")) {
    const text = rawText.slice(0, 60_000);
    // Extract human-readable title from Markdown heading or clean URL segments (never use raw https://... as title)
    const headingMatch = text.match(/^(?:#{1,3})\s+([^\r\n]{3,90})/m);
    let derivedTitle = headingMatch?.[1]?.replace(/[*`[\]]/g, "").trim();
    if (!derivedTitle) {
      try {
        const parsed = new URL(url);
        const segs = parsed.pathname.split("/").filter(Boolean);
        if (parsed.hostname === "raw.githubusercontent.com" && segs.length >= 2) {
          derivedTitle = `${segs[1]} · ${segs[segs.length - 1]}`;
        } else if (segs.length > 0) {
          derivedTitle = `${parsed.hostname} · ${segs[segs.length - 1]}`;
        } else {
          derivedTitle = parsed.hostname;
        }
      } catch {
        derivedTitle = url;
      }
    }
    return {
      id: `url-${sha256(url)}`,
      kind: "url",
      name: explicitTitle?.trim() || derivedTitle || url,
      origin: url,
      contentHash: sha256(text),
      text,
    };
  }

  const { title: extractedTitle, text } = extractTextFromHtml(rawText);
  const title = explicitTitle?.trim() || extractedTitle || url;
  return {
    id: `url-${sha256(url)}`,
    kind: "url",
    name: title,
    origin: url,
    contentHash: sha256(text),
    text,
  };
}

export type CodebaseSummary = DeepCodebaseAnalysis;

export function ingestCodebase(
  repoDir: string,
  explicitTitle?: string,
  lang: "en" | "zh" = "en",
  cache?: SourceCache
): IngestedSource {
  const analysis = analyzeCodebaseDeep(repoDir, explicitTitle, lang, cache);
  return {
    id: `repo-${sha256(analysis.rootPath)}`,
    kind: "codebase",
    name: analysis.repoName,
    origin: analysis.rootPath,
    contentHash: sha256(JSON.stringify(analysis)),
    text: analysis.renderedSnapshot,
    metadata: { codebase: analysis },
  };
}

function walkFiles(dir: string, visitor: (filePath: string) => boolean | void, depth = 0): boolean {
  if (depth > MAX_DIR_DEPTH) return true;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return true;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".github") continue;
    if (IGNORED_DIRS.has(entry.name)) continue;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!walkFiles(full, visitor, depth + 1)) return false;
    } else if (entry.isFile()) {
      if (visitor(full) === false) return false;
    }
  }
  return true;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Single-pass HTML entity decoder: prevents `&amp;lt;` double-decoding and supports numeric/hex entities.
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos|nbsp));/g, (match, dec, hex, named) => {
    if (named) return NAMED_ENTITIES[named.toLowerCase()] ?? match;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return match;
    try {
      return String.fromCodePoint(code);
    } catch {
      return match;
    }
  });
}
