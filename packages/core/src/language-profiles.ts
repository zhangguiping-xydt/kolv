import fs from "node:fs";
import path from "node:path";

export type LanguageFamily =
  | "js"
  | "python"
  | "go"
  | "rust"
  | "jvm"
  | "cfamily"
  | "swift"
  | "ruby"
  | "php"
  | "generic";

export function detectLanguageFamily(ext: string): LanguageFamily {
  const e = ext.toLowerCase();
  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"].includes(e)) return "js";
  if (e === ".py" || e === ".pyi") return "python";
  if (e === ".go") return "go";
  if (e === ".rs") return "rust";
  if ([".java", ".kt", ".kts", ".scala"].includes(e)) return "jvm";
  if ([".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx", ".cs"].includes(e)) return "cfamily";
  if (e === ".swift") return "swift";
  if (e === ".rb") return "ruby";
  if (e === ".php") return "php";
  return "generic";
}

export const SUPPORTED_CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".swift",
  ".rb",
  ".php",
  ".c",
  ".cc",
  ".cpp",
  ".cxx",
  ".h",
  ".hh",
  ".hpp",
  ".cs",
  ".sql",
]);

/**
 * Language-agnostic test file detector covering JS/TS, Python (pytest test_* & *_test),
 * Go (*_test.go), Rust (*_test.rs, tests/), Java/Kotlin (*Test.java, *Tests.java, *Spec.kt, src/test/),
 * C/C++ (*_test.cc, *_unittest.cpp), Ruby (*_spec.rb, spec/), Swift (*Tests.swift), PHP (*Test.php).
 */
export function isTestFilePath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/");
  const lower = norm.toLowerCase();
  const base = path.posix.basename(norm);
  const lowerBase = base.toLowerCase();

  if (
    /(^|\/)(__tests__|tests?|spec|specs|e2e|integration[-_]?tests?|unit[-_]?tests?|fixtures|testdata|__mocks__)\//.test(
      lower
    )
  ) {
    return true;
  }
  if (/^src\/test\//.test(lower) || /\/src\/test\//.test(lower)) {
    return true;
  }
  // JS/TS & general dot conventions
  if (/\.(test|spec)\.[a-z0-9]+$/i.test(lowerBase)) return true;
  // Python pytest: test_foo.py or foo_test.py or conftest.py
  if ((/^test_.+\.py$/i.test(lowerBase) || /_test\.py$/i.test(lowerBase) || lowerBase === "conftest.py")) {
    return true;
  }
  // Go / Rust / C / C++ / Ruby / PHP underscore conventions
  if (/_(test|tests|unittest|spec)\.(go|rs|c|cc|cpp|cxx|rb|php|swift|cs)$/i.test(lowerBase)) {
    return true;
  }
  // Java / Kotlin / Scala / C# / Swift / PHP PascalCase conventions: FooTest.java, FooTests.swift, FooSpec.kt
  if (/(Test|Tests|IT|Spec)\.(java|kt|kts|scala|swift|cs|php)$/.test(base)) {
    return true;
  }
  return false;
}

/**
 * Excludes tests, docs, lockfiles, generated assets, and editor/CI dot-config from production hotspot metrics.
 */
export function isNonProductionFile(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/");
  const lower = norm.toLowerCase();
  const base = path.posix.basename(lower);

  if (isTestFilePath(norm)) return true;
  if (
    lower.endsWith(".md") ||
    lower.endsWith(".mdx") ||
    lower.endsWith(".mdc") ||
    lower.endsWith(".rst") ||
    lower.endsWith(".adoc") ||
    lower.endsWith(".txt") ||
    lower.endsWith(".lock") ||
    lower.endsWith(".snap") ||
    lower.endsWith(".svg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".gif") ||
    lower.endsWith(".ico") ||
    lower.startsWith(".github/") ||
    lower.startsWith(".cursor/") ||
    lower.startsWith(".vscode/") ||
    lower.startsWith(".idea/") ||
    lower.startsWith(".agents/") ||
    /(^|\/)(docs?|documentation|examples?|samples?|benchmarks?|assets|man\/man\d)\//.test(lower) ||
    /(^|\/)man\/.*\.[1-8]$/.test(lower) ||
    base === "pnpm-lock.yaml" ||
    base === "package-lock.json" ||
    base === "yarn.lock" ||
    base === "cargo.lock" ||
    base === "poetry.lock" ||
    base === "uv.lock" ||
    base === "go.sum" ||
    base === "gemfile.lock" ||
    base === "composer.lock" ||
    base === "changelog.md" ||
    base === "license"
  ) {
    return true;
  }
  return false;
}

/**
 * Resolves a human-readable repository name across JS/TS, Rust, Go, Python, and Java/Maven manifests
 * when the directory itself has a generic checkout name like `repository` or `src`.
 */
export function detectRepoDisplayName(resolvedRoot: string): string {
  const folder = path.basename(resolvedRoot);
  if (!/^(?:repository|repo|src|worktree|code|app|workspace)$/i.test(folder)) {
    return folder;
  }

  // 1. package.json (JS/TS)
  try {
    const pkgPath = path.join(resolvedRoot, "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { name?: string };
      if (typeof pkg.name === "string" && pkg.name.trim()) {
        return pkg.name.trim().replace(/^@[^/]+\//, "");
      }
    }
  } catch {
    // try next manifest
  }

  // 2. Cargo.toml (Rust)
  try {
    const cargoPath = path.join(resolvedRoot, "Cargo.toml");
    if (fs.existsSync(cargoPath)) {
      const text = fs.readFileSync(cargoPath, "utf8");
      const pkgSection = text.match(/\[package\][\s\S]*?(?=\n\[|$)/);
      const nameMatch = (pkgSection?.[0] ?? text).match(/^\s*name\s*=\s*["']([^"']+)["']/m);
      if (nameMatch?.[1]) return nameMatch[1].trim();
    }
  } catch {
    // try next manifest
  }

  // 3. go.mod (Go)
  try {
    const goModPath = path.join(resolvedRoot, "go.mod");
    if (fs.existsSync(goModPath)) {
      const text = fs.readFileSync(goModPath, "utf8");
      const m = text.match(/^\s*module\s+(\S+)/m);
      if (m?.[1]) {
        const lastSeg = m[1].trim().split("/").filter(Boolean).pop();
        if (lastSeg && !/^v\d+$/.test(lastSeg)) return lastSeg;
      }
    }
  } catch {
    // try next manifest
  }

  // 4. pyproject.toml (Python)
  try {
    const pyPath = path.join(resolvedRoot, "pyproject.toml");
    if (fs.existsSync(pyPath)) {
      const text = fs.readFileSync(pyPath, "utf8");
      const projSection = text.match(/\[(?:project|tool\.poetry)\][\s\S]*?(?=\n\[|$)/);
      const nameMatch = (projSection?.[0] ?? text).match(/^\s*name\s*=\s*["']([^"']+)["']/m);
      if (nameMatch?.[1]) return nameMatch[1].trim();
    }
  } catch {
    // try next manifest
  }

  // 5. pom.xml (Java/Maven)
  try {
    const pomPath = path.join(resolvedRoot, "pom.xml");
    if (fs.existsSync(pomPath)) {
      const text = fs.readFileSync(pomPath, "utf8");
      const withoutParent = text.replace(/<parent>[\s\S]*?<\/parent>/, "");
      const m = withoutParent.match(/<artifactId>([^<]+)<\/artifactId>/);
      if (m?.[1]) return m[1].trim();
    }
  } catch {
    // fallback to folder name
  }

  return folder;
}

const CONTAINER_TOP_DIRS = new Set([
  "src",
  "packages",
  "apps",
  "services",
  "libs",
  "lib",
  "crates",
  "extensions",
  "plugins",
  "modules",
  "internal",
  "cmd",
  "pkg",
  "core",
  "include",
  "components",
]);

/**
 * Derives a clean, ecosystem-aware module/area key for any language layout:
 * - JS/TS/Rust/Python monorepo: `packages/<x>`, `crates/<x>`, `src/<x>`
 * - Go layout: `internal/<x>`, `cmd/<x>`, `pkg/<x>`
 * - Java/Kotlin Maven/Gradle layout: `src/main/java/<org>/<pkg>` -> `<module>` or `<pkg>`
 * - Python flat package layout: `<pkg>/<subpkg>` when nested ≥ 3 levels
 */
export function deriveAdaptiveModuleKey(relPath: string): string {
  const segs = relPath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (segs.length <= 1) return "root";

  // Java/Kotlin standard layout: [subproject/]src/main/(java|kotlin)/...
  const mainLangIdx = segs.findIndex(
    (s, idx) =>
      (s === "java" || s === "kotlin" || s === "scala") &&
      idx >= 2 &&
      segs[idx - 1] === "main" &&
      segs[idx - 2] === "src"
  );
  if (mainLangIdx >= 0) {
    // If inside a Gradle/Maven subproject (`billing/src/main/java/...`), use the subproject name
    if (mainLangIdx > 2) {
      return segs.slice(0, mainLangIdx - 2).join("/");
    }
    // Skip reverse-DNS prefix like `com/acme/app/<module>/File.java`
    const afterLang = segs.slice(mainLangIdx + 1, -1);
    if (afterLang.length >= 4) return afterLang.slice(2, 4).join("/");
    if (afterLang.length >= 1) return afterLang.join("/");
    return "src/main";
  }

  // Standard container roots across Node, Go, Rust, Python, C++
  if (CONTAINER_TOP_DIRS.has(segs[0])) {
    if (segs.length >= 3) {
      return `${segs[0]}/${segs[1]}`;
    }
    return segs[0];
  }

  // Flat package repos (e.g. Python `fastapi/routing/router.py` or Ruby `app/controllers/...`)
  if (segs.length >= 3) {
    return `${segs[0]}/${segs[1]}`;
  }
  return segs[0];
}

/**
 * Extracts exported / public symbols across JS/TS, Python, Go, Rust, Java/Kotlin, C/C++, Swift, Ruby, PHP.
 */
export function extractLanguageSymbols(content: string, ext: string, limit = 16): string[] {
  const family = detectLanguageFamily(ext);
  const found = new Set<string>();
  const add = (name?: string) => {
    if (!name || name.length < 2 || name.length > 64) return;
    if (/^(if|for|while|switch|return|catch|new|else|case|default)$/.test(name)) return;
    found.add(name);
  };

  let patterns: RegExp[] = [];
  if (family === "js") {
    patterns = [
      /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|class|const|let|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm,
    ];
  } else if (family === "python") {
    patterns = [/^(?:async\s+def|def|class)\s+([A-Za-z][A-Za-z0-9_]*)/gm];
  } else if (family === "go") {
    patterns = [
      /^func\s+(?:\([^)]*\)\s*)?([A-Z][A-Za-z0-9_]*)\s*\(/gm,
      /^type\s+([A-Z][A-Za-z0-9_]*)\s+(?:struct|interface)\b/gm,
    ];
  } else if (family === "rust") {
    patterns = [
      /^\s*pub(?:\s*\([^)]*\))?\s+(?:async\s+)?(?:unsafe\s+)?(?:fn|struct|enum|trait|type|mod)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
    ];
  } else if (family === "jvm") {
    patterns = [
      /^\s*(?:public|protected|internal)?\s*(?:abstract\s+|final\s+|sealed\s+|data\s+|open\s+)?(?:class|interface|enum|record|object)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
      /^\s*(?:public|internal)\s+(?:static\s+)?(?:suspend\s+)?(?:fun\s+([A-Za-z_][A-Za-z0-9_]*)|[\w<>[\]?,\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\()/gm,
    ];
  } else if (family === "cfamily") {
    patterns = [
      /^\s*(?:public\s+|internal\s+)?(?:static\s+|virtual\s+|inline\s+|extern\s+|async\s+)?(?:class|struct|enum(?:\s+class)?|namespace|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
      /^[A-Za-z_][\w:*&<>\s]{1,48}\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;{}]*\)\s*(?:const\s*)?\{/gm,
    ];
  } else if (family === "swift") {
    patterns = [
      /^\s*(?:public|open|internal)?\s*(?:final\s+)?(?:class|struct|enum|protocol|actor|func)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
    ];
  } else if (family === "ruby") {
    patterns = [/^\s*(?:class|module|def(?:\s+self\.)?)\s+([A-Za-z_][A-Za-z0-9_?!]*)/gm];
  } else if (family === "php") {
    patterns = [
      /^\s*(?:final\s+|abstract\s+)?(?:class|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
      /^\s*(?:public\s+)?(?:static\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
    ];
  } else {
    patterns = [/^\s*(?:export\s+)?(?:function|def|func|fn|class|struct|type)\s+([A-Za-z_][A-Za-z0-9_]*)/gm];
  }

  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      add(m[1] || m[2]);
      if (found.size >= limit) return Array.from(found);
    }
  }
  return Array.from(found);
}

const BOUNDARY_PATTERNS_BY_FAMILY: Record<LanguageFamily, RegExp> = {
  js: /\bthrow\s+new\b|\bcatch\s*\(|\bprocess\.exit\b|\bAbortController\b|\b(?:abort|timeout|setTimeout|clearTimeout|fallback|normalize|validate|realpath|lock|mutex|retry|reconnect|cleanup|dispose|TODO|FIXME|HACK)\b/,
  python:
    /\braise\s+[A-Za-z_]|\bexcept\b|\bfinally\s*:|\bsys\.exit\b|\basyncio\.(?:wait_for|CancelledError)\b|\b(?:Lock|RLock|Semaphore)\s*\(|\b(?:timeout|retry|fallback|validate|normalize|realpath|cleanup|TODO|FIXME|HACK)\b/,
  go: /\bif\s+err\s*!=\s*nil\b|\b(?:panic|recover)\s*\(|\bdefer\s+|\bos\.Exit\b|\bcontext\.With(?:Timeout|Cancel)\b|\bsync\.(?:Mutex|RWMutex)\b|\b(?:timeout|retry|fallback|validate|cleanup|TODO|FIXME|HACK)\b/,
  rust: /\.(?:unwrap|expect)\s*\(|\b(?:panic|unreachable)!|\bunsafe\s*\{|\btokio::(?:select!|time::timeout)|\b(?:Mutex|RwLock)\b|\bDrop\s+for\b|\b(?:retry|fallback|validate|TODO|FIXME|HACK)\b/,
  jvm: /\bthrow\s+new\b|\bcatch\s*\(|\bfinally\s*\{|\bsynchronized\b|\b(?:ReentrantLock|System\.exit|CompletableFuture|Objects\.requireNonNull)\b|\b(?:timeout|retry|fallback|validate|TODO|FIXME|HACK)\b/,
  cfamily:
    /\berrno\b|\bgoto\s+[A-Za-z_]|\b(?:nullptr|NULL|pthread_mutex|std::mutex|std::lock_guard)\b|\bthrow\s+|\bcatch\s*\(|\b(?:abort|exit|free)\s*\(|\b(?:timeout|retry|cleanup|TODO|FIXME|HACK)\b/,
  swift:
    /\bthrow\s+|\bcatch\b|\b(?:fatalError|precondition)\s*\(|\bdefer\s*\{|\bTask\.checkCancellation\b|\b(?:timeout|retry|fallback|validate|lock|TODO|FIXME|HACK)\b/,
  ruby: /\braise\s+|\b(?:rescue|ensure)\b|\bTimeout\.timeout\b|\b(?:Mutex|retry|fallback|validate|exit|TODO|FIXME|HACK)\b/,
  php: /\bthrow\s+new\b|\bcatch\s*\(|\bfinally\s*\{|\b(?:trigger_error|exit|flock)\s*\(|\b(?:timeout|retry|fallback|validate|TODO|FIXME|HACK)\b/,
  generic: /\b(?:throw|raise|panic|catch|except|rescue|defer|finally|timeout|abort|cancel|lock|mutex|retry|fallback|validate|cleanup|TODO|FIXME|HACK)\b/,
};

const COMMENT_PREFIX_BY_FAMILY: Record<LanguageFamily, string[]> = {
  js: ["//", "/*", "*", "import "],
  python: ["#", "import ", "from "],
  go: ["//", "/*", "*", "import ", "package "],
  rust: ["//", "/*", "*", "use "],
  jvm: ["//", "/*", "*", "import ", "package "],
  cfamily: ["//", "/*", "*", "#include", "#pragma", "using "],
  swift: ["//", "/*", "*", "import "],
  ruby: ["#", "require ", "require_relative "],
  php: ["//", "/*", "*", "#", "use ", "namespace ", "<?php"],
  generic: ["//", "#", "/*", "*"],
};

/**
 * Extracts line-numbered reliability/boundary lines (error handling, resource cleanup, concurrency,
 * timeouts, fallbacks, invariants) tailored to the file's actual language family.
 */
export function extractLanguageBoundaryLines(
  lines: string[],
  ext: string,
  limit = 10
): Array<{ line: number; text: string }> {
  const family = detectLanguageFamily(ext);
  const re = BOUNDARY_PATTERNS_BY_FAMILY[family];
  const skipPrefixes = COMMENT_PREFIX_BY_FAMILY[family];
  const hits: Array<{ line: number; text: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    // Allow TODO/FIXME/HACK inside comments, skip other comment/import noise
    const isCommentOrImport = skipPrefixes.some((p) => trimmed.startsWith(p));
    if (isCommentOrImport && !/\b(TODO|FIXME|HACK)\b/.test(trimmed)) continue;
    if (re.test(trimmed)) {
      hits.push({
        line: i + 1,
        text: trimmed.length > 130 ? `${trimmed.slice(0, 127)}...` : trimmed,
      });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

/**
 * Extracts HTTP/API route patterns across Express/Node, FastAPI/Flask, Go net/http & Gin/Echo,
 * Spring/JAX-RS, Rust Axum/Actix, Ruby/Rails, and PHP/Laravel.
 */
export function extractLanguageApiRoutes(content: string, ext: string, limit = 10): string[] {
  const family = detectLanguageFamily(ext);
  const routes = new Set<string>();
  const patterns: RegExp[] = [];

  if (family === "js") {
    patterns.push(
      /(?:pathname\s*===\s*|(?:app|router|server|fastify)\.(?:get|post|put|patch|delete|all)\s*\(\s*)["'`](\/[a-zA-Z0-9_/:.-]+)["'`]/g
    );
  } else if (family === "python") {
    patterns.push(
      /@(?:app|router|bp|blueprint)\.(?:get|post|put|patch|delete|route)\s*\(\s*["'](\/[^"']+)["']/g,
      /\bpath\s*\(\s*["']([^"']+)["']/g
    );
  } else if (family === "go") {
    patterns.push(
      /(?:HandleFunc|Handle|\.(?:GET|POST|PUT|PATCH|DELETE))\s*\(\s*["'`](\/[^"'`]+)["'`]/g
    );
  } else if (family === "jvm") {
    patterns.push(
      /@(?:GetMapping|PostMapping|PutMapping|PatchMapping|DeleteMapping|RequestMapping|Path)\s*\(\s*(?:value\s*=\s*)?["'](\/[^"']+)["']/g
    );
  } else if (family === "rust") {
    patterns.push(
      /(?:#\[(?:get|post|put|patch|delete)\s*\(\s*|\.route\s*\(\s*)["'](\/[^"']+)["']/g
    );
  } else if (family === "ruby" || family === "php") {
    patterns.push(
      /(?:Route::(?:get|post|put|patch|delete)|(?:get|post|put|patch|delete))\s*\(?\s*["'](\/[^"']+)["']/g
    );
  }

  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      if (m[1]) routes.add(m[1]);
      if (routes.size >= limit) return Array.from(routes);
    }
  }
  return Array.from(routes);
}

/**
 * Skips leading boilerplate (imports, packages, `#include`, license headers, docstrings)
 * across all major languages so code excerpts start on actual logic.
 */
export function buildLanguageAwareExcerpt(lines: string[], ext: string, maxLines = 36): string {
  const family = detectLanguageFamily(ext);
  const skipPrefixes = COMMENT_PREFIX_BY_FAMILY[family];
  let start = 0;
  let inBlockComment = false;
  let inPyDocstring = false;
  let inGoImportBlock = false;

  while (start < Math.min(lines.length, 80)) {
    const t = lines[start].trim();
    if (!t) {
      start++;
      continue;
    }
    if (inBlockComment) {
      if (t.includes("*/")) inBlockComment = false;
      start++;
      continue;
    }
    if (inPyDocstring) {
      if (t.includes('"""') || t.includes("'''")) inPyDocstring = false;
      start++;
      continue;
    }
    if (inGoImportBlock) {
      if (t === ")") inGoImportBlock = false;
      start++;
      continue;
    }
    if (t.startsWith("/*")) {
      if (!t.includes("*/")) inBlockComment = true;
      start++;
      continue;
    }
    if (family === "python" && (t.startsWith('"""') || t.startsWith("'''"))) {
      const quote = t.slice(0, 3);
      if (t.indexOf(quote, 3) === -1) inPyDocstring = true;
      start++;
      continue;
    }
    if (family === "go" && /^import\s*\($/.test(t)) {
      inGoImportBlock = true;
      start++;
      continue;
    }
    if (skipPrefixes.some((p) => t.startsWith(p))) {
      start++;
      continue;
    }
    break;
  }

  const slice = lines.slice(start, start + maxLines);
  return slice
    .map((l, idx) => `L${start + idx + 1}: ${l.length > 140 ? `${l.slice(0, 137)}...` : l}`)
    .join("\n");
}
