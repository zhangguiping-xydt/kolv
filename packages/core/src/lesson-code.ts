import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { stripCommentsPreserveLines } from "./codebase-analyzer.js";
import { functionRevisions } from "./function-revision.js";
import { isTestFilePath } from "./language-profiles.js";
import { scanImports } from "./source-imports.js";
import { moduleValues, valueFiles } from "./lesson-values.js";
import { callTarget, extractFileFacts, parseDeclaration, type FileFacts } from "./source-calls.js";
import { LOCATION_TAG, isLocationSource } from "./source-locations.js";
import type { WikiPage } from "./types.js";

export function regressionTest(test: string) {
  const [file] = test.split("::");
  const py = /^[\w./-]+\.py(?:::\w+)?::test_\w+$/.test(test);
  if (
    test.length > 180 ||
    !/^[\w][\w./-]*$/.test(file) ||
    file.split("/").some((p) => p.startsWith(".") || !p) ||
    !isTestFilePath(file) ||
    !(py || /^[\w./-]+\.[cm]?js$/.test(test))
  )
    return;
  return { file, py };
}

export type Regression = {
  test: string;
  digest: string;
  calls: { from: string; to: string; digest: string }[];
  values?: string;
};

// A symbol must be unique in both the accepted index and the live source.
function indexedRoots(pages: WikiPage[], origins: Set<string>, symbols: Map<string, string | null>) {
  const result = new Map<string, { roots: Set<string>; counts: Map<string, number> }>();
  for (const page of pages) {
    if (!page.tags.includes(LOCATION_TAG)) continue;
    const roots = page.sources.filter((root) => path.isAbsolute(root) && origins.has(root));
    for (const line of page.body.split("\n")) {
      const d = parseDeclaration(line);
      if (!d) continue;
      for (const name of new Set([d.symbol, d.symbol.split(".").at(-1)!])) {
        symbols.set(name, symbols.has(name) || roots.length !== 1 ? null : d.file + "#" + d.symbol);
      }
      let entry = result.get(d.file);
      if (!entry) result.set(d.file, (entry = { roots: new Set(), counts: new Map() }));
      for (const root of roots) entry.roots.add(root);
      if (roots.length) entry.counts.set(d.symbol, (entry.counts.get(d.symbol) ?? 0) + 1);
    }
  }
  return result;
}

export function snapshot(root: string, file: string) {
  const target = path.join(root, file);
  const realRoot = fs.realpathSync(root);
  if (
    fs.lstatSync(root).isSymbolicLink() ||
    fs.realpathSync(target) !== path.join(realRoot, file) ||
    !fs.lstatSync(target).isFile()
  )
    return;
  const fd = fs.openSync(
    target,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = fs.fstatSync(fd);
    // Refuse oversized inputs instead of binding an unchecked suffix.
    if (!before.isFile() || before.size < 1 || before.size > 1024 * 1024) return;
    const data = Buffer.alloc(before.size);
    if (fs.readSync(fd, data) !== before.size) return;
    const after = fs.fstatSync(fd);
    if (
      after.size !== before.size ||
      after.ctimeMs !== before.ctimeMs ||
      fs.lstatSync(target).ino !== after.ino
    )
      return;
    const digest = createHash("sha256")
      .update(JSON.stringify([realRoot, file]))
      .update("\0")
      .update(data)
      .digest("hex");
    return { data, digest, realRoot };
  } finally {
    fs.closeSync(fd);
  }
}

// Read fresh bytes once per file per knowledge pass, including when multiple
// lessons rely on different functions in the same module.
export function codeRevisions(pages: WikiPage[], origins: Set<string>) {
  let indexed: ReturnType<typeof indexedRoots> | undefined;
  const failed = new Set<string>();
  const seen = new Map<string, ReturnType<typeof snapshot>>();
  const symbols = new Map<string, string | null>();
  const spans = new Map<string, { from: number; to: number }>();
  const locations = new Map<string, { file: string; symbol: string; line: number }>();
  const revision = (binding: string, expectedRoot?: string): string | undefined => {
    const marker = binding.indexOf("#");
    const file = marker < 0 ? binding : binding.slice(0, marker);
    const symbol = marker < 0 ? undefined : binding.slice(marker + 1);
    if (!isLocationSource(file) || path.isAbsolute(file) || path.posix.normalize(file) !== file) return;
    indexed ??= indexedRoots(pages, origins, symbols);
    const entry = indexed.get(file);
    if (entry?.roots.size !== 1 || (symbol !== undefined && entry.counts.get(symbol) !== 1)) return;
    try {
      if (!seen.has(file)) seen.set(file, snapshot([...entry.roots][0], file));
      const current = seen.get(file);
      if (!current || (expectedRoot && current.realRoot !== expectedRoot)) return;
      if (symbol === undefined) return current.digest;
      if (failed.has(file)) return;
      const functions = functionRevisions(path.extname(file).toLowerCase(), current.data, current.digest);
      const fn = functions.get(symbol);
      if (!fn) return;
      spans.set(binding, fn);
      locations.set(binding, { file, symbol, line: fn.line });
      return createHash("sha256")
        .update(JSON.stringify(["function-v1", current.realRoot, binding, fn.digest]))
        .digest("hex");
    } catch {
      // Unreadable, removed, or unparseable. Never downgrade to a whole-file match.
      failed.add(file);
    }
  };

  // Follow outgoing imports in the current sources. A callee supports a
  // claim but must never become another subject that can trigger recall.
  const modules = new Map<string, FileFacts>();
  const values = new Map<string, ReturnType<typeof moduleValues>>();
  const tests = new Map<string, string>();
  const data = new Map<string, { digest: string; imports: string[] }>();
  function regression(code: string[], test: string): Regression | undefined {
    const spec = regressionTest(test);
    if (!spec || !code.length || !revision(code[0])) return;
    const root = seen.get(code[0].split("#")[0])!.realRoot;
    const index = indexed!;
    // Index roots are stored as they were compiled. Compare through the real
    // path: a system temp directory is often reached through a symlink.
    const realRoots = new Map<string, string>();
    const isUnderRoot = (file: string) => {
      for (const dir of index.get(file)?.roots ?? []) {
        let real = realRoots.get(dir);
        if (real === undefined) {
          try {
            real = fs.realpathSync(dir);
          } catch {
            real = "";
          }
          realRoots.set(dir, real);
        }
        if (real === root) return true;
      }
      return false;
    };
    const visited = new Set<string>();
    const read = (file: string) => {
      visited.add(file);
      if (visited.size > 32 || !revision(file, root)) throw new Error("Unavailable dependency");
      if (!modules.has(file)) {
        const ext = path.extname(file).toLowerCase();
        const text = new TextDecoder("utf8", { fatal: true }).decode(seen.get(file)!.data);
        const parsed = scanImports(text, ext);
        modules.set(file, extractFileFacts(file, ext, stripCommentsPreserveLines(text, ext, true), text, parsed));
        values.set(file, moduleValues(text, ext, parsed.bindings));
      }
      return modules.get(file)!;
    };
    try {
      const key = JSON.stringify([root, spec.file]);
      if (!tests.has(key)) {
        const current = snapshot(root, spec.file);
        if (!current) return;
        tests.set(key, current.digest);
      }
      const calls: Regression["calls"] = [];
      const support = new Map<string, string[]>();
      const { files: dataFiles, include } = valueFiles(root, visited);
      // Set iteration visits newly added callees once, including in cycles.
      const pending = new Set(code);
      for (const from of pending) {
        if (!revision(from, root)) return;
        const file = from.split("#")[0];
        if (!/\.(?:py|[jt]sx?|[mc][jt]s)$/i.test(file)) continue;
        const line = locations.get(from)?.line;
        const callees = new Set<string>();
        const resolved = new Set<string>();
        for (const call of read(file).calls) {
          if (line !== undefined && call.from !== line) continue;
          const target = callTarget(
            file,
            call,
            (p) => isUnderRoot(p),
            (p, name) => index.get(p)?.counts.has(name) ?? false,
            read,
          );
          if (target) {
            callees.add(target.file + "#" + target.name);
            resolved.add(call.module + ":" + call.name);
          }
        }
        const extra = values.get(file)!(spans.get(from), resolved);
        if (extra.digests.length) support.set(from, extra.digests);
        for (const specifier of extra.modules) include(file, specifier);
        for (const to of [...callees].sort()) {
          const digest = revision(to, root);
          if (!digest || calls.length >= 32) return;
          calls.push({ from, to, digest });
          pending.add(to);
        }
      }
      for (const file of dataFiles) {
        const id = JSON.stringify([root, file]);
        if (!data.has(id)) {
          const current = seen.get(file)?.realRoot === root ? seen.get(file) : snapshot(root, file);
          if (!current) return;
          const imports = file.endsWith(".json") ? [] : scanImports(
            new TextDecoder("utf8", { fatal: true }).decode(current.data), path.extname(file),
          ).modules;
          data.set(id, { digest: current.digest, imports });
        }
        const value = data.get(id)!;
        support.set(file, [value.digest]);
        for (const specifier of value.imports) include(file, specifier);
      }
      const result: Regression = { test, digest: tests.get(key)!, calls };
      if (support.size) result.values = createHash("sha256").update(JSON.stringify([...support])).digest("hex");
      return result;
    } catch {
      // Missing tests, unreadable dependencies and incomplete traversals
      // cannot establish that the original evidence still holds.
      return;
    }
  }
  return Object.assign(revision, { symbols, locations, regression });
}
export type CodeRevision = ReturnType<typeof codeRevisions>;
