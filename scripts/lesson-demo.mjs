// An offline walkthrough using the built CLI, a disposable vault and one real Node test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const zh = process.argv.includes("--zh");
const local = (en, cn) => zh ? cn : en;
if (!fs.existsSync(cli)) {
  console.error(local("Run pnpm build first.", "请先运行 pnpm build。"));
  process.exit(1);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-shipping-"));
const project = path.join(root, "shop");
const vault = path.join(root, "vault");
const test = "shipping.test.cjs";
const binding = "shipping.js#freeShipping";
const topic = local("Free shipping threshold", "包邮门槛");
const rule = local("Orders of $50 or more ship free.", "订单满 50 美元包邮。");

function run(...args) {
  return execFileSync(process.execPath, [cli, ...args, "--vault", vault], {
    cwd: project, encoding: "utf8", stdio: "pipe", timeout: 30_000,
    env: { ...process.env, HOME: root, USERPROFILE: root, NODE_TEST_CONTEXT: undefined },
  });
}

function show(stage, message, expected) {
  const { lessons, stale } = JSON.parse(run("recall", topic, "--details"));
  if (expected === "approved") assert.deepEqual(lessons[0]?.calls, [{ from: binding, to: "policy.js#qualifies" }]);
  assert.deepEqual(stale.map(item => item.topic), expected === "stale" ? [topic] : [], stage);
  assert.deepEqual(lessons.map(lesson => lesson.solution), expected === "approved" ? [rule] : [], stage);
  console.log(`${stage}  ${message}  |  ${local("Lessons returned", "召回经验")} = ${lessons.length}`);
}

try {
  fs.mkdirSync(project);
  const write = (file, text) => fs.writeFileSync(path.join(project, file), text + "\n");
  const policy = condition => write("policy.js", `export function qualifies(total) { return ${condition}; }`);
  write("package.json", '{"name":"shop","type":"module"}');
  policy("total >= 50");
  write("shipping.js", 'import { qualifies } from "./policy.js";\nexport function freeShipping(total) { return qualifies(total); }');
  write(test, `const test = require("node:test");
const assert = require("node:assert/strict");
test("Free shipping starts at $50", async () => {
  const { freeShipping } = await import("./shipping.js");
  assert.equal(freeShipping(49), false);
  assert.equal(freeShipping(50), true);
  assert.equal(freeShipping(51), true);
});`);

  run("init", vault, "--schema", "codebase", "--no-git");
  run("compile", project, "--provider", "local-heuristic", "--auto-accept");
  console.log(`${binding} → policy.js#qualifies\n${rule}`);
  const first = JSON.parse(run("learn", test, "--code", binding, "--topic", topic, "--solution", rule));
  assert.equal(first.status, "pending");
  show("1", local("learn · test passed, awaiting review", "learn · 测试通过，等待审核"), "pending");
  run("review", "--accept", first.id);
  show("2", local("review · approved in the demo vault", "review · 演示库已批准"), "approved");

  policy("total > 50");
  show("3", local("policy.js · >= became >, advice withheld", "policy.js · >= 改成 >，暂停推荐"), "stale");
  const recheck = () => JSON.parse(run("recheck", first.targetSlug, test));
  assert.throws(recheck, /Regression test did not pass/);
  show("4", local("recheck · the $50 case failed", "recheck · 50 美元边界用例失败"), "stale");

  policy("50 <= total");
  const updated = recheck();
  assert.equal(updated.status, "pending");
  assert.notEqual(updated.id, first.id);
  show("5", local("recheck · 50 <= total passed, awaiting review", "recheck · 50 <= total 通过，等待复审"), "stale");
  run("review", "--accept", updated.id);
  show("6", local("review · approved again, advice restored", "review · 复审通过，恢复推荐"), "approved");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
