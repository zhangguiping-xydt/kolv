// Prepare one pool per library on a pristine parent. During lookup the process
// receives only a vault path and the unmodified task on stdin.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {
  KolvVault,
  learnFromTest,
  recallKnowledge,
  predictImpact,
} from "../../../packages/core/dist/index.js";

async function prepare(vault, root) {
  const { seeds } = await import("./seeds.mjs");
  const options = [...seeds[5917]];
  if (
    fs.existsSync(path.join(root, "src/flask")) &&
    !fs
      .readFileSync(path.join(root, "tests/test_basic.py"), "utf8")
      .includes("def test_provide_automatic_options_kwarg(")
  )
    options[2] = "tests/test_basic.py::test_provide_automatic_options_arg_disable";
  const pools = {
    flask: [seeds[5736], seeds[6096], options],
    marshmallow: [
      seeds[2792],
      seeds[2797],
      [
        "Schema.dump",
        "many",
        "tests/test_schema.py::test_dump_many",
        "src/marshmallow/schema.py#Schema.dump",
        "批量序列化保留元素数量，第一个结果与单独序列化一致。",
      ],
    ],
    werkzeug: [
      seeds[3109],
      [
        "iri_to_uri",
        "ascii",
        "tests/test_urls.py::test_iri_to_uri_idempotence_ascii_only",
        "src/werkzeug/urls.py#iri_to_uri",
        "ASCII 地址重复编码结果不变。",
      ],
      [
        "uri_to_iri",
        "space",
        "tests/test_urls.py::test_uri_to_iri_dont_unquote_space",
        "src/werkzeug/urls.py#uri_to_iri",
        "百分号编码的空格应保留编码。",
      ],
    ],
    click: [
      seeds[3678],
      [
        "wrap_text",
        "paragraphs",
        "tests/test_formatting.py::test_basic_functionality",
        "src/click/formatting.py#wrap_text",
        "帮助文本区分可重新换行和保留原样的段落。",
      ],
      [
        "UsageError.show",
        "missing-argument",
        "tests/test_formatting.py::test_formatting_usage_error",
        "src/click/exceptions.py#UsageError.show",
        "缺少必填参数时打印用法并返回退出码 2。",
      ],
    ],
  };
  const libraries = Object.keys(pools).filter((lib) => fs.existsSync(path.join(root, "src", lib)));
  assert.equal(libraries.length, 1);
  const entries = pools[libraries[0]];
  vault.init({ schema: "codebase", autoGitCommit: false });
  const index = await vault.compile([{ kind: "codebase", value: root }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  for (const p of index.heldForReview) vault.acceptProposal(p.id);
  for (const [topic, feature, test, binding, solution] of entries) {
    const when = { feature };
    const { proposal } = learnFromTest(vault, { root, topic, when, test, solution, code: [binding] });
    assert.equal(recallKnowledge(vault, topic, "api", { when }).lessons.length, 0);
    vault.acceptProposal(proposal.id);
  }
  for (const [topic, feature, test, binding, solution] of entries) {
    const exact = recallKnowledge(vault, topic + " feature=" + feature, "api", { details: true });
    assert.equal(exact.lessons.length, 1);
    assert.equal(exact.lessons[0].solution, solution);
    assert.ok(exact.lessons[0].verification.includes(test));
    assert.equal(exact.lessons[0].code[0], binding);
    for (const task of [topic, topic + " feature=another", topic + " feature=" + feature + " region=x"])
      assert.equal(recallKnowledge(vault, task).lessons.length, 0);
  }
  return { candidates: entries.length };
}

const [mode, dir, root] = process.argv.slice(2);
const vault = new KolvVault(dir);
try {
  if (mode === "prepare") console.log(JSON.stringify(await prepare(vault, root)));
  else {
    assert.ok(mode === "read" || mode === "check");
    vault.init();
    const task = fs.readFileSync(0, "utf8");
    const result = recallKnowledge(vault, task, "api", { details: mode === "check" });
    if (root === "impact") {
      const scope = predictImpact(vault, task);
      if (result.sourceHint) {
        const h = result.sourceHint;
        assert.equal(scope.entry?.location, h.file + ":" + h.line);
        assert.equal(scope.entry.symbol, h.symbol);
      }
      result.checks = scope.checks;
    }
    console.log(JSON.stringify(result));
  }
} finally {
  vault.close();
}
