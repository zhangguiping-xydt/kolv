# Memory, lessons and code context

[中文说明](#中文说明) · [README](../README.md) · [When can an assistant reuse a lesson?](lesson-revalidation.md) · [Archived evaluation protocol](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/memory.md)

The README keeps the shortest path. This page holds the full rules for the memory and code-context commands: what each check verifies, when it withholds a result, and what it cannot see.

## Compare evidence and hand a lesson to the next assistant

From a built checkout, use a temporary local vault and two independent Markdown notes.

```bash
lab=$(mktemp -d)
mkdir "$lab/notes"
printf 'Current Orders database: MySQL\n' > "$lab/notes/runbook.md"
printf 'Planned Orders database: PostgreSQL\n' > "$lab/notes/plan.md"
kolv_demo() { node packages/cli/dist/index.js "$@" --vault "$lab/wiki"; }
kolv_demo init "$lab/wiki" --no-git
kolv_demo compile "$lab/notes" --provider local-heuristic --auto-accept
kolv_demo recall "Orders database"
kolv_demo remember "Orders database" --solution "Check replication lag before switching" --verification "Eight matching queries in rehearsal" --evidence runbook --agent assistant-A
kolv_demo review
# Inspect the proposal and replace ID with its identifier
kolv_demo review --accept ID
kolv_demo pack "Orders database" --mode brief
```

- **Changes and conflicts**. Recompile after editing, or run `node packages/cli/dist/index.js watch <notes-directory> --vault <vault>`. Plans leave current values in place. Replacing or removing a current assertion prompts review. New compiler drafts supersede earlier ones for the same source and page. Independent agent drafts remain separate. If accepted sources still disagree, packs withhold the disputed values.
- **Handoff**. Connect clients to the same vault. Call MCP `kolv_propose_knowledge` with `slug`, `title`, `reason`, `agentName` and `lesson: { solution, verification, evidence }`, omitting `body`. Supply one to eight accepted page slugs or indexed code paths in total. Verification is a submitted record. Kolv never runs the command. After approval, call `kolv_get_context_pack` with `mode=memory` and a `task`. Changed or disputed evidence and missing indexed documents suspend reuse. Reconfirm the evidence and resubmit under the same lesson slug.
- **Evidence**. In **Use & Connect AI**, enter a topic and expand **Compare evidence, history and reviewed lessons**. Or send `{"task":"Orders database"}` to `POST /api/memory/recall`. References use lines in the ingested text or authored wiki body. History covers accepted proposals. Direct disk edits do not create history. Explicit page reads still allow archival access.
- **Scope**. Offline matching recognizes short explicit English and Chinese statements, including `Retired Orders database: MySQL` and `Orders database has migrated to PostgreSQL.` Use different topic names for different environments. Synonyms, time qualifiers and arbitrary prose may be missed. Compile individual policy files separately from repository snapshots. Changes take effect on compilation or watch sync. Reimport remote sources to refresh them.

See the archived [evaluation protocol](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/memory.md) for the 30-checkpoint memory replay and separate Git history replay.

## Follow actual memory use over time

The offline compiler recognizes some English and Chinese descriptions of meeting venues, environment-specific services, minimum runtime versions and configuration defaults. It keeps `cache.limit defaults to 32` separate from an explicit live override of 64. Conditional or ambiguous statements may be skipped. Recompile existing local material once.

Opt in per vault for 30 days. Using `kolv_demo` from the example above, run the following commands.

```bash
kolv_demo study start
kolv_demo recall "Orders database"
# Replace ID with observationId and choose useful, wrong, stale or miss
kolv_demo study rate ID useful
kolv_demo study report
kolv_demo study stop
```

Explicit recall, Web evidence checks, MCP memory requests and direct recallKnowledge calls count. Use separate vaults for automated tests. Each lookup accepts one rating via Web or CLI while the study is active. Unrated lookups remain separate. The report shows dates with activity, repeated queries across dates and changes on return. Recording stops at expiry or on request and retains the local files. The study stores timestamps, channels, random IDs, keyed hashes and feedback under `.kolv/usage-study/`. It excludes raw questions, solutions and paths. Existing pack telemetry is separate. See the archived [study protocol and limits](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/memory.md).

## Bind a lesson to code and recall it by a business alias

Use a compiled vault with accepted source locations. Replace the path with an indexed relative path and supply your own verification. With a local build, substitute node packages/cli/dist/index.js for kolv.

~~~bash
kolv remember "Invoice redelivery" --aliases "double charge,重复入账" --code "src/ledger.py" \
  --solution "Compare receipt IDs and check the idempotency record" --verification "Duplicate delivery test passed" --vault "$vault"
kolv review --vault "$vault"
# Review the proposal and replace ID with its identifier
kolv review --accept ID --vault "$vault"
kolv recall "Investigate a double charge" --vault "$vault"
~~~

- Combine `--code` with `--evidence` as needed. MCP lesson fields `code`, `evidence` and `aliases` are arrays of strings. Supply up to six aliases of 3–80 characters each. Use complete phrases. When multiple lessons match aliases, narrow the query to the canonical topic. Resubmit older lessons to add bindings.
- Each relative path must uniquely identify a file with an accepted declaration, at most 1 MiB. A plain path binds the full file on disk at that time. Approval and each knowledge state calculation check its SHA-256, reading each bound file once per calculation. Edits including comment changes, removal, ambiguity and unreadable files suspend reuse immediately. Restoring the exact file can make it match again.
- Manual lessons check the listed bindings. Test-backed lessons also track the evidence described below. Keep watching or recompiling ordinary documents. The lesson, aliases, relative paths and digests appear in wiki pages. Check sharing permissions before enabling Git commits or connecting an assistant.

## Recall a lesson under the right conditions

Recall returns a matching lesson's conclusion and code or page references by default. Add `--details` for verification, author, conditions, alias provenance and history. Document state and conflict warnings remain visible separately. Use an indexed project and replace ID after checking the proposal.

~~~bash
kolv remember "Invoice redelivery" --code 'src/ledger.py#Ledger.post' \
  --when '{"region":"EU","channel":"online"}' \
  --solution "Check the original receipt" --verification "Replay test passed" --vault "$vault"
kolv review --accept ID --vault "$vault"
kolv recall "Invoice redelivery" --when '{"channel":"online","region":"EU"}' --vault "$vault"
kolv recall "Invoice redelivery" --when '{"region":"EU","channel":"online"}' --details --vault "$vault"
~~~

Kolv can look up the original task without a topic. Try `kolv recall "Ledger.post region=EU channel=online" --vault "$vault"`. A file and function such as `src/ledger.py#Ledger.post` also works. An exact, unique snake_case or camelCase name of at least five characters can match within the accepted index. Code-only reuse requires verified conditions. A literal call preserves argument text. For prose, put `when: region=EU channel=online` on a separate final line. Use `--when` for values with spaces. Avoid sensitive inputs.

When conditions are missing or different, `sourceHint` gives a live file, declaration line and symbol only if all candidates agree on a single current function. Use it for navigation. Check the source before making a change. An ambiguous or stale binding suppresses that hint. Recompile moved declarations before using indexed source previews or call traces. Unindexed code, undeclared business constraints and unrelated dependencies are outside this check.

- Use `--when` with `remember`, `learn`, `recall` and `pack`. Supply one to eight non-sensitive string fields. Keys and values are case-sensitive, key order is irrelevant. Extra, missing or conflicting inputs withhold the lesson. Conditions are stored in local Markdown. Use a different page slug for each scope.
- MCP proposals accept `lesson.when`. Pass `when` and `details` to `kolv_get_context_pack`, HTTP `POST /api/memory/recall` and pack requests. Use `recallKnowledge(vault, task, "api", { when, details: true })` for the full response, including `verification`, `learnedAliases` and `past`. Ordinary search and fallback answers exclude raw lesson pages.
- A literal observation such as `fee("EU") returns 10` requires that exact call, even for older lessons. Asking for `fee` or changing arguments withholds it. Kolv compares text without evaluating expressions. Declare other constraints explicitly. Review whether the test supports the scope before accepting a lesson.
- The archived [native client comparison](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/README.md) records anonymized test outcomes, cache reads and writes, output usage and elapsed time. Total tokens alone cannot establish a billing reduction.

## Learn from a passing regression test

Run from a trusted project root with accepted source locations. These examples are independent.

~~~bash
# Infer the scope from a single tracked source change since HEAD
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# Specify the scope and explain a multi-file fix
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution 'Deduplicate by receipt ID before posting' --vault "$vault"
kolv review --vault "$vault"
~~~

- **Scope**. CLI `remember` and MCP `lesson.code` also accept `file#function`, including `src/ledger.py#Ledger.post`. Use a unique indexed, parseable declaration in Python, JS/TS, Go or Rust. Checks include signatures, decorators, literals and bodies. Moving a function or changing an ordinary standalone comment or a sibling typically preserves the lesson. Missing, ambiguous, changed or unparseable targets suspend reuse. Plain paths still track the entire file. List additional indexed dependencies explicitly, especially same-file helpers and callers.
- **Terms**. Compile with `kolv compile terms.md --provider local-heuristic --vault "$vault"` and review the resulting definitions. Use lines such as `Invoice redelivery（重复入账）`, `post_receipt 又称 票据二投` or `Invoice redelivery also known as double charge`. Files named `glossary.json` or `glossary.zh-CN.json` may contain an array of records with exactly two strings, `source` and `target`. Accepted definitions match existing lesson topics or bound symbols. Use `kolv recall "double charge" --details` to check the source and line. Recompile changed documents. Conflicting terms suspend recommendations.
- **Review**. Provide one pytest node ID or a Node test file with one named test. Install the local test dependencies first. The runner limits time to 120 seconds and output to 2 MiB. Failed, skipped or empty runs and differences in the test or bound files between snapshots produce no proposal. Automatic inference sees tracked changes only. If a single function cannot explain the file diff, the whole file is bound. The test name supplies an initial expectation. Use `--topic` and `--solution` for a clearer explanation. A pass cannot establish full coverage. Kolv discards raw test logs and saves the test identifier, full file digest and resolved cross-file calls with the summary.
- **Assistants**. Optional `kolv attach . --learn-tests --vault "$vault"` performs the normal attach and updates Kolv instructions in CLAUDE.md and AGENTS.md to recommend `kolv learn` for authorized fixes. This relies on the assistant following the guide. No background session monitoring or global hook is installed. MCP never runs tests. Identical runs reuse the pending, accepted or rejected record. Bulk approval skips test lessons. Check coverage and approve each one with `kolv review --accept ID --vault "$vault"`.

## Recheck a lesson after a dependency changes

For new test-backed lessons, Kolv checks the original test file and follows supported Python and JS/TS imports between indexed functions. Kolv also checks referenced local helpers, dispatch tables and imported values it can resolve. A change to the test or recorded evidence suspends reuse. Restoring that evidence restores eligibility automatically. Use `recall --details` for the calls behind a current lesson. Lookup never executes tests.

From the trusted project root, supply the slug from `stale` and the original test ID. Inspect the proposed evidence and replace ID with the returned proposal identifier.

~~~bash
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --vault "$vault"
kolv review --accept ID --vault "$vault"
~~~

A changed test file requires a fresh `learn` and review. The same applies to older generated lessons without a complete baseline. Static analysis can miss dynamic calls, unindexed dependencies and configuration. See the [technical roadmap, research references and reproducible checks](lesson-revalidation.md).

## Find an implementation offline

From the built Kolv checkout, point the CLI at a local project and a separate vault. No model, API key, `attach` or manual subsystem selection is needed.

```bash
cli="$PWD/packages/cli/dist/index.js"
vault="$HOME/kolv-project-notes"
node "$cli" init "$vault" --schema codebase --no-git
node "$cli" compile /path/to/project --vault "$vault" --provider local-heuristic --auto-accept
node "$cli" pack "Where do we retry a file upload after a timeout?" --vault "$vault" --mode brief --budget 400
```

For an indexed project, code questions default to brief mode. Include a symbol name or describe the behavior in English or Chinese. Kolv suggests up to three declarations with matching identifiers, or asks you to search when confidence is low. A brief budget of 300–500 estimated tokens is a ceiling. Short answers stay short.

Use the returned declaration location in place of the example below. Standard lookups use the snapshot. A preview reads up to 16 current lines. Architecture and onboarding queries default to full mode. Without a mode, an explicit budget of 600 or more also selects full mode.

```bash
node "$cli" excerpt src/upload.ts:42 --vault "$vault"
node "$cli" pack "Project architecture" --mode full --budget 3000 --vault "$vault"
```

In the UI select **Locate**, then **Preview**. With MCP, call `kolv_get_context_pack` with `mode=source` and the returned `path:line` as `task`, or use `mode=full` for background. Recompile after code changes or upgrades. Check the accepted `wiki/*-source-locations.md` snapshot for missing results. It indexes common JS/TS, Python, Go and Rust declarations heuristically, up to 256 KiB and 256 declarations per file and 2,048 declarations per project. Review paths, identifiers and source previews before sharing.

For behavior-only queries, Kolv can match terms from adjacent documentation in English or Chinese. Source location pages store up to 12 terms per declaration from a fixed vocabulary. Raw documentation stays out of these fields. In crowded flat packages an additional bounded pass reads up to 512 JS/TS scripts, prioritizing root files (16 KiB each) for source indexing.

Offline lookup splits identifiers, matches bilingual concepts and weighs nearby references. For example, “Where is the module call diagram generated?” favors a call sequence over an import graph. When asking how a value is calculated, a local assignment can rank above a read. Quote a literal name such as `tokens` or write `tokens()` to disambiguate it. Brief mode can return no location when only a generic operation matches.

**Reading coverage.** The compile log, `--ci-report` and architecture page show files read for architecture divided by discovered non-test files in supported languages. Ignored directories and symbolic links are excluded. The analysis admits up to 120 files per module and 2,500 overall. A file read only in part counts once, with truncation reported separately. If discovery stops at 25,000 files, exceeds depth 20 or encounters unreadable directories, the total is unknown and no percentage is shown. Supplemental lookups and path-only records do not increase this percentage. Even 100% file coverage does not imply that every declaration or call was indexed.

## Check the scope of a change

After locating an entry point, run `node "$cli" impact "src/ledger.py#Ledger.post" --vault "$vault"`. A task or an indexed `path:line` also works. In **Use & Connect AI**, expand **Check change impact** and select a declaration to load its source. The same query is available through `kolv_get_context_pack` with `mode=impact` or `POST /api/memory/impact` with `{"task":"src/ledger.py#Ledger.post"}`.

Kolv checks the entry against current source and suggests up to three places to inspect. Each suggestion has a reason. A similar API or inferred type can be wrong. Confirm the affected behavior before editing. This check is on demand and leaves the default brief unchanged. Add `--history` after `learn-history` to consider files previously edited together. See [ranking and limits](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/chain/README.md#check-change-impact) and the [source preview](../assets/screenshots/change-impact.png).

In an archived [paired study of seven public repairs](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/results/README.md), including related locations raised reference file coverage from 7/13 to 12/13. Both clients passed 12/14 attempts in each arm. Time and token changes varied by client.

## Trace calls and learn local business terminology

Replace the example with an accepted declaration. Python, JS and TS support a subset of static imports. Each edge identifies the caller, call line and callee. With MCP use `kolv_get_context_pack` with `mode=trace`, a returned `path:line` as `task` and `depth=2`.

```bash
node "$cli" trace src/upload.ts:42 --depth 2 --vault "$vault"
node "$cli" learn-history /path/to/project --auto-refresh --vault "$vault"
node "$cli" related "refund review" --vault "$vault"
node "$cli" pack "refund review" --history --vault "$vault"
node "$cli" trace src/upload.ts:42 --history --vault "$vault"
```

The source snapshot also tracks the first 4,096 eligible JS/TS, Python, Go and Rust paths in the bounded directory walk. A path without a retained declaration appears in a separate section of the location page. It can contribute to history suggestions after acceptance. It cannot supply a declaration line, source preview or call edge. Check these relative paths before sharing the wiki.

History requires one accepted Git project per vault. The example opts in once to local refresh. Kolv checks the Git revision and accepted file list after compilation, including an unchanged compile, and after approval of a location page. In a regular checkout, `watch` also reacts to local branch or HEAD file events without compiling or running tests again. File events can be missed, especially for linked worktrees. The next compile checks again. A change rebuilds the bounded history asynchronously from up to 500 first-parent non-merge commits by default. Use `--commits` to choose 1–2,000. A failed refresh withholds stale results until a successful retry.

Omitting `--auto-refresh` creates a one-time snapshot and replaces any existing refresh grant. Old snapshots stay one-time. The opt-in store is local to this vault and checkout under `~/.kolv/history` or `KOLV_HISTORY_HOME`. It records hashed features and file names, a checkout identifier, the depth and revision fingerprints. Use `forget-history /path/to/project --vault "$vault"` to revoke and remove the index. A history lookup never starts a Git scan. Brief packs, impact and trace still require `--history`.

For a task lookup, a previous title must share at least two distinct features with the task (English tokens or adjacent Chinese character pairs). A one-feature query gets no history suggestions. For both title matches and co-changes, Kolv skips missing or redirected paths before taking up to three files. Brief mode reserves room for the leading history file when three inferred files compete. Exact lexical names, explicit call traces and the token limit take priority. Treat `coChanges` as suggestions based on past edits.

In a brief with history enabled, Kolv can append a single `Phrase match L12` to a displayed history file. It checks quoted text or a shared sequence of at least four Han characters in the first 64 KiB of up to three live files. Files larger than 1 MiB, redirected paths and lines affected by redaction are skipped. A tie for the longest match or a tight token budget leaves the hint unchanged. The line points to wording such as a UI label or error message. Confirm the implementation separately. This check keeps the existing ranking and adds no source text to the prompt or index.

Compilation reuses unchanged declaration and call records. With the optional model installed, `index-semantic` encodes only new descriptions. Pass `--warm` to `mcp`, `serve` or `pack-stream` to load MiniLM at startup and keep it resident. Startup still incurs the model load. See [usage, privacy and evaluation](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/chain/README.md).

## Optional local multilingual search

Use Python 3.11 in the source workspace and a vault with accepted source locations. Installation is explicit. Rebuild the private index outside the vault after recompiling.

```bash
python3 scripts/setup-semantic.py --rerank
node "$cli" index-semantic --vault "$vault"
node "$cli" pack "如何按条件批量撤销待处理记录" --vault "$vault" --retrieval rerank
```

The default `auto` policy keeps existing lexical hits and uses vectors when hits are missing or an English paraphrase is supplied. Use `semantic` to prioritize vectors with abstention. Use `rerank` to score current documentation for up to 20 candidates locally. MCP and HTTP accept a caller-supplied `intent.description` and up to three `intent.symbols`. Kolv makes no assistant request to generate them.

The archived [100-task repair and 30-query lookup benchmarks](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/README.md) measure retrieval, prompt length and CLI usage separately. See also [50 multilingual tasks on ten packages](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/semantic/README.md) and [seven historical issue pairs](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/README.md). Vault compression alone does not measure model savings.

---

## 中文说明

README 只保留最短路径。本页收录记忆与源码上下文命令的完整规则：每项检查核对什么、何时暂停给出结果，以及看不到什么。

### 核对知识变化并把经验交给下一个助手

在构建好的项目根目录运行。以下例子使用临时目录、本地编译器和两份独立的 Markdown 文件。

```bash
lab=$(mktemp -d)
mkdir "$lab/notes"
printf '当前 订单存储：MySQL\n' > "$lab/notes/runbook.md"
printf '订单存储计划迁移至PostgreSQL。\n' > "$lab/notes/plan.md"
kolv_demo() { node packages/cli/dist/index.js "$@" --vault "$lab/wiki"; }
kolv_demo init "$lab/wiki" --no-git
kolv_demo compile "$lab/notes" --provider local-heuristic --auto-accept
kolv_demo recall 订单存储
kolv_demo remember 订单存储 --solution '切换前核对复制延迟' --verification '预演的八次查询结果一致' --evidence runbook --agent assistant-A
kolv_demo review
# 核对经验后，用上一步显示的提案编号替换 ID
kolv_demo review --accept ID
kolv_demo pack 订单存储 --mode brief --lang zh
```

- **变化与冲突**。在另一终端运行 `node packages/cli/dist/index.js watch <笔记目录> --vault <知识库>`，或修改文件后再次编译。计划不改变当前值。改变或移除当前值会触发审核。同一来源的新编译提案取代旧编译提案，独立助手提案保留。若已接受的材料仍互相矛盾，提示里暂不采用任何一个值。
- **跨会话交接**。助手连接同一个知识库。MCP 的 `kolv_propose_knowledge` 可提交 `slug`、`title`、`reason`、`agentName` 和 `lesson: { solution, verification, evidence }`，此时省略 `body`。附上已入库的依据页标识或已索引的代码路径，共 1 至 8 项。验证记录由提交者提供，Kolv 不执行验证命令。审核通过后可用 `kolv_get_context_pack` 的 `mode=memory` 加 `task` 核对。依据变化、被质疑或已知本地文件丢失时暂停推荐。重新核实后用原经验页标识再次提交。
- **证据**。在「使用与连接 AI」输入主题，展开「核对依据、历史与已审核经验」。也可用 `POST /api/memory/recall` 传入 `{"task":"订单存储"}`。状态记录指向编译输入行或手写页面正文行。历史来自已接受提案，直接在磁盘编辑不生成历史。手动读取旧页仍可查阅档案。
- **边界**。离线规则仅处理明确的中英文短句，例如 `已停用 订单存储：MySQL`、`Current Orders database: MySQL`。不同环境请写不同主题名。同义词、模糊时间和任意长文不保证识别。代码仓库按代码快照编译，需要逐行核对的业务说明可单独编译文件。每次编译或监听同步后更新，远程材料需要重新导入。

30 个模拟检查点与基于 Kolv 自身提交的历史回放已归档，见[评测说明](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/memory.md)。

### 观察记忆在实际使用中的变化

本地编译器可从部分中英文短句提取会议地点、特定环境的服务、运行环境版本下限和配置默认值。`cache.limit defaults to 32` 表示文档默认值。即使另一个文件明确写了当前使用 64，两个值也会分别展示。带有条件、歧义或未生效的描述可能被跳过。已导入的本地文件需重新编译一次。

在指定知识库选择启用 30 天的本地使用记录。以下命令使用上方示例里的 `kolv_demo`。

```bash
kolv_demo study start
kolv_demo recall 订单存储
# 使用返回的 observationId 替换 ID，选择 useful、wrong、stale 或 miss
kolv_demo study rate ID useful
kolv_demo study report
kolv_demo study stop
```

统计主动发起的 recall、Web 核对面板、MCP memory 查询和直接调用 recallKnowledge 的请求。记录期内可在 Web 或 CLI 对每次查询评价一次。未评价的记录单列。普通打包和模型计费不在统计范围内。自动回放应使用单独的知识库。报告列出有查询的日期、跨天重复问题及结果变化次数。中止后保留数据，使用记录到期自动停写。独立记录位于 `.kolv/usage-study/`，包含时间、调用入口、随机标识、本地加密散列和评价，未保存查询、解法或路径原文。已有的打包遥测保持原行为。详见归档的[数据范围和测量方法](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/memory.md)。

### 绑定代码并用业务别名查询

在已经编译并审核过代码库的知识库里运行。将示例中的文件替换为源码定位结果里的相对路径，按实际验证结果填写经验。以下命令使用已安装的 CLI。直接运行源码构建时，将 kolv 换成 node packages/cli/dist/index.js。

~~~bash
kolv remember "Invoice redelivery" --aliases "重复入账,double charge" --code "src/ledger.py" \
  --solution "对比收据编号，核对幂等记录" --verification "重复投递回归用例通过" --vault "$vault"
kolv review --vault "$vault"
# 审核后用实际提案号替换 ID
kolv review --accept ID --vault "$vault"
kolv recall "怎么排查重复入账" --vault "$vault"
~~~

- 可混合使用 `--code` 和 `--evidence`。MCP 的 lesson 使用字符串数组 `code`、`evidence` 和 `aliases`。别名最多 6 个，每个 3 至 80 个字符。用完整别名查询，匹配多个经验别名时会提示改用正式主题。原有经验需要重新提案才能增加绑定。
- 文件必须有已入库的声明，在知识库里路径唯一，且不超过 1 MiB。使用纯文件路径时，提案绑定当时磁盘上的整份文件，审核和每次计算知识状态时读取文件核对 SHA-256。同一轮只读每个文件一次。文件变化、丢失、路径有歧义或无法读取时暂停推荐，无需等到下次编译。即使只改注释也要复核。文件完整恢复时可重新匹配。
- 手工经验只核对明确列出的依据。通过测试生成的经验还会检查下文介绍的依赖。外部文档仍需通过监听或重新编译刷新。经验正文、别名、相对路径和摘要会进入知识页，允许自动 Git 提交或接入助手前请确认这些内容可以共享。

### 按业务条件复用经验

默认查询只返回匹配经验的结论和源码位置或依据页。使用 `--details` 查看验证记录、代理、条件、业务别名及历史。网页里填写已确认的条件，可按需展开验证记录。已审核的文档状态与冲突警告继续单独显示。下例需要先索引源码，核实提案后将 ID 换成实际编号。

~~~bash
kolv remember "Invoice redelivery" --code 'src/ledger.py#Ledger.post' \
  --when '{"region":"EU","channel":"online"}' \
  --solution "Check the original receipt" --verification "Replay test passed" --vault "$vault"
kolv review --accept ID --vault "$vault"
kolv recall "Invoice redelivery" --when '{"channel":"online","region":"EU"}' --vault "$vault"
kolv recall "Invoice redelivery" --when '{"region":"EU","channel":"online"}' --details --vault "$vault"
~~~

可以直接用需求查找经验。例如 `kolv recall "Ledger.post region=EU channel=online" --vault "$vault"`。也可以写完整的 `src/ledger.py#Ledger.post`。仅写函数名时，支持已审核索引中唯一、至少五个字符的下划线或驼峰标识符。仅凭源码符号复用结论还需要匹配已验证的条件。调用表达式按参数原文核对。长需求可在末尾另起一行写 `条件：region=EU channel=online`。含空格的值请用 `--when`，请勿输入敏感信息。

如果条件缺失或不符，只有在候选经验都指向同一个仍有效的函数时，`sourceHint` 才会给出文件、当前声明行和函数名，供读源码时定位。有歧义或依据过期时暂停提示。若声明已移动，请在使用索引预览、调用链前重新编译。未索引的代码、未声明的业务前提和未绑定的依赖不在校验范围内。

- `remember`、`learn`、`recall`、`pack` 均接受 `--when`。条件是 1 至 8 个非敏感字符串字段，键顺序无关，大小写和值必须精确匹配。缺少或多出字段、参数不符、存在歧义时暂停复用。条件会随经验写入本地 Markdown，请勿填入个人信息或密钥。每种条件使用独立的经验页，指定页名时也要分开。
- MCP 提交时传 `lesson.when`。查询工具 `kolv_get_context_pack` 的 `mode=memory`、HTTP `POST /api/memory/recall` 和上下文打包可传 `when` 和 `details`。例如 `{"task":"Invoice redelivery","when":{"region":"EU","channel":"online"},"details":true}`。核心 API 用 `recallKnowledge(vault, task, "api", { when, details: true })`。依赖旧版 `verification`、`learnedAliases`、`past` 的代码应显式请求详情。普通搜索与问答回退不会绕过经验匹配。
- 形如 `fee("EU") returns 10` 的单次结果会自动绑定精确调用。查询 `fee("EU")` 可命中，只查 `fee` 或换参数不会返回这条记录。匹配按文本比较，不执行表达式。其他业务语义需明确提供条件，系统无法推断未声明的约束。使用已授权的本地测试时，请先核对测试本身是否覆盖所声明的范围。
- 归档的[原生助手对照](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/README.md)保留脱敏的逐题验收、缓存读写、输出用量和耗时。总 Token 变化不代表账单变化。

### 从通过的回归测试生成待审经验

在已编译、已接受源码定位页的项目根目录运行。只在可信项目中运行测试。下面是两种独立用法。

~~~bash
# 只有一份已跟踪源码相对 HEAD 改变时，尝试自动定位
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# 跨文件修复可列出多个函数或文件，并补充修复原因
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution '先按收据编号去重，再写入账本' --vault "$vault"
kolv review --vault "$vault"
~~~

- **绑定范围**。手工提交的 `remember` 和 MCP 的 `lesson.code` 也接受 `文件#函数`，例如 `src/ledger.py#Ledger.post`。Python、JS/TS、Go、Rust 中可被索引和解析的唯一声明支持此写法。函数校验包含签名、装饰器、字面量和函数体。移动行号、普通独立注释和同文件其他函数的改动通常不触发复核。目标消失、重名、语法无法可靠解析或摘要改变时暂停。普通文件路径沿用整文件校验。同文件辅助函数、调用方等额外的已索引依赖需要单独列出。
- **术语**。用 `kolv compile terms.md --provider local-heuristic --vault "$vault"` 编译术语资料并审核。例如单独一行写 `Invoice redelivery（重复入账）`、`post_receipt 又称 票据二投` 或 `Invoice redelivery also known as double charge`。也可导入名为 `glossary.json`、`glossary.zh-CN.json` 或 `术语表.json` 的数组，每项仅含 `source` 与 `target` 字符串。术语在本地编译的来源页中列出。已接受页面里的定义按正式主题或函数名匹配，旧经验也能使用。用 `kolv recall 重复入账 --details` 核对出处和行号。更新外部资料后重新编译。别名冲突会暂停推荐。
- **审核**。只支持一个 pytest 用例或一个只有一条具名用例的 Node 测试文件。需要相应的本地测试环境。最多运行 120 秒，输出上限 2 MiB。失败、跳过、空用例、测试前后绑定文件或测试文件字节不同均不生成经验。自动定位只看 Git 已跟踪的变化，无法隔离到单个函数时绑定整份文件。默认以测试名概括预期行为，可以用 `--topic` 和 `--solution` 补充。单项测试不能证明完整修复或覆盖范围。Kolv 不保存测试日志。提案包含测试标识、完整测试文件的校验摘要和已解析的跨文件调用。
- **跨助手使用**。可选 `kolv attach . --learn-tests --vault "$vault"` 会按常规接入项目，并更新 CLAUDE.md 和 AGENTS.md 的 Kolv 指引，建议助手在授权的修复结束时运行 `kolv learn`。这依赖助手遵循指引，不会监听会话或安装全局钩子。MCP 不执行测试。相同结果命中已存在的待审、通过或拒绝记录，批量审核跳过自动生成的经验。人工核实后用 `kolv review --accept ID --vault "$vault"` 单独通过。

### 依赖变化后复核经验

对新学到的测试经验，Kolv 会核对原测试文件，并跟踪已索引的 Python、JS 和 TS 函数之间可以静态解析的跨文件调用。还会核对能解析的同文件辅助函数、分发表和本地导入值。测试文件或已记录的依据发生变化时暂停推荐，依据恢复原样后自动恢复。旧经验如果缺少新增的取值依据，需复核后才能再次使用。用 `recall --details` 可以查看当前有效经验的调用依据。查询不会运行测试。

如果普通订单的积分规则从 `10` 改为 `5 + 5`，原结论仍可能成立。请在可信项目根目录，用 `stale` 返回的经验标识和原测试名显式复核。通过后查看提案，核实新依据，再将 ID 换成实际提案号单独批准。

~~~bash
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --vault "$vault"
kolv review --accept ID --vault "$vault"
~~~

如果测试文件改过，或旧版自动生成的经验缺少完整校验记录，需要用 `learn` 重新提交审核。动态调用、未索引依赖和运行配置仍可能漏检。[技术路线、研究出处与复现方法](lesson-revalidation.md)列出了当前支持范围及后续实验。

### 离线定位源码实现

在构建好的 Kolv 目录中指定本地项目和独立知识库。不需要模型、API Key、`attach` 或预先指定子系统。

```bash
cli="$PWD/packages/cli/dist/index.js"
vault="$HOME/kolv-project-notes"
node "$cli" init "$vault" --schema codebase --no-git
node "$cli" compile /path/to/project --vault "$vault" --provider local-heuristic --auto-accept
node "$cli" pack "上传文件超时后在哪里重试？" --vault "$vault" --mode brief --budget 400 --lang zh
```

有源码索引时，代码问题默认使用简短模式。可用中英文描述行为，也可直接给出符号名。Kolv 最多返回三个候选声明及相关标识符，置信度低时提示直接搜索。300～500 Token 是按本地估算的预算上限，内容短时无需补齐。

将下面的示例位置换成实际返回的声明位置。普通定位使用快照，预览会读取当前源码，每次最多返回 16 行。询问项目架构、入门方式时默认加载完整上下文。未指定模式且显式预算达到 600 时也会使用完整模式。

```bash
node "$cli" excerpt src/upload.ts:42 --vault "$vault"
node "$cli" pack "项目架构" --mode full --budget 3000 --vault "$vault" --lang zh
```

网页端点击**源码定位**，再点击**查看源码**。通过 MCP 调用 `kolv_get_context_pack` 时，设置 `mode=source` 并把返回的 `路径:行号` 传给 `task` 即可预览。需要架构背景时用 `mode=full`。升级或修改代码后请重新编译。可在已接受的 `wiki/*-source-locations.md` 快照中核对索引。定位页通过启发式规则提取 JS/TS、Python、Go 和 Rust 的常见声明，每个文件最多读前 256 KiB、收录 256 个声明，每个项目最多 2,048 个。分享前请检查路径、标识符和源码片段。

只描述行为时，Kolv 还会匹配函数说明里的中英文概念。源码定位页每条声明最多保留 12 个固定词表中的主题词，不写入说明原文。对于文件密集的项目，定位器会优先从根目录额外扫描最多 512 个 JS/TS 文件，每个最多读前 16 KiB，用于补充声明和静态调用索引。

离线检索会拆分标识符，结合中英文概念和附近的引用排序。例如，问“模块调用图在哪里生成？”时，会优先查找调用时序图的生成逻辑。询问计算方法时，局部赋值的位置可能排在读取位置之前。想精确查找同名函数，可以用反引号标出 `tokens`，或写成 `tokens()`。只有一个通用操作匹配时，简报可能不返回位置。

**如何读覆盖率。** 编译日志、`--ci-report` 和架构页显示参与架构分析的文件数与已发现的非测试源码文件数之比。统计仅包含支持的语言，排除忽略目录和符号链接。每个模块最多分析 120 个文件，全库最多 2,500 个。只读取文件头的文件计入一次，同时标明截断数量。遍历因 25,000 个文件的上限、超过 20 层的目录或目录不可读而中断时，总量未知，不显示百分比。额外的源码定位扫描和仅记录路径的条目不会提高覆盖率。即使文件覆盖率为 100%，也可能有声明或调用未被索引。

### 检查修改范围

找到入口后运行 `node "$cli" impact "src/ledger.py#Ledger.post" --vault "$vault"`，也可以传需求或索引中的 `路径:行号`。在网页的**使用与连接 AI** 中展开**检查修改范围**，点击声明才加载源码。MCP 调用 `kolv_get_context_pack` 时传 `mode=impact`，HTTP 可向 `POST /api/memory/impact` 发送 `{"task":"src/ledger.py#Ledger.post"}`。

Kolv 用当前源码核对入口，并列出最多三处建议检查的位置和理由。类型推断和同类接口可能误判，请核实实际影响后再改。只有主动查询才会返回这些结果，默认短提示保持不变。运行 `learn-history` 后可加 `--history`，参考过去一起改过的文件。详见归档的[排序规则与限制](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/chain/README.md#check-change-impact)和[源码预览示例](../assets/screenshots/change-impact.png)。

在归档的 [7 道公开历史需求的对照实验](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/results/README.md)中，加入关联位置后，提示覆盖的上游修改文件从 7/13 增至 12/13。两个客户端各组均通过 12/14 次，耗时和 Token 变化因客户端而异。

### 跟踪跨文件调用和业务变更

用已审核快照返回的函数声明位置替换示例位置。Python、JS、TS 支持部分静态导入。结果包含调用方、调用行号和被调用方。MCP 使用 `kolv_get_context_pack`，传入 `mode=trace`、`task=路径:行号` 和 `depth=2`。

```bash
node "$cli" trace src/upload.ts:42 --depth 2 --vault "$vault"
node "$cli" learn-history /path/to/project --auto-refresh --vault "$vault"
node "$cli" related "退款复核" --vault "$vault"
node "$cli" pack "退款复核" --history --lang zh --vault "$vault"
node "$cli" trace src/upload.ts:42 --history --vault "$vault"
```

源码快照同时记录有限目录扫描中前 4,096 个符合条件的 JS/TS、Python、Go 和 Rust 文件路径。没有收录函数声明的文件会单列在定位页中。快照通过审核后，这些路径可以参与历史推荐，但不能用于生成函数行号、源码预览或调用关系。分享知识库前请检查这些相对路径。

历史学习要求知识库中只有一个已审核的 Git 项目。示例中的 `--auto-refresh` 表示一次授权持续更新。编译完成（包括跳过未变化的源码）或接受定位页后，Kolv 会核对当前提交和已审核文件集合。普通仓库中的 `watch` 还会响应本地分支或 HEAD 文件事件，这些事件不会触发重新编译或执行测试。关联工作树等环境可能收不到事件，下次编译时会再次检查。发生变化时异步重建最近 500 条主线非合并提交的索引，可用 `--commits` 选择 1 至 2,000 条。刷新失败后暂停使用旧结果，待下次成功刷新后恢复。

省略 `--auto-refresh` 表示只学习一次，并替换先前的自动更新授权。旧版缓存不会自动获得授权。索引按知识库和仓库隔离，存放在本机 `~/.kolv/history` 或 `KOLV_HISTORY_HOME` 指定的目录，保存特征和文件名的哈希、仓库标识、提交上限和版本摘要。用 `forget-history /path/to/project --vault "$vault"` 撤销授权并删除索引。查询不会触发 Git 扫描。短提示、影响分析、调用链分析仍需指定 `--history` 才使用历史。

历史标题与任务需匹配至少两个不同的特征（英文词或相邻的中文双字组合），只有一个特征时不推荐历史文件。按标题匹配或查询共改记录时，Kolv 会自动跳过已删除或重定向的路径，按原排名最多返回三个有效文件。三个推测文件竞争时，短提示会为历史首位预留位置，优先保留明确点名的函数、指定的调用链和提示长度限制。`coChanges` 仅表示曾一起修改，请结合调用行号核实。

使用历史检索时，短提示最多为一个已显示的历史文件附上行号，例如 `历史相关文件（待核实） ui/form.ts · 词组出处 L12`。Kolv 在最多三个文件的当前源码中查找引号内的原文或连续至少四个汉字，匹配范围为每个文件开头的 64 KiB。跳过超过 1 MiB 的文件、重定向路径和脱敏影响的行。最长匹配并列或提示预算不足时不标行号。行号仅说明界面文案或报错等原文出现在哪里，实际修改点仍需核实。文件排名保持不变，提示和索引不会因此增加源码原文。

编译时会按文件内容复用声明和调用记录。安装下方可选模型后，`index-semantic` 只编码新的描述。给 `mcp`、`serve` 或 `pack-stream` 添加 `--warm` 可在启动时预热并常驻 MiniLM。首次启动仍需加载模型。详见归档的[工作流程、隐私和回放方法](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/chain/README.md)。

### 可选的本地跨语言检索

在源码工作区使用 Python 3.11 安装 CPU 模型，指定已编译并接受源码定位页的知识库。模型不会自动下载。索引存放在知识库之外，升级或重新编译后需更新。

```bash
python3 scripts/setup-semantic.py --rerank
node "$cli" index-semantic --vault "$vault"
node "$cli" pack "如何按条件批量撤销待处理记录" --vault "$vault" --lang zh --retrieval rerank
```

默认 `auto` 保留已有词法结果，缺少候选或收到英文改写时再使用本地向量。`semantic` 会优先使用向量，可能拒答。`rerank` 会读取最多 20 个候选的当前文档说明，并在本机重新排序。MCP 和 HTTP 可接收 `intent.description` 及最多 3 个 `intent.symbols`。这些字段由调用方提供，Kolv 不会自行请求其他助手。详见归档的[安装、隐私和评测说明](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/semantic/README.md)。

归档的[100 道修复题与 30 道定位题的评测](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/README.md) 分开统计源码命中率、提示长度和客户端用量。另有 10 个项目的 50 道跨语言定位题及[7 个历史 Issue 的成对修复实验](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/README.md)。仅凭知识库压缩率无法推出模型节省了多少 Token。
