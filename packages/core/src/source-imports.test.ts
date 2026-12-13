import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { analyzeCodebaseDeep } from "./codebase-analyzer.js";
import { scanImports } from "./source-imports.js";
import type { FileFacts, SourceCache } from "./source-calls.js";

test("TypeScript keeps literal dependencies separate from runtime call bindings", () => {
  const source = [
    'import main, { type T, use as run } from "./work.js";',
    'import type { Value } from "@lib/types";',
    'export type { Thing } from "@lib/reexports";',
    'export * as helpers from "./helpers";',
    'import "./side-effects";',
    'import storage = require("./storage");',
    'const { create: make } = require("./factory");',
    'const lazy = () => import("./lazy");',
    'type Option = import("./options").Option;',
    'const view = <span>require("not-code")</span>;',
    'const fake = `import("not-code")`;',
    '/* export * from "not-code"; */',
    'obj.require("not-code"); import("./computed/" + name);',
    'function scope() { const hidden = require("./nested"); }',
  ].join("\n");
  const { modules, bindings } = scanImports(source, ".tsx");
  assert.deepEqual(modules, [
    "./work.js", "@lib/types", "@lib/reexports", "./helpers", "./side-effects",
    "./storage", "./factory", "./lazy", "./options", "./nested",
  ]);
  assert.deepEqual([...bindings.keys()], ["main", "run", "storage", "make"]);
  assert.deepEqual(bindings.get("run"), { module: "./work.js", name: "use" });
  assert.deepEqual(bindings.get("make"), { module: "./factory", name: "create" });
  assert.equal(scanImports('import x from "./a"; import x from "./b";', ".js").bindings.get("x"), null);
});

test("long imports outside the excerpt window survive indexing, cache reuse and edits", (t) => {
  const root = mkdtempSync(join(tmpdir(), "kolv-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const module of ["cli", "core"]) {
    mkdirSync(join(root, "packages", module), { recursive: true });
    writeFileSync(join(root, "packages", module, "package.json"), JSON.stringify({ name: "@lib/" + module }));
  }
  writeFileSync(join(root, "packages/core/index.ts"), "export function apply() {}");
  const caller = "packages/cli/index.ts";
  const list = Array.from({ length: 500 }, (_, i) => "  item" + i + ",").join("\n");
  const code = [
    "/*" + "a".repeat(25_000) + "*/",
    "import {", list, " apply as perform,", '} from "../core/index.js";',
    'export function processTask() { perform(); }',
  ].join("\n");
  writeFileSync(join(root, caller), code);
  const cache = new Map<string, FileFacts>();
  const db: SourceCache = {
    load: (_, path, digest) => cache.get(path + digest),
    save: (_, path, digest, facts) => { cache.set(path + digest, facts); },
    prune() {},
  };
  const scan = () => analyzeCodebaseDeep(root, "Example", "en", db);
  const first = scan();
  assert.deepEqual(first.moduleEdges, [
    { from: "packages/cli", to: "packages/core", files: [caller], weight: 1 },
  ]);
  assert.equal(first.sourceCalls?.length, 1);
  assert.match(first.sourceCalls![0], / -> packages\/core\/index.ts:1$/);
  assert.deepEqual(scan().moduleEdges, first.moduleEdges);
  assert.equal(cache.size, 2);
  writeFileSync(join(root, caller), 'export * from "@lib/core-extra";');
  assert.deepEqual(scan().moduleEdges, []);
  assert.equal(cache.size, 3);
  writeFileSync(join(root, caller), 'export * from "@lib/core/subpath";');
  assert.deepEqual(scan().moduleEdges, first.moduleEdges);
});

test("Python imports respect aliases, groups, comments and file scope", () => {
  const source = [
    "from ..models import (", ...Array.from({ length: 40 }, (_, i) => "    A" + i + ","),
    "    verify as check,  # alias", ")", "import one, two as second", "from . import util",
    'doc = """', 'import fake', '"""', 'def f():', '    import nested as local',
  ].join("\n");
  const { modules, bindings } = scanImports(source, ".py");
  assert.deepEqual(modules, ["..models", "one", "two", ".", ".util", "nested"]);
  assert.deepEqual(bindings.get("check"), { module: "..models", name: "verify" });
  assert.deepEqual(bindings.get("second"), { module: "two", name: "*" });
  assert.equal(bindings.has("local"), false);
});

test("Go import specs and Rust use groups ignore lookalikes in strings", () => {
  const go = 'package main\nimport (\n "fmt"\n _ `root/db`\n a "root/api"\n)\nvar x = `import "fake"`';
  assert.deepEqual(scanImports(go, ".go").modules, ["fmt", "root/db", "root/api"]);
  const rust = 'pub use crate::io::{reader as r, writer, sub::{a,b}}; use crate::net::*; const S: &str = "use crate::fake;";';
  assert.deepEqual(scanImports(rust, ".rs").modules, [
    "crate::io::reader", "crate::io::writer", "crate::io::sub::a", "crate::io::sub::b", "crate::net",
  ]);
});
