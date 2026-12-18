import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { parseFrontmatter } from "./markdown.js";
import { LOCATION_TAG } from "./source-locations.js";
import type { ReviewProposal } from "./types.js";
import { KolvVault } from "./vault.js";

function fixture(context: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-stale-location-"));
  const vault = new KolvVault(path.join(root, "vault"));
  vault.init({ schema: "codebase", autoGitCommit: false });
  context.after(() => {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const project = path.join(root, "sample");
  fs.mkdirSync(project);
  const file = path.join(project, "limits.ts");
  fs.writeFileSync(file, "export const threshold = 340;\n");
  const compile = () => vault.compile([{ kind: "codebase", value: project }]);
  return { vault, project, file, compile };
}

function isLocation(proposal: ReviewProposal) {
  return parseFrontmatter(proposal.newContent).meta.tags?.includes(LOCATION_TAG);
}

test("deleting the last path invalidates the pending location proposal on incremental compile", async context => {
  const { vault, file, compile } = fixture(context);
  const pending = (await compile()).proposals.find(isLocation);
  assert.ok(pending);
  assert.match(pending.newContent, /- File: `limits\.ts`/);
  assert.equal((await compile()).skippedSources, 1);
  assert.ok(vault.listProposals("pending").some(p => p.id === pending.id));

  fs.unlinkSync(file);
  const empty = await compile();
  assert.equal(empty.processedSources, 1);
  assert.ok(!empty.proposals.some(isLocation));
  assert.throws(() => vault.acceptProposal(pending.id), /Stale proposal/);
  assert.throws(() => vault.acceptProposal(pending.id, undefined, { force: true }), /Stale proposal/);
  assert.ok(!vault.listProposals("pending").some(isLocation));
  // Simulate a pending draft left behind by an older cached empty scan.
  const leftover = vault.stageProposal({ ...pending });
  assert.equal((await compile()).skippedSources, 1);
  assert.throws(() => vault.acceptProposal(leftover.id), /Stale proposal/);
});

test("an empty scan preserves manual, shared and other projects' location proposals", async context => {
  const { vault, project, file, compile } = fixture(context);
  const other = path.join(path.dirname(project), "other", "sample");
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, "limits.ts"), "export const threshold = 20;\n");
  const sibling = (await vault.compile([{ kind: "codebase", value: other }])).proposals.find(isLocation);
  assert.ok(sibling);
  const first = await compile();
  const location = first.proposals.find(isLocation);
  assert.ok(location);
  assert.notEqual(location.targetSlug, sibling.targetSlug);
  const moduleProposal = first.proposals.find(p => parseFrontmatter(p.newContent).meta.tags?.includes("module"));
  assert.ok(moduleProposal);

  // Even a manual copy of the exact snapshot lacks compiler provenance.
  const manual = vault.stageProposal({ ...location, compilerRevision: undefined, proposedBy: "editor" });
  const shared = vault.stageProposal({ ...location, sources: [project, other] });
  fs.unlinkSync(file);
  await compile();

  const pending = new Set(vault.listProposals("pending").map(p => p.id));
  assert.ok(!pending.has(location.id));
  for (const kept of [manual, shared, sibling, moduleProposal]) assert.ok(pending.has(kept.id));
  vault.acceptProposal(sibling.id);
  vault.acceptProposal(manual.id);
});

test("an accepted location page still gets a reviewable empty update after deletion", async context => {
  const { vault, project, file, compile } = fixture(context);
  const location = (await compile()).proposals.find(isLocation);
  assert.ok(location);
  vault.acceptProposal(location.id);
  const renamed = path.join(project, "renamed.ts");
  fs.renameSync(file, renamed);
  const update = (await compile()).proposals.find(isLocation);
  assert.ok(update);
  fs.unlinkSync(renamed);
  const empty = (await compile()).proposals.find(isLocation);
  assert.ok(empty);
  assert.equal(empty.action, "update");
  assert.equal(vault.getProposal(update.id)?.supersededBy, empty.id);
  assert.equal((await compile()).skippedSources, 1);
  assert.match(vault.getPage(location.targetSlug)!.body, /limits\.ts/);
  assert.doesNotMatch(vault.acceptProposal(empty.id).page.body, /limits\.ts|renamed\.ts/);
});
