# How Kolv maintains its public code map

[中文说明](#中文说明) · [Code map](code-map.md) · [Workflow](../.github/workflows/kolv-wiki.yml) · [Generator](../scripts/wiki.mjs)

Kolv uses its own static analyzer to find module entry points, imports and a reading order for this repository. The [reviewed map](code-map.md) lives in Git, so a reader can follow its links at the same revision as the code.

## Preview by default

A push to `main` or `master` starts the workflow unless every change is Markdown or under `.wiki/`. For an on-demand preview, run **Kolv Living Wiki Auto-Sync** in Actions and leave **publish** unchecked.

- The preview job has read access. It builds the core package without install scripts and runs locally on the runner. It uses no model keys.
- The generator constructs one Markdown page from a list of public modules and tracked source paths. Unknown modules are excluded. Invalid links stop generation. Timestamps, checkout paths, raw source text, test results, README excerpts, commit messages and local vault contents stay out of the export.
- If the page matches the checked-in copy, there is no artifact, branch update or PR. Otherwise the run summary links to a seven-day Markdown artifact. Treat artifacts and job summaries as public. Inspect the filenames as well as the prose.

Static analysis can miss runtime imports. The reading order is a suggestion. To change the task descriptions or the set of modules, edit `scripts/wiki.mjs` and regenerate the map.

## Optional proposals

Keep repository-wide workflow permissions read-only by default. Before enabling proposals, review the preview and the repository's branch rules. GitHub's **Allow GitHub Actions to create and approve pull requests** setting applies to all eligible workflows in the repository. Consider the wider scope before enabling it.

To opt in, enable that repository setting first, then set the repository Actions variable `KOLV_WIKI_PR` to `true`. Remove the variable to return to preview mode. Setting the variable first can allow the PR action to push a branch before GitHub declines the PR.

Only a changed preview on the default branch can reach the write job. Pushes are automatic after opt-in. A manual run also requires **publish**. The job checks the downloaded page digest and the latest default branch revision. It runs no package installation or project code. It proposes only `docs/code-map.md` on the dedicated `kolv/wiki-review` branch. The workflow contains no approval or merge step.

Reviewers should check the source links, confirm the proposed changes still apply to the latest code, and close an obsolete PR if the underlying change has been reverted. Keep hand-written notes in separate files. A previous `kolv/living-wiki-sync` branch, if present, is left untouched.

## Reproduce locally

Use Node 24 and pnpm 9 in a clean checkout. Inspect the generated page before staging any change.

~~~bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @kolv/core build
node --test scripts/wiki.test.mjs
preview=$(mktemp)
node scripts/wiki.mjs > "$preview"
diff -u docs/code-map.md "$preview"
~~~

## 中文说明

Kolv 用自己的静态分析器生成[源码地图](code-map.md)，列出公开模块入口、可解析的依赖和建议阅读顺序。每个链接都指向当前版本中的源码。未识别的动态调用仍需人工判断。

默认模式只有读取权限。在 Actions 里运行 **Kolv Living Wiki Auto-Sync**，保持 **publish** 未勾选即可预览。内容相同时不写分支。内容变化时，运行摘要提供有效期七天的 Markdown 下载链接。请按公开资料的标准检查文件名。工作流不上传本地知识库、源码片段、提交信息、绝对路径或模型日志。

如需启用自动提案，先检查默认分支的保护规则和预览结果。GitHub 把允许 Actions 创建和批准 PR 放在同一开关里，影响整个仓库。确认允许后，先启用 GitHub 的权限开关，再把仓库 Actions 变量 `KOLV_WIKI_PR` 设置为 `true`。如果顺序颠倒，可能先写入分支再被拒绝创建 PR。删除变量即可恢复只读预览。

只有默认分支的地图出现变化时才会进入提案流程，手动运行还需勾选 **publish**。独立的写入任务核对文件摘要和默认分支版本，只通过 `kolv/wiki-review` 分支提交 `docs/code-map.md`。审批和合并由人决定。旧版生成的 `kolv/living-wiki-sync` 分支不会被改写。
