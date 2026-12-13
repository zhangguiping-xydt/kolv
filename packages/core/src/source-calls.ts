import path from "node:path";
import {
  collectSourceLocations,
  isLocationSource,
  LOCATION_TAG,
  MAX_SOURCE_LOCATIONS,
} from "./source-locations.js";
import type { WikiPage } from "./types.js";

interface Import {
  module: string;
  name: string;
}
interface Site extends Import {
  from: number;
  line: number;
}
export interface FileFacts {
  rows: string[];
  calls: Site[];
  exports: string[];
  localLines?: number[];
  defaultName?: string;
}
export interface SourceCache {
  load(root: string, file: string, digest: string): FileFacts | undefined;
  save(root: string, file: string, digest: string, facts: FileFacts): void;
  prune(root: string, files: Set<string>): void;
}
export interface CallEdge {
  caller: string;
  callerSymbol: string;
  line: number;
  callee: string;
  calleeSymbol: string;
}

const identifier = /^[A-Za-z_$][\w$]*$/;
const MAX_CALLS = 4096;

// Resolve only statically imported bindings. Unqualified name similarity is
// never sufficient to claim a cross-file edge.
export function bindings(clean: string[], raw: string[], py: boolean) {
  const result = new Map<string, Import | null>();
  function add(local: string, module: string, name: string) {
    if (!identifier.test(local) || module.length > 180 || !/^[\w./@-]+$/.test(module)) return;
    result.set(local, result.has(local) ? null : { module, name });
  }
  function named(list: string, module: string) {
    for (const part of list.split(",")) {
      const [name, alias] = part.trim().split(/\s+as\s+|\s*:\s*/);
      if (identifier.test(name)) add(alias ?? name, module, name);
    }
  }
  for (let i = 0; i < clean.length; i++) {
    const code = clean[i];
    if (py) {
      const from = /^from\s+([\w.]+)\s+import\s+(.+)/.exec(code);
      if (from) {
        let list = from[2];
        if (list.startsWith("("))
          for (let j = i + 1; j < Math.min(i + 16, clean.length) && !list.includes(")"); j++)
            list += " " + clean[j].trim();
        named(list.replace(/[()]/g, ""), from[1]);
      }
      const imp = /^import\s+([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(code);
      if (imp) add(imp[2] ?? imp[1], imp[1], "*");
    } else if (/^import\s+/.test(code) && !/^import\s+type\b/.test(code)) {
      let line = raw[i];
      for (
        let j = i + 1;
        !/\bfrom\s*["']/.test(line) && j < Math.min(clean.length, i + 16) && line.length < 2048;
        j++
      ) {
        if (!line.includes("{") || line.includes("}")) break;
        line += " " + raw[j];
      }
      const imp = /^import\s+(.+?)\s+from\s*["'](\.[^"']+)["']/.exec(line.slice(0, 2048));
      if (!imp) continue;
      const [, spec, module] = imp;
      const group = /\{([^}]+)\}/.exec(spec);
      if (group) named(group[1], module);
      const ns = /\*\s+as\s+(\w+)/.exec(spec);
      if (ns) add(ns[1], module, "*");
      const def = /^([\w$]+)(?:\s*,|$)/.exec(spec);
      if (def) add(def[1], module, "default");
    } else if (/^(?:const|let|var)\s+.*=\s*require\s*\(/.test(code)) {
      const m = /^(?:const|let|var)\s+(\{[^}]+\}|[\w$]+)\s*=\s*require\s*\(\s*['"](\.[^"']+)['"]\s*\)/.exec(
        raw[i],
      );
      if (m) {
        if (m[1].startsWith("{")) named(m[1].slice(1, -1), m[2]);
        else add(m[1], m[2], "*");
      }
    }
  }
  return result;
}

export function functionBody(lines: string[], start: number, py: boolean) {
  const indent = lines[start].search(/\S/);
  const stop = Math.min(lines.length, start + (py ? 1200 : 160));
  let signature = "",
    body = "",
    opened = false,
    depth = 0;
  let nested = Infinity;
  for (let i = start; i < stop; i++) {
    const line = lines[i].slice(0, 2048);
    if (py && opened && line.trim() && line.search(/\S/) <= indent) break;
    if (py && opened) {
      const level = line.search(/\S/);
      if (level >= 0 && level <= nested) nested = Infinity;
      if (/^\s*(?:async\s+)?(?:def|class)\s+/.test(line)) nested = level;
      // Nested declarations have their own scope. Keep line offsets intact.
      if (nested !== Infinity) {
        body += "\n";
        continue;
      }
    }
    let rest = line;
    if (!opened) {
      if (
        i > start + (py ? 40 : 10) ||
        (i > start && /^\s*(?:export\s+)?(?:async\s+)?(?:def|function|class)\s/.test(line))
      )
        break;
      const end = (
        py ? (/\)\s*->/.test(signature) ? /:/ : /\)\s*(?:->[^:]+)?:/) : /=>\s*|\)\s*(?::[^{;]+)?\s*(?=\{)/
      ).exec(line);
      if (!end) {
        signature += line + " ";
        continue;
      }
      signature += line.slice(0, end.index);
      rest = line.slice(end.index + end[0].length);
      opened = true;
      body = "\n".repeat(i - start);
    }
    if (!py) {
      let done = false;
      for (let j = 0; j < rest.length; j++) {
        if (rest[j] === "{") depth++;
        if ((rest[j] === "}" && --depth <= 0) || (depth === 0 && rest[j] === ";")) {
          rest = rest.slice(0, j);
          done = true;
          break;
        }
      }
      if (done || (!depth && rest.trim())) {
        body += rest;
        break;
      }
    }
    body += rest + "\n";
  }
  return { signature, body };
}

export function extractFileFacts(file: string, ext: string, clean: string, source: string): FileFacts {
  const facts: FileFacts = { rows: [], calls: [], exports: [] };
  collectSourceLocations(facts.rows, file, ext, clean, source);
  const py = ext === ".py";
  if (!facts.rows.length || (!py && !/^\.(?:[jt]sx?|[mc]js)$/.test(ext))) return facts;
  const lines = clean.split(/\r?\n/);
  if (py) {
    // A nested function can be called inside its module, but cannot be
    // imported by its bare name. Do not link a runtime assignment to it.
    facts.localLines = [];
    const scopes: { indent: number; local: boolean }[] = [];
    for (const [i, line] of lines.entries()) {
      const indent = line.search(/\S/);
      if (indent < 0) continue;
      while (scopes.length && scopes.at(-1)!.indent >= indent) scopes.pop();
      const kind = /^\s*(?:async\s+)?(def|class)\s+/.exec(line)?.[1];
      if (!kind) continue;
      const local = !!scopes.at(-1)?.local || (indent > 0 && !scopes.length);
      if (local && kind === "def") facts.localLines.push(i + 1);
      scopes.push({ indent, local: local || kind === "def" });
    }
  }
  const imports = bindings(lines, source.split(/\r?\n/), py);
  if (!py) {
    facts.defaultName =
      /^(?:export\s+default\s+(?:(?:async\s+)?function\s+)?|module\.exports\s*=\s*)([\w$]+)/m.exec(
        clean,
      )?.[1];
    for (const m of clean.matchAll(
      /^(?:export\s+(?:async\s+)?(?:function|var|let|const|class)\s+|(?:module\.)?exports\.)([\w$]+)/gm,
    ))
      facts.exports.push(m[1]);
    for (const m of clean.matchAll(/^(?:export\s*|module\.exports\s*=\s*)\{([^}]{1,1024})\}/gm)) {
      facts.exports.push(
        ...m[1]
          .split(",")
          .map((s) => s.trim())
          .filter((s) => identifier.test(s)),
      );
    }
  }
  if (!imports.size) return facts;
  for (const row of facts.rows) {
    const from = Number(/:(\d+)\x60/.exec(row)?.[1]);
    if (!from) continue;
    const { signature, body } = functionBody(lines, from - 1, py);
    const blocked = new Set(signature.match(/[\w$]+/g));
    for (const m of body.matchAll(
      /(?:^|[\s;{])(?:const\s+|let\s+|var\s+|def\s+|function\s+)?([a-zA-Z_$][\w$]*)\s*=(?!=|>)/gm,
    ))
      blocked.add(m[1]);
    const seen = new Set<string>();
    const bodyLines = body.split("\n");
    for (let i = 0; i < bodyLines.length; i++) {
      for (const m of bodyLines[i].matchAll(/(?<![\w$.])([a-zA-Z_$][\w$]*)(?:\.([\w$]+))?\s*\(/g)) {
        const binding = imports.get(m[1]);
        if (!binding || blocked.has(m[1])) continue;
        const name =
          binding.name === "*" ? (m[2] ?? "default") : m[2] ? binding.name + "." + m[2] : binding.name;
        const key = binding.module + ":" + name;
        if (seen.has(key) || seen.size >= 16) continue;
        seen.add(key);
        facts.calls.push({ from, line: from + i, module: binding.module, name });
      }
    }
  }
  return facts;
}

export function parseDeclaration(row: string) {
  const m = /^- \x60(([^:\x60]+):([1-9]\d{0,6}))\x60 · \x60([\w$#.]+)\x60(?: · |$)/.exec(row);
  if (!m || path.isAbsolute(m[2]) || !isLocationSource(m[2])) return;
  return { location: m[1], file: m[2], line: Number(m[3]), symbol: m[4] };
}

export function targets(file: string, module: string) {
  const dir = path.posix.dirname(file);
  if (file.endsWith(".py")) {
    const dots = /^\.+/.exec(module)?.[0].length ?? 0;
    const tail = module.slice(dots).replace(/\./g, "/");
    const bases = dots ? [path.posix.join(dir, "../".repeat(dots - 1), tail)] : [tail, "src/" + tail];
    return bases.flatMap((b) => [b + ".py", b + "/__init__.py"]);
  }
  const base = path.posix.join(dir, module);
  if (/\.[jt]sx?$|\.[mc]js$/.test(base))
    return [base, ...(/\.js$/.test(base) ? [base.slice(0, -3) + ".ts", base.slice(0, -3) + ".tsx"] : [])];
  return [base, base + "/index"].flatMap((b) =>
    ["ts", "tsx", "js", "jsx", "mjs", "cjs"].map((ext) => b + "." + ext),
  );
}

// When a few large modules would crowd out later files, spend the remaining
// budget in rounds. Preserve source order when the entire snapshot fits.
export function selectRows(files: Iterable<FileFacts>, limit = MAX_SOURCE_LOCATIONS) {
  const groups = [...files].map((f) => f.rows).filter((r) => r.length);
  if (groups.reduce((n, rows) => n + rows.length, 0) <= limit) return groups.flat();
  const selected: string[] = [];
  for (let i = 0; selected.length < limit; i++) {
    for (const rows of groups) {
      if (i < rows.length) selected.push(rows[i]);
      if (selected.length === limit) break;
    }
  }
  return selected;
}

// Learning and the compiled call graph must resolve the same import paths.
// Check all indexed paths before opening any candidate module.
export function callTarget(
  file: string,
  call: Site,
  hasFile: (file: string) => boolean,
  hasDeclaration: (file: string, name: string) => boolean,
  read: (file: string) => FileFacts,
) {
  let name = call.name;
  let paths = targets(file, call.module).filter(hasFile);
  // Python "from . import worker" binds a module rather than a class.
  if (file.endsWith(".py") && name.includes(".")) {
    const [child, method] = name.split(".");
    const nested = targets(file, call.module + (call.module.endsWith(".") ? "" : ".") + child).filter(
      hasFile,
    );
    if (nested.length && !paths.some((p) => hasDeclaration(p, name))) {
      paths = nested;
      name = method;
    }
  }
  if (paths.length !== 1 || paths[0] === file) return;
  const dest = read(paths[0]);
  if (name === "default") name = dest.defaultName ?? "";
  else if (!file.endsWith(".py") && !dest.exports.includes(name.split(".")[0])) return;
  if (hasDeclaration(paths[0], name)) return { file: paths[0], name };
}

export function linkCalls(files: Map<string, FileFacts>, rows: string[]): string[] {
  const declarations = new Map<string, string | null>();
  const indexed = new Set<string>();
  for (const row of rows) {
    const d = parseDeclaration(row);
    if (!d) continue;
    indexed.add(d.location);
    if (files.get(d.file)?.localLines?.includes(d.line)) continue;
    const key = d.file + ":" + d.symbol;
    declarations.set(key, declarations.has(key) ? null : d.location);
  }
  const result: string[] = [];
  for (const [file, facts] of files)
    for (const call of facts.calls) {
      const caller = file + ":" + call.from;
      if (!indexed.has(caller)) continue;
      const target = callTarget(
        file,
        call,
        (p) => files.has(p),
        (p, name) => declarations.has(p + ":" + name),
        (p) => files.get(p)!,
      );
      const callee = target && declarations.get(target.file + ":" + target.name);
      if (!callee) continue;
      result.push("  call " + caller + " @" + call.line + " -> " + callee);
      if (result.length >= MAX_CALLS) return result;
    }
  return result;
}

export function tracePageCalls(page: WikiPage, location: string, depth: number, limit = 16) {
  const symbols = new Map<string, string>();
  const edges: CallEdge[] = [];
  for (const row of page.body.slice(0, 4_000_000).split("\n", 6200)) {
    if (row.startsWith("- ")) {
      const d = parseDeclaration(row);
      if (d) symbols.set(d.location, d.symbol);
      continue;
    }
    const m = /^\s*call (.{1,188}:\d+) @(\d{1,7}) -> (.{1,188}:\d+)$/.exec(row);
    if (!m || !symbols.has(m[1]) || !symbols.has(m[3]) || Number(m[2]) < Number(m[1].split(":").pop()))
      continue;
    edges.push({
      caller: m[1],
      callerSymbol: symbols.get(m[1])!,
      line: Number(m[2]),
      callee: m[3],
      calleeSymbol: symbols.get(m[3])!,
    });
  }
  if (!symbols.has(location)) return;
  const selected: CallEdge[] = [];
  const seen = new Set<string>();
  let up = new Set([location]),
    down = new Set([location]);
  for (let i = 0; i < depth && selected.length < limit; i++) {
    const parents = new Set<string>(),
      children = new Set<string>();
    const add = (edge: CallEdge) => {
      const key = edge.caller + "->" + edge.callee;
      if (!seen.has(key) && selected.length < limit) {
        seen.add(key);
        selected.push(edge);
      }
    };
    const outgoing = edges.filter((e) => down.has(e.caller));
    const incoming = edges.filter((e) => up.has(e.callee));
    // A two-line brief should include one direction each when both exist.
    for (let j = 0; j < Math.max(outgoing.length, incoming.length); j++) {
      const next = outgoing[j],
        prev = incoming[j];
      if (next) {
        children.add(next.callee);
        add(next);
      }
      if (prev) {
        parents.add(prev.caller);
        add(prev);
      }
    }
    up = parents;
    down = children;
  }
  return { location, symbol: symbols.get(location)!, edges: selected };
}
