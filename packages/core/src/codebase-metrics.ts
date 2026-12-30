import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";
import type { WikiPage } from "./types.js";
import type { DeepCodebaseAnalysis } from "./codebase-analyzer.js";

export function codebaseMetricsMarker(analysis: DeepCodebaseAnalysis): string {
  return `<!-- kolv-metrics: files=${analysis.totalFiles} modules=${analysis.coverage.analyzedModules} loc=${analysis.totalLines} -->`;
}

// The marker is independent of the display locale and of any README or model
// commentary. Old compilers stored LOC only in the generated snapshot line.
export function readCodebaseMetrics(body: string): { files: number; loc?: number } | undefined {
  const marker = /<!--\s*kolv-metrics:\s*files=(\d+)\s+modules=\d+(?:\s+loc=(\d+))?\s*-->/i.exec(body);
  if (marker?.[2]) return { files: Number(marker[1]), loc: Number(marker[2]) };

  const snapshot = /^(?:Repository snapshot: |代码库快照：共索引 )\*\*(\d+) (?:source files|个源码文件)\*\* ?[(（]\*\*(\d[\d,.\u00a0\u202f ]{0,20}) (?:LOC|行代码)\*\*/m.exec(body);
  const files = marker?.[1] ?? snapshot?.[1] ?? /\*\*(\d+)\s+source files\*\*/i.exec(body)?.[1];
  if (!files) return;
  const loc = snapshot && snapshot[1] === files ? Number(snapshot[2].replace(/\D/g, "")) : undefined;
  return { files: Number(files), loc };
}

// Snapshot the files actually measured, including truncated heads but not
// supplemental lookup reads. Never reopen a live checkout to price an older
// accepted page. Opaque IDs keep filenames out of Markdown and retrieval.
function id(file: string) {
  return createHash("sha256").update(file).digest("hex").slice(0, 24);
}

export function fileMetrics(root: string, files: { relPath: string; lines: number }[]) {
  const canonical = realpathSync(root);
  return ["v1", id(path.normalize(root)), ...files.map(f =>
    id(path.join(canonical, f.relPath)) + ":" + f.lines)].join(" ");
}

interface Snapshot {
  page: WikiPage;
  root: string;
  files: number;
  loc: number;
}

function readFiles({ page, root, files, loc }: Snapshot) {
  const data = page.fileMetrics;
  if (!data || data.length > 100_000 || !data.startsWith("v1 " + id(root) + " ")) return;
  const items = data.split(" ").slice(2);
  if (items.length !== files) return;
  const counts = new Map<string, number>();
  let total = 0;
  for (const item of items) {
    const match = /^([a-f0-9]{24}):(\d{1,7})$/.exec(item);
    if (!match || counts.has(match[1])) return;
    counts.set(match[1], +match[2]);
    total += +match[2];
  }
  if (total === loc) return counts;
}

// First select one accepted version of each root, then merge overlapping
// measurements. A newer measurement replaces the older LOC for that path.
// If an older compiler only recorded an aggregate we cannot infer its
// intersection with other roots. Use it as a floor for its subtree, never
// add it to a descendant's total. Recompiling restores exact file coverage.
export function snapshotLines(pages: WikiPage[]): number | undefined {
  const snapshots = new Map<string, Snapshot>();
  const newer = (a: Snapshot, b: Snapshot) =>
    a.page.updatedAt.localeCompare(b.page.updatedAt) || a.root.length - b.root.length ||
    a.page.slug.localeCompare(b.page.slug);
  for (const page of pages) {
    if (!page.tags.includes("codebase") || !page.tags.includes("architecture")) continue;
    const metrics = readCodebaseMetrics(page.body);
    if (metrics?.loc === undefined || !Number.isSafeInteger(metrics.loc * 9)) continue;
    const root = path.normalize(page.sources.at(-1) || page.slug);
    const current = { page, root, files: metrics.files, loc: metrics.loc };
    const previous = snapshots.get(root);
    if (!previous || newer(current, previous) > 0) snapshots.set(root, current);
  }
  if (!snapshots.size) return;
  const unique = new Map<string, number>();
  const measured = new Map<string, Map<string, number>>();
  for (const entry of [...snapshots.values()].sort(newer)) {
    const files = readFiles(entry);
    if (!files) continue;
    measured.set(entry.root, files);
    for (const [file, count] of files) unique.set(file, count);
  }
  let lines = 0;
  for (const count of unique.values()) lines += count;
  if (measured.size === snapshots.size) return lines;

  // Mixed versions. Group directory ancestors by path components, so /app
  // and /application remain independent. Siblings have disjoint budgets.
  const children = new Map<string, Snapshot[]>();
  for (const entry of snapshots.values()) {
    let parent = path.dirname(entry.root);
    while (parent !== path.dirname(parent) && !snapshots.has(parent)) parent = path.dirname(parent);
    if (parent === entry.root || !snapshots.has(parent)) parent = "";
    const group = children.get(parent) ?? [];
    group.push(entry);
    children.set(parent, group);
  }
  function floor(entry: Snapshot, seen: Set<string>): number {
    const files = measured.get(entry.root);
    let own = 0;
    if (files) {
      for (const file of files.keys()) {
        seen.add(file);
        own += unique.get(file)!;
      }
    } else {
      own = entry.loc;
    }
    const descendants = (children.get(entry.root) ?? []).reduce((sum, child) => sum + floor(child, seen), 0);
    return Math.max(own, descendants);
  }
  for (const root of children.get("") ?? []) {
    const seen = new Set<string>();
    let extra = floor(root, seen);
    for (const file of seen) extra -= unique.get(file)!;
    lines += Math.max(0, extra);
  }
  return lines;
}
