# How Kolv maintains its public code map

[中文说明](#中文说明) · [Code map](code-map.md) · [Workflow](../.github/workflows/kolv-wiki.yml) · [Generator](../scripts/wiki.mjs)

Kolv uses its own static analyzer to find module entry points, imports and a reading order for this repository. The [reviewed map](code-map.md) lives in Git, so a reader can follow its links at the same revision as the code.

## Preview by default

A push to `main` or `master` starts the workflow unless every change is Markdown or under `.wiki/`. For an on-demand preview, run **Kolv Living Wiki Auto-Sync** in Actions and leave **publish** unchecked.

- The preview job has read access. It builds the core package without install scripts and runs locally on the runner. It uses no model keys.
- The generator constructs one Markdown page from a list of public modules and tracked source paths. Unknown modules are excluded. Invalid links stop generation. Timestamps, checkout paths, raw source text, test results, README excerpts, commit messages and local vault contents stay out of the export.
- If the page matches the checked-in copy, there is no artifact, branch update or PR. Otherwise the run summary links to a seven-day Markdown artifact. Treat artifacts and job summaries as public. Inspect the filenames as well as the prose.

Static analysis can miss runtime imports. The reading order is a suggestion. To change the task descriptions or the set of modules, edit `scripts/wiki.mjs` and regenerate the map.

## What an arrow means

Follow the source links below the diagram to inspect each dependency. A file importing two names from the same package counts once for that target. Two files importing the same package supply two pieces of evidence for one arrow. Type-only imports count as source dependencies. They cannot create a runtime call binding.

1. [Kolv's import scanner](../packages/core/src/source-imports.ts) uses the TypeScript Compiler API for JS/TS and Lezer trees for Python, Go and Rust. JS/TS and Python calls share their import bindings with the indexer. The compiler loads on demand. A cache version change forces old import records to be rebuilt on the next scan.
2. The [independent check](../scripts/wiki-check.mjs) parses Git-tracked non-test JS/TS sources under `packages/` with Tree-sitter WASM. It reads the workspace manifests directly and compares scanned paths, importing files per target, both graph directions, rendered arrows and published links. The check runs before the generator writes any Markdown. Missing, extra or unverifiable evidence stops the workflow before upload or proposal.
3. The [history check](../scripts/wiki-history.mjs) runs the current analyzer against 15 pinned first-parent workspace snapshots, from `728b6f2` to `969f7cf`. Each must have all three expected package pairs and four file-to-package references. Historical package scripts never run.

The old 400-character limit lost the CLI → Core arrow in 11 of those snapshots. In the other four, one CLI file still supplied the arrow while the second reference was missing. The replay checks both files. These are successive versions of one repository. They measure regression coverage, not accuracy across projects.

| Replayed workspace snapshots | [Previous analyzer](https://github.com/zhangguiping-xydt/kolv/blob/969f7cf72b707ad913620ec8ce92e8caf6e18326/packages/core/src/codebase-analyzer.ts#L653-L674) | Syntax trees with independent checks |
|---|---:|---:|
| Snapshots with all three arrows | 4/15 | 15/15 |
| Snapshots with all four file references | 0/15 | 15/15 |
| File references found across snapshots | 34/60 | 60/60 |

The independent check covers literal workspace references, including re-exports and literal `import()` and `require()` calls. It cannot establish runtime reachability, computed paths, alias configuration, or business meaning. Python, Go and Rust have parser fixtures. Their dependency graphs are outside this Wiki check. Local scans still have a 256 KiB per-file read budget and file-count limits. Review any disagreement before publishing.

## Optional proposals

Keep repository-wide workflow permissions read-only by default. Before enabling proposals, review the preview and the repository's branch rules. GitHub's **Allow GitHub Actions to create and approve pull requests** setting applies to all eligible workflows in the repository. Consider the wider scope before enabling it.

To opt in, enable that repository setting first, then set the repository Actions variable `KOLV_WIKI_PR` to `true`. Remove the variable to return to preview mode. Setting the variable first can allow the PR action to push a branch before GitHub declines the PR.

Only a changed preview on the default branch can reach the write job. Pushes are automatic after opt-in. A manual run also requires **publish**. The job checks the downloaded page digest and the latest default branch revision. It runs no package installation or project code. It proposes only `docs/code-map.md` on the dedicated `kolv/wiki-review` branch. The workflow contains no approval or merge step.

Reviewers should check the source links, confirm the proposed changes still apply to the latest code, and close an obsolete PR if the underlying change has been reverted. Keep hand-written notes in separate files. A previous `kolv/living-wiki-sync` branch, if present, is left untouched.

## Reproduce locally

Use Node 24 and pnpm 9 in a clean checkout. History replay also needs Git history through `728b6f2` and `tar`. Inspect the generated page before staging any change.

~~~bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @kolv/core build
node --test scripts/wiki.test.mjs
node scripts/wiki-history.mjs
preview=$(mktemp)
node scripts/wiki.mjs > "$preview"
diff -u docs/code-map.md "$preview"
~~~

## 中文说明

Kolv 用自己的静态分析器生成[源码地图](code-map.md)，列出公开模块入口、可解析的依赖和建议阅读顺序。每个链接都指向当前版本中的源码。未识别的动态调用仍需人工判断。

读图时，可以直接打开箭头下方的来源文件。同一文件从目标包导入多个符号只计一次。类型导入可以形成源码依赖，不会被当成函数调用。JS/TS 使用 TypeScript 编译器 API，Python、Go 和 Rust 使用 Lezer。旧索引会在下次扫描时重建导入记录。

在上传预览前，Tree-sitter 会独立解析 `packages/` 下纳入 Git 的非测试 JS/TS 文件。检查器逐项核对文件清单、导入来源、正反向依赖、图中的箭头和出处链接。缺项、多项或无法解析都会中止同步。Python、Go 和 Rust 有独立的解析用例，目前未纳入这项交叉验证。运行时拼接的路径、构建别名以及业务语义仍需另行核实。

执行 `node scripts/wiki-history.mjs` 可回放 15 个固定版本。旧实现漏掉了其中 11 个版本的 CLI → Core 关系，另外 4 个版本也只找到了两处来源中的一处。每个版本现在都要求 3 条依赖和 4 处文件级证据通过检查。这是同一仓库的回归测试，不能推算跨项目准确率。

默认模式只有读取权限。在 Actions 里运行 **Kolv Living Wiki Auto-Sync**，保持 **publish** 未勾选即可预览。内容相同时不写分支。内容变化时，运行摘要提供有效期七天的 Markdown 下载链接。请按公开资料的标准检查文件名。工作流不上传本地知识库、源码片段、提交信息、绝对路径或模型日志。

如需启用自动提案，先检查默认分支的保护规则和预览结果。GitHub 把允许 Actions 创建和批准 PR 放在同一开关里，影响整个仓库。确认允许后，先启用 GitHub 的权限开关，再把仓库 Actions 变量 `KOLV_WIKI_PR` 设置为 `true`。如果顺序颠倒，可能先写入分支再被拒绝创建 PR。删除变量即可恢复只读预览。

只有默认分支的地图出现变化时才会进入提案流程，手动运行还需勾选 **publish**。独立的写入任务核对文件摘要和默认分支版本，只通过 `kolv/wiki-review` 分支提交 `docs/code-map.md`。审批和合并由人决定。旧版生成的 `kolv/living-wiki-sync` 分支不会被改写。
