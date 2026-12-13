// A second implementation of the public workspace checks. Do not use the
// compiler's parser, module resolver, or selected top files as the reference.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, posix } from "node:path";
import wasm from "@vscode/tree-sitter-wasm";

const require = createRequire(import.meta.url);
const languages = new Map();
await wasm.Parser.init();

async function specifiers(file, source) {
  const grammar = file.endsWith(".tsx") ? "tsx" : /\.[cm]?ts$/.test(file) ? "typescript" : "javascript";
  if (!languages.has(grammar)) {
    const path = require.resolve("@vscode/tree-sitter-wasm/wasm/tree-sitter-" + grammar + ".wasm");
    languages.set(grammar, await wasm.Language.load(path));
  }
  const parser = new wasm.Parser();
  let tree;
  try {
    parser.setLanguage(languages.get(grammar));
    tree = parser.parse(source);
    if (!tree || tree.rootNode.hasError) throw new Error("Tree-sitter could not verify a workspace source");
    const imports = [];
    for (const node of tree.rootNode.descendantsOfType([
      "import_statement", "import_require_clause", "export_statement", "call_expression",
    ])) {
      let spec = node.childForFieldName("source");
      if (node.type === "call_expression") {
        const fn = node.childForFieldName("function");
        if (fn?.type !== "import" && !(fn?.type === "identifier" && fn.text === "require")) continue;
        const args = node.childForFieldName("arguments")?.namedChildren.filter((n) => n.type !== "comment");
        if (!args?.length || (fn.type === "identifier" && args.length !== 1)) continue;
        spec = args[0];
      }
      if (spec?.type === "string" || (spec?.type === "template_string" && !spec.namedChildren.some(
        (n) => n.type === "template_substitution",
      ))) imports.push(spec.text.slice(1, -1));
    }
    return imports;
  } finally {
    tree?.delete();
    parser.delete();
  }
}

export async function referenceGraph(root, tracked) {
  const packages = new Map();
  const sources = new Set();
  const edges = new Map();
  for (const file of tracked) {
    if (!/^packages\/[^/]+\/package\.json$/.test(file)) continue;
    const { name } = JSON.parse(readFileSync(join(root, file), "utf8"));
    if (!name || packages.has(name)) throw new Error("Missing or ambiguous workspace package name");
    packages.set(name, posix.dirname(file));
  }
  const roots = new Set(packages.values());
  for (const file of tracked) {
    if (!/^packages\/[^/]+\/.*\.(?:[jt]sx?|[mc][jt]s)$/.test(file)) continue;
    if (/\.(?:test|spec)\.|\/(?:__tests__|tests?|fixtures|__mocks__|e2e|testdata|specs?)\//i.test(file)) continue;
    const from = file.split("/").slice(0, 2).join("/");
    if (!roots.has(from)) throw new Error("Workspace source without manifest");
    sources.add(file);
    const source = readFileSync(join(root, file), "utf8");
    for (const spec of await specifiers(file, source)) {
      let to;
      if (spec.startsWith(".")) {
        const path = posix.join(posix.dirname(file), spec);
        const target = path.split("/").slice(0, 2).join("/");
        if (roots.has(target)) to = target;
      } else {
        const name = spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");
        to = packages.get(name);
      }
      if (!to || to === from) continue;
      const key = from + " -> " + to;
      if (!edges.has(key)) edges.set(key, new Set());
      edges.get(key).add(file);
    }
  }
  if (!edges.size || !sources.size) throw new Error("Incomplete workspace reference");
  return { sources, edges };
}

function compare(expected, actual, label) {
  // A failed check may involve private paths. Only emit aggregate diagnostics.
  const missing = [...expected].filter((x) => !actual.has(x)).length;
  const extra = [...actual].filter((x) => !expected.has(x)).length;
  if (missing || extra) throw new Error(label + " mismatch (" + missing + " missing, " + extra + " extra)");
}

export function verifyGraph({ sources, edges }, analysis, page) {
  const workspace = (k) => k.startsWith("packages/");
  const scanned = new Set();
  const evidence = new Set();
  const forward = new Set();
  const reverse = new Set();
  const rendered = new Set();
  const cited = new Set();
  for (const m of analysis.modules) {
    const { key } = m;
    if (!workspace(key)) continue;
    for (const file of m.filePaths) if (/\.(?:[jt]sx?|[mc][jt]s)$/.test(file)) scanned.add(file);
    for (const target of m.dependsOn.filter(workspace)) forward.add(key + " -> " + target);
    for (const origin of m.dependedBy.filter(workspace)) reverse.add(origin + " -> " + key);
  }
  for (const { from, to, files } of analysis.moduleEdges) {
    if (!workspace(from) || !workspace(to)) continue;
    for (const file of files) evidence.add(from + " -> " + to + "\0" + file);
  }
  const expected = new Set(edges.keys());
  const sites = new Set();
  for (const [key, files] of edges) for (const file of files) sites.add(key + "\0" + file);
  for (const [, from, to] of page.matchAll(
    /^  \w+\["(packages\/[^"]+)"\] --> \w+\["(packages\/[^"]+)"\]$/gm,
  )) rendered.add(from + " -> " + to);
  for (const [, from, to, links] of page.matchAll(
    /^\| `(packages\/[\w-]+)` \| `(packages\/[\w-]+)` \| (.+) \|$/gm,
  )) {
    for (const [, file] of links.matchAll(/\]\(\.\.\/([^)]+)\)/g)) cited.add(from + " -> " + to + "\0" + file);
  }
  compare(sources, scanned, "Workspace scan coverage");
  compare(sites, evidence, "Import evidence");
  compare(expected, forward, "Forward edges");
  compare(expected, reverse, "Reverse edges");
  compare(expected, rendered, "Published graph");
  compare(sites, cited, "Published sources");
  return { files: sources.size, edges: expected.size, sites: sites.size };
}
