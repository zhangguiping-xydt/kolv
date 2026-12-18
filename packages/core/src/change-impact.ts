import path from "node:path";
import { scanImports } from "./source-imports.js";
import { stripCommentsPreserveLines } from "./codebase-analyzer.js";
import { snapshot } from "./lesson-code.js";
import type { LessonConditions } from "./lesson-conditions.js";
import { recall } from "./living-knowledge.js";
import { historyHints } from "./project-history.js";
import {
  extractFileFacts,
  functionBody,
  linkCalls,
  parseDeclaration,
  targets,
  tracePageCalls,
} from "./source-calls.js";
import { LOCATION_TAG, matchSourceLocations, MAX_SOURCE_LOCATIONS } from "./source-locations.js";
import { terms } from "./source-terms.js";
import type { WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

type Decl = NonNullable<ReturnType<typeof parseDeclaration>>;
type Point = Pick<Decl, "location" | "symbol">;
export type ImpactCheck = Point & {
  reason: "caller" | "callee" | "typed-use" | "named" | "parallel" | "task-match";
  /** A call/usage line in the caller file. Omitted for non-call evidence. */
  at?: number;
};
export interface ChangeImpact {
  entry?: Point;
  checks: ImpactCheck[];
  coChanges?: string[];
  withheld?: "ambiguous" | "unavailable" | "stale" | "low-confidence";
}
const point = ({ location, symbol }: Decl): Point => ({ location, symbol });
const leaf = (s: string) => s.split(".").at(-1)!;
const none = (withheld: ChangeImpact["withheld"]): ChangeImpact => ({ checks: [], withheld });

function inspect(file: string, source: string) {
  const ext = path.extname(file).toLowerCase();
  const clean = stripCommentsPreserveLines(source, ext, true);
  const parsed = scanImports(source, ext);
  const facts = extractFileFacts(file, ext, clean, source, parsed);
  const lines = clean.split(/\r?\n/);
  const py = ext === ".py";
  const imports = parsed.bindings;
  const declarations = facts.rows.flatMap((row) => parseDeclaration(row) ?? []);
  const symbols = new Map<string, number>();
  for (const d of declarations) symbols.set(d.symbol, (symbols.get(d.symbol) ?? 0) + 1);
  const valid = (d: Decl) =>
    symbols.get(d.symbol) === 1 &&
    !facts.localLines?.includes(d.line) &&
    declarations.some((v) => v.location === d.location && v.symbol === d.symbol);
  return { facts, lines, py, imports, valid };
}
type Module = ReturnType<typeof inspect>;
type Suggest = (target: Decl, reason: ImpactCheck["reason"], score: number, at?: number) => void;

// Inspect only direct local calls. A bare identifier in a method is not a
// reference to another method. Parameters and simple rebindings shadow it.
function localCalls(entry: Decl, indexed: Decl[], mod: Module, suggest: Suggest) {
  if (!mod.py && !/\.(?:[jt]sx?|[mc][jt]s)$/i.test(entry.file)) return;
  const functions = new Map(
    indexed.filter((d) => d.file === entry.file && mod.valid(d)).map((d) => [d.symbol, d]),
  );
  for (const d of functions.values()) {
    const { signature, body } = functionBody(mod.lines, d.line - 1, mod.py);
    const owner = d.symbol.split(".").slice(0, -1).join(".");
    const blocked = new Set(signature.match(/[\w$]+/g));
    for (const [, name] of body.matchAll(
      /(?:^|[\s;{])(?:const\s+|let\s+|var\s+|def\s+|function\s+)?([a-zA-Z_$][\w$]*)\s*=(?!=|>)/gm,
    ))
      blocked.add(name);
    for (const [i, line] of body.split("\n").entries()) {
      for (const [, receiver, name] of line.matchAll(
        /(?<![\w$.])(?:(self|this)\.)?([a-zA-Z_$][\w$]*)\s*\(/g,
      )) {
        if (receiver && (!owner || receiver !== (mod.py ? "self" : "this"))) continue;
        if (!receiver && (blocked.has(name) || mod.imports.has(name))) continue;
        const dest = functions.get(receiver ? owner + "." + name : name);
        if (!dest || dest === d) continue;
        if (dest === entry) suggest(d, "caller", 76, d.line + i);
        if (d === entry) suggest(dest, "callee", 70, d.line + i);
      }
    }
  }
}

// Python class calls and typed uses are hypotheses. They have a different
// label from resolved imports, and never become edges in the static graph.
function typedUses(entry: Decl, indexed: Decl[], mod: Module, suggest: Suggest) {
  if (!mod.py) return;
  const { signature, body } = functionBody(mod.lines, entry.line - 1, true);
  const files = new Set(indexed.map((d) => d.file));
  const params = new Map<string, string>();
  for (const [, arg, type] of signature.matchAll(/\b(\w+)\s*:\s*([A-Za-z_]\w*)\s*(?=,|$)/g))
    params.set(arg, type);
  const shadowed = new Set<string>();
  for (const [, name] of body.matchAll(/(?:^|\s)([a-zA-Z_]\w*)\s*=(?!=)/gm)) shadowed.add(name);
  function resolve(name: string, method: string, line: number) {
    const binding = mod.imports.get(name);
    if (!binding || binding.name === "*" || shadowed.has(name) || params.has(name)) return;
    const paths = targets(entry.file, binding.module).filter((p) => files.has(p));
    if (paths.length !== 1) return;
    const dest = indexed.filter((d) => d.file === paths[0] && d.symbol === binding.name + "." + method);
    if (dest.length === 1) suggest(dest[0], "typed-use", 84, line);
  }
  const ops: Record<string, string> = {
    "==": "__eq__",
    "!=": "__ne__",
    "<": "__lt__",
    ">": "__gt__",
    "<=": "__le__",
    ">=": "__ge__",
  };
  for (const [i, line] of body.split("\n").entries()) {
    for (const [, name] of line.matchAll(/(?<![\w.])([A-Z]\w*)\s*\(/g))
      resolve(name, "__init__", entry.line + i);
    for (const [, arg, method, op] of line.matchAll(
      /(?<![\w.])(\w+)(?:\.(\w+)\s*\(|\s*(==|!=|<=|>=|<|>))/g,
    )) {
      const type = params.get(arg);
      if (type && !shadowed.has(arg)) resolve(type, method ?? ops[op], entry.line + i);
    }
  }
}

function chooseEntry(indexed: Decl[], task: string, lexical: Decl[], anchor?: string) {
  if (anchor) return indexed.filter((d) => d.location === anchor || d.file + "#" + d.symbol === anchor);
  const explicit = indexed.filter((d) => d.location === task || d.file + "#" + d.symbol === task);
  if (explicit.length || /#|:\d+$/.test(task)) return explicit;
  const exact = indexed.filter((d) => d.symbol === task || leaf(d.symbol) === task);
  if (exact.length) return exact;
  const best = lexical[0];
  if (!best) return [];
  const mentions = new Set(task.match(/[\w$]+(?:\.[\w$]+)*/g) ?? []);
  if (mentions.has(leaf(best.symbol)) && !(best.symbol.includes(".") && mentions.has(best.symbol)))
    return indexed.filter((d) => leaf(d.symbol) === leaf(best.symbol));
  return indexed.filter((d) => d.symbol === best.symbol);
}

function declarationRows(page: WikiPage) {
  return page.body.slice(0, 4_000_000).split("\n", MAX_SOURCE_LOCATIONS + 8);
}

// Kept separate from vault IO so historical snapshots can use exactly the
// same ranking with a Git blob reader, without checking out or running code.
export function impactForPage(
  page: WikiPage,
  task: string,
  read: (file: string) => string | undefined,
  anchor?: string,
  coChanges?: (seed: string, acceptFile: (file: string) => boolean) => string[],
): ChangeImpact {
  const indexed = declarationRows(page).flatMap((row) => parseDeclaration(row) ?? []);
  const precise =
    anchor || /#|:\d+$/.test(task) || indexed.some((d) => d.symbol === task || leaf(d.symbol) === task);
  const lexical = precise
    ? []
    : matchSourceLocations([page], task, true).flatMap((p) =>
        p.body.split("\n").flatMap((row) => parseDeclaration(row) ?? []),
      );
  const entries = chooseEntry(indexed, task, lexical, anchor);
  if (entries.length !== 1) return none(entries.length ? "ambiguous" : anchor ? "stale" : "low-confidence");
  const entry = entries[0];
  const cache = new Map<string, Module | undefined>();
  function current(d: Decl) {
    if (!cache.has(d.file) && cache.size < 9) {
      cache.set(d.file, undefined);
      try {
        const text = read(d.file);
        if (text && text.length <= 256 * 1024) cache.set(d.file, inspect(d.file, text));
      } catch {
        /* Missing, moved or unreadable. Do not reuse snapshot-only pointers. */
      }
    }
    const live = cache.get(d.file);
    return live?.valid(d) ? live : undefined;
  }
  const mod = current(entry);
  if (!mod) return none("stale");
  const candidates = new Map<string, { d: Decl; check: ImpactCheck; score: number }>();
  const importScore = 90,
    lexicalScore = 86;
  const suggest: Suggest = (d, reason, score, at) => {
    if (d.location === entry.location) return;
    const prior = candidates.get(d.location);
    if (!prior || score > prior.score)
      candidates.set(d.location, { d, score, check: { ...point(d), reason, ...(at ? { at } : {}) } });
  };
  const byLocation = new Map(indexed.map((d) => [d.location, d]));
  const edges = tracePageCalls(page, entry.location, 1, 16)?.edges ?? [];
  for (const edge of edges) {
    const incoming = edge.callee === entry.location;
    const d = byLocation.get(incoming ? edge.caller : edge.callee);
    if (d && d.file !== entry.file) suggest(d, incoming ? "caller" : "callee", importScore, edge.line);
  }
  // Keep other grounded matches for prose tasks even when there is no
  // static call between the first match and a second implementation.
  for (const d of lexical.slice(1)) suggest(d, "task-match", lexicalScore);
  localCalls(entry, indexed, mod, suggest);
  typedUses(entry, indexed, mod, suggest);

  const names = new Set(task.match(/[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*/g) ?? []);
  const marked = new Set(
    Array.from(task.matchAll(/(?:@|`)([a-zA-Z_$][\w$]*)|([a-zA-Z_$][\w$]*)\s*\(/g), (m) => m[1] ?? m[2]),
  );
  const counts = new Map<string, number>();
  for (const d of indexed)
    for (const name of new Set([d.symbol, leaf(d.symbol)])) counts.set(name, (counts.get(name) ?? 0) + 1);
  const parts = terms(leaf(entry.symbol));
  for (const d of indexed) {
    const name = leaf(d.symbol);
    if (
      (names.has(d.symbol) && counts.get(d.symbol) === 1 && d.symbol.includes(".")) ||
      (names.has(name) &&
        counts.get(name) === 1 &&
        name.length >= 5 &&
        (/_|[a-z][A-Z]/.test(name) || marked.has(name)))
    )
      suggest(d, "named", 100);
    // Only compare sibling modules. A two-part name must be present in
    // full, with at most one extra qualifier. Never claim a call here.
    if (
      d.file === entry.file ||
      parts.length < 2 ||
      path.posix.dirname(d.file) !== path.posix.dirname(entry.file)
    )
      continue;
    const other = terms(name);
    if (
      other.length <= parts.length + 1 &&
      other.slice(-parts.length).join(".") === parts.join(".") &&
      (counts.get(name) ?? 0) <= 2
    )
      suggest(d, "parallel", 60);
  }
  function liveHistory() {
    if (!coChanges) return [];
    const byFile = new Map<string, Decl[]>();
    for (const d of indexed) {
      if (!byFile.has(d.file)) byFile.set(d.file, []);
      byFile.get(d.file)!.push(d);
    }
    const acceptFile = (file: string) => file !== entry.file && !!byFile.get(file)?.some(current);
    // Snapshot readers may still supply a seed-only callback.
    return coChanges(entry.file, acceptFile).filter(acceptFile);
  }
  const checks: ImpactCheck[] = [];
  let related: string[] | undefined;
  const files = new Set([entry.file]);
  const ranked = [...candidates.values()].sort(
    (a, b) =>
      b.score - a.score ||
      // Keep the trace's alternation of callers and callees when allocating history slots.
      ((coChanges && a.score === importScore) || a.score === lexicalScore
        ? 0
        : a.d.location.localeCompare(b.d.location, "en")),
  );
  for (const { d, check } of ranked) {
    const live = current(d);
    if (!live) continue;
    if (d.file !== entry.file && (check.reason === "caller" || check.reason === "callee")) {
      // Re-link both live modules before reporting a snapshot call site.
      const facts = new Map([
        [entry.file, mod.facts],
        [d.file, live.facts],
      ]);
      const links = linkCalls(facts, [...mod.facts.rows, ...live.facts.rows]);
      const [caller, callee] = check.reason === "caller" ? [d, entry] : [entry, d];
      if (!links.includes("  call " + caller.location + " @" + check.at + " -> " + callee.location)) continue;
    }
    files.add(d.file);
    checks.push(check);
    // Give the first three static checks priority over history in the shared read budget.
    if (checks.length === 3) {
      related = liveHistory();
      if (!related.length) break;
    }
    if (files.size === 4) break;
  }
  related ??= liveHistory();
  if (!related.length) return { entry: point(entry), checks };

  // A history request is about other files. Prefer one representative per
  // file before using the remaining budget on local helpers. A co-change
  // alone cannot justify picking a specific declaration within that file.
  const external = new Map<string, ImpactCheck>();
  for (const check of checks) {
    const file = check.location.split(":")[0];
    if (file !== entry.file && !external.has(file)) external.set(file, check);
  }
  const primary = [...external].filter(
    ([, check]) => check.reason === "caller" || check.reason === "callee" || check.reason === "named",
  );
  const prioritized = new Set([...primary.map(([file]) => file), ...related, ...external.keys()]);
  const selected: ImpactCheck[] = [],
    history: string[] = [];
  for (const file of [...prioritized].slice(0, 3)) {
    const check = external.get(file);
    if (check) selected.push(check);
    else history.push(file);
  }
  for (const check of checks) {
    if (selected.length + history.length >= 3) break;
    if (!selected.includes(check)) selected.push(check);
  }
  return { entry: point(entry), checks: selected, ...(history.length ? { coChanges: history } : {}) };
}

export function predictImpact(
  vault: KolvVault,
  task: string,
  options: { when?: LessonConditions; useHistory?: boolean } = {},
): ChangeImpact {
  task = task.trim();
  if (!task || task.length > 1000) throw new Error("Provide a task or declaration up to 1000 characters");
  vault.refreshIfStale();
  const pages = vault.listPages().filter((p) => p.tags.includes(LOCATION_TAG));
  const origins = new Set(vault.getCompiledSourceRoots());
  // Keep all location pages for history's independent single-project check.
  let project: { page: WikiPage; root: string } | undefined;
  for (const page of pages) {
    const roots = page.sources.filter((r) => origins.has(r) && path.isAbsolute(r));
    if (roots.length !== 1 || !declarationRows(page).some(parseDeclaration)) continue;
    if (project) return none("ambiguous");
    project = { page, root: roots[0] };
  }
  if (!project) return none("unavailable");
  const { page, root } = project;
  const state = vault.knowledge();
  if (state.blocked.has(page.slug)) return none("stale");
  const report = recall(state, task, options.when);
  if (report.ambiguousAlias) return none("ambiguous");
  if (report.stale.length) return none("stale");
  const hint = report.sourceHint;
  const code = report.lessons[0]?.code;
  const anchor = hint
    ? hint.file + "#" + hint.symbol
    : code?.length === 1 && code[0].includes("#")
      ? code[0]
      : undefined;
  if (report.conditionMismatch && !anchor) return none("low-confidence");
  const read = (file: string) => {
    const current = snapshot(root, file);
    if (current && current.data.length <= 256 * 1024)
      return new TextDecoder("utf8", { fatal: true }).decode(current.data);
  };
  return impactForPage(
    page,
    task,
    read,
    anchor,
    options.useHistory ? (seed, acceptFile) => historyHints(vault, pages, "", seed, acceptFile) : undefined,
  );
}
