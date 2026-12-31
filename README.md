# Kolv · Test-backed memory for coding agents

**Share tested fixes across Claude Code, Codex and Cursor.** Kolv stores reviewed lessons in local Markdown. At lookup, it checks the original test file and the code behind the fix. If the evidence has changed, it withholds the lesson.

[简体中文](README_zh.md) · [Run the demo](#quick-start) · [Connect an agent](#connect-an-agent) · [Explore the code map](docs/code-map.md) · [MIT](LICENSE)

![Kolv demo. Removing the equals sign from the shipping threshold suspends an approved lesson. A passing recheck and a second approval restore it.](assets/kolv-recall.gif)

**Does a $50 order still ship free?** Someone changed `>=` to `>` in `policy.js`. The entry point, `freeShipping`, didn't change. Kolv recorded its call to `qualifies`, so the next lookup stops returning the old rule **before anyone reruns the test**.

<a id="quick-start-30-seconds"></a>

## Quick start

Use **Node.js 22.13+** and **pnpm 9**. After installation, the demo runs offline without an API key or Docker.

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile
pnpm build
pnpm demo
```

The animation visualizes [real CLI output](scripts/lesson-demo.mjs) and the helper code at each lookup. The demo runs a Node.js regression test on orders of 49, 50 and 51 dollars, simulates both human approvals in a temporary vault, then removes the demo project and vault.

<details>
<summary><strong>Check your output</strong> · Six lookups, one change to the shipping rule</summary>

| Step | Lessons returned by `kolv recall` |
|---|---:|
| `learn` runs the test successfully and submits a draft | 0 |
| `review` approves the draft | 1 |
| The helper changes to `total > 50` | 0 |
| `recheck` fails on the $50 order | 0 |
| The rewrite `50 <= total` passes the original test and awaits review | 0 |
| A reviewer approves the new evidence | 1 |

</details>

## Connect an agent

Run these commands from the built Kolv checkout. Replace the path with an absolute path to a **trusted project**. Keep the checkout in place so your client can launch the local MCP server.

```bash
project="/absolute/path/to/your/project"
node packages/cli/dist/index.js attach "$project" --provider local-heuristic
```

This creates or updates the project's `.wiki/` vault, configures **Claude Code** in `.mcp.json` and **Cursor** in `.cursor/mcp.json`, and updates the Kolv block in `CLAUDE.md`. Add `--no-claude-md` to skip that last edit. Review the project diff before committing.

**Codex** users can register the same vault from the Kolv checkout.

```bash
codex mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "$project/.wiki"
```

Open the project in your client and try this prompt, substituting a real issue from your codebase.

> Use `kolv_get_context_pack` with `mode=memory` to check for approved lessons about duplicate invoices. If there are none, use `mode=brief` to locate the relevant code. Show the file and line you would inspect first.

A new vault has no approved lessons. After a fix, [record a passing regression test](docs/memory-and-code-context.md#learn-from-a-passing-regression-test) and review the proposal. Other clients connected to that vault can then retrieve it.

## What makes a lesson reusable?

| What changed? | What to do |
|---|---|
| A tracked helper changed, even in an equivalent refactor | Run `kolv recheck` with the original test and review the new evidence. |
| You restored the exact verified evidence | The lesson can become eligible again on the next lookup. |
| You edited the test file itself | Run `kolv learn` again and review the new expectation. |

Only run `learn` and `recheck` on trusted code. They execute tests with your permissions. Lookup and review never run tests. Kolv follows supported static calls in indexed Python, JavaScript and TypeScript. Dynamic dispatch, environment changes and external services can escape these checks. [Verification limits](docs/lesson-revalidation.md)

## Explore your project in Kolv Studio

```bash
node packages/cli/dist/index.js serve --vault "$project/.wiki"
```

Open [127.0.0.1:4789](http://127.0.0.1:4789). Follow a citation to the source line, inspect a proposed edit or copy a context pack for another assistant. You can also open the Markdown pages in Obsidian.

| Follow the code | Review a change |
|:---:|:---:|
| [![Architecture diagram and pinned source lines](assets/screenshots/deepwiki-mermaid.png)](assets/screenshots/deepwiki-mermaid.png) | [![Proposed changes in the review inbox](assets/screenshots/diff-review-inbox.png)](assets/screenshots/diff-review-inbox.png) |

[Studio tour](assets/demo-tour.gif) · [Search in English or Chinese](docs/memory-and-code-context.md#find-an-implementation-offline) · [Trace change impact](docs/memory-and-code-context.md#check-the-scope-of-a-change) · [Wiki sync](docs/wiki-sync.md)

## Evidence and limits

- **Source lookup.** Among 234 development queries, the expected file, line and symbol appeared first 153 times and in the top three 180 times. These queries informed tuning. On the harder 50-question Chinese subset, only 9 ranked first.
- **Agent repairs.** In a small paired trial, both groups solved the same two of six tasks when shown where to edit. The trial found no repair-rate or token savings. [Reproduce the evaluation](scripts/eval/README.md) · [Inspect the paired results](scripts/eval/paired-results.jsonl)

<details>
<summary><strong>More tools, models and developer commands</strong></summary>

From the checkout, use `node packages/cli/dist/index.js --help --all` for the full CLI reference. The commands below use the same project and vault as above.

```bash
node packages/cli/dist/index.js pack "Where do we retry uploads?" --mode brief --vault "$project/.wiki"
node packages/cli/dist/index.js drift "$project" --vault "$project/.wiki"
node packages/cli/dist/index.js review --vault "$project/.wiki"
```

- [Scope a lesson](docs/memory-and-code-context.md#recall-a-lesson-under-the-right-conditions) by business conditions or [add aliases](docs/memory-and-code-context.md#bind-a-lesson-to-code-and-recall-it-by-a-business-alias).
- The local compiler uses Markdown and embedded SQLite. Studio can also import documents and web pages. Optional providers include Ollama, OpenAI, Anthropic, Gemini and compatible endpoints. Check provider settings before sending project content to a remote service.
- [Eight MCP tools](packages/mcp/src/index.ts) expose search, pages, graph neighbors, contradictions, proposals, context packs, hotspots and subsystem analysis.
- [Architecture](assets/architecture.svg) · [Optional multilingual search](docs/memory-and-code-context.md#optional-local-multilingual-search) · [Security](SECURITY.md)

</details>

## Contribute

Found a stale lesson that slipped through, or a valid one that disappeared? [Share a minimal example](https://github.com/zhangguiping-xydt/kolv/issues/new) with the test, the edit and the expected lookup result. Remove private data first.

[Contributing](CONTRIBUTING.md) · [CI](https://github.com/zhangguiping-xydt/kolv/actions/workflows/ci.yml) · [MIT license](LICENSE)
