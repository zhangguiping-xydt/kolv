import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  analyzeCodebaseDeep, buildContextPack, computeMemoryHealth, estimateVaultRawTokens, KolvVault,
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

for (const language of ["en", "zh"] as const) {
  test("one source baseline across architecture, modules, pack and telemetry (" + language + ")", async (t) => {
    const { vault, write, compile } = fixture(t);
    for (const mod of ["billing", "mailer"]) write(mod, "// line\n".repeat(999) + "export const value = 1;");
    await compile(language);
    const page = vault.getPage("shop-architecture")!;
    const pages = vault.listPages();
    const raw = () => estimateVaultRawTokens(vault).estimatedRawTokens;
    assert.equal(raw(), 18000);
    assert.match(page.body, /kolv-metrics: files=2 modules=2 loc=2000/);
    const pack = buildContextPack(vault, { task: "architecture", mode: "full" });
    assert.equal(pack.baselineTokens, 18000);
    assert.equal(pack.tokensSaved, 18000 - pack.packTokens);
    const health = computeMemoryHealth(vault);
    assert.equal(health.estimatedRawTokens, 18000);
    assert.equal(health.recentEvents[0].baselineTokens, 18000);
    assert.equal(health.cumulativeTokensSaved, pack.tokensSaved);

    // Old pages lack structured LOC. Ignore prose and count each root once, even under aliases.
    const legacy = { ...page, body: page.body.replace(" loc=2000", "").replace("<!--", "**999,999 LOC**\n<!--") };
    const other = { ...legacy, sources: ["/other"], slug: "other-architecture" };
    const note = { ...legacy, tags: ["notes"], sources: ["/notes"], slug: "notes" };
    const old = { ...page, slug: "alias", updatedAt: "2000-01-01T00:00:00Z", body: page.body.replace("loc=2000", "loc=100") };
    assert.equal(estimateVaultRawTokens(vault, [legacy]).estimatedRawTokens, 18000);
    for (const ordered of [[old, ...pages], [...pages, old]]) {
      assert.equal(estimateVaultRawTokens(vault, [other, note, ...ordered]).estimatedRawTokens, 36000);
    }
    fs.writeFileSync(path.join(vault.rawDir, "note.txt"), "abcd!");
    assert.equal(raw(), 18002);
    assert.equal((await compile(language)).skippedSources, 1);
    write("reports", "export const report = true;");
    const update = await compile(language);
    assert.ok(update.heldForReview.some(p => p.contradictions.some(c => c.id === "drift-arch-files-1")));
  });
}

test("small snapshots keep measured LOC, even when generated wiki text is longer", async (t) => {
  const { vault, write, compile } = fixture(t);
  write("orders", "export const amount = 1;");
  await compile("en");
  const page = vault.getPage("shop-architecture")!;
  const edited = { ...page, body: page.body.replace("1 LOC", "999,999 LOC") };
  assert.equal(estimateVaultRawTokens(vault, [edited]).estimatedRawTokens, 9);
  assert.equal(estimateVaultRawTokens(vault).estimatedRawTokens, 9);
  const pack = buildContextPack(vault, { task: "architecture", mode: "full" });
  assert.equal(pack.tokensSaved, 0);
  assert.equal(pack.compressionPercent, 0);
  const curated = estimateVaultRawTokens(vault, [{ ...edited, tags: ["note"] }]);
  assert.equal(curated.estimatedRawTokens, curated.compiledWikiTokens * 5);
});

test("coverage separates the per-module budget from supplemental reads, excluded tests and truncated files", async t => {
  const { repo, vault, write, compile } = fixture(t);
  write("core", "export function first() {}");
  const dir = path.join(repo, "packages/core");
  for (let i = 0; i < 129; i++) fs.writeFileSync(path.join(dir, i + ".ts"), "export function f() {}");
  fs.writeFileSync(path.join(dir, "first.test.ts"), "export function ignored() {}");
  fs.writeFileSync(path.join(dir, "readme.md"), "not a source file");
  fs.writeFileSync(path.join(repo, "large.ts"), "/*" + "a".repeat(256 * 1024) + "*/");
  const a = analyzeCodebaseDeep(repo);
  const c = a.coverage;
  assert.equal(c.eligibleFiles, 131);
  assert.equal(c.analyzedFiles, 121);
  assert.equal(c.analyzedFiles, a.totalFiles);
  assert.equal(c.truncatedFiles, 1);
  assert.equal(c.skippedByModuleLimit, 10);
  assert.equal(c.limitedModules, 1);
  assert.equal(c.skippedByTotalLimit, 0);
  assert.equal(c.supplementalFiles, 10);
  assert.equal(c.declarations, 130);
  assert.equal(c.percent, 92.3);
  assert.match(a.renderedSnapshot, /121 \/ 131.*92\.3%.*10 skipped.*256 KiB/);
  await compile("zh");
  const body = vault.getPage("shop-architecture")!.body;
  assert.match(body, /架构分析覆盖.*121 \/ 131.*92\.3%.*跳过 10.*256 KiB/);
  const pack = buildContextPack(vault, { task: "项目架构", mode: "full", maxTokens: 8000 });
  assert.match(pack.content, /架构分析覆盖.*121 \/ 131/);
});

test("empty and incomplete walks never claim 100 percent, even when all visible files fit", t => {
  const { repo, write } = fixture(t);
  assert.equal(analyzeCodebaseDeep(repo).coverage.percent, null);
  write("billing", "export const present = 1;");
  const complete = analyzeCodebaseDeep(repo);
  assert.equal(complete.coverage.percent, 100);
  const dir = path.join(repo, "nested/".repeat(complete.coverage.limits.depth + 1));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "hidden.ts"), "export const absent = 1;");
  const partial = analyzeCodebaseDeep(repo);
  assert.equal(partial.coverage.eligibleFiles, 1);
  assert.equal(partial.coverage.discoveryComplete, false);
  assert.equal(partial.coverage.depthLimitedDirs, 1);
  assert.equal(partial.coverage.percent, null);
  assert.match(partial.renderedSnapshot, /total unknown.*depth 20/);
  assert.doesNotMatch(partial.renderedSnapshot, /100%/);
});

test("global file budget counts the remaining eligible paths without treating them as parsed", t => {
  const { repo } = fixture(t);
  for (let i = 0; i < 2501; i++) {
    const dir = path.join(repo, "packages", "pkg" + Math.floor(i / 97));
    if (i % 97 === 0) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, i + ".sql"), "");
  }
  const a = analyzeCodebaseDeep(repo);
  assert.equal(a.totalFiles, 2500);
  assert.equal(a.coverage.eligibleFiles, 2501);
  assert.equal(a.coverage.skippedByTotalLimit, 1);
  assert.equal(a.coverage.skippedByModuleLimit, 0);
  assert.equal(a.coverage.analyzedModules, 26);
  assert.equal(a.modules.length, 14);
  assert.equal(a.coverage.percent, 99.9);
  assert.match(a.renderedSnapshot, /1 skipped at global limit 2500/);
});

test("complete file coverage still discloses limits on declarations per file and across the index", t => {
  const { repo, write } = fixture(t);
  const source = Array.from({ length: 257 }, (_, i) => "export function f" + i + "() {}").join("\n");
  for (let i = 0; i < 9; i++) write("module" + i, source);
  const a = analyzeCodebaseDeep(repo);
  assert.equal(a.coverage.percent, 100);
  assert.equal(a.coverage.filesAtDeclarationLimit, 9);
  assert.equal(a.coverage.declarations, 2048);
  assert.equal(a.coverage.omittedDeclarations, 9 * 256 - 2048);
  assert.match(a.renderedSnapshot, /9 files reached.*256 declarations per file.*omitted 256 extracted/);
});

test("workspace discovery feeds scoped imports, ranking, diagrams and the compiler through the public API", async t => {
  const { repo, vault, write, compile } = fixture(t);
  const { estimateCodebaseCompileCost, resolveEffectiveRepoRoot } = await import("./index.js");
  write("billing", 'import { charge } from "@shop/payments/api";\nexport function bill() { return charge(); }');
  write("payments", "export function charge() { return 42; }");
  fs.writeFileSync(path.join(repo, "packages/payments/package.json"), '{"name":"@shop/payments"}');
  fs.writeFileSync(path.join(repo, "README.md"), "# Shop\n\nOrders are billed by a separate payments module.\n\n## Quick start\n\nRun npm start.\n");
  fs.mkdirSync(path.join(repo, ".git"));
  assert.equal(resolveEffectiveRepoRoot(path.dirname(repo)), repo);
  const a = analyzeCodebaseDeep(repo);
  assert.equal(a.coverage.analyzedFiles, 2);
  assert.equal(a.modules[0].packageName, "@shop/payments");
  assert.ok(a.modules[0].pageRank > a.modules[1].pageRank);
  assert.deepEqual(a.moduleEdges.map(e => [e.from, e.to]), [["packages/billing", "packages/payments"]]);
  assert.match(a.overviewExcerpt, /Orders are billed/);
  assert.match(a.quickStartExcerpt, /npm start/);
  assert.equal(estimateCodebaseCompileCost(a, "local-heuristic").llmCalls, 0);
  assert.equal(estimateCodebaseCompileCost(a, "openai").llmCalls, 3);
  await compile("en");
  assert.ok(vault.getPage("shop-architecture")!.body.includes(a.architectureMermaid));
  assert.match(vault.getPage("shop-source-locations")!.body, /payments\/index\.ts:1.*charge/);
  assert.equal((await compile("en")).skippedSources, 1);
});

test("analysis retains the serialized coverage used by existing vault fingerprints", t => {
  const { repo, write } = fixture(t);
  write("payments", "export function charge() { return 1; }");
  // ingestCodebase hashes JSON.stringify(analysis), including field order.
  const existing = {
    eligibleFiles: 1, analyzedFiles: 1, discoveryComplete: true, percent: 100,
    walkLimitReached: false, depthLimitedDirs: 0, unreadableDirs: 0,
    skippedByTotalLimit: 0, skippedByModuleLimit: 0, limitedModules: 0,
    unreadableFiles: 0, truncatedFiles: 0, analyzedModules: 1,
    supplementalFiles: 0, declarations: 1, fileOnlyPaths: 0,
    omittedDeclarations: 0, filesAtDeclarationLimit: 0,
    limits: { totalFiles: 2500, filesPerModule: 120, fileBytes: 262144, walkFiles: 25000, depth: 20 },
  };
  assert.equal(JSON.stringify(analyzeCodebaseDeep(repo).coverage), JSON.stringify(existing));
});

test("call evidence follows lexical bindings and optional calls, not spelling", t => {
  const { repo, write } = fixture(t);
  write("mailer", "export function deliver() { return 1; }");
  function scan(body: string, dependency = 'import { deliver } from "../mailer/index.js";') {
    write("billing", [dependency, "export function bill(items: any[]) {", body, "}"].join("\n"));
    return analyzeCodebaseDeep(repo);
  }
  for (const body of [
    "function deliver() { return 42; }\nreturn deliver();",
    "return deliver();\nfunction deliver() { return 42; }",
    "return items.map(deliver => deliver());",
    "return items.map(({ deliver }) => deliver?.());",
    "try {} catch (deliver) { deliver(); }",
    "const { deliver } = items[0]; return deliver();",
    "return { deliver() { return 42; } };",
  ]) {
    const a = scan(body);
    assert.equal(a.moduleEdges.length, 1);
    assert.deepEqual(a.sourceCalls, [], body);
    assert.doesNotMatch(a.executionMermaid, /->>/);
  }
  for (const [dependency, call] of [
    ['import { deliver } from "../mailer/index.js";', "deliver?.()"],
    ['import { deliver } from "../mailer/index.js";', "(deliver!)?.()"],
    ['import { deliver as send } from "../mailer/index.js";', "send<string>()"],
    ['import * as mail from "../mailer/index.js";', "mail?.deliver?.()"],
    ['const { deliver } = require("../mailer/index.js");', "items.map(() => deliver())"],
  ]) {
    const a = scan("{ const deliver = items[0]; deliver(); }\nreturn " + call + ";", dependency);
    assert.deepEqual(a.sourceCalls, ["  call packages/billing/index.ts:2 @4 -> packages/mailer/index.ts:1"]);
    assert.match(a.executionMermaid, /->>.*index\.ts:4/);
  }
});

test("accepted nested snapshots union measured files even after the checkout disappears", async t => {
  const { repo, write, compile, vault } = fixture(t);
  for (const m of ["billing", "mailer"]) write(m, "// line\n".repeat(999) + "export const v = 1;");
  await compile("en");
  const child = path.join(repo, "packages", "mailer");
  const compileChild = () => vault.compile([{ kind: "codebase", value: child, title: "mailer" }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic" },
  });
  await compileChild();
  assert.equal(estimateVaultRawTokens(vault).estimatedRawTokens, 18000);
  const pack = buildContextPack(vault, { task: "shop architecture", mode: "full" });
  assert.equal(pack.baselineTokens, 18000);
  assert.doesNotMatch(pack.content, /fileMetrics|v1 [a-f0-9]{24}/);
  assert.equal(computeMemoryHealth(vault).recentEvents[0].baselineTokens, 18000);
  const parent = vault.getPage("shop-architecture")!;
  const nested = vault.getPage("mailer-architecture")!;
  assert.ok(nested.fileMetrics);
  // An incomplete manifest cannot silently drop measured files.
  assert.equal(estimateVaultRawTokens(vault, [{ ...nested, fileMetrics: nested.fileMetrics.slice(0, -1) }]).estimatedRawTokens, 9000);
  write("mailer", "export const updated = 2;");
  await compileChild();
  const changed = { ...vault.getPage("mailer-architecture")!, updatedAt: "2099-01-01T00:00:00Z" };
  fs.rmSync(repo, { recursive: true });
  for (const pages of [[parent, changed], [changed, parent]]) {
    assert.equal(estimateVaultRawTokens(vault, pages).estimatedRawTokens, 9009);
  }
  assert.equal(estimateVaultRawTokens(vault, [parent, { ...changed, updatedAt: "2000" }]).estimatedRawTokens, 18000);
});

test("nested roots can add files outside the parent's architecture budget", async t => {
  const { repo, vault, write, compile } = fixture(t);
  write("mailer", "export const v = 1;");
  const child = path.join(repo, "packages/mailer/sub");
  fs.mkdirSync(child);
  for (let i = 0; i < 125; i++) fs.writeFileSync(path.join(child, i + ".ts"), "export const x = 1;");
  await compile("zh");
  assert.equal(estimateVaultRawTokens(vault).estimatedRawTokens, 120 * 9);
  await vault.compile([{ kind: "codebase", value: child, title: "sub" }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic", language: "zh" },
  });
  const union = new Set([repo, child].flatMap(root =>
    analyzeCodebaseDeep(root).modules.flatMap(m => m.filePaths.map(file => path.join(root, file)))));
  assert.ok(union.size > 120);
  assert.equal(estimateVaultRawTokens(vault).estimatedRawTokens, union.size * 9);
});

test("legacy aggregates do not double count nested roots or merge sibling prefixes", async t => {
  const { vault, repo, write, compile } = fixture(t);
  write("billing", "export const x = 1;");
  write("mailer", "export const x = 1;");
  await compile("en");
  const parent = vault.getPage("shop-architecture")!;
  const legacy = (root: string, lines: number) => ({
    ...parent, fileMetrics: undefined, sources: [root], body: parent.body.replace("loc=2", "loc=" + lines),
  });
  const child = legacy(path.join(repo, "packages/mailer"), 1);
  const sibling = legacy(repo + "-api", 3);
  for (const base of [parent, legacy(repo, 2)]) {
    assert.equal(estimateVaultRawTokens(vault, [child, sibling, base]).estimatedRawTokens, 5 * 9);
  }
});

test("physical roots unify aliases but not independent copies of identical files", async t => {
  const { repo, vault, write, compile } = fixture(t);
  write("mailer", "export const value = 42;");
  await compile("en");
  const alias = repo + "-alias";
  const copy = repo + "-copy";
  fs.symlinkSync(repo, alias, "junction");
  fs.cpSync(repo, copy, { recursive: true });
  for (const [value, title, expected] of [[alias, "alias", 9], [copy, "copy", 18]] as const) {
    await vault.compile([{ kind: "codebase", value, title }], {
      autoMergeClean: true, runtime: { provider: "local-heuristic" },
    });
    assert.ok(vault.getPage(title + "-architecture")?.fileMetrics);
    assert.equal(estimateVaultRawTokens(vault).estimatedRawTokens, expected);
  }
});
