import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KolvVault, predictImpact, proposeLesson } from "./index.js";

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
  const compile = () =>
    vault.compile([{ kind: "codebase", value: root }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
  await compile();
  return { root, write, vault, ask: (task: string) => predictImpact(vault, task), compile };
}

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
