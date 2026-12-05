import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import type { CompileInput, IngestedSource } from "./types.js";
import { analyzeCodebaseDeep, type DeepCodebaseAnalysis } from "./codebase-analyzer.js";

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

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".rb",
  ".php",
  ".c",
  ".cpp",
  ".h",
  ".sql",
]);

const TEXT_EXTENSIONS = new Set([".md", ".mdx", ".txt", ".json", ".yaml", ".yml", ".toml", ".csv"]);

export function sha256(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export async function ingestInput(input: CompileInput): Promise<IngestedSource[]> {
  if (input.kind === "text") {
    const text = input.value.trim();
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
    const filename = input.filename || input.title || "uploaded-file.txt";
    const ext = path.extname(filename).toLowerCase();
    const buf = Buffer.from(input.value, "base64");
    if (ext === ".pdf") {
      return [await ingestPdfBuffer(buf, input.title?.trim() || filename, `upload://${filename}`)];
    }
    const text = buf.toString("utf8").slice(0, 80_000);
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
    return [ingestCodebase(input.value, input.title)];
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

  if (fs.existsSync(path.join(resolved, ".git")) || fs.existsSync(path.join(resolved, "package.json"))) {
    return [ingestCodebase(resolved, input.title)];
  }

  const filePaths: string[] = [];
  walkFiles(resolved, (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (TEXT_EXTENSIONS.has(ext) || ext === ".pdf") {
      filePaths.push(filePath);
    }
  });

  const sources: IngestedSource[] = [];
  for (const fp of filePaths) {
    sources.push(await ingestFile(fp));
  }
  return sources;
}

async function ingestFile(filePath: string): Promise<IngestedSource> {
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  if (ext === ".pdf") {
    const buf = fs.readFileSync(filePath);
    return ingestPdfBuffer(buf, name, filePath);
  }
  const raw = fs.readFileSync(filePath, "utf8");
  return {
    id: `file-${sha256(filePath)}`,
    kind: ext === ".md" || ext === ".mdx" ? "markdown" : "text",
    name,
    origin: filePath,
    contentHash: sha256(raw),
    text: raw.slice(0, 80_000),
  };
}

export async function ingestPdfBuffer(
  buf: Uint8Array | Buffer,
  name: string,
  origin: string
): Promise<IngestedSource> {
  const data = new Uint8Array(buf);
  const pdf = await getDocumentProxy(data);
  const { totalPages, text: pages } = await extractText(pdf, { mergePages: false });
  const pageList = Array.isArray(pages) ? pages : [String(pages)];
  const formatted = pageList
    .map((pageText, idx) => `[Page ${idx + 1}/${totalPages}]\n${pageText.trim()}`)
    .filter((p) => p.length > 15)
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
}

/**
 * Smart URL router: auto-detects GitHub PR/Issue/Repo, YouTube, Bilibili, or general web pages.
 */
async function ingestSmartUrl(url: string, explicitTitle?: string): Promise<IngestedSource> {
  // 1. GitHub PR or Issue
  const ghPrMatch = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(pull|issues)\/(\d+)/i);
  if (ghPrMatch) {
    return ingestGitHubPrOrIssue(ghPrMatch[1], ghPrMatch[2], ghPrMatch[3].toLowerCase(), Number(ghPrMatch[4]), url);
  }

  // 2. GitHub Repository URL
  const ghRepoMatch = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)\/?(?:\?.*)?(?:#.*)?$/i);
  if (ghRepoMatch) {
    return ingestGitHubRepo(ghRepoMatch[1], ghRepoMatch[2].replace(/\.git$/, ""), url);
  }

  // 3. YouTube Video
  const ytMatch = url.match(
    /(?:youtube\.com\/watch\?.*v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i
  );
  if (ytMatch) {
    return ingestYouTube(ytMatch[1], url, explicitTitle);
  }

  // 4. Bilibili Video (BV...)
  const biliMatch = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
  if (biliMatch) {
    return ingestBilibili(biliMatch[1], url, explicitTitle);
  }

  return ingestGenericUrl(url, explicitTitle);
}

async function fetchWithTimeout(url: string, headers: Record<string, string> = {}, timeoutMs = 12_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Kolv-Knowledge-Compiler/0.1",
        ...headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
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

  const endpoint =
    kind === "pull"
      ? `https://api.github.com/repos/${owner}/${repo}/pulls/${number}`
      : `https://api.github.com/repos/${owner}/${repo}/issues/${number}`;

  const res = await fetchWithTimeout(endpoint, headers);
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${owner}/${repo}#${number}`);
  const item = (await res.json()) as {
    title?: string;
    body?: string;
    state?: string;
    user?: { login?: string };
    created_at?: string;
    merged_at?: string;
    labels?: Array<{ name?: string }>;
  };

  let filesSection = "";
  if (kind === "pull") {
    try {
      const filesRes = await fetchWithTimeout(
        `https://api.github.com/repos/${owner}/${repo}/pulls/${number}/files?per_page=25`,
        headers
      );
      if (filesRes.ok) {
        const files = (await filesRes.json()) as Array<{
          filename: string;
          status: string;
          additions: number;
          deletions: number;
        }>;
        filesSection =
          "\n## Changed Files\n" +
          files.map((f) => `- \`${f.filename}\` (${f.status}: +${f.additions}/-${f.deletions})`).join("\n");
      }
    } catch {
      // ignore optional files fetch failure
    }
  }

  let commentsSection = "";
  try {
    const cRes = await fetchWithTimeout(
      `https://api.github.com/repos/${owner}/${repo}/issues/${number}/comments?per_page=15`,
      headers
    );
    if (cRes.ok) {
      const comments = (await cRes.json()) as Array<{ user?: { login?: string }; body?: string }>;
      if (comments.length > 0) {
        commentsSection =
          "\n## Discussion & Decisions\n" +
          comments
            .map((c) => `- **@${c.user?.login ?? "user"}**: ${(c.body ?? "").replace(/\s+/g, " ").slice(0, 400)}`)
            .join("\n");
      }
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

  const repoRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}`, headers);
  if (!repoRes.ok) throw new Error(`GitHub API ${repoRes.status} for ${owner}/${repo}`);
  const meta = (await repoRes.json()) as {
    full_name?: string;
    description?: string;
    language?: string;
    stargazers_count?: number;
    topics?: string[];
    default_branch?: string;
  };

  let readme = "";
  try {
    const rRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}/readme`, headers);
    if (rRes.ok) {
      const rJson = (await rRes.json()) as { content?: string };
      if (rJson.content) {
        readme = Buffer.from(rJson.content, "base64").toString("utf8").slice(0, 24_000);
      }
    }
  } catch {
    // ignore
  }

  let topTree = "";
  try {
    const tRes = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}/contents`, headers);
    if (tRes.ok) {
      const entries = (await tRes.json()) as Array<{ name: string; type: string }>;
      topTree = entries.map((e) => `- ${e.type === "dir" ? "📁" : "📄"} ${e.name}`).join("\n");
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

async function ingestYouTube(videoId: string, url: string, explicitTitle?: string): Promise<IngestedSource> {
  const pageUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await fetchWithTimeout(pageUrl, { "Accept-Language": "en-US,en;q=0.9" });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const html = await res.text();

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = explicitTitle?.trim() || decodeEntities((titleMatch?.[1] || `YouTube ${videoId}`).replace(/\s*-\s*YouTube$/i, "").trim());

  let description = "";
  let transcript = "";

  const playerMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});/);
  if (playerMatch) {
    try {
      const player = JSON.parse(playerMatch[1]) as {
        videoDetails?: { shortDescription?: string; author?: string; lengthSeconds?: string };
        captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Array<{ baseUrl: string; languageCode?: string }> } };
      };
      description = player.videoDetails?.shortDescription ?? "";
      const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      const preferred = tracks.find((t) => t.languageCode?.startsWith("en") || t.languageCode?.startsWith("zh")) ?? tracks[0];
      if (preferred?.baseUrl) {
        const capRes = await fetchWithTimeout(preferred.baseUrl);
        if (capRes.ok) {
          const xml = await capRes.text();
          const segs = Array.from(xml.matchAll(/<text start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/g)).map((m) => {
            const secs = Math.floor(Number(m[1]));
            const ts = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
            return `[${ts}] ${decodeEntities(m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())}`;
          });
          transcript = segs.join("\n").slice(0, 32_000);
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
  const apiRes = await fetchWithTimeout(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
    Referer: "https://www.bilibili.com/",
  });
  if (!apiRes.ok) throw new Error(`Bilibili API HTTP ${apiRes.status}`);
  const payload = (await apiRes.json()) as {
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
  };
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

async function ingestGenericUrl(url: string, explicitTitle?: string): Promise<IngestedSource> {
  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = explicitTitle?.trim() || decodeEntities(titleMatch?.[1]?.trim() || url);
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|br|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const text = decodeEntities(stripped).slice(0, 60_000);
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

export function ingestCodebase(repoDir: string, explicitTitle?: string): IngestedSource {
  const analysis = analyzeCodebaseDeep(repoDir, explicitTitle);
  return {
    id: `repo-${sha256(analysis.rootPath)}`,
    kind: "codebase",
    name: analysis.repoName,
    origin: analysis.rootPath,
    contentHash: sha256(analysis.renderedSnapshot),
    text: analysis.renderedSnapshot,
    metadata: { codebase: analysis },
  };
}

function walkFiles(dir: string, visitor: (filePath: string) => void): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".github") continue;
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, visitor);
    } else if (entry.isFile()) {
      visitor(full);
    }
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}
