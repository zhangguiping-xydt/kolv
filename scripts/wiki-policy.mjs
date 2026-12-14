import { createHash } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sha = (text) => createHash("sha256").update(text).digest("hex");
const fingerprint = (data) => sha(JSON.stringify(data));

// A new run, commit message or docs edit is not another source observation.
export function sourceId({ modules, manifests }, blobs) {
  const files = new Set([...manifests, ...modules.flatMap((m) => m.filePaths)]);
  return fingerprint([...files].sort().map((file) => [file, blobs.get(file)]));
}

// Ignore order only in the generator's known lists. Keep unknown text and
// malformed rows significant. Never copy reviewed text into the new artifact.
function project(page, modules) {
  const structure = [], suggestions = [], stale = [], edges = new Set();
  const byKey = new Map(modules.map((m) => [m.key, m]));
  function linkedFiles(text, key) {
    const files = [];
    for (const link of text.split(", ")) {
      const m = /^\[`([^`]+)`\]\(\.\.\/([^)]+)\)$/.exec(link);
      if (!m || m[2] !== key + "/" + m[1]) return;
      files.push(m[2]);
      if (!byKey.get(key)?.filePaths.includes(m[2])) stale.push(m[2]);
    }
    return files.sort();
  }

  for (const line of page.replaceAll("\r\n", "\n").trimEnd().split("\n")) {
    if (line.includes(" --> ")) edges.add(line);
    const reading = /^\d+\. `([^`]+)` \/ (.+)$/.exec(line);
    if (reading) {
      const files = linkedFiles(reading[2], reading[1]);
      if (files?.length === 1) {
        suggestions.push(["reading", files[0]]);
        continue;
      }
    }
    const row = /^\| ([^|]+) \| `([^`]+)` \| (.+) \|$/.exec(line);
    if (row) {
      const importer = /^`([^`]+)`$/.exec(row[1])?.[1];
      const files = linkedFiles(row[3], importer ?? row[2]);
      if (files) {
        if (!importer && byKey.get(row[2])?.entrypointKind === "ranked") {
          structure.push([row[1], row[2]]);
          suggestions.push(["entry", row[2], files]);
        } else {
          structure.push([row[1], row[2], files]);
        }
        continue;
      }
    }
    // In particular, retain every directed edge and all task descriptions.
    structure.push(line);
  }
  return {
    structure: fingerprint([structure, stale.sort()]),
    suggestions: fingerprint(suggestions.sort()),
    stale: stale.length,
    edges,
  };
}

export function decide({ reviewed, page, modules, source, previous, refresh = false }) {
  const before = project(reviewed, modules);
  const after = project(page, modules);
  if (after.stale) throw new Error("Generated map references a file outside its analyzed module");
  const immediate = before.structure !== after.structure;
  if (!immediate && before.suggestions === after.suggestions) {
    return { kind: reviewed === page ? "unchanged" : "order", changed: false, state: {} };
  }

  // While a structural change awaits review, ranking churn must not keep
  // announcing it. Include both sides so accepting or reverting resets it.
  const kind = immediate ? "structure" : "recommendation";
  const key = fingerprint([kind, before.structure, after.structure,
    ...(immediate ? [] : [before.suggestions, after.suggestions])]);
  const same = previous?.key === key && /^[a-f0-9]{64}$/.test(previous.source);
  const duplicate = same && previous.notified === true;
  const stable = same && previous.source !== source;
  const changed = refresh || (!duplicate && (immediate || stable));
  const state = duplicate && !refresh ? previous : { key, source, notified: changed };
  return {
    kind, changed, state, duplicate, observations: stable ? 2 : 1, stale: before.stale,
    added: [...after.edges].filter((e) => !before.edges.has(e)).length,
    removed: [...before.edges].filter((e) => !after.edges.has(e)).length,
  };
}

function readState(path) {
  if (!existsSync(path)) return {};
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error("Expected a regular Wiki observation file");
  if (stat.size > 512) return {};
  try {
    const { key, source, notified } = JSON.parse(readFileSync(path, "utf8"));
    const valid = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
    if (valid(key) && valid(source) && typeof notified === "boolean") return { key, source, notified };
  } catch {
    // Cache eviction or corruption starts a new observation window.
  }
  return {};
}

function explain(result) {
  if (result.kind === "unchanged") return "The reviewed map is up to date.";
  if (result.kind === "order") return "Only list order changed. No review needed.";
  if (result.duplicate && !result.changed) return "Already reported. No duplicate preview.";
  const reason = result.kind === "structure"
    ? "Structural or source change. Dependencies added " + result.added + ", removed " + result.removed +
      ". Stale source links " + result.stale + "."
    : "Recommendation set observed on " + result.observations + "/2 distinct source snapshots.";
  if (result.changed) return reason + " A review copy was requested.";
  return reason + " Waiting for confirmation on the next distinct snapshot.";
}

export function planSync(page, analysis, blobs, env = process.env) {
  if (lstatSync("docs").isSymbolicLink() || !lstatSync("docs/code-map.md").isFile())
    throw new Error("Expected the reviewed code map at docs/code-map.md");
  const path = join(env.RUNNER_TEMP, "kolv-wiki-state.json");
  const previous = readState(path);
  const result = decide({
    reviewed: readFileSync("docs/code-map.md", "utf8"), page, previous,
    modules: analysis.modules, source: sourceId(analysis, blobs), refresh: env.WIKI_REFRESH === "true",
  });
  const remember = JSON.stringify(result.state) !== JSON.stringify(previous);
  const output = ["changed=" + result.changed, "remember=" + remember];
  if (result.changed) {
    writeFileSync(join(env.RUNNER_TEMP, "code-map.md"), page, { flag: "wx" });
    output.push("digest=" + sha(page));
  }
  // The workflow saves this state only after any required upload succeeds.
  if (remember) writeFileSync(path, JSON.stringify(result.state));
  appendFileSync(env.GITHUB_OUTPUT, output.join("\n") + "\n");
  const message = explain(result);
  appendFileSync(env.GITHUB_STEP_SUMMARY, message + "\n");
  return { ...result, message };
}
