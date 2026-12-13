// Local first-parent replay. Only ordinal IDs and counts leave this process.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { clean, parentSnapshot } from "../private-history.mjs";
import { impactForPage } from "../../../packages/core/dist/change-impact.js";
import { functionRevisions } from "../../../packages/core/dist/function-revision.js";
import {
  localGit,
  readChanges,
  makeHistory,
  rankHistory,
  coChangeFiles,
} from "../../../packages/core/dist/project-history.js";
import { parseDeclaration, tracePageCalls } from "../../../packages/core/dist/source-calls.js";
import { matchSourceLocations } from "../../../packages/core/dist/source-locations.js";

const unique = (xs) => [...new Set(xs)].slice(0, 3);
const files = (result) =>
  (result.entry ? [result.entry, ...result.checks] : []).map((p) => p.location.split(":")[0]);
function score(guesses, labels) {
  const picks = unique(guesses);
  return { picks: picks.length, hits: picks.filter((f) => labels.has(f)).length };
}

function digest(file, text) {
  const ext = path.extname(file).toLowerCase();
  const hash = createHash("sha256").update(ext).update("\0").update(text).digest("hex");
  return functionRevisions(ext, Buffer.from(text), hash);
}

// Supply the first existing implementation with a changed syntax fingerprint.
// Only this primary location is exposed to ranking. Other files remain hidden.
function edited(root, revision, change, snapshot) {
  for (const file of change.files) {
    if (!snapshot.eligible.has(file)) continue;
    try {
      const key = revision + ":" + file;
      if (Number(localGit(root, ["cat-file", "-s", key])) > 256 * 1024) continue;
      const text = snapshot.read(file);
      if (!text || Buffer.byteLength(text) > 256 * 1024) continue;
      const before = digest(file, text);
      const after = digest(file, localGit(root, ["cat-file", "blob", key]).toString("utf8"));
      for (const d of snapshot.declarations) {
        if (d.file !== file) continue;
        const a = before.get(d.symbol),
          b = after.get(d.symbol);
        if (a && b && a.line === d.line && a.digest !== b.digest) return d;
      }
    } catch {
      /* Deleted or uncertain syntax. Leave it in the denominator. */
    }
  }
}

function replay(root, group) {
  const changes = readChanges(root, 2000).map((c) => ({ ...c, subject: clean(c.subject) }));
  const pairs = localGit(root, [
    "log",
    "--first-parent",
    "--no-merges",
    "-n",
    "2000",
    "--format=%P %H",
    "HEAD",
    "--",
  ])
    .toString()
    .trim()
    .split("\n")
    .map((line) => line.split(" "));
  const revisions = new Map(pairs);
  const seen = new Set(),
    cache = new Map(),
    out = [],
    labels = [];
  for (const [i, c] of changes.entries()) {
    const key = c.subject.toLowerCase().replace(/[\p{P}\s\d]/gu, "");
    const duplicate = seen.has(key);
    seen.add(key);
    if (duplicate || i < Math.floor(changes.length / 2) || key.length < 2) continue;
    const s = parentSnapshot(root, c.parent, cache);
    const { eligible, page, read } = s,
      past = changes.slice(0, i);
    const memory = makeHistory(past, eligible);
    const history = rankHistory(memory, eligible, c.subject);
    const co = (seed) => coChangeFiles(memory, eligible, seed);
    const lexical = unique(
      matchSourceLocations([page], c.subject, true).flatMap((p) =>
        p.body
          .split("\n")
          .map((row) => parseDeclaration(row)?.file)
          .filter(Boolean),
      ),
    );
    const count = new Map();
    for (const prev of past)
      for (const f of prev.files) if (eligible.has(f)) count.set(f, (count.get(f) ?? 0) + 1);
    const popular = [...count].sort((a, b) => b[1] - a[1]).map((p) => p[0]);
    const id = String.fromCharCode(65 + group) + String(out.length + 1).padStart(3, "0");
    const targets = new Set(c.files);
    const matches = (xs) => unique([...xs, ...popular, ...eligible]).map((f) => targets.has(f));
    labels.push({ id, base: matches(lexical), aided: matches([...lexical, ...history]) });
    const auto = impactForPage(page, c.subject, read);
    const row = {
      id,
      targets: targets.size,
      lexical: score(lexical, targets),
      automatic: score(files(auto), targets),
    };
    if (targets.size >= 2) {
      const entry = edited(root, revisions.get(c.parent), c, s);
      if (entry) {
        const anchor = entry.location;
        const others = new Set(targets);
        others.delete(entry.file);
        const graph = tracePageCalls(page, anchor, 1, 3)?.edges ?? [];
        const queries = graph.map(
          (edge) => (edge.caller === anchor ? edge.callee : edge.caller).split(":")[0],
        );
        const original = impactForPage(page, anchor, read, anchor);
        const ranked = impactForPage(page, anchor, read, anchor, co);
        if (ranked.entry) {
          const related = files(ranked).filter((f) => f !== entry.file);
          row.seeded = {
            trace: score(queries, others),
            impact: score(
              files(original).filter((f) => f !== entry.file),
              others,
            ),
            coChanges: score(co(entry.file), others),
            traceHistory: score([...queries, ...co(entry.file)], others),
            impactHistory: score([...related, ...(ranked.coChanges ?? [])], others),
          };
        }
      }
    }
    out.push(row);
  }
  return { changes: changes.length, labels, out };
}

try {
  const roots = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const baseline = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], "utf8")) : undefined;
  if (
    !Array.isArray(roots) ||
    roots.length < 1 ||
    roots.length > 26 ||
    (baseline && roots.length !== baseline.length)
  )
    throw new Error();
  const results = roots.map(replay);
  if (
    baseline &&
    !results.every(
      (r, i) =>
        r.changes === baseline[i].changes && JSON.stringify(r.labels) === JSON.stringify(baseline[i].rows),
    )
  )
    throw new Error();
  console.log(
    JSON.stringify(
      results.flatMap((r) => r.out),
      null,
      2,
    ),
  );
} catch {
  console.error("Local replay failed or anonymous reference labels differ.");
  process.exitCode = 1;
}
