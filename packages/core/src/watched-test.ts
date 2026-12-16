import fs from "node:fs";
import path from "node:path";
import { sourceParser } from "./source-parser.js";
import { regressionTest, snapshot } from "./lesson-code.js";
import { TestFailed, testSlug, verify } from "./learn-from-test.js";
import { parseFrontmatter } from "./markdown.js";
import { readLesson } from "./living-knowledge.js";
import { recordCheck } from "./usage-study.js";
import type { KolvVault } from "./vault.js";

const agentName = "Kolv test observation";

// Deliberately accept only a whole, single assertion. Never turn the name
// of a test, a comment, or arbitrary prose into an automatically approved fact.
function assertion(root: string, test: string) {
  const spec = regressionTest(test);
  if (!spec) return;
  const input = snapshot(root, spec.file);
  if (!input) return;
  const text = new TextDecoder("utf8", { fatal: true }).decode(input.data).trim();
  const py = /^from ([a-zA-Z_]\w*) import ([a-zA-Z_]\w*)\r?\ndef (test_\w+)\(\):\r?\n +assert \2\((0|-?[1-9]\d{0,5}|True|False|)\) == (0|-?[1-9]\d{0,5}|True|False)$/.exec(text);
  if (spec.py && py && test === spec.file + "::" + py[3])
    return { file: py[1] + ".py", name: py[2], args: py[4], value: py[5], digest: input.digest };
  if (spec.py) return;
  const js = /^require\(["']node:test["']\)\(["'][^"'\\\r\n]+["'],\s*\(\)\s*=>\s*\{\s*require\(["']node:assert\/strict["']\)\.(?:strictEqual|equal)\(require\(["'](\.{1,2}\/[\w./-]+)["']\)(?:\.(\w+))?\((0|-?[1-9]\d{0,5}|true|false|)\),\s*(0|-?[1-9]\d{0,5}|true|false)\);?\s*\}\);?$/.exec(text);
  if (!js) return;
  const target = path.posix.join(path.posix.dirname(spec.file), js[1]);
  const file = path.posix.extname(target) ? target : target + ".js";
  if (!/^[\w/-]+\.(?:js|cjs)$/.test(file) ||
      (target !== file && fs.existsSync(path.join(root, target)))) return;
  const source = snapshot(root, file)?.data.toString("utf8");
  if (!source) return;
  // The final statement must export the same identifier we will bind.
  // Ignore name-like text inside a comment, a string or a nested block.
  const last = sourceParser(".js").parse(source).topNode.lastChild;
  if (last?.name !== "ExpressionStatement") return;
  const statement = source.slice(last.from, last.to);
  const exported = /^module\.exports\s*=\s*([a-zA-Z_]\w*)\s*;?$/.exec(statement);
  const name = js[2] ?? exported?.[1];
  if (!name || (js[2] && !new RegExp("^module\\.exports\\s*=\\s*\\{\\s*" + name + "\\s*\\};?$").test(statement)))
    return;
  return { file, name, args: js[3], value: js[4], digest: input.digest };
}

function pin(root: string, test: string) {
  const fact = assertion(root, test);
  if (!fact) throw new Error("Expected one supported direct assertion in a trusted local test");
  const { file, name, args, value, digest } = fact;
  const call = name + "(" + args + ")";
  const when = { call };
  const slug = testSlug(root, test, when);
  // Keep the export assignment as evidence even when the function body is unchanged.
  const code = [file, file + "#" + name];
  const solution = call + " returns " + value;
  let previous = "";
  return (vault: KolvVault) => {
    const marker = path.join(vault.metaDir, slug + ".held");
    vault.refreshIfStale();
    const page = vault.getPage(slug);
    const current = page?.rawMarkdown ?? "";
    const prior = page && readLesson(page);
    // A manually edited page, a pending decision or an earlier rejection
    // belongs to its reviewer. Do not take ownership or approve on restart.
    const proposals = vault.listProposals().filter((p) => p.targetSlug === slug);
    if (proposals.some((p) => p.status !== "accepted") ||
        (page && (prior?.agent !== agentName || prior.regression?.digest !== digest ||
          prior.solution !== solution || prior.topic !== name ||
          !proposals.some(p => p.proposedBy === agentName && p.newContent.trimEnd() === current.trimEnd()))))
      return "withheld";
    try {
      const revision = vault.lessonCodeRevision();
      const regression = revision.regression(code, test);
      if (!regression || regression.digest !== digest ||
          JSON.stringify(assertion(root, test)) !== JSON.stringify(fact)) throw new Error();
      const version = JSON.stringify([revision(file, root), regression, current]);
      if (version === previous && !fs.existsSync(marker)) return "unchanged";
      const { staged, proposal } = verify(vault, {
        root, test, topic: name, solution, when, code, agentName,
      }, { digest, content: current, aliases: [] });
      if (staged && !proposal.contradictions.length && proposal.oldContent === current &&
          proposal.targetSlug === slug && proposal.proposedBy === agentName) {
        vault.acceptProposal(proposal.id, proposal.newContent);
      } else if (proposal.status !== "accepted" || !page ||
                 parseFrontmatter(proposal.newContent).body.trim() !== page.body.trim()) throw new Error();
      fs.rmSync(marker, { force: true });
      previous = JSON.stringify([revision(file, root), regression, vault.getPage(slug)?.rawMarkdown]);
      return "verified";
    } catch (error) {
      previous = "";
      if (page && !fs.existsSync(marker)) fs.writeFileSync(marker, "", { flag: "wx", mode: 0o600 });
      return error instanceof TestFailed ? "failed" : "withheld";
    }
  };
}

// Only explicit CLI inputs select executable tests. Pin their bytes before
// the first compile. An ordinary watch, lookup or wiki edit cannot opt in.
export function watchTestLessons(vault: KolvVault, project: string, tests: string[]) {
  const root = fs.realpathSync(project);
  if (!tests.length || tests.length > 32) throw new Error("Name 1 to 32 trusted tests after --learn-tests");
  const checks = [...new Set(tests)].map((test) => pin(root, test));
  return () => {
    const counts = { verified: 0, unchanged: 0, failed: 0, withheld: 0 };
    for (const check of checks) {
      const outcome = check(vault);
      counts[outcome]++;
      if (outcome !== "unchanged") recordCheck(vault.rootDir, outcome);
    }
    return counts;
  };
}
