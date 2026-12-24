import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  analyzeCodebaseDeep, buildContextPack, KolvVault,
} from "./index.js";

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-architecture-"));
  const repo = path.join(root, "shop");
  fs.mkdirSync(repo);
  const vault = new KolvVault(path.join(root, "vault"));
  vault.init({ autoGitCommit: false, schema: "codebase" });
  t.after(() => {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  function write(name: string, body: string) {
    const dir = path.join(repo, "packages", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.ts"), body);
  }
  const compile = (language: "zh" | "en") => vault.compile([{ kind: "codebase", value: repo }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic", language },
  });
  return { repo, vault, write, compile };
}

test("empty, single and independent modules do not acquire dependencies or calls", async (t) => {
  const { repo, vault, write, compile } = fixture(t);
  for (const name of ["", "billing", "mailer", "reports"]) {
    if (name) write(name, "export const value = 1;");
    const analysis = analyzeCodebaseDeep(repo);
    assert.deepEqual(analysis.moduleEdges, []);
    assert.doesNotMatch(analysis.architectureMermaid, /-->|-\.->/);
    assert.doesNotMatch(analysis.executionMermaid, /->>|-->|delegate workflow|Input Request/);
    if (name) assert.ok(analysis.architectureMermaid.includes("packages/" + name));
  }
  await compile("zh");
  const page = vault.getPage("shop-architecture")!;
  assert.match(page.body, /未.*跨模块调用/);
  const pack = buildContextPack(vault, { task: "shop", mode: "full", maxTokens: 8000, format: "agents" });
  assert.match(pack.content, /0 条跨模块静态依赖边/);
  assert.doesNotMatch(pack.content, /协作流转|->>|模块调用与执行流/);
});

test("imports appear in topology, only resolved calls appear in the call diagram", (t) => {
  const { repo, write } = fixture(t);
  write("mailer", "export function deliver() { return 1; }");
  write("reports", 'import { deliver } from "../mailer/index.js";\nexport const fn = deliver;');
  write("billing", 'import { deliver } from "../mailer/index.js";\nexport function bill() { return deliver(); }');
  for (const language of ["en", "zh"] as const) {
    const a = analyzeCodebaseDeep(repo, "shop", language);
    assert.equal(a.moduleEdges.length, 2);
    assert.equal(a.architectureMermaid.match(/-->/g)?.length, 2);
    assert.equal(a.executionMermaid.match(/->>/g)?.length, 1);
    assert.match(a.executionMermaid, /mod_packages_billing_\w+->>mod_packages_mailer_\w+.*index\.ts:2/);
    assert.doesNotMatch(a.executionMermaid, /mod_packages_reports_\w+->>/);
  }
});

test("edges outside the display limit cannot create links among the displayed modules", (t) => {
  const { repo, write } = fixture(t);
  for (let i = 0; i < 10; i++) {
    write("hub" + i, "export function first() {}");
    fs.writeFileSync(path.join(repo, "packages", "hub" + i, "second.ts"), "export function second() {}");
  }
  write("zconsumer", 'import { deliver } from "../zmailer/index.js";\nexport function bill() { return deliver(); }');
  write("zmailer", "export function deliver() { return 1; }");
  const a = analyzeCodebaseDeep(repo);
  assert.equal(a.moduleEdges.length, 1);
  assert.doesNotMatch(a.architectureMermaid, /zconsumer|-->|-\.->/);
  assert.doesNotMatch(a.executionMermaid, /->>/);
});
