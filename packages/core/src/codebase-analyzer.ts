import { sourceParser } from "./source-parser.js";
import { scanImports } from "./source-imports.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isLocationSource, MAX_DECLARATIONS_PER_FILE, MAX_FILE_PATHS, MAX_SOURCE_LOCATIONS } from "./source-locations.js";
import { extractFileFacts, linkCalls, parseDeclaration, selectRows, targets, type FileFacts, type SourceCache } from "./source-calls.js";
import {
  SUPPORTED_CODE_EXTENSIONS,
  deriveAdaptiveModuleKey,
  detectRepoDisplayName,
  extractLanguageApiRoutes,
  extractLanguageSymbols,
  isNonProductionFile,
  isTestFilePath,
} from "./language-profiles.js";

const MAX_READ_FILE_BYTES = 256 * 1024; // 256 KB head read cap per source/manifest/README file
const MAX_TOPOLOGY_MODULES = 10;
const MAX_WALK_DEPTH = 20;
const MAX_WALK_ENTRIES = 25_000;

function readFileHeadUtf8(fullPath: string, maxBytes = MAX_READ_FILE_BYTES, onTruncated?: () => void): string {
  const fd = fs.openSync(fullPath, "r");
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error(`Not a regular file: ${fullPath}`);
    }
    const toRead = Math.min(stat.size, maxBytes);
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, 0);
    if (bytesRead < stat.size) onTruncated?.();
    return buf.subarray(0, bytesRead).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function countLinesFast(content: string): number {
  if (!content) return 0;
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  return count;
}

const IGNORED_DIRS = new Set([
  ".git",
  ".kolv",
  ".wiki",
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
  "web-dist",
  "__tests__",
  "fixtures",
  "testdata",
  "__mocks__",
  "e2e",
  "benchmarks",
  "doc",
  "docs",
]);

const TIER0_CORE_ROOTS = new Set(["src", "packages", "core", "crates", "server", "cli", "lib", "libs", "services", "api", "internal", "cmd"]);
const TIER1_EXTENSION_ROOTS = new Set(["apps", "extensions", "plugins", "modules"]);
const MAX_TOTAL_FILES = 2500;
const MAX_FILES_PER_MODULE = 120;
// A flat package can contain hundreds of small, separately exported JS modules.
// Limit the additional declaration-only pass to 8 MiB and a quarter of the index.
const MAX_EXTRA_ROOT_SCRIPTS = 512;

const CODE_EXTENSIONS = SUPPORTED_CODE_EXTENSIONS;

export interface AnalyzedFile {
  relPath: string;
  moduleKey: string;
  ext: string;
  lines: number;
  exports: string[];
  routes: string[];
  rawImports: string[];
  resolvedImports: string[];
  pageRank: number;
  excerpt: string;
}

export interface AnalyzedModule {
  key: string;
  packageName?: string;
  fileCount: number;
  filePaths: string[];
  totalLines: number;
  pageRank: number;
  exports: string[];
  allExports: string[];
  routes: string[];
  entrypoints: string[];
  /** Ranked fallbacks are suggestions when the module has no conventional entry file. */
  entrypointKind?: "named" | "ranked";
  dependsOn: string[];
  dependedBy: string[];
  topFiles: AnalyzedFile[];
  mermaidDiagram: string;
}

export interface AnalysisCoverage {
  /** Non-test source files in supported languages encountered in the bounded walk. */
  eligibleFiles: number;
  analyzedFiles: number;
  /** Null for an incomplete walk or a zero denominator. */
  percent: number | null;
  discoveryComplete: boolean;
  walkLimitReached: boolean;
  depthLimitedDirs: number;
  unreadableDirs: number;
  skippedByModuleLimit: number;
  limitedModules: number;
  skippedByTotalLimit: number;
  unreadableFiles: number;
  truncatedFiles: number;
  analyzedModules: number;
  /** Supplemental reads do not increase architecture coverage. */
  supplementalFiles: number;
  declarations: number;
  /** Known omissions after per-file extraction, not a count of all declarations in the repository. */
  omittedDeclarations: number;
  filesAtDeclarationLimit: number;
  fileOnlyPaths: number;
  limits: { totalFiles: number; filesPerModule: number; fileBytes: number; walkFiles: number; depth: number };
}

export function formatCodebaseCoverage(c: AnalysisCoverage, lang: "zh" | "en" = "en"): string {
  const zh = lang === "zh";
  const { totalFiles, filesPerModule, fileBytes, walkFiles, depth } = c.limits;
  const lines = [
    zh ? `架构分析覆盖：${c.analyzedFiles} / ${c.eligibleFiles} 个已发现的非测试源码文件（仅支持的语言）`
       : `Architecture coverage: ${c.analyzedFiles} / ${c.eligibleFiles} discovered non-test source files in supported languages`,
  ];
  if (c.percent !== null) lines[0] += ` (${c.percent}%)`;
  if (!c.discoveryComplete) {
    lines.push(zh ? "目录遍历不完整，实际总数未知" : "Incomplete discovery, total unknown");
    if (c.walkLimitReached) lines.push(zh ? `已达遍历上限 ${walkFiles} 个文件` : `walk limit: ${walkFiles} files`);
    if (c.depthLimitedDirs) lines.push(zh ? `${c.depthLimitedDirs} 个目录超过深度 ${depth}` : `${c.depthLimitedDirs} directories beyond depth ${depth}`);
    if (c.unreadableDirs) lines.push(zh ? `${c.unreadableDirs} 个目录不可读` : `${c.unreadableDirs} unreadable directories`);
  }
  if (c.skippedByModuleLimit) lines.push(zh
    ? `${c.limitedModules} 个模块达到每模块 ${filesPerModule} 个文件上限，跳过 ${c.skippedByModuleLimit} 个`
    : `${c.skippedByModuleLimit} skipped at ${filesPerModule} files per module (${c.limitedModules} modules)`);
  if (c.skippedByTotalLimit) lines.push(zh ? `达到总上限 ${totalFiles}，跳过 ${c.skippedByTotalLimit} 个` : `${c.skippedByTotalLimit} skipped at global limit ${totalFiles}`);
  if (c.unreadableFiles) lines.push(zh ? `${c.unreadableFiles} 个文件不可读` : `${c.unreadableFiles} unreadable files`);
  if (c.truncatedFiles) lines.push(zh ? `${c.truncatedFiles} 个文件仅读取前 ${fileBytes / 1024} KiB` : `${c.truncatedFiles} files read only up to ${fileBytes / 1024} KiB`);
  if (c.supplementalFiles || c.fileOnlyPaths) lines.push(zh
    ? `定位索引另扫描 ${c.supplementalFiles} 个文件，仅记录路径 ${c.fileOnlyPaths} 条，均不额外计入架构覆盖率`
    : `Source lookup scanned ${c.supplementalFiles} additional files and recorded ${c.fileOnlyPaths} paths without declarations. Neither increases architecture coverage`);
  if (c.filesAtDeclarationLimit) lines.push(zh
    ? `${c.filesAtDeclarationLimit} 个文件达到每文件 ${MAX_DECLARATIONS_PER_FILE} 条声明上限`
    : `${c.filesAtDeclarationLimit} files reached the limit of ${MAX_DECLARATIONS_PER_FILE} declarations per file`);
  if (c.omittedDeclarations) lines.push(zh
    ? `定位索引收录 ${c.declarations} 条声明，受索引预算限制另有 ${c.omittedDeclarations} 条已提取的声明未收录`
    : `Source lookup retained ${c.declarations} declarations and omitted ${c.omittedDeclarations} extracted declarations due to index limits`);
  if (c.analyzedModules > MAX_TOPOLOGY_MODULES) lines.push(zh
    ? `已分析 ${c.analyzedModules} 个模块，拓扑图展示排名前 ${MAX_TOPOLOGY_MODULES} 个`
    : `topology shows ${MAX_TOPOLOGY_MODULES} of ${c.analyzedModules} analyzed modules`);
  return lines.join(zh ? "。" : ". ");
}

export interface DeepCodebaseAnalysis {
  coverage: AnalysisCoverage;
  repoName: string;
  rootPath: string;
  totalFiles: number;
  totalLines: number;
  languages: Record<string, number>;
  manifests: string[];
  modules: AnalyzedModule[];
  moduleEdges: Array<{ from: string; to: string; weight: number; files: string[] }>;
  readingPath: Array<{ relPath: string; moduleKey: string; pageRank: number; reason: string }>;
  sourceLocations?: string[];
  sourceCalls?: string[];
  /** Eligible paths without a retained declaration. No synthetic line numbers. */
  fileOnlyPaths?: string[];
  recentCommits: string[];
  readmeExcerpt: string;
  overviewExcerpt: string;
  runScripts: Array<{ name: string; command: string }>;
  binCommands: string[];
  quickStartExcerpt: string;
  architectureMermaid: string;
  executionMermaid: string;
  renderedSnapshot: string;
}

const PROJECT_ROOT_MARKERS = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "README.md", "readme.md", ".git"];

/**
 * If the user points at a workspace wrapper directory (e.g. `daily-fix-workspace/` containing
 * `repository/` + `evidence/`), automatically descend into the sole nested project root so we
 * analyze the actual codebase instead of treating `repository` as a single flat module.
 */
export function resolveEffectiveRepoRoot(inputDir: string): string {
  const hasRootMarker = PROJECT_ROOT_MARKERS.some((m) => fs.existsSync(path.join(inputDir, m)));
  if (hasRootMarker) return inputDir;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(inputDir, { withFileTypes: true });
  } catch {
    return inputDir;
  }

  const projectChildren: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name) || entry.name === "worktrees") continue;
    const childDir = path.join(inputDir, entry.name);
    const hasGit = fs.existsSync(path.join(childDir, ".git"));
    const hasManifestOrReadme = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "README.md", "readme.md"].some(
      (m) => fs.existsSync(path.join(childDir, m))
    );
    if (hasGit && hasManifestOrReadme) {
      projectChildren.push(childDir);
    }
  }

  return projectChildren.length === 1 ? projectChildren[0] : inputDir;
}

/**
 * Deep static codebase analyzer: builds file & module import graphs, runs PageRank to rank
 * architectural hubs, extracts key source excerpts, and synthesizes valid Mermaid diagrams.
 */
export function analyzeCodebaseDeep(
  repoDir: string,
  explicitTitle?: string,
  lang: "en" | "zh" = "en",
  cache?: SourceCache
): DeepCodebaseAnalysis {
  const isZh = lang === "zh";
  const initialDir = path.resolve(repoDir);
  if (!fs.existsSync(initialDir) || !fs.statSync(initialDir).isDirectory()) {
    throw new Error(`Codebase directory not found: ${initialDir}`);
  }
  const resolved = resolveEffectiveRepoRoot(initialDir);

  const repoName = explicitTitle?.trim() || detectRepoDisplayName(resolved);
  const languages: Record<string, number> = {};
  const manifests: string[] = [];
  const packageNameToModule = new Map<string, string>();
  const moduleToPackageName = new Map<string, string>();
  const rawFiles: Array<{ fullPath: string; relPath: string; ext: string }> = [];
  const paths = new Set<string>();
  const extraScripts: typeof rawFiles = [];
  const moduleScripts: typeof rawFiles = [];

  const moduleCounts = new Map<string, number>();
  const limitedModules = new Set<string>();
  let eligibleFiles = 0;
  let skippedByModuleLimit = 0;
  let skippedByTotalLimit = 0;
  let truncatedFiles = 0;
  let goModulePath = "";
  const walk = walkFilesStratified(resolved, (fullPath) => {
    const relPath = path.relative(resolved, fullPath).replace(/\\/g, "/");
    const base = path.basename(fullPath);
    const ext = path.extname(fullPath).toLowerCase();

    // Collect paths during the existing bounded walk, even for modules that
    // exhausted their parse allowance. Do not open additional source files.
    if (paths.size < MAX_FILE_PATHS && isLocationSource(relPath)) paths.add(relPath);
    // Count eligible names even after both indexes fill. Keep the original
    // walk limits and do not open any more files or manifests past the cap.
    const eligible = CODE_EXTENSIONS.has(ext) && !isTestFilePath(relPath);
    if (eligible) eligibleFiles++;
    if (rawFiles.length >= MAX_TOTAL_FILES) {
      if (eligible) skippedByTotalLimit++;
      return;
    }

    if (["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "Dockerfile"].includes(base)) {
      manifests.push(relPath);
      if (base === "package.json") {
        try {
          const modKey = deriveModuleKey(relPath);
          // Only bind a package.json to a module when it sits at the exact module root
          if (modKey !== "root" && relPath === `${modKey}/package.json`) {
            const pkg = JSON.parse(readFileHeadUtf8(fullPath, 64 * 1024)) as { name?: string };
            if (pkg.name) {
              packageNameToModule.set(pkg.name, modKey);
              moduleToPackageName.set(modKey, pkg.name);
            }
          }
        } catch {
          // ignore invalid json
        }
      } else if (base === "go.mod" && relPath === "go.mod") {
        try {
          const goMod = readFileHeadUtf8(fullPath, 32 * 1024);
          const m = goMod.match(/^module\s+(\S+)/m);
          if (m) goModulePath = m[1].trim();
        } catch {
          // ignore
        }
      }
    }

    if (!eligible) return;
    const modKey = deriveModuleKey(relPath);
    const curCount = moduleCounts.get(modKey) ?? 0;
    if (curCount >= MAX_FILES_PER_MODULE) {
      skippedByModuleLimit++;
      limitedModules.add(modKey);
      const extras = modKey === "root" ? extraScripts : moduleScripts;
      if (extras.length < MAX_EXTRA_ROOT_SCRIPTS && !base.startsWith("_")
        && /\.[jt]sx?$/.test(ext) && isLocationSource(relPath)) {
        extras.push({ fullPath, relPath, ext });
      }
      return;
    }

    moduleCounts.set(modKey, curCount + 1);
    rawFiles.push({ fullPath, relPath, ext });
  });

  const fileSet = new Set(rawFiles.map((f) => f.relPath));
  const files: AnalyzedFile[] = [];
  const extraFiles: FileFacts[] = [];
  const primaryFiles: FileFacts[] = [];
  const sourceFiles = new Map<string, FileFacts>();
  function collect(file: string, ext: string, source: string, group: FileFacts[]) {
    const digest = createHash("sha256").update("source-v5\0").update(source).digest("hex");
    let facts = cache?.load(resolved, file, digest);
    if (!facts) {
      facts = extractFileFacts(file, ext, stripCommentsPreserveLines(source, ext, true), source);
      cache?.save(resolved, file, digest, facts);
    }
    sourceFiles.set(file, facts);
    group.push(facts);
    return facts.imports;
  }
  let totalLines = 0;

  // Keep a separate root allowance so nested builds do not displace public entry points.
  for (const { fullPath, relPath, ext } of [...extraScripts,...moduleScripts].slice(0,MAX_EXTRA_ROOT_SCRIPTS)) {
    let source: string;
    try {
      source = readFileHeadUtf8(fullPath, 16 * 1024);
    } catch {
      continue;
    }
    collect(relPath, ext, source, extraFiles);
  }

  for (const rf of rawFiles) {
    let content = "";
    try {
      content = readFileHeadUtf8(rf.fullPath, MAX_READ_FILE_BYTES, () => truncatedFiles++);
    } catch {
      continue;
    }
    languages[rf.ext] = (languages[rf.ext] ?? 0) + 1;
    const lineCount = countLinesFast(content);
    totalLines += lineCount;
    // Imports and bindings use the same syntax tree, independently of the excerpt budget.
    const rawImports = isLocationSource(rf.relPath)
      ? collect(rf.relPath, rf.ext, content, primaryFiles)
      : extractImports(content, rf.ext);
    const clipped = content.slice(0, 24_000);

    const exports = extractSymbols(clipped, rf.ext);
    const routes = extractApiRoutes(clipped, rf.ext);
    const resolvedImports = resolveImportTargets(
      rf.relPath,
      rf.ext,
      rawImports,
      fileSet,
      packageNameToModule,
      goModulePath
    );

    files.push({
      relPath: rf.relPath,
      moduleKey: deriveModuleKey(rf.relPath),
      ext: rf.ext,
      lines: lineCount,
      exports,
      routes,
      rawImports,
      resolvedImports,
      pageRank: 1,
      excerpt: buildCompactExcerpt(clipped, 1800),
    });
  }

  cache?.prune(resolved, new Set(sourceFiles.keys()));
  const sourceLocations = selectRows(extraFiles, MAX_SOURCE_LOCATIONS / 4);
  sourceLocations.push(...selectRows(primaryFiles, MAX_SOURCE_LOCATIONS - sourceLocations.length));
  for (const row of sourceLocations) {
    const declaration = parseDeclaration(row);
    if (declaration) paths.delete(declaration.file);
  }

  // Run PageRank over file-level dependency graph (18 iterations, d = 0.85)
  computePageRank(files);

  // Aggregate module-level graph
  const modMap = new Map<string, AnalyzedFile[]>();
  for (const f of files) {
    const arr = modMap.get(f.moduleKey) ?? [];
    arr.push(f);
    modMap.set(f.moduleKey, arr);
  }

  const edgeFiles = new Map<string, string[]>();
  const dependsOnMap = new Map<string, Set<string>>();
  const dependedByMap = new Map<string, Set<string>>();

  for (const f of files) {
    for (const target of f.resolvedImports) {
      const targetMod = target.startsWith("mod:") ? target.slice(4) : deriveModuleKey(target);
      if (!targetMod || targetMod === f.moduleKey || !modMap.has(targetMod)) continue;
      const edgeKey = `${f.moduleKey}\0${targetMod}`;
      const evidence = edgeFiles.get(edgeKey) ?? [];
      evidence.push(f.relPath);
      edgeFiles.set(edgeKey, evidence);
      const depSet = dependsOnMap.get(f.moduleKey) ?? new Set<string>();
      depSet.add(targetMod);
      dependsOnMap.set(f.moduleKey, depSet);
      const revSet = dependedByMap.get(targetMod) ?? new Set<string>();
      revSet.add(f.moduleKey);
      dependedByMap.set(targetMod, revSet);
    }
  }

  const moduleEdges = Array.from(edgeFiles.entries())
    .map(([k, files]) => {
      const [from, to] = k.split("\0");
      return { from, to, weight: files.length, files: [...new Set(files)].sort() };
    })
    .sort((a, b) => b.weight - a.weight);

  const modules: AnalyzedModule[] = Array.from(modMap.entries())
    .map(([key, modFiles]): AnalyzedModule => {
      const sortedFiles = [...modFiles].sort((a, b) => b.pageRank - a.pageRank);
      const allExports = Array.from(new Set(sortedFiles.flatMap((f) => f.exports)));
      const exports = allExports.slice(0, 20);
      const routes = Array.from(new Set(sortedFiles.flatMap((f) => f.routes))).slice(0, 12);
      const entrypoints = sortedFiles
        .filter((f) => /(index|main|server|app|cli|vault)\.[a-z]+$/i.test(f.relPath))
        .slice(0, 4)
        .map((f) => f.relPath);
      const dependsOn = Array.from(dependsOnMap.get(key) ?? []).sort();
      const dependedBy = Array.from(dependedByMap.get(key) ?? []).sort();
      const modPr = sortedFiles.reduce((acc, f) => acc + f.pageRank, 0);

      return {
        key,
        packageName: moduleToPackageName.get(key),
        fileCount: modFiles.length,
        filePaths: modFiles.map((file) => file.relPath).sort(),
        totalLines: modFiles.reduce((acc, f) => acc + f.lines, 0),
        pageRank: Number(modPr.toFixed(3)),
        exports,
        allExports,
        routes,
        entrypoints: entrypoints.length ? entrypoints : sortedFiles.slice(0, 2).map((f) => f.relPath),
        entrypointKind: entrypoints.length ? "named" : "ranked",
        dependsOn,
        dependedBy,
        topFiles: sortedFiles.slice(0, 5),
        mermaidDiagram: buildModuleMermaid(key, sortedFiles.slice(0, 6), dependsOn, dependedBy, isZh),
      };
    })
    .sort((a, b) => b.pageRank - a.pageRank)
    .slice(0, 14);

  const readingPath = [...files]
    .filter((f) => !f.relPath.includes(".test.") && !f.relPath.includes("__tests__"))
    .sort((a, b) => b.pageRank - a.pageRank)
    .slice(0, 8)
    .map((f) => ({
      relPath: f.relPath,
      moduleKey: f.moduleKey,
      pageRank: Number(f.pageRank.toFixed(3)),
      reason: isZh
        ? f.routes.length > 0
          ? `暴露 ${f.routes.length} 个 API 路由与 ${f.exports.length} 个导出符号`
          : f.exports.length > 0
            ? `核心枢纽文件，导出 ${f.exports.slice(0, 3).join("、")}`
            : `高中心度模块入口（共 ${f.lines} 行）`
        : f.routes.length > 0
          ? `Exposes ${f.routes.length} API route(s) & ${f.exports.length} symbol(s)`
          : f.exports.length > 0
            ? `Core hub exporting ${f.exports.slice(0, 3).join(", ")}`
            : `High-centrality module entrypoint (${f.lines} LOC)`,
    }));

  let recentCommits: string[] = [];
  try {
    const out = execFileSync(
      "git",
      ["-C", resolved, "log", "-n", "15", "--pretty=format:%h %ad %s", "--date=short"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5_000,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      }
    );
    recentCommits = out.split("\n").filter(Boolean);
  } catch {
    // not a git repo or timed out
  }

  let readmeExcerpt = "";
  let overviewExcerpt = "";
  let quickStartExcerpt = "";
  for (const candidate of ["README.md", "readme.md", "README.MD"]) {
    const p = path.join(resolved, candidate);
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const fullReadme = readFileHeadUtf8(p, MAX_READ_FILE_BYTES);
        readmeExcerpt = fullReadme.slice(0, 6000);
        overviewExcerpt = extractOverviewFromReadme(fullReadme);
        quickStartExcerpt = extractQuickStartFromReadme(fullReadme);
        break;
      }
    } catch {
      // unreadable or non-regular file
    }
  }

  const runScripts: Array<{ name: string; command: string }> = [];
  const binCommands: string[] = [];
  const rootPkgPath = path.join(resolved, "package.json");
  if (fs.existsSync(rootPkgPath)) {
    try {
      const pkg = JSON.parse(readFileHeadUtf8(rootPkgPath, 128 * 1024)) as {
        description?: string;
        scripts?: Record<string, string>;
        bin?: string | Record<string, string>;
      };
      if (!overviewExcerpt && typeof pkg.description === "string" && pkg.description.trim()) {
        overviewExcerpt = pkg.description.trim();
      }
      if (pkg.scripts) {
        const priorityScripts = ["dev", "start", "serve", "gateway", "cli", "build", "test", "setup", "onboard"];
        const entries = Object.entries(pkg.scripts).sort(([a], [b]) => {
          const ia = priorityScripts.findIndex((p) => a.toLowerCase().includes(p));
          const ib = priorityScripts.findIndex((p) => b.toLowerCase().includes(p));
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
        for (const [name, command] of entries.slice(0, 14)) {
          runScripts.push({ name, command });
        }
      }
      if (typeof pkg.bin === "string") {
        binCommands.push(`${repoName} -> ${pkg.bin}`);
      } else if (pkg.bin && typeof pkg.bin === "object") {
        for (const [cmd, target] of Object.entries(pkg.bin)) {
          binCommands.push(`${cmd} -> ${target}`);
        }
      }
    } catch {
      // ignore invalid package.json
    }
  }

  const architectureMermaid = buildArchitectureMermaid(repoName, modules, moduleEdges, isZh);
  // Only resolved call sites can support a call arrow. A static import alone
  // (including a type import or a re-export) belongs in the topology only.
  const displayed = modules.slice(0, 4);
  const moduleByFile = new Map<string, string>();
  for (const m of displayed) for (const file of m.filePaths) moduleByFile.set(file, m.key);
  const calls = new Map<string, ModuleCall>();
  const sourceCalls = linkCalls(sourceFiles, sourceLocations, (file, line, target) => {
    const from = moduleByFile.get(file);
    const to = moduleByFile.get(target);
    if (!from || !to || from === to) return;
    const key = from + "\0" + to;
    if (!calls.has(key)) calls.set(key, { from, to, file, line });
  });
  const executionMermaid = buildExecutionSequenceMermaid(displayed, [...calls.values()], isZh);

  const discoveryComplete = !walk.limitReached && !walk.depthLimitedDirs && !walk.unreadableDirs;
  const declarationCounts = Array.from(sourceFiles.values(), file => file.rows.length);
  const coverage: AnalysisCoverage = {
    eligibleFiles, analyzedFiles: files.length, discoveryComplete,
    // Truncate instead of rounding nearly complete partial scans up to 100%.
    percent: discoveryComplete && eligibleFiles ? Math.floor(files.length * 1000 / eligibleFiles) / 10 : null,
    walkLimitReached: walk.limitReached, depthLimitedDirs: walk.depthLimitedDirs, unreadableDirs: walk.unreadableDirs,
    skippedByTotalLimit, skippedByModuleLimit, limitedModules: limitedModules.size,
    unreadableFiles: rawFiles.length - files.length, truncatedFiles, analyzedModules: modMap.size,
    supplementalFiles: extraFiles.length, declarations: sourceLocations.length, fileOnlyPaths: paths.size,
    omittedDeclarations: declarationCounts.reduce((sum, n) => sum + n, 0) - sourceLocations.length,
    filesAtDeclarationLimit: declarationCounts.filter(n => n === MAX_DECLARATIONS_PER_FILE).length,
    limits: {
      totalFiles: MAX_TOTAL_FILES, filesPerModule: MAX_FILES_PER_MODULE, fileBytes: MAX_READ_FILE_BYTES,
      walkFiles: MAX_WALK_ENTRIES, depth: MAX_WALK_DEPTH,
    },
  };
  const renderedSnapshot = [
    `# Deep Codebase Analysis: ${repoName}`,
    `Files: ${files.length} | Lines: ${totalLines} | Modules: ${modMap.size}`,
    formatCodebaseCoverage(coverage, lang),
    `Languages: ${Object.entries(languages).map(([k, v]) => `${k}(${v})`).join(", ")}`,
    `Manifests: ${manifests.join(", ")}`,
    "",
    "## Module Dependency Edges",
    ...moduleEdges.map((e) => `- ${e.from} --> ${e.to} (weight ${e.weight})`),
    "",
    "## Modules (PageRank Ordered)",
    ...modules.map(
      (m) =>
        `- ${m.key}${m.packageName ? ` [${m.packageName}]` : ""}: ${m.fileCount} files, ${m.totalLines} LOC, PR=${m.pageRank}, exports=[${m.exports.slice(0, 8).join(", ")}], deps=[${m.dependsOn.join(", ")}]`
    ),
    "",
    "## Recommended Reading Path",
    ...readingPath.map((r, i) => `${i + 1}. ${r.relPath} (PR=${r.pageRank}) — ${r.reason}`),
  ].join("\n");

  return {
    repoName,
    coverage,
    rootPath: resolved,
    totalFiles: files.length,
    totalLines,
    languages,
    manifests,
    modules,
    moduleEdges,
    readingPath,
    sourceLocations,
    sourceCalls,
    fileOnlyPaths: [...paths],
    recentCommits,
    readmeExcerpt,
    overviewExcerpt,
    runScripts,
    binCommands,
    quickStartExcerpt,
    architectureMermaid,
    executionMermaid,
    renderedSnapshot,
  };
}

function deriveModuleKey(relPath: string): string {
  return deriveAdaptiveModuleKey(relPath);
}

/**
 * Linear O(N) comment stripper preserving string literals and line count so commented-out
 * imports/exports never create ghost dependency edges or phantom symbols.
 */
export function stripCommentsPreserveLines(content: string, ext: string, maskStrings = false): string {
  const isHashLang = ext === ".py" || ext === ".rb";
  const isCStyle = !isHashLang;
  const js = /\.[cm]?[jt]sx?$/.test(ext);
  // A nested template can contain backticks inside interpolations. The
  // first unescaped backtick is not necessarily the end of the literal.
  if (maskStrings && js && content.includes("`") && content.includes("${")) {
    const chunks: string[] = [];
    let offset = 0;
    sourceParser(ext).parse(content).iterate({
      enter(node) {
        if (node.name !== "TemplateString" && node.name !== "RegExp") return;
        chunks.push(content.slice(offset, node.from), content.slice(node.from, node.to).replace(/[^\r\n]+/g, " "));
        offset = node.to;
        return false;
      },
    });
    content = chunks.join("") + content.slice(offset);
  }
  let out = "";
  let i = 0;
  const n = content.length;

  while (i < n) {
    const ch = content[i];
    const next = i + 1 < n ? content[i + 1] : "";

    // Preserve string / template literals intact (skipping escapes)
    if (ch === '"' || ch === "'" || (isCStyle && ch === "`")) {
      const quote = isHashLang && content.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      out += maskStrings ? " " : quote;
      i += quote.length;
      while (i < n) {
        const c = content[i];
        if (content.startsWith(quote, i)) {
          if (!maskStrings) out += quote;
          i += quote.length;
          break;
        }
        if (!maskStrings || c === "\n") out += c;
        if (c === "\\" && i + 1 < n) {
          i++;
          if (!maskStrings || content[i] === "\n") out += content[i];
        }
        i++;
      }
      continue;
    }

    // C-style line comment //
    if (isCStyle && ch === "/" && next === "/") {
      i += 2;
      while (i < n && content[i] !== "\n") i++;
      continue;
    }

    // C-style block comment /* ... */ (preserve newlines)
    if (isCStyle && ch === "/" && next === "*") {
      i += 2;
      while (i < n) {
        if (content[i] === "*" && i + 1 < n && content[i + 1] === "/") {
          i += 2;
          break;
        }
        if (content[i] === "\n") out += "\n";
        i++;
      }
      continue;
    }

    // Regex literals may include quotes, backticks and slashes. Only consume
    // a complete literal in expression position, never a division operator.
    if (js && ch === "/" && /(?:^|[=(:,!?;{\[]|\breturn)\s*$/.test(content.slice(Math.max(0, i - 48), i))) {
      let inClass = false;
      let end = i + 1;
      for (; end < n && content[end] !== "\n" && content[end] !== "\r"; end++) {
        const c = content[end];
        if (c === "\\" && !/[\r\n]/.test(content[end + 1] ?? "")) end++;
        else if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (!inClass && c === "/") break;
      }
      if (content[end] === "/") {
        out += maskStrings ? " " : content.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }

    // Hash line comment # (Python/Ruby)
    if (isHashLang && ch === "#") {
      i++;
      while (i < n && content[i] !== "\n") i++;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

function extractSymbols(content: string, ext = ".ts"): string[] {
  const clean = stripCommentsPreserveLines(content, ext);
  const symbols = new Set<string>(extractLanguageSymbols(clean, ext, 16));
  // Also capture explicit named JS/TS re-export lists: `export { Foo, Bar as Baz }`
  if (symbols.size < 16 && /^\.(?:[jt]sx?|[mc][jt]s)$/.test(ext)) {
    for (const block of clean.matchAll(/^[ \t]*export[ \t]+(?:type[ \t]+)?\{([^};'"`]{1,320})\}/gm)) {
      for (const item of block[1].split(",")) {
        const parts = item.trim().split(/\s+as\s+/i);
        const exported = (parts[1] || parts[0] || "").replace(/^type\s+/i, "").trim();
        if (/^[A-Za-z_][A-Za-z0-9_]+$/.test(exported)) {
          symbols.add(exported);
          if (symbols.size >= 16) break;
        }
      }
      if (symbols.size >= 16) break;
    }
  }
  return Array.from(symbols);
}

function extractApiRoutes(content: string, ext = ".ts"): string[] {
  const clean = stripCommentsPreserveLines(content, ext);
  return extractLanguageApiRoutes(clean, ext, 10);
}

function extractImports(content: string, ext: string): string[] {
  if (/^\.(?:[jt]sx?|[mc][jt]s|py|rs|go)$/.test(ext)) return scanImports(content, ext).modules;
  const clean = stripCommentsPreserveLines(content.slice(0, 24_000), ext);
  const imports = new Set<string>();
  if ([".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp"].includes(ext)) {
    // Local relative includes: #include "foo/bar.h"
    for (const m of clean.matchAll(/^[ \t]*#include[ \t]+"([^"\r\n]+)"/gm)) {
      if (m[1]) imports.add(m[1]);
    }
  } else if ([".java", ".kt", ".kts", ".scala"].includes(ext)) {
    for (const m of clean.matchAll(/^[ \t]*import[ \t]+(?:static[ \t]+)?([A-Za-z0-9_.]+)/gm)) {
      if (m[1]) imports.add(m[1]);
    }
  } else if (ext === ".rb") {
    for (const m of clean.matchAll(/^[ \t]*require_relative[ \t]+["']([^"'\r\n]+)["']/gm)) {
      if (m[1]) imports.add(m[1]);
    }
  } else if (ext === ".php") {
    for (const m of clean.matchAll(/^[ \t]*use[ \t]+([A-Za-z0-9_\\]+)/gm)) {
      if (m[1]) imports.add(m[1]);
    }
  }
  return Array.from(imports);
}

function resolveImportTargets(
  fromRelPath: string,
  ext: string,
  rawImports: string[],
  fileSet: Set<string>,
  packageNameToModule: Map<string, string>,
  goModulePath: string
): string[] {
  const resolved = new Set<string>();
  const fromDir = path.posix.dirname(fromRelPath);

  for (const imp of rawImports) {
    if (/^\.(?:[jt]sx?|[mc][jt]s)$/.test(ext)) {
      if (imp.startsWith(".")) {
        // Use the same extension mapping as cross-file call resolution.
        const match = targets(fromRelPath, imp).find((candidate) => fileSet.has(candidate));
        if (match) resolved.add(match);
      } else {
        const name = imp.split("/").slice(0, imp.startsWith("@") ? 2 : 1).join("/");
        const key = packageNameToModule.get(name);
        if (key) resolved.add("mod:" + key);
      }
      continue;
    }

    // Python imports (relative .foo or package a.b)
    if (ext === ".py") {
      if (imp.startsWith(".")) {
        const leadingDots = imp.match(/^\.+/)?.[0].length ?? 1;
        const rest = imp.slice(leadingDots).replace(/\./g, "/");
        let baseDir = fromDir === "." ? "" : fromDir;
        for (let k = 1; k < leadingDots; k++) {
          baseDir = path.posix.dirname(baseDir);
          if (baseDir === ".") baseDir = "";
        }
        const joined = path.posix.normalize(baseDir ? `${baseDir}/${rest}` : rest).replace(/^\/+/, "");
        const match = [`${joined}.py`, `${joined}/__init__.py`].find((c) => fileSet.has(c));
        if (match) resolved.add(match);
      } else {
        const rel = imp.replace(/\./g, "/");
        const match = [`${rel}.py`, `${rel}/__init__.py`, `src/${rel}.py`, `src/${rel}/__init__.py`].find((c) =>
          fileSet.has(c)
        );
        if (match) resolved.add(match);
      }
      continue;
    }

    // Rust crate::foo::bar imports
    if (ext === ".rs" && imp.startsWith("crate::")) {
      const segs = imp.slice("crate::".length).split("::").filter(Boolean);
      for (let len = segs.length; len >= 1; len--) {
        const rel = segs.slice(0, len).join("/");
        const match = [`src/${rel}.rs`, `src/${rel}/mod.rs`, `${rel}.rs`, `${rel}/mod.rs`].find((c) =>
          fileSet.has(c)
        );
        if (match) {
          resolved.add(match);
          break;
        }
      }
      continue;
    }

    // Go internal module imports (matched via go.mod module path)
    if (ext === ".go" && goModulePath && imp.startsWith(`${goModulePath}/`)) {
      const subDir = imp.slice(goModulePath.length + 1);
      const targetMod = deriveModuleKey(`${subDir}/main.go`);
      if (targetMod) resolved.add(`mod:${targetMod}`);
      continue;
    }

    // C/C++ local #include "foo/bar.h"
    if ([".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp"].includes(ext)) {
      const relCand = path.posix.normalize(path.posix.join(fromDir, imp));
      const directCand = [relCand, imp, `include/${imp}`, `src/${imp}`].find((c) => fileSet.has(c));
      if (directCand) resolved.add(directCand);
      continue;
    }

    // Ruby require_relative "foo/bar"
    if (ext === ".rb") {
      const joined = path.posix.normalize(path.posix.join(fromDir, imp));
      const match = [joined, `${joined}.rb`].find((c) => fileSet.has(c));
      if (match) resolved.add(match);
      continue;
    }

    // Java / Kotlin / Scala package imports matched by trailing path segments
    if ([".java", ".kt", ".kts", ".scala"].includes(ext)) {
      const asPath = imp.replace(/\./g, "/");
      const suffix = `${asPath}${ext}`;
      for (const candidate of fileSet) {
        if (candidate.endsWith(`/${suffix}`) || candidate === suffix) {
          resolved.add(candidate);
          break;
        }
      }
      continue;
    }

    // PHP PSR-4 namespace imports (`App\Services\Billing`)
    if (ext === ".php") {
      const parts = imp.replace(/^\\+/, "").split("\\");
      const tail = `${parts.slice(-2).join("/")}.php`;
      for (const candidate of fileSet) {
        if (candidate.endsWith(`/${tail}`) || candidate === tail) {
          resolved.add(candidate);
          break;
        }
      }
    }
  }
  return Array.from(resolved);
}

function computePageRank(files: AnalyzedFile[]): void {
  const n = files.length;
  if (n === 0) return;
  const idxMap = new Map(files.map((f, i) => [f.relPath, i]));
  // Map module keys to their primary entrypoint file index so cross-package "mod:<key>" edges boost PageRank
  const modEntryIdx = new Map<string, number>();
  files.forEach((f, i) => {
    const existing = modEntryIdx.get(f.moduleKey);
    const isEntry = /(index|main|lib|mod|server|app|cli|vault)\.[a-z]+$/i.test(f.relPath);
    if (existing === undefined || isEntry) {
      modEntryIdx.set(f.moduleKey, i);
    }
  });

  const incoming: number[][] = Array.from({ length: n }, () => []);
  const outDegree = new Int32Array(n);

  files.forEach((f, i) => {
    for (const target of f.resolvedImports) {
      const j = target.startsWith("mod:") ? modEntryIdx.get(target.slice(4)) : idxMap.get(target);
      if (j !== undefined && j !== i) {
        incoming[j].push(i);
        outDegree[i]++;
      }
    }
  });

  let pr = new Float64Array(n).fill(1 / n);
  const damping = 0.85;

  for (let iter = 0; iter < 18; iter++) {
    const next = new Float64Array(n).fill((1 - damping) / n);
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (const src of incoming[j]) {
        sum += pr[src] / Math.max(1, outDegree[src]);
      }
      next[j] += damping * sum;
    }
    pr = next;
  }

  // Scale to intuitive 0.1 - 10.0 centrality score, lightly favoring entrypoints & rich symbol hubs
  const maxPr = Math.max(...pr, 0.0001);
  files.forEach((f, i) => {
    const symbolBoost = Math.min(0.35, f.exports.length * 0.03);
    const routeBoost = Math.min(0.3, f.routes.length * 0.05);
    f.pageRank = Number((((pr[i] / maxPr) * 1.0 + symbolBoost + routeBoost) * 10).toFixed(3));
  });
}

function safeMermaidId(prefix: string, raw: string): string {
  const slug = raw.replace(/[^A-Za-z0-9]/g, "_").slice(0, 28) || "node";
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 6);
  return `${prefix}_${slug}_${hash}`;
}

function escapeMermaidLabel(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/"/g, "'")
    .replace(/[`#;<>]/g, "")
    .trim();
}

function escapeMermaidParticipant(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/(?:-->|->>|;|#|:|")/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "Module";
}

function buildArchitectureMermaid(
  repoName: string,
  modules: AnalyzedModule[],
  edges: Array<{ from: string; to: string; weight: number }>,
  isZh = false
): string {
  const topMods = modules.slice(0, MAX_TOPOLOGY_MODULES);
  const modSet = new Set(topMods.map((m) => m.key));
  const lines = [
    "flowchart TD",
    `  subgraph Repo["${escapeMermaidLabel(repoName)} ${isZh ? "架构拓扑" : "Architecture"}"]`,
  ];

  if (topMods.length === 0) {
    lines.push(isZh ? '    Empty["未识别到源码模块"]' : '    Empty["No recognized source modules"]');
  } else {
    for (const m of topMods) {
      const id = safeMermaidId("mod", m.key);
      const fileLabel = isZh ? `${m.fileCount} 个文件` : m.fileCount === 1 ? "1 file" : `${m.fileCount} files`;
      const label = m.packageName
        ? `${m.key} (${m.packageName}) · ${fileLabel}`
        : `${m.key} · ${fileLabel}`;
      lines.push(`    ${id}["${escapeMermaidLabel(label)}"]`);
    }
  }
  lines.push("  end");

  const validEdges = edges.filter((e) => modSet.has(e.from) && modSet.has(e.to));
  for (const e of validEdges.slice(0, 18)) {
    const label = e.weight > 1 ? (isZh ? `|${e.weight} 次引用|` : `|${e.weight} imports|`) : "";
    lines.push(`  ${safeMermaidId("mod", e.from)} -->${label} ${safeMermaidId("mod", e.to)}`);
  }
  return lines.join("\n");
}

interface ModuleCall {
  from: string;
  to: string;
  file: string;
  line: number;
}

function buildExecutionSequenceMermaid(modules: AnalyzedModule[], calls: ModuleCall[], isZh: boolean): string {
  if (!modules.length) return "";
  const lines = ["sequenceDiagram"];
  for (const m of modules) {
    lines.push(`  participant ${safeMermaidId("mod", m.key)} as ${escapeMermaidParticipant(m.packageName || m.key)}`);
  }
  const note = calls.length
    ? isZh ? "静态调用点，排列顺序不代表执行顺序" : "Static call sites, no runtime order inferred"
    : isZh ? "未在所示模块之间解析到跨模块调用" : "No cross-module calls resolved among the displayed modules";
  const first = safeMermaidId("mod", modules[0].key);
  const last = safeMermaidId("mod", modules[modules.length - 1].key);
  lines.push(`  Note over ${first === last ? first : first + "," + last}: ${note}`);
  for (const { from, to, file, line } of calls.slice(0, 6)) {
    const site = escapeMermaidLabel(file).replace(/:/g, " ");
    lines.push(`  ${safeMermaidId("mod", from)}->>${safeMermaidId("mod", to)}: ${site}:${line}`);
  }
  return lines.join("\n");
}

function buildModuleMermaid(
  modKey: string,
  topFiles: AnalyzedFile[],
  dependsOn: string[],
  dependedBy: string[],
  isZh = false
): string {
  const lines = ["flowchart LR"];
  const centerId = safeMermaidId("mod", modKey);
  lines.push(`  ${centerId}["${isZh ? "模块" : "Module"}: ${escapeMermaidLabel(modKey)}"]`);

  for (const caller of dependedBy.slice(0, 4)) {
    lines.push(`  ${safeMermaidId("in", caller)}["${escapeMermaidLabel(caller)}"] --> ${centerId}`);
  }
  for (const dep of dependsOn.slice(0, 4)) {
    lines.push(`  ${centerId} --> ${safeMermaidId("out", dep)}["${escapeMermaidLabel(dep)}"]`);
  }
  for (const f of topFiles.slice(0, 4)) {
    const base = path.posix.basename(f.relPath);
    const unit = isZh ? `${f.lines}行` : `${f.lines}L`;
    lines.push(`  ${centerId} -.-> ${safeMermaidId("file", f.relPath)}["${escapeMermaidLabel(base)} (${unit})"]`);
  }
  return lines.join("\n");
}

function extractQuickStartFromReadme(readme: string): string {
  const lines = readme.split(/\r?\n/);
  const headingRe =
    /^(#{1,3})\s+.*?(?:quick\s*start|getting\s*started|install|usage|running|how\s+to\s+run|快速开始|启动|安装)/i;
  const anyHeadingRe = /^(#{1,3})\s+/;
  const sections: string[] = [];

  let inFence = false;
  let capturingLevel = 0;
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) sections.push(text);
    buffer = [];
    capturingLevel = 0;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      if (capturingLevel > 0) buffer.push(line);
      continue;
    }

    if (!inFence) {
      const hMatch = line.match(anyHeadingRe);
      if (hMatch) {
        const level = hMatch[1].length;
        if (capturingLevel > 0 && level <= capturingLevel) {
          flush();
          if (sections.length >= 2) break;
        }
        if (capturingLevel === 0 && headingRe.test(line)) {
          capturingLevel = level;
          buffer.push(line);
          continue;
        }
      }
    }

    if (capturingLevel > 0) {
      buffer.push(line);
    }
  }
  if (capturingLevel > 0 && sections.length < 2) flush();

  if (sections.length > 0) {
    return sections.join("\n\n").slice(0, 2800).trim();
  }

  // Fallback: capture first 2 fenced shell/bash code blocks (CRLF-safe)
  const codeBlocks = Array.from(readme.matchAll(/```(?:bash|sh|zsh|shell|console)?\r?\n([\s\S]*?)```/gi))
    .slice(0, 2)
    .map((m) => "```bash\n" + m[1].trim() + "\n```");
  return codeBlocks.join("\n\n").slice(0, 1800);
}

/**
 * Extracts a clean, human-readable project overview from README.md (stripping HTML banners,
 * badge bars, and nav link rows) so "What is <project>?" queries get grounded answers.
 */
function extractOverviewFromReadme(readme: string): string {
  // Strip HTML comments and centered badge/banner blocks before parsing prose
  const stripped = readme
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(?:p|div|picture|figure)\b[^>]*>[\s\S]*?<\/(?:p|div|picture|figure)>/gi, "")
    .replace(/<(?:img|br|hr|source)\b[^>]*\/?>/gi, "");

  const lines = stripped.split(/\r?\n/);
  const introParagraphs: string[] = [];
  let tagline = "";
  let inFence = false;
  let currentPara: string[] = [];

  const flushPara = () => {
    const joined = currentPara.join(" ").replace(/\s+/g, " ").trim();
    currentPara = [];
    if (!joined || joined.length < 24) return;
    // Skip badge-only or link-bar lines like "[Website](...) · [Docs](...)"
    if (/^(\[!?\[[^\]]*\]\([^)]*\)\]\([^)]*\)\s*)+$/.test(joined)) return;
    if (/^(?:\[[^\]]+\]\([^)]+\)\s*[·|•\-]\s*){2,}/.test(joined)) return;
    introParagraphs.push(joined);
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#\s+/.test(trimmed) && !tagline) {
      tagline = trimmed.replace(/^#\s+/, "").trim();
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      flushPara();
      if (introParagraphs.length > 0) break;
      // If no intro before the first H2, check if this H2 is itself an Overview/About/Intro section
      if (!/^##\s+.*(overview|about|intro|what is|why |features|简介|概述|是什么|特性)/i.test(trimmed)) {
        break;
      }
      continue;
    }
    if (!trimmed) {
      flushPara();
      if (introParagraphs.length >= 2) break;
      continue;
    }
    if (trimmed.startsWith("<") && trimmed.endsWith(">")) continue;
    currentPara.push(trimmed);
  }
  flushPara();

  if (introParagraphs.length === 0) {
    return tagline.slice(0, 300);
  }
  const combined = introParagraphs.slice(0, 2).join("\n\n").trim();
  if (combined.length <= 1500) return combined;
  const cut = combined.slice(0, 1500);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("。"), cut.lastIndexOf("\n"));
  return (lastStop > 400 ? cut.slice(0, lastStop + 1) : cut).trim();
}

function buildCompactExcerpt(content: string, maxChars: number): string {
  const lines = content.split(/\r?\n/);
  // Keep imports + top declarations/comments up to maxChars
  return lines.slice(0, 75).join("\n").slice(0, maxChars);
}

function walkFilesStratified(dir: string, visitor: (filePath: string) => void) {
  const walk = { visited: 0, limitReached: false, depthLimitedDirs: 0, unreadableDirs: 0 };
  const tierFor = (name: string) =>
    TIER0_CORE_ROOTS.has(name) ? 0 : TIER1_EXTENSION_ROOTS.has(name) ? 1 : name.startsWith(".") ? 3 : 2;

  function visit(folder: string, depth: number) {
    if (depth > MAX_WALK_DEPTH) {
      walk.depthLimitedDirs++;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      walk.unreadableDirs++;
      return;
    }
    // Preserve the priority of production roots and the order within each root.
    if (!depth) entries.sort((a, b) => tierFor(a.name) - tierFor(b.name) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      if (IGNORED_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
      if (walk.visited >= MAX_WALK_ENTRIES) {
        walk.limitReached = true;
        return;
      }
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) visit(full, depth + 1);
      else if (entry.isFile()) {
        walk.visited++;
        visitor(full);
      }
    }
  }
  visit(dir, 0);
  return walk;
}

export interface GitDiffDriftReport {
  repoPath: string;
  diffScope: string;
  changedFiles: string[];
  impactedModules: Array<{ moduleKey: string; files: string[] }>;
  impactedPages: Array<{ slug: string; title: string; matchedModules: string[] }>;
}

/**
 * Inspects git diff (either against an explicit --base ref, uncommitted working tree/staged
 * changes, or HEAD~1..HEAD) and maps changed source files to impacted compiled wiki pages.
 */
export function analyzeGitDiffDrift(
  repoDir: string,
  pages: Array<{ slug: string; title: string; body: string; tags: string[] }>,
  baseRef?: string
): GitDiffDriftReport {
  const resolved = resolveEffectiveRepoRoot(path.resolve(repoDir));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Repository directory not found: ${resolved}`);
  }

  const runGit = (args: string[]): string =>
    execFileSync("git", ["-C", resolved, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5_000,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });

  let diffScope = "";
  let changedFiles: string[] = [];

  if (baseRef?.trim()) {
    const cleanRef = baseRef.trim();
    if (cleanRef.startsWith("-")) {
      throw new Error(`Invalid git base ref: ${cleanRef}`);
    }
    diffScope = `${cleanRef}...HEAD`;
    changedFiles = runGit(["diff", "--name-only", `${cleanRef}...HEAD`])
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } else {
    // Check uncommitted working tree + staged changes first
    const statusOut = runGit(["status", "--porcelain"]);
    const dirty = statusOut
      .split(/\r?\n/)
      .map((l) => l.slice(3).trim())
      .filter(Boolean)
      .map((p) => (p.includes(" -> ") ? p.split(" -> ")[1].trim() : p));
    if (dirty.length > 0) {
      diffScope = "working-tree";
      changedFiles = Array.from(new Set(dirty));
    } else {
      diffScope = "HEAD~1..HEAD";
      try {
        changedFiles = runGit(["diff", "--name-only", "HEAD~1..HEAD"])
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
      } catch {
        changedFiles = [];
      }
    }
  }

  // Filter out wiki/lock/docs/CI/test noise so drift only tracks real production source changes
  const relevantFiles = changedFiles.filter((rel) => {
    const norm = rel.replace(/\\/g, "/");
    const segs = norm.split("/");
    if (segs.some((s) => IGNORED_DIRS.has(s) || s === ".wiki" || s === ".kolv")) return false;
    return !isNonProductionFile(norm);
  });

  const modMap = new Map<string, string[]>();
  for (const rel of relevantFiles) {
    const modKey = deriveModuleKey(rel.replace(/\\/g, "/"));
    const list = modMap.get(modKey) ?? [];
    list.push(rel);
    modMap.set(modKey, list);
  }

  const impactedModules = Array.from(modMap.entries())
    .map(([moduleKey, files]) => ({ moduleKey, files }))
    .sort((a, b) => b.files.length - a.files.length);

  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const titleMatchesExactModule = (lowerTitle: string, modLower: string): boolean => {
    // Match exact module boundary so `src` never falsely matches `Module: src/exec` or `Module: src/filter`
    const re = new RegExp("(?:^|[\\s:：(\\[`])" + escapeRe(modLower) + "(?:$|[\\s)\\]`，。,:])");
    return re.test(lowerTitle);
  };

  const impactedPages: GitDiffDriftReport["impactedPages"] = [];
  for (const p of pages) {
    const matched = new Set<string>();
    const lowerTitle = p.title.toLowerCase();
    const lowerSlug = p.slug.toLowerCase();
    const lowerBody = p.body.toLowerCase();
    for (const im of impactedModules) {
      const modLower = im.moduleKey.toLowerCase();
      const modSlug = modLower.replace(/[^a-z0-9]+/g, "-");
      if (
        titleMatchesExactModule(lowerTitle, modLower) ||
        lowerSlug.endsWith(`-${modSlug}`) ||
        lowerSlug === modSlug ||
        lowerSlug.endsWith("-architecture") ||
        lowerSlug.endsWith("-reading-guide") ||
        lowerBody.includes(`\`${modLower}\``) ||
        im.files.some((f) => lowerBody.includes(f.toLowerCase()))
      ) {
        matched.add(im.moduleKey);
      }
    }
    if (matched.size > 0) {
      impactedPages.push({
        slug: p.slug,
        title: p.title,
        matchedModules: Array.from(matched),
      });
    }
  }

  return {
    repoPath: resolved,
    diffScope,
    changedFiles: relevantFiles,
    impactedModules,
    impactedPages,
  };
}
