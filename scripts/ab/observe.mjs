/**
 * One real-date observation per invocation, separate from the interactive
 * usage study. No network, working-tree reads, model calls or fabricated days.
 * The local plan and two built JS entries are trusted operator inputs.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const [, , action, folder, ...args] = process.argv;
if (!folder || !["start", "run", "report"].includes(action))
  throw new Error("Expected start|run|report and study directory");
const root = path.resolve(folder);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const write = (file, obj, exclusive = true) => {
  const dest = path.join(root, file);
  const tmp = dest + "." + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  if (exclusive) {
    try {
      fs.linkSync(tmp, dest);
    } finally {
      fs.unlinkSync(tmp);
    }
  } else fs.renameSync(tmp, dest);
};
const zone = "Asia/Shanghai";
const day = () => new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
const today = day();
const projects = ["kolv", "loreloop", "starry-diagram", "repo-to-skill"];
function git(repo, ...cmd) {
  return execFileSync("git", ["-C", repo, ...cmd], {
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 2_000_000,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
  });
}
function freeze(repo) {
  const commit = git(repo, "rev-parse", "--verify", "HEAD^{commit}").trim();
  const text = git(repo, "show", commit + ":README.md");
  return { commit, text, hash: digest(text) };
}
function observation(repo, project, plan) {
  const { commit, text, hash } = freeze(repo);
  if (project === "repo-to-skill") {
    // This one reference was manually checked before enrollment. Any edit to
    // that README invalidates its label until another human verification.
    return {
      commit,
      text,
      hash,
      topic: "Generated callers",
      field: "defaultValue",
      expected: hash === plan.checkedHash ? "preview mode" : null,
    };
  }
  const node = project === "kolv";
  const raw = git(repo, "show", commit + ":" + (node ? "package.json" : "pyproject.toml"));
  const constraint = node
    ? JSON.parse(raw).engines?.node
    : /^requires-python\s*=\s*"([^"]+)"/m.exec(raw)?.[1];
  const floor = /^>=(\d+\.\d+(?:\.\d+)?)(?:,| |$)/.exec(constraint ?? "")?.[1];
  const expected = floor?.split(".").length === 3 ? floor.replace(/\.0$/, "") : (floor ?? null);
  return {
    commit,
    text,
    hash,
    topic: node ? "Node.js minimum" : "Python minimum",
    field: "current",
    expected,
  };
}
if (action === "start") {
  if (args.length !== 3) throw new Error("start DIR CHECKOUT_PARENT PREVIOUS_CORE_JS CANDIDATE_CORE_JS");
  const [base, previous, candidate] = args.map((x) => path.resolve(x));
  const sample = freeze(path.join(base, "repo-to-skill"));
  if (!sample.text.includes("Generated callers default to preview mode."))
    throw new Error("Recheck the caller default before enrollment");
  for (const project of projects) freeze(path.join(base, project));
  fs.mkdirSync(root, { mode: 0o700 });
  write("plan.json", { base, previous, candidate, checkedHash: sample.hash, start: today, zone, days: 30 });
}
const plan = read("plan.json");
const time = (i) => new Date(Date.parse(plan.start) + i * 86400000).toISOString().slice(0, 10);
const dates = Array.from({ length: plan.days }, (_, i) => time(i));
const saved = (d) => fs.existsSync(path.join(root, d + ".json"));
const last = dates.filter((d) => d < today && saved(d)).at(-1);
const prior = last ? read(last + ".json").rows : [];
async function lookup(project, obs, version) {
  const api = await import(pathToFileURL(plan[version]));
  const vault = new api.KolvVault(path.join(root, "probes", version, project));
  try {
    vault.init({ autoGitCommit: false });
    const result = await vault.compile([{ kind: "text", title: "readme", value: obs.text }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
    // Never auto-approve a dispute. An unresolved observation stays visible.
    const started = performance.now();
    const report = api.recallKnowledge(vault, obs.topic);
    const ms = Number((performance.now() - started).toFixed(2));
    const found = report.topics.find((t) => t.topic.toLowerCase() === obs.topic.toLowerCase());
    const actual = found?.[obs.field] ?? null;
    const pending = vault.listProposals("pending").length;
    const previous = prior.find((p) => p.project === project && p.version === version);
    const sourceChanged = previous ? previous.hash !== obs.hash : null;
    const status = !obs.expected
      ? "unscored"
      : pending
        ? "review"
        : actual === null
          ? "miss"
          : actual === obs.expected
            ? "correct"
            : "wrong";
    const reusedOld = !!(
      previous &&
      previous.expected &&
      obs.expected &&
      previous.expected !== obs.expected &&
      previous.expected === actual
    );
    return {
      project,
      version,
      commit: obs.commit,
      hash: obs.hash,
      sourceChanged,
      question: obs.topic,
      expected: obs.expected,
      actual,
      status,
      reusedOld,
      pending,
      newReviews: result.heldForReview.length,
      lines: found?.evidence.map((e) => e.line) ?? [],
      lookupMs: ms,
    };
  } finally {
    vault.close();
  }
}
if (action !== "report" && dates.includes(today) && !saved(today)) {
  const rows = [];
  for (const project of projects) {
    try {
      const obs = observation(path.join(plan.base, project), project, plan);
      const pair = [];
      for (const version of ["previous", "candidate"]) pair.push(await lookup(project, obs, version));
      rows.push(...pair);
    } catch (err) {
      rows.push({ project, status: "error", error: err.code ?? err.name });
    }
  }
  write(today + ".json", { day: today, at: new Date().toISOString(), zone, rows });
}
const datesSeen = dates.filter(saved);
const rows = datesSeen.flatMap((d) => read(d + ".json").rows);
const summary = {
  start: plan.start,
  lastPlanned: dates.at(-1),
  zone,
  observedDates: datesSeen,
  missingDates: dates.filter((d) => d < today && !saved(d)),
  errors: rows.filter((r) => r.status === "error").length,
  versions: {},
};
for (const version of ["previous", "candidate"]) {
  const subset = rows.filter((r) => r.version === version);
  const counts = Object.fromEntries(
    ["correct", "wrong", "miss", "review", "unscored"].map((key) => [
      key,
      subset.filter((r) => r.status === key).length,
    ]),
  );
  summary.versions[version] = {
    ...counts,
    changedDocuments: subset.filter((r) => r.sourceChanged).length,
    distinctInputs: new Set(subset.map((r) => r.project + ":" + r.hash)).size,
    reusedOld: subset.filter((r) => r.reusedOld).length,
  };
}
write("summary.json", summary, false);
console.log(JSON.stringify(summary, null, 2));
if (saved(today) && read(today + ".json").rows.some((x) => x.status === "error")) process.exitCode = 1;
