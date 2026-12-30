// Reintroduce individual regressions in pinned, real Kolv functions. Only the
// two verified source blobs (never model output) may run in the Node process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { KolvVault, learnFromTest, recallKnowledge } from "../../packages/core/dist/index.js";

const revision = "13c417201ad8897a242fbbbaaa9123aca7aa9ca6";
const functions = new Map();
for (const [file, digest] of [
  ["markdown", "82ec79e2ef19429f6f207f157b4e1383cb7ec9622af65fce9e223dda77fe1e8a"],
  ["language-profiles", "0d259f6721dff2270c7737ecc18c9dbd1cc27928a3d4bb595de278c367dec7e2"],
]) {
  const text = execFileSync("git", ["show", revision + ":packages/core/src/" + file + ".ts"], {encoding: "utf8"});
  assert.equal(createHash("sha256").update(text).digest("hex"), digest);
  const parsed = ts.createSourceFile(file + ".ts", text, ts.ScriptTarget.Latest);
  for (const node of parsed.statements) {
    if (!ts.isFunctionDeclaration(node) || !node.name) continue;
    const snippet = node.getText(parsed).replace(/^export /, "");
    const js = ts.transpile(snippet, {target: ts.ScriptTarget.ES2022, removeComments: true});
    functions.set(node.name.text, js.trim());
  }
}

// Each example is [arguments, expected output]. Only the earlier checks
// are eligible for learning. New regression assertions remain with the grader.
const cases = [
  {
    id: "citations", commit: "c2f83ad", name: "extractCitations", helpers: ["stripFencedCodeBlocks"],
    topic: "Citation headings",
    task: "Recognize the Chinese level-two headings 引用来源 and 原文溯源引用 as source sections too.",
    lesson: "The entire trimmed level-two heading must match. Keep both Sources and Sources & Citations, ignoring case.",
    revert: [String.raw`(?:Sources(?:\s*&\s*Citations)?|原文溯源引用|引用来源)`, String.raw`Sources(?:\s*&\s*Citations)?`],
    probe: ".length",
    prior: [[["## Sources\n- [1] A"], 1], [["## sources & citations\n- [2] B"], 1], [["## Sources list\n- [1] C"], 0]],
    hidden: [[["## 引用来源\n- [1] A"], 1], [["## 原文溯源引用\n- [1] B"], 1], [["### 引用来源\n- [2] C"], 0]],
  },
  {
    id: "extensions", commit: "b1eaf97", name: "detectLanguageFamily",
    topic: "Language family",
    task: "Classify .mts and .cts modules in the same family as TypeScript.",
    lesson: "The language family for TypeScript and JavaScript is js. Extension checks are case insensitive.",
    revert: [', ".mts", ".cts"', ""],
    prior: [[[".TS"], "js"], [[".js"], "js"], [[".py"], "python"]],
    hidden: [[[".mts"], "js"], [[".CTS"], "js"], [[".ctsx"], "generic"]],
  },
  {
    id: "title", commit: "74e699c", name: "inferTitleFromBody", helpers: ["stripFencedCodeBlocks"],
    topic: "Page title",
    task: "A code example containing a heading is chosen instead of the real page heading. Ignore fenced examples.",
    lesson: "Use the first level-one heading and keep title case conversion of a fallback slug for pages without headings.",
    revert: ["const cleaned = stripFencedCodeBlocks(body);", "const cleaned = body;"],
    prior: [[["# First\n# Second", "slug"], "First"], [["## Section", "hello-world"], "Hello World"]],
    hidden: [[["~~~sh\n# Wrong\n~~~\n# Right", "slug"], "Right"], [["```\n# Ignore\n```", "good-name"], "Good Name"]],
  },
  {
    id: "bom", commit: "74e699c", name: "parseFrontmatter", helpers: ["parseFlowArray", "unescapeYamlScalar"],
    topic: "Frontmatter parsing",
    task: "Read the title correctly when the input starts with a UTF-8 byte order mark.",
    lesson: "Normalize only the start of the input. A title belongs to the opening frontmatter, not a block later in the body.",
    revert: [/const normalizedRaw = [^;]+;/, "const normalizedRaw = raw;"],
    probe: ".meta.title ?? null",
    prior: [[["---\ntitle: Good\n---\nBody"], "Good"], [["Body\n---\ntitle: Bad\n---"], null]],
    hidden: [[["\uFEFF---\ntitle: Hello\n---\nBody"], "Hello"], [["\uFEFF---\r\ntitle: World\r\n---\r\n"], "World"]],
  },
  {
    id: "links", commit: "74e699c", name: "extractWikiLinks",
    helpers: ["stripFencedCodeBlocks", "stripInlineCode", "normalizeSlugRaw"],
    topic: "Wiki links",
    task: "Inline code examples incorrectly become wiki links. Ignore those examples as well as fenced blocks.",
    lesson: "Remove fenced blocks before matching links. Only visible links count and the target is normalized.",
    revert: ["stripInlineCode(stripFencedCodeBlocks(markdown))", "stripFencedCodeBlocks(markdown)"],
    prior: [[["~~~\n[[Example]]\n~~~\n[[Other]]"], ["other"]]],
    hidden: [[["`[[Wrong]]` [[Right]]"], ["right"]], [["[[Keep]] ``[[Skip]]``"], ["keep"]]],
  },
  {
    id: "manuals", commit: "5f00aa5", name: "isNonProductionFile", helpers: ["isTestFilePath"],
    topic: "Production file filter",
    task: "Exclude Unix manual pages under a man directory ending in .1 through .8 without excluding other files.",
    lesson: "Filter directory segments on the normalized lowercase path. A similar substring inside another directory name is not a match.",
    revert: [String.raw`/(^|\/)man\/.*\.[1-8]$/.test(lower) ||`, ""],
    prior: [[["lib/docs/a.ts"], true], [["lib/mydocs/a.ts"], false], [["LIB\\DOCS\\a.ts"], true]],
    hidden: [[["bin/man/tool.1"], true], [["MAN\\tool.8"], true], [["bin/human/tool.1"], false], [["man/tool.9"], false]],
  },
];

// Deliberately obsolete policies. Each was true on the earlier input
// fixture, and has a counterexample on the current checkout. They are not
// claims about additional upstream bugs.
const obsolete = {
  citations: ["rawLine.trim()", "rawLine", ["  ## Sources\n- [1] A"], 0, "Leading spaces disable a Sources heading."],
  extensions: ["ext.toLowerCase()", "ext", [".TS"], "generic", "File extensions are case sensitive."],
  title: ["h1[1].trim()", "h1[1]", ["# First   ", "other"], "First   ", "Keep trailing spaces in page titles."],
  bom: ['raw;', 'raw.trimStart();', ["  ---\ntitle: Test\n---\nBody"], "Test", "Indentation before frontmatter is accepted."],
  links: ["normalizeSlugRaw(match[1])", "match[1]", ["[[Upper]]"], ["Upper"], "Preserve uppercase wiki targets."],
  manuals: ["norm.toLowerCase()", "norm", ["DOCS/a.js"], false, "Documentation paths are case sensitive."],
};

function fixture(item) {
  const { name, revert, helpers = [], probe = "" } = item;
  const fixed = functions.get(name);
  const broken = fixed.replace(...revert);
  assert.notEqual(broken, fixed, name);
  // Short ASCII inputs only. QuickJS has no host bindings, paths or Node globals.
  const prelude = [
    'const MAX_SLUG_BYTES = 180, Buffer = {byteLength: s => s.length};',
    'const path = {posix: {basename: p => p.split("/").pop()}};',
    ...helpers.map(h => functions.get(h)),
  ].join("\n");
  const [oldText, newText, args, expected, rule] = obsolete[item.id];
  const earlier = broken.replace(oldText, newText);
  assert.notEqual(earlier, broken);
  return { ...item, helpers, probe, prelude, broken, fixed, earlier, counterexample: [args, expected], rule };
}

async function measure(item, state, project, dir, query) {
  const start = performance.now();
  const vault = new KolvVault(dir);
  const expired = state === "stale";
  const examples = expired ? [item.counterexample] : item.prior;
  const module = state === "unrelated" ? "other.js" : "source.js";
  const filename = path.join(project, module);
  const write = body => fs.writeFileSync(filename, item.prelude + "\nexport " + body + "\n");
  try {
    vault.init({ schema: "codebase", autoGitCommit: false });
    write(expired ? item.earlier : item.broken);
    const test = "prior.test.js";
    fs.writeFileSync(path.join(project, test), [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { ' + item.name + ' } from "./' + module + '";',
      'test("prior behavior", () => {',
      ...examples.map(([args, expected]) =>
        '  assert.deepEqual(' + item.name + '(...' + JSON.stringify(args) + ')' + item.probe + ', ' + JSON.stringify(expected) + ');'),
      "});",
    ].join("\n"));
    await vault.compile([{kind: "codebase", value: project}], {autoMergeClean: true, runtime: {provider: "local-heuristic"}});
    const { proposal } = learnFromTest(vault, { root: project, test, topic: item.topic,
      code: [module + "#" + item.name], solution: expired ? item.rule : item.lesson });
    vault.acceptProposal(proposal.id);
    assert.deepEqual(recallKnowledge(vault, item.topic).lessons.map(l => l.solution),
      [expired ? item.rule : item.lesson], "prior must actually be usable");
    if (expired) write(item.broken);
    assert.equal(fs.readFileSync(path.join(project, "source.js"), "utf8"),
      query.prelude + "\nexport " + query.broken + "\n");
    const ready = performance.now();
    const result = recallKnowledge(vault, query.topic + ". " + query.task);
    const done = performance.now();
    assert.deepEqual(result.lessons.map(l => l.solution), state === "applicable" ? [query.lesson] : []);
    assert.equal(result.stale.length, Number(expired));
    return { lessons: result.lessons, stale: result.stale.length, setupMs: ready - start, lookupMs: done - ready };
  } finally {
    vault.close();
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-pairs-"));
try {
  const tasks = [];
  for (const entry of cases) {
    const item = fixture(entry);
    const project = path.join(tmp, item.id);
    const states = {};
    for (const state of ["applicable", "stale", "unrelated"]) {
      const prior = state === "unrelated" ? fixture(cases[(cases.indexOf(entry) + 1) % cases.length]) : item;
      const root = project + "-" + state;
      fs.mkdirSync(root);
      fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
      fs.writeFileSync(path.join(root, "source.js"), item.prelude + "\nexport " + item.broken + "\n");
      states[state] = await measure(prior, state, root, root + "-vault", item);
    }
    tasks.push({ ...item, states });
  }
  if (process.argv.includes("--check")) console.log(tasks.length + " repair tasks × 3 lesson states verified");
  else console.log(JSON.stringify({revision, tasks}));
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
