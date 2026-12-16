import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { functionRevisions } from "./function-revision.js";
import { regressionTest, snapshot } from "./lesson-code.js";
import { lessonConditions, type LessonConditions } from "./lesson-conditions.js";
import { readLesson, stageLesson } from "./living-knowledge.js";
import { parseFrontmatter } from "./markdown.js";
import { redactSecrets } from "./memory-distiller.js";
import { localGit } from "./project-history.js";
import { isLocationSource } from "./source-locations.js";
import type { KolvVault } from "./vault.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

// Only infer a symbol when both versions agree on its identity and every
// byte outside it is unchanged. Otherwise keep the stronger file binding.
function changedBinding(root: string, file: string) {
  const live = snapshot(root, file);
  if (!live) throw new Error("Cannot read changed code");
  try {
    const old = localGit(root, ["cat-file", "blob", "HEAD:" + file]);
    if (old.length > 1024 * 1024) return file;
    const ext = path.extname(file).toLowerCase();
    const before = functionRevisions(
      ext,
      old,
      createHash("sha256").update(ext).update("\0").update(old).digest("hex"),
    );
    const after = functionRevisions(ext, live.data, live.digest);
    const changed = [...after].filter(([key, n]) => n && n.digest !== before.get(key)?.digest);
    if (changed.length !== 1) return file;
    const [symbol, next] = changed[0];
    const prev = before.get(symbol);
    if (!prev || !next) return file;
    const decoder = new TextDecoder("utf8", { fatal: true });
    const a = decoder.decode(old),
      b = decoder.decode(live.data);
    if (a.slice(0, prev.from) === b.slice(0, next.from) && a.slice(prev.to) === b.slice(next.to))
      return file + "#" + symbol;
  } catch {
    // Added files and unsupported syntax still qualify for whole-file review.
  }
  return file;
}

function inferCode(root: string) {
  if (!fs.existsSync(path.join(root, ".git")) || localGit(root, ["rev-parse", "--show-prefix"]).length > 1)
    throw new Error("Run at the compiled Git root or provide --code");
  const files = localGit(root, [
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--name-only",
    "-z",
    "HEAD",
    "--",
  ])
    .toString()
    .split("\0")
    .filter(isLocationSource);
  if (files.length !== 1) throw new Error("Expected one changed tracked source. Specify --code explicitly.");
  return [changedBinding(root, files[0])];
}

function checkedName(value: string) {
  if (
    !value ||
    value.length > 180 ||
    /[\x00-\x1f<>]|\[\[|\]\]|password|credential|secret|api[-_ ]?key|密码|密钥/i.test(value) ||
    redactSecrets(value) !== value
  )
    throw new Error("Expected a short, non-sensitive test identifier");
  return value;
}

// This is an explicit local test runner. No shell, no arbitrary command line,
// no capture of assistant sessions and no forwarding of test logs to the vault.
export class TestFailed extends Error {}

function run(root: string, test: string, py: boolean) {
  const result = spawnSync(
    py ? (process.platform === "win32" ? "python" : "python3") : process.execPath,
    py
      ? ["-B", "-X", "pycache_prefix=" + path.join(root, ".kolv", "no-cache"), "-m", "pytest", "-o", "addopts=", "-q", "--color=no", "-p", "no:cacheprovider", "--", test]
      : ["--test", "--test-reporter=tap", "--", test],
    {
      cwd: root,
      timeout: 120_000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTEST_ADDOPTS: "", NODE_TEST_CONTEXT: undefined },
    },
  );
  const out = result.stdout?.replace(/\r\n/g, "\n").trim() ?? "";
  if (result.error || result.status !== 0)
    throw new TestFailed("Regression test did not pass. No lesson staged. Re-run the test directly for details.");
  if (py && /\n1 passed(?:, \d+ warnings?)? in \d+(?:\.\d+)?s$/.test(out))
    return test
      .split("::")
      .at(-1)!
      .replace(/^test_/, "")
      .replace(/_/g, " ");
  if (
    !py &&
    /\n1\.\.1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [0-9.]+$/.test(
      out,
    )
  ) {
    const label = /^ok 1 - (.+)$/m.exec(out)?.[1];
    // Node reports even an empty file as a successful subtest named for its path.
    if (label && !label.replace(/\\/g, "/").endsWith(path.posix.basename(test))) return checkedName(label);
  }
  throw new Error("Expected exactly one named passing test, with no skipped or pending cases.");
}

export interface LearnTestOptions {
  when?: LessonConditions;
  root: string;
  test: string;
  code?: string[];
  topic?: string;
  solution?: string;
  agentName?: string;
}

export function learnFromTest(vault: KolvVault, options: LearnTestOptions) {
  return verify(vault, options);
}

export function testSlug(root: string, test: string, when?: LessonConditions) {
  return "lesson-test-" + hash(JSON.stringify(when ? [root, test, when] : [root, test])).slice(0, 20);
}

// Require the user to name the trusted local test. A wiki page alone must
// never choose a file to execute, even if the lesson was previously reviewed.
export function recheckLesson(vault: KolvVault, root: string, slug: string, test: string) {
  vault.refreshIfStale();
  const page = vault.getPage(slug);
  const prior = page && readLesson(page);
  if (
    !page ||
    !prior?.regression ||
    prior.bindings.length ||
    prior.regression.test !== test ||
    slug !== testSlug(fs.realpathSync(root), test, prior.when)
  )
    throw new Error("Use the accepted test lesson slug, original project and original test ID.");
  return verify(
    vault,
    {
      root,
      test,
      topic: prior.topic,
      solution: prior.solution,
      when: prior.when,
      agentName: prior.agent,
      code: prior.files.map((f) => f.file),
    },
    { digest: prior.regression.digest, content: page.rawMarkdown, aliases: prior.aliases },
  );
}

export function verify(
  vault: KolvVault,
  options: LearnTestOptions,
  prior?: { digest: string; content: string; aliases: string[] },
) {
  const root = fs.realpathSync(options.root);
  const test = checkedName(options.test);
  const spec = regressionTest(test);
  if (!spec) throw new Error("Use a relative pytest file::test_name or Node .test.js file");
  vault.refreshIfStale();
  const code = [...new Set(options.code ?? inferCode(root))].sort();
  if (!code.length || code.length > 8) throw new Error("Provide 1 to 8 indexed code bindings");
  const capture = () => {
    const revision = vault.lessonCodeRevision();
    const revisions = new Map<string, string>();
    for (const binding of code) {
      for (const key of [binding.split("#")[0], binding]) {
        const digest = revision(key, root);
        if (!digest)
          throw new Error("Expected unique indexed code in this project. Check --code and the project root.");
        revisions.set(key, digest);
      }
    }
    const regression = revision.regression(code, test);
    if (!regression)
      throw new Error(
        "Cannot verify the test file or its indexed dependencies (up to 32 files and 32 calls).",
      );
    for (const { to } of regression.calls) {
      const file = to.split("#")[0];
      revisions.set(file, revision(file, root)!);
    }
    return { revisions, regression };
  };
  const before = capture();
  if (prior && before.regression.digest !== prior.digest)
    throw new Error("The test file changed. Review its new expectation and use learn for a new claim.");
  const label = run(root, test, spec.py);
  vault.refreshIfStale();
  const { revisions, regression } = capture();
  if (
    JSON.stringify(regression) !== JSON.stringify(before.regression) ||
    [...revisions].some(([k, v]) => before.revisions.get(k) !== v)
  )
    throw new Error("Code or test changed during verification. No lesson staged.");
  const topic = options.topic ?? label.slice(0, 120);
  const solution = options.solution ?? "Regression expectation: " + label;
  const verification =
    (spec.py ? "pytest " : "node --test ") + test + " passed [" + regression.digest.slice(0, 12) + "]";
  const when = lessonConditions(solution, options.when);
  const slug = testSlug(root, test, when);
  const current = vault.getPage(slug)?.rawMarkdown ?? "";
  if (prior && prior.content !== current)
    throw new Error("Lesson changed during verification. Recheck it again.");
  let key = hash(
    JSON.stringify([topic, solution, regression, code.map((k) => [k, revisions.get(k)]), when]),
  ).slice(0, 32);
  const existing = () => vault.getProposal("learn-" + key);
  let duplicate = existing();
  // Returning to a previously verified revision after another approval
  // still needs a review against the current page.
  while (
    duplicate &&
    duplicate.status !== "rejected" &&
    (duplicate.status === "accepted"
      ? parseFrontmatter(duplicate.newContent).body.trim() !== parseFrontmatter(current).body.trim()
      : duplicate.oldContent !== current)
  ) {
    key = hash(key + current).slice(0, 32);
    duplicate = existing();
  }
  if (duplicate) return { staged: false, proposal: duplicate };
  try {
    const proposal = stageLesson(
      vault,
      {
        topic,
        solution,
        verification,
        when,
        code,
        slug,
        aliases: prior?.aliases,
        agentName: options.agentName ?? "Kolv local test",
        reason:
          "One local test passed. Check its coverage, the selected code and the proposed expectation before reuse.",
      },
      { key, revisions, regression },
    );
    return { staged: true, proposal };
  } catch (error) {
    // Atomic creation prevents concurrent runners from reopening an accepted
    // or rejected proposal or overwriting the reviewer's edits.
    const raced = existing();
    if (raced) return { staged: false, proposal: raced };
    throw error;
  }
}
