import fs from "node:fs";
import path from "node:path";
import { SUPPORTED_CODE_EXTENSIONS, deriveAdaptiveModuleKey, isTestFilePath } from "./language-profiles.js";
import { isLocationSource, MAX_FILE_PATHS } from "./source-locations.js";

export const MAX_READ_FILE_BYTES = 256 * 1024; // 256 KB head read cap per source/manifest/README file
const MAX_WALK_DEPTH = 20;
const MAX_WALK_ENTRIES = 25_000;

export function readFileHeadUtf8(fullPath: string, maxBytes = MAX_READ_FILE_BYTES, onTruncated?: () => void): string {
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

export const IGNORED_DIRS: ReadonlySet<string> = new Set([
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

/** Discover candidates and manifests in one bounded pass, before opening source files. */
export function scanCodebase(resolved: string) {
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
    const eligible = SUPPORTED_CODE_EXTENSIONS.has(ext) && !isTestFilePath(relPath);
    if (eligible) eligibleFiles++;
    if (rawFiles.length >= MAX_TOTAL_FILES) {
      if (eligible) skippedByTotalLimit++;
      return;
    }

    if (["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "Dockerfile"].includes(base)) {
      manifests.push(relPath);
      if (base === "package.json") {
        try {
          const modKey = deriveAdaptiveModuleKey(relPath);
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
    const modKey = deriveAdaptiveModuleKey(relPath);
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

  // Root scripts have priority over nested builds for supplemental lookups.
  const supplemental = [...extraScripts, ...moduleScripts].slice(0, MAX_EXTRA_ROOT_SCRIPTS);
  return {
    manifests, packageNameToModule, moduleToPackageName, goModulePath, rawFiles, supplemental, paths,
    discovery: {
      eligibleFiles, skippedByTotalLimit, skippedByModuleLimit, limitedModules: limitedModules.size,
      discoveryComplete: !walk.limitReached && !walk.depthLimitedDirs && !walk.unreadableDirs,
      walkLimitReached: walk.limitReached, depthLimitedDirs: walk.depthLimitedDirs, unreadableDirs: walk.unreadableDirs,
      limits: {
        totalFiles: MAX_TOTAL_FILES, filesPerModule: MAX_FILES_PER_MODULE, fileBytes: MAX_READ_FILE_BYTES,
        walkFiles: MAX_WALK_ENTRIES, depth: MAX_WALK_DEPTH,
      },
    },
  };
}
