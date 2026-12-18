import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { impactForPage } from "./change-impact.js";
import { KolvVault, predictImpact, proposeLesson } from "./index.js";
import { makeHistory, traceSourceCalls } from "./project-history.js";
import { LOCATION_TAG } from "./source-locations.js";

async function project(t: TestContext, files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-impact-"));
  const root = path.join(dir, "project");
  const vault = new KolvVault(path.join(dir, "kb"));
  t.after(() => {
    vault.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  vault.init({ schema: "codebase", autoGitCommit: false });
  const write = (file: string, text: string) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  for (const [file, text] of Object.entries(files)) write(file, text);
  const compile = (value = root) =>
    vault.compile([{ kind: "codebase", value }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
  await compile();
  return { root, write, vault, ask: (task: string) => predictImpact(vault, task), compile };
}

// Seed the temporary vault's cache with synthetic changes, without a Git checkout.
function history(t: TestContext, vault: KolvVault, root: string, pairs: string[][]) {
  const previous = process.env.KOLV_HISTORY_HOME;
  const dir = path.join(path.dirname(root), "history");
  process.env.KOLV_HISTORY_HOME = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.KOLV_HISTORY_HOME;
    else process.env.KOLV_HISTORY_HOME = previous;
  });
  const key = createHash("sha256").update(JSON.stringify([vault.rootDir, root])).digest("hex");
  const changes = pairs.map((files) => ({ parent: "", subject: "invoice processing", files }));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, key + ".json"), JSON.stringify(makeHistory(changes, new Set(pairs.flat()))));
}

test("impact ignores path-only projects but history still requires a single accepted project", async (t) => {
  const { root, vault, compile, ask } = await project(t, {
    "app.py": "def invoice(): pass",
    "ledger.py": "def record(): pass",
  });
  history(t, vault, root, [["app.py", "ledger.py"]]);
  const withHistory = () => predictImpact(vault, "invoice", { useHistory: true });
  assert.deepEqual(withHistory().coChanges, ["ledger.py"]);
  const expected = ask("invoice");
  assert.equal(expected.entry?.location, "app.py:1");

  const other = path.join(path.dirname(root), "other");
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, "constants.ts"), "export const limit = 5;");
  await compile(other);
  assert.equal(vault.listPages().filter((p) => p.tags.includes(LOCATION_TAG)).length, 2);
  assert.deepEqual(ask("invoice"), expected);
  assert.deepEqual(withHistory(), expected);

  fs.writeFileSync(path.join(other, "another.py"), "def unrelated(): pass");
  await compile(other);
  assert.equal(ask("invoice").withheld, "ambiguous");
  fs.rmSync(other, { recursive: true });
  assert.deepEqual(ask("invoice"), expected);
});

test("impact needs a recognized project with an indexed declaration", async (t) => {
  const { ask } = await project(t, { "constants.ts": "export const limit = 5;" });
  assert.equal(ask("limit").withheld, "unavailable");
});

test("impact filters file-only and stale co-changes before taking three live files", async (t) => {
  const paths = ["blue.ts", "green.ts", "red.ts"];
  const live = ["ledger.py", "billing.py", "order.py", "account.py"];
  const { root, vault, write } = await project(t, {
    "app.py": "def invoice(): pass",
    ...Object.fromEntries(paths.map((file) => [file, "export const limit = 5;"])),
    ...Object.fromEntries(["old.py", ...live].map((file) => [file, "def record(): pass"])),
  });
  const ranked = [...paths, "old.py", ...live];
  history(t, vault, root, ranked.flatMap((file, i) => Array(ranked.length - i).fill(["app.py", file])));
  write("old.py", "def renamed(): pass");
  const trace = traceSourceCalls(vault, "app.py:1", 1, true);
  assert.deepEqual("coChanges" in trace && trace.coChanges, paths);
  assert.deepEqual(predictImpact(vault, "invoice", { useHistory: true }).coChanges, live.slice(0, 3));
  for (const file of paths) fs.unlinkSync(path.join(root, file));
  const refreshed = traceSourceCalls(vault, "app.py:1", 1, true);
  assert.deepEqual("coChanges" in refreshed && refreshed.coChanges, ["old.py", ...live.slice(0, 2)]);
});

test("stale history shares the nine-file read limit and cannot displace a verified call", async (t) => {
  const stale = Array.from({ length: 20 }, (_, i) => "old" + i + ".py");
  const files: Record<string, string> = {
    "app.py": "from ledger import record\ndef invoice(): return record()",
    "ledger.py": "def record(): pass",
    "constants.ts": "export const limit = 5;",
    ...Object.fromEntries(stale.map((file) => [file, "def obsolete(): pass"])),
  };
  const { vault } = await project(t, files);
  const page = vault.listPages().find((p) => p.tags.includes(LOCATION_TAG))!;
  const reads: string[] = [];
  const result = impactForPage(
    page,
    "invoice",
    (file) => {
      reads.push(file);
      return stale.includes(file) ? "def renamed(): pass" : files[file];
    },
    undefined,
    (_seed, acceptFile) => ["constants.ts", ...stale].filter(acceptFile).slice(0, 3),
  );
  assert.equal(result.checks[0]?.location, "ledger.py:1");
  assert.equal(result.coChanges, undefined);
  assert.ok(!reads.includes("constants.ts"));
  assert.ok(reads.includes(stale[0]));
  assert.ok(reads.length <= 9);
});

test("impact verifies imported callers and callees against live code without returning source", async (t) => {
  const { ask, write } = await project(t, {
    "view.py": "from logic import issue_receipt as send\ndef notify():\n    return send()\n",
    "logic.py": "from store import record\ndef issue_receipt():\n    return record()\n",
    "store.py": "def record():\n    return 627491\n",
  });
  const result = ask("logic.py:2");
  assert.deepEqual(result.entry, { location: "logic.py:2", symbol: "issue_receipt" });
  assert.deepEqual(result.checks, [
    { location: "store.py:1", symbol: "record", reason: "callee", at: 3 },
    { location: "view.py:2", symbol: "notify", reason: "caller", at: 3 },
  ]);
  assert.deepEqual(ask("issue_receipt"), result);
  assert.doesNotMatch(JSON.stringify(result), /627491/);
  write("view.py", "from logic import issue_receipt as send\ndef notify():\n    return None\n");
  assert.equal(ask("issue_receipt").checks.length, 1);
  write("store.py", "\ndef record(): return 1\n");
  assert.deepEqual(ask("issue_receipt").checks, []);
  write("logic.py", "\n\ndef issue_receipt(): return 1\n");
  assert.equal(ask("logic.py:2").withheld, "stale");
});

test("method calls stay within one class and ignore strings, comments and shadowed imports", async (t) => {
  const { ask } = await project(t, {
    "payment.py": "def settle(): return 1\n",
    "ledger.py": `from payment import settle
class Ledger:
    def post(self, settle):
        # self.preview()
        s = "self.preview()"
        return self.validate() + settle()
    def validate(self): return 1
    def preview(self): return 2
    def replay(self): return self.post(None)

class Other:
    def validate(self): pass
`,
  });
  assert.deepEqual(
    ask("Ledger.post").checks.map((x) => [x.symbol, x.reason, x.at]),
    [
      ["Ledger.replay", "caller", 9],
      ["Ledger.validate", "callee", 6],
    ],
  );
  assert.equal(ask("validate").withheld, "ambiguous");
  assert.equal(ask("Which method calls validate()?").withheld, "ambiguous");
  assert.equal(ask("ledger.py#Ledger.validate").checks[0].symbol, "Ledger.post");
});

test("inferred Python constructors, comparisons and annotated receivers stay separate from calls", async (t) => {
  const { ask, write } = await project(t, {
    "rules.py": "class Item:\n    def __eq__(self, other): return False\n    def compare(self): pass\n",
    "errors.py": "class Conflict:\n    def __init__(self): pass\n",
    "main.py":
      "from errors import Conflict\nfrom rules import Item as Order\ndef resolve(item: Order, other):\n    if item == other:\n        raise Conflict()\n    return item.compare()\n",
  });
  const result = ask("main.py:3");
  assert.equal(result.checks.length, 3);
  assert.ok(result.checks.every((x) => x.reason === "typed-use"));
  assert.deepEqual(result.checks.map((x) => x.at).sort(), [4, 5, 6]);
  write(
    "main.py",
    "from errors import Conflict\nfrom rules import Item as Order\ndef resolve(item: Order, other):\n    item = other\n    return item.compare()\n",
  );
  assert.deepEqual(ask("main.py:3").checks, []);
});

test("impact can start at a reviewed binding with missing conditions and never replays the old conclusion", async (t) => {
  const { vault, ask, write } = await project(t, {
    "app.py": "def process_refund(): return 12\n",
    "portal.py": "def portal_process_refund(): return 9\n",
    "elsewhere/lib.py": "def other_process_refund(): pass\n",
    "valid.py": "def audit_order(): pass\n",
  });
  const p = proposeLesson(vault, {
    topic: "Return policy",
    solution: "use historical amount",
    verification: "passed",
    when: { channel: "store" },
    code: ["app.py#process_refund"],
  });
  assert.ok(!ask("Return policy").entry);
  vault.acceptProposal(p.id);
  const result = ask("Return policy and audit_order()");
  assert.equal(result.entry?.symbol, "process_refund");
  assert.deepEqual(
    result.checks.map((x) => [x.symbol, x.reason]),
    [
      ["audit_order", "named"],
      ["portal_process_refund", "parallel"],
    ],
  );
  assert.doesNotMatch(JSON.stringify(result), /historical amount|channel|passed/);
  write("app.py", "def process_refund(): return 100\n");
  assert.ok(!ask("Return policy").entry);
});

test("JS and TS direct calls work across imports and local methods, with a three-check limit", async (t) => {
  const { ask } = await project(t, {
    "store.ts": "export function writeData() { return 1; }\n",
    "app.ts": `import { writeData } from "./store";
export class Cart {
  flush() { return writeData(); }
  retry() { return this.flush(); }
  submit() { return this.flush(); }
  confirm() { return this.flush(); }
}
`,
    "client.js": "export function action() { return 2; }\nexport function refresh() { return action(); }\n",
  });
  const r = ask("Cart.flush");
  assert.equal(r.checks.length, 3);
  assert.equal(r.checks[0].symbol, "writeData");
  assert.equal(r.checks.filter((x) => x.reason === "caller").length, 2);
  assert.equal(ask("client.js:1").checks[0].symbol, "refresh");
});

test("missing, malformed and redirected declarations fail closed", async (t) => {
  const { ask, root } = await project(t, { "src/app.py": "def get_total(): return 2\n" });
  assert.throws(() => ask(" "));
  assert.throws(() => ask("x".repeat(1001)));
  for (const q of ["../src/app.py:1", "src/app.py:50", "outside.py#get_total", "unknown_z123"])
    assert.ok(!ask(q).entry);
  if (process.platform !== "win32") {
    const file = path.join(root, "src/app.py");
    fs.renameSync(file, file + ".bak");
    fs.symlinkSync(file + ".bak", file);
    assert.equal(ask("src/app.py:1").withheld, "stale");
  }
});
