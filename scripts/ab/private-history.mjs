// Anonymous, read-only walk-forward evaluation. Do not print errors containing
// input, labels, paths, Git metadata or application identifiers.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomInt } from "node:crypto";
import {
  localGit,
  coChangeFiles,
  readChanges,
  makeHistory,
  rankHistory,
} from "../../packages/core/dist/project-history.js";
import {
  extractFileFacts,
  selectRows,
  linkCalls,
  parseDeclaration,
  tracePageCalls,
} from "../../packages/core/dist/source-calls.js";
import { isLocationSource, matchSourceLocations } from "../../packages/core/dist/source-locations.js";
import { stripCommentsPreserveLines } from "../../packages/core/dist/codebase-analyzer.js";

export function parentSnapshot(root, revision, cache) {
  const entries = localGit(root, ["ls-tree", "-rlz", revision])
    .toString()
    .split("\0")
    .flatMap((line) => {
      const m = /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t(.+)$/.exec(line);
      if (
        !m ||
        +m[2] > 1024 * 1024 ||
        !isLocationSource(m[3]) ||
        /(^|\/)(node_modules|dist|build|vendor)\//.test(m[3])
      )
        return [];
      return [{ hash: m[1], file: m[3], key: m[1] + ":" + m[3] }];
    })
    .slice(0, 2500);
  const missing = entries.filter((e) => !cache.has(e.key));
  for (let i = 0; i < missing.length; i += 24) {
    const part = missing.slice(i, i + 24);
    const blobs = localGit(root, ["cat-file", "--batch"], part.map((e) => e.hash + "\n").join(""));
    let pos = 0;
    for (const e of part) {
      const end = blobs.indexOf(10, pos);
      const [hash, type, size] = blobs.toString("ascii", pos, end).split(" ");
      if (hash !== e.hash || type !== "blob") throw new Error();
      pos = end + 1;
      const raw = blobs.toString("utf8", pos, pos + Math.min(+size, 256 * 1024));
      pos += +size + 1;
      const ext = path.extname(e.file).toLowerCase();
      cache.set(e.key, extractFileFacts(e.file, ext, stripCommentsPreserveLines(raw, ext, true), raw));
    }
  }
  const files = new Map(entries.map((e) => [e.file, cache.get(e.key)]));
  const rows = selectRows(files.values());
  const declarations = rows.map(parseDeclaration).filter(Boolean);
  const eligible = new Set(declarations.map((d) => d.file));
  const calls = linkCalls(files, rows);
  const page = { slug: "snapshot", body: [...rows, ...calls].join("\n") };
  const blobsByFile = new Map(entries.map(({file, hash}) => [file, hash]));
  function read(file) {
    const hash = blobsByFile.get(file);
    if (hash) return localGit(root, ["cat-file","blob",hash]).toString("utf8");
  }
  return { page, declarations, eligible, read };
}
export function clean(s) {
  return s
    .replace(/[\w./-]+\.(?:[jt]sx?|[mc]js|py|go|rs)\b/gi, " ")
    .replace(/(?:https?:\/\/\S+|[a-f0-9]{8,}|\b[A-Z]+-\d+\b|#\d+)/g, " ")
    .replace(/^(?:fix|feat|chore|refactor|test|docs|perf)(?:\(([^)]*)\))?!?:\s*/i, "$1 ")
    .trim()
    .replace(/\s+/g, " ");
}
const top = (arr) => [...new Set(arr)].slice(0, 3);
const metric = () => ({ n: 0, answered: 0, top1: 0, top3: 0, wrong: 0 });
function score(counts, guesses, labels) {
  counts.n++;
  counts.answered += +(guesses.length > 0);
  counts.top1 += +labels.has(guesses[0]);
  const hit = guesses.some((g) => labels.has(g));
  counts.top3 += +hit;
  counts.wrong += +(!hit && guesses.length > 0);
  return hit;
}

function replay(root) {
  const changes = readChanges(root, 2000).map((c) => ({ ...c, subject: clean(c.subject) }));
  const cutoff = Math.floor(changes.length / 2);
  const out = {
    eligibleChanges: changes.length,
    initial: cutoff,
    duplicate: 0,
    empty: 0,
    noIndexedTarget: 0,
    lexical: metric(),
    paths: metric(),
    popular: metric(),
    history: metric(),
    combined: metric(),
    graph: metric(),
    graphPopular: metric(),
    coChanges: metric(),
    graphThenCoChanges: metric(),
    addedOverLexical: 0,
    historyOnlyVsPopular: 0,
    popularOnlyVsHistory: 0,
  };
  const seen = new Set(),
    cache = new Map();
  for (const [i, change] of changes.entries()) {
    const query = change.subject;
    const key = query.toLowerCase().replace(/[\p{P}\s\d]/gu, "");
    const duplicate = seen.has(key);
    seen.add(key);
    if (i < cutoff) continue;
    if (key.length < 2) {
      out.empty++;
      continue;
    }
    if (duplicate) {
      out.duplicate++;
      continue;
    }
    const { eligible, page, declarations } = parentSnapshot(root, change.parent, cache);
    const labels = new Set(change.files);
    const indexed = change.files.filter((f) => eligible.has(f));
    if (!indexed.length) out.noIndexedTarget++;
    const past = changes.slice(0, i);
    const memory = makeHistory(past, eligible);
    const history = rankHistory(memory, eligible, query);
    const lexical = top(
      matchSourceLocations([page], query, true).flatMap((p) =>
        p.body
          .split("\n")
          .map((line) => parseDeclaration(line)?.file)
          .filter(Boolean),
      ),
    );
    const frequency = new Map();
    for (const c of past)
      for (const file of c.files) if (eligible.has(file)) frequency.set(file, (frequency.get(file) ?? 0) + 1);
    const popular = [...frequency].sort((a, b) => b[1] - a[1]).map((pair) => pair[0]);
    const words = new Set(query.toLowerCase().match(/[a-z][a-z\d]{2,}/g));
    const paths = [...eligible]
      .map((file) => [
        file,
        file
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .toLowerCase()
          .split(/\W|_/)
          .filter((w) => words.has(w)).length,
      ])
      .filter((pair) => pair[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .map((pair) => pair[0]);
    score(out.paths, top(paths), labels);
    const p = score(out.popular, top(popular), labels);
    const l = score(out.lexical, lexical, labels);
    const h = score(out.history, history, labels);
    const both = score(out.combined, top([...lexical, ...history]), labels);
    out.addedOverLexical += +(!l && both);
    out.historyOnlyVsPopular += +(h && !p);
    out.popularOnlyVsHistory += +(p && !h);
    if (indexed.length >= 2) {
      // Give both arms exactly one known changed file. The other changed
      // files are proxies for related work, not annotated call edges.
      const seed = indexed[0];
      const neighbors = [];
      for (const d of declarations.filter((d) => d.file === seed)) {
        const edges = tracePageCalls(page, d.location, 1)?.edges ?? [];
        for (const edge of edges)
          neighbors.push((edge.caller === d.location ? edge.callee : edge.caller).split(":")[0]);
      }
      labels.delete(seed);
      const related = coChangeFiles(memory, eligible, seed);
      score(out.coChanges, related, labels);
      score(out.graphThenCoChanges, top([...neighbors, ...related]), labels);
      score(out.graph, top(neighbors), labels);
      score(out.graphPopular, top(popular.filter((file) => file !== seed)), labels);
    }
  }
  return out;
}

function fresh() {
  const code = () => "x" + randomBytes(8).toString("hex");
  const files = Array.from({ length: 64 }, () => "src/" + code() + ".py");
  const codes = files.map(code);
  const eligible = new Set(files);
  const changes = codes.map((s, i) => ({ subject: s, files: [files[i]] }));
  for (let i = changes.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [changes[i], changes[j]] = [changes[j], changes[i]];
  }
  const learned = makeHistory(changes, eligible);
  const rows = files.map((file) => "- \x60" + file + ":1\x60 · \x60" + code() + "\x60");
  const out = { lexical: metric(), learned: metric(), unknownAnswered: 0 };
  for (const [i, s] of codes.entries()) {
    const labels = new Set([files[i]]);
    const query = "复核 " + s + " 的业务规则";
    const lexical = matchSourceLocations([{ slug: "sample", body: rows.join("\n") }], query, true);
    score(
      out.lexical,
      lexical.flatMap((p) => p.body.split("\n").map((row) => parseDeclaration(row)?.file)),
      labels,
    );
    score(out.learned, rankHistory(learned, eligible, query), labels);
    out.unknownAnswered += +(rankHistory(learned, eligible, "复核 " + code() + " 的业务规则").length > 0);
  }
  return out;
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const roots = process.argv.slice(2);
    if (!roots.length) throw new Error();
    const repos = roots.map((root) => replay(path.resolve(root)));
    console.log(JSON.stringify({ repos, randomMapping: fresh() }, null, 2));
  } catch (error) {
    const lines = String(error.stack).match(
      /(?:private-history\.mjs|project-history\.js|source-calls\.js|source-locations\.js|codebase-analyzer\.js):\d+:\d+/g,
    );
    if (lines) console.error(lines.join(" "));
    console.error("Evaluation failed. Supply readable local Git roots with full history.");
    process.exitCode = 1;
  }
}
