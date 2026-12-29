import path from "node:path";
import { deriveAdaptiveModuleKey } from "./language-profiles.js";
import { targets } from "./source-calls.js";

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

export function resolveImportTargets(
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
      const targetMod = deriveAdaptiveModuleKey(`${subDir}/main.go`);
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

export function computePageRank(files: AnalyzedFile[]): void {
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
