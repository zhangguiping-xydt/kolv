import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { CompileInput, IngestedSource } from "./types.js";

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

export function sha256(content: string): string {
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

  if (input.kind === "url") {
    return [await ingestUrl(input.value, input.title)];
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
    return [ingestFile(resolved)];
  }

  // If directory looks like a Git repo / codebase, scan as codebase when no explicit raw docs only
  if (fs.existsSync(path.join(resolved, ".git")) || fs.existsSync(path.join(resolved, "package.json"))) {
    return [ingestCodebase(resolved, input.title)];
  }

  const sources: IngestedSource[] = [];
  walkFiles(resolved, (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (TEXT_EXTENSIONS.has(ext)) {
      sources.push(ingestFile(filePath));
    }
  });
  return sources;
}

function ingestFile(filePath: string): IngestedSource {
  const raw = fs.readFileSync(filePath, "utf8");
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  return {
    id: `file-${sha256(filePath)}`,
    kind: ext === ".md" || ext === ".mdx" ? "markdown" : "text",
    name,
    origin: filePath,
    contentHash: sha256(raw),
    text: raw.slice(0, 80_000),
  };
}

async function ingestUrl(url: string, explicitTitle?: string): Promise<IngestedSource> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Kolv-Knowledge-Compiler/0.1" },
    });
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
  } finally {
    clearTimeout(timer);
  }
}

export interface CodebaseSummary {
  repoName: string;
  rootPath: string;
  totalFiles: number;
  languages: Record<string, number>;
  manifests: string[];
  modules: Array<{
    dir: string;
    fileCount: number;
    exports: string[];
    sampleFiles: string[];
  }>;
  recentCommits: string[];
  readmeExcerpt: string;
}

export function ingestCodebase(repoDir: string, explicitTitle?: string): IngestedSource {
  const resolved = path.resolve(repoDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Codebase directory not found: ${resolved}`);
  }

  const repoName = explicitTitle?.trim() || path.basename(resolved);
  const languages: Record<string, number> = {};
  const manifests: string[] = [];
  const moduleMap = new Map<string, { files: string[]; exports: Set<string> }>();
  let totalFiles = 0;

  walkFiles(resolved, (filePath) => {
    if (totalFiles > 600) return;
    const rel = path.relative(resolved, filePath);
    const base = path.basename(filePath);
    const ext = path.extname(filePath).toLowerCase();

    if (["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "Dockerfile"].includes(base)) {
      manifests.push(rel);
    }

    if (!CODE_EXTENSIONS.has(ext)) return;
    totalFiles++;
    languages[ext] = (languages[ext] ?? 0) + 1;

    const segments = rel.split(path.sep);
    const modKey =
      segments.length >= 3 && (segments[0] === "packages" || segments[0] === "apps" || segments[0] === "src")
        ? `${segments[0]}/${segments[1]}`
        : segments[0];

    const entry = moduleMap.get(modKey) ?? { files: [], exports: new Set<string>() };
    entry.files.push(rel);

    try {
      const content = fs.readFileSync(filePath, "utf8").slice(0, 12_000);
      const exportMatches = content.matchAll(
        /(?:export\s+(?:async\s+)?(?:function|class|const|interface|type)\s+|pub\s+(?:fn|struct|enum|trait)\s+|func\s+|def\s+|class\s+)([A-Za-z_][A-Za-z0-9_]*)/g
      );
      for (const m of exportMatches) {
        if (entry.exports.size < 12) entry.exports.add(m[1]);
      }
    } catch {
      // ignore unreadable binary
    }

    moduleMap.set(modKey, entry);
  });

  let recentCommits: string[] = [];
  try {
    const out = execFileSync("git", ["-C", resolved, "log", "-n", "12", "--pretty=format:%h %ad %s", "--date=short"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    recentCommits = out.split("\n").filter(Boolean);
  } catch {
    // not a git repo or no commits yet
  }

  let readmeExcerpt = "";
  for (const candidate of ["README.md", "readme.md", "README.MD"]) {
    const p = path.join(resolved, candidate);
    if (fs.existsSync(p)) {
      readmeExcerpt = fs.readFileSync(p, "utf8").slice(0, 6000);
      break;
    }
  }

  const modules = Array.from(moduleMap.entries())
    .sort((a, b) => b[1].files.length - a[1].files.length)
    .slice(0, 16)
    .map(([dir, info]) => ({
      dir,
      fileCount: info.files.length,
      exports: Array.from(info.exports),
      sampleFiles: info.files.slice(0, 8),
    }));

  const summary: CodebaseSummary = {
    repoName,
    rootPath: resolved,
    totalFiles,
    languages,
    manifests,
    modules,
    recentCommits,
    readmeExcerpt,
  };

  const renderedText = [
    `# Codebase Snapshot: ${repoName}`,
    `Root: ${resolved}`,
    `Files scanned: ${totalFiles}`,
    `Languages: ${Object.entries(languages).map(([k, v]) => `${k}(${v})`).join(", ") || "none"}`,
    `Manifests: ${manifests.join(", ") || "none"}`,
    "",
    "## Modules",
    ...modules.map(
      (m) =>
        `- ${m.dir} (${m.fileCount} files) | Exports: ${m.exports.join(", ") || "n/a"} | Samples: ${m.sampleFiles.join(", ")}`
    ),
    "",
    "## Recent Commits",
    ...(recentCommits.length ? recentCommits.map((c) => `- ${c}`) : ["- No git history"]),
    "",
    "## README Excerpt",
    readmeExcerpt || "(none)",
  ].join("\n");

  return {
    id: `repo-${sha256(resolved)}`,
    kind: "codebase",
    name: repoName,
    origin: resolved,
    contentHash: sha256(renderedText),
    text: renderedText,
    metadata: { codebase: summary },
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
