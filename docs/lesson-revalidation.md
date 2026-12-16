# When can an assistant reuse a lesson?

A reviewer approves “ordinary orders earn 10 points”. The entry point delegates to a rule in another file. A month later the entry point still looks identical. Should an assistant quote the old rule?

| Change to the rule | What the original check would say | What Kolv does |
|---|---|---|
| `return 10` becomes `return 20` | The old assertion fails | Withholds the lesson as soon as its recorded dependency changes |
| `return 10` becomes `return 5 + 5` | The old assertion passes | Withholds the lesson until a local recheck and approval |
| The test is also rewritten to expect 20 | A pass now answers a different question | Declines to run the changed file through `recheck`. Use `learn` to propose a new expectation |

The change tells us **which claims need review**. A test supports only the behavior it exercises. The reviewer still has to check that the explanation and business conditions fit.

## What ships today

1. From a trusted project root, run [`kolv learn`](memory-and-code-context.md#learn-from-a-passing-regression-test) with one named regression. Kolv checks the test and bound sources before and after the run. An individual reviewer decides whether to publish the proposal.
2. The Markdown lesson records the test identifier and a SHA-256 digest tied to the local project and path. For a supported static import, it also records the caller, callee and callee revision. The digest covers the entire test file, including changes to other tests. Kolv stores neither a runnable copy of the test nor its output.
3. Approval and subsequent knowledge lookups compare the live bindings, resolved calls, test digest and supporting values. A mismatch withholds the answer. The `stale` entry identifies the lesson for review. Exact restoration of the verified evidence can make the lesson eligible again.
4. A caller can request `recall --details` to see the recorded calls on a current lesson. A dependency is evidence. Only explicitly bound code and the existing topic or alias rules can select the lesson. All business conditions still apply.
5. After an equivalent change, use the lesson slug from `stale` and supply the original test identifier yourself. Review the proposed diff before accepting it.

~~~bash
kolv recheck "$lesson_slug" test_points.py::test_standard_points --vault "$vault"
kolv review --vault "$vault"
kolv review --accept "$proposal_id" --vault "$vault"
~~~

The local CLI executes the test with the caller's permissions. Run it only on trusted code in an appropriate environment. Lookup, MCP and review never run tests. A successful recheck with new evidence stages a proposal under the same topic, scope and slug. A failed run produces no proposal. An old generated test lesson that lacks a full evidence record stays on disk and needs a fresh `learn` and review. Manually proposed lessons retain their explicit evidence rules.

## Why an unchanged function can lose its evidence

A function can return `config.BASE` or call a handler from `bonuses[name]` without changing its own source. For test-backed lessons, Kolv follows references to supported top-level helpers, variables and local imports in the entry and its resolved callees. It hashes the relevant local declarations and the full files of imported data modules, including local JSON. The optional `Values` line stores one digest. It contains no configuration text. The same check runs before and after a test, during approval and at lookup.

An older lesson that needs this additional evidence stays on disk but is withheld until rechecked. Kolv cannot infer what the configuration contained during an earlier test. Restoring the exact verified evidence restores eligibility without a new command.

## What this check can miss

The [source resolver](../packages/core/src/source-calls.ts) recognizes a limited set of Python and JavaScript/TypeScript imports in indexed files. It follows outgoing calls transitively, with up to 16 imported call candidates per declaration. The [lesson check](../packages/core/src/lesson-code.ts) visits up to 32 modules and records up to 32 call edges per lesson. If a traversal exceeds either budget, Kolv declines to establish a new baseline. Cycles terminate at previously visited bindings.

The [value check](../packages/core/src/lesson-values.ts) shares the 32-file budget. Per binding it follows up to 128 local declarations. It stops after 1,024 candidate paths per lesson. An unrelated edit in an imported data file may suspend a lesson. Computed imports, runtime mutations, environment variables, test fixtures and external services can still change behavior without a visible edit. A business policy may have changed even if every test passes.

## Research informing the roadmap

These are independent design comparisons. The links point to the authors' work. The papers and projects do not evaluate or endorse Kolv.

| Design question | Reading | Next experiment for Kolv |
|---|---|---|
| Which earlier decisions relied on a revised fact? | [Doyle on truth maintenance](https://doi.org/10.1016/0004-3702(79)90008-0) and [Gupta et al. on incremental view maintenance](https://doi.org/10.1145/170035.170066) | Index evidence in reverse and measure how many conclusions need rechecking after each edit. |
| What happens when a dependency is missing? | [Tether](https://arxiv.org/abs/2610.25123) and the authors' [Fallout project](https://github.com/xiaoqi-7/tether-fallout) | Deliberately omit known dependencies in synthetic repositories. Count incorrect recommendations by distance to the edit. |
| What happens to derived summaries? | [DUNE](https://arxiv.org/abs/2612.03740), National University of Defense Technology | Track which conclusions are supported, contradicted or superseded. Test alternative evidence when one source changes. |
| Does an edit actually change the claim? | [Anand on claim-level evaluation](https://arxiv.org/abs/2609.25130) | Pair equivalent refactors with behavioral changes. Measure erroneous reuse and unnecessary suspensions independently. |
| When does an assistant need the evidence? | [WikiTrace](https://arxiv.org/abs/2611.14320), KAIST and DeepAuto.ai · [project](https://github.com/yukyeongleee/wikitrace) | Compare brief answers with on-demand evidence. Count previously solvable tasks that fail after a lesson is supplied. |
| Which fixes are worth sharing? | [S-Code](https://arxiv.org/abs/2612.07455) · [research project](https://al2wang.github.io/s-code/) | Compare a single passing check with a recorded failure followed by a passing repair. Separate recurring tasks from new requirements. |
| Can a team restrict reuse? | [MemCtrl](https://arxiv.org/abs/2612.16892) · [ETH SPY Lab project](https://github.com/ethz-spylab/memctrl) | Verify separately that a fact can be excluded from storage, removed, or withheld temporarily across derived pages. |
| Does memory improve completed repairs? | [VibeMemBench](https://arxiv.org/abs/2609.23570) · [evaluation project](https://github.com/AlibabaResearch/DAMO-ConvAI/tree/main/VibeMemBench) | Compare the same assistant with native memory, source hints alone and reviewed lessons under a fixed budget. |

## What would count as evidence

The [CLI regression](../packages/cli/src/recheck.test.ts) and [source tests](../packages/core/src/lesson-code.test.ts) exercise synthetic changes. Run them from the repository root after `pnpm build`.

~~~bash
node --test packages/cli/dist/recheck.test.js packages/core/dist/lesson-code.test.js packages/core/dist/compile.test.js
~~~

An archived offline harness, [`scripts/ab/lesson-evidence.mjs`](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/lesson-evidence.mjs), applies thirteen edits to a synthetic project and records whether the lesson check agrees with its regression test. Its [recorded result](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/lesson-evidence/README.md) shows two erroneous reuses, both through dependencies that are not static calls, and four unnecessary suspensions after renames, moves and an equivalent rewrite.

Replaying that same fixture on 2026-12-16 gave the following results. The comparison uses the same test assertions on both sides.

| Check | Before | After |
|---|---:|---:|
| Incorrect reuse after changing the imported constant or dispatch table | 2 | 0 |
| Suspension despite a passing test after a refactor | 4 | 4 |
| Conflicting statement detected at nine different line positions | 5/9 | 9/9 |
| Correct decisions on one count change and three unrelated negations | 0/4 | 4/4 |

A separate edit changed the test file itself and still suspended reuse as intended. These examples exercise one synthetic project. They cannot estimate the error rate on real repositories.

The earlier [public repair trial](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/history/results/README.md) measured seven distinct problems. Each arm passed 12 of 14 attempts. None of those problems confirmed the conditions for historical advice. That trial leaves the benefit of reusing lessons open.

For a longitudinal trial, freeze the repository and the knowledge available before each task. Keep the assistant, tools, budget and external grader fixed. Pair outcomes by independent task and report gains, regressions and uncertainty. Track billed input, cache reads and writes, output, cold setup, review time and end-to-end latency per solved task. Keep raw traces local. Publish only de-identified counts and reproducible fixtures.
