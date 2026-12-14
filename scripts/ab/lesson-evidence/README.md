# Lesson check and contradiction detector: offline evidence

Run from the repository root after `pnpm build`:

```bash
node scripts/ab/lesson-evidence.mjs         # tables
node scripts/ab/lesson-evidence.mjs --json  # the same data as JSON
```

No model, network or API key is involved. Everything is written to a temporary directory that is removed at the end. A run takes under a minute.

## What it measures

**Lesson check.** A synthetic CommonJS project has one passing test and a call chain three files deep. `kolv learn` binds a lesson to the entry function. The script then applies one edit at a time and records two facts: does the regression test still pass, and does `kolv recall` still offer the lesson.

- The test is the reference. An edit that makes it fail changed behaviour.
- **Erroneous reuse**: the test fails and the lesson is still offered.
- **Unnecessary suspension**: the test passes and the lesson is withheld.

**Local contradiction detector.** `detectLocalContradictions` compares a change note with a page that says "The scheduler retries failed tasks three times before alerting". The contradicting statement moves down the note, and four probes test what else is flagged.

## Result recorded on 2026-12-14

Node 24.15.0 on macOS (arm64). Source at master `3c1c5eb` with the changes on the branch that holds this file.

The lesson is bound to `credits.js#awardPoints`. The check records four calls: `bonus.js#current`, `rules.js#standardPoints`, `registry.js#lookup` and `base.js#basePoints`.

| Edit | Change | Detail | Where | Test | Lesson | Verdict |
|---|---|---|---|---|---|---|
| E1 | Callee changes behaviour | rules.js returns base() + 1 | 1 call away | FAILS | withheld | withheld |
| E2 | Equivalent rewrite of a transitive callee | base.js returns BASE + 0 | 2 calls away | passes | withheld | unnecessary suspension |
| E3 | Comment added inside the transitive callee | one comment line in base.js | 2 calls away | passes | offered | offered |
| E4 | Whitespace-only reformat of the transitive callee | function body split over three lines | 2 calls away | passes | offered | offered |
| E5 | Unrelated document changes | notes.md | not bound | passes | offered | offered |
| E6 | A second test is added to the test file | points.test.cjs | test file | passes | withheld | withheld by design |
| E7 | Imported constant changes behaviour | config.js BASE 10 to 20 | 3 files away, not a call | FAILS | offered | erroneous reuse |
| E8 | Member call changes behaviour | bonus.js adds 1 | 1 call away | FAILS | withheld | withheld |
| E9 | Function behind a runtime lookup changes behaviour | registry.js bonus 0 to 1 | behind a registry lookup | FAILS | offered | erroneous reuse |
| E10 | Callee file is renamed and its import updated | base.js becomes basepoints.js | file binding | passes | withheld | unnecessary suspension |
| E11 | Callee moves into the entry file | standardPoints leaves rules.js | file binding | passes | withheld | unnecessary suspension |
| E12 | Callee is renamed | standardPoints becomes standardReward | symbol binding | passes | withheld | unnecessary suspension |
| E13 | A sibling function is added next to the callee | rules.js gains loyalty() | not bound | passes | offered | offered |

Of the twelve edits that leave the test file alone, six agree with the test (E1, E3, E4, E5, E8, E13) and six do not: two erroneous reuses and four unnecessary suspensions. Adding a second test withholds the lesson by design, because the digest covers the whole test file.

| Contradicting statement on line | Flagged |
|---|---|
| 1 | yes |
| 5 | yes |
| 10 | yes |
| 15 | yes |
| 16 | yes |
| 17 | no |
| 20 | no |
| 30 | no |
| 60 | no |

| Probe | Really a contradiction | Flagged |
|---|---|---|
| Number changed, no negation word | yes | no |
| Consistent, contains a negation word | no | yes |
| Consistent, contains a negation word | no | yes |
| Consistent, contains a negation word | no | yes |

## How to read it

- **Statically visible changes behave as documented.** A behaviour change one call away and a member call are withheld. Comments, whitespace, an unrelated file and a sibling function are not.
- **Both misses are dependencies that are not static calls**: an imported constant (E7) and a function reached through a runtime lookup (E9). In both cases the regression test fails while the lesson is still offered. These are the blind spots listed in [When can an assistant reuse a lesson?](../../../docs/lesson-revalidation.md). Bind such code explicitly with `--code`.
- **Four suspensions are unnecessary.** An equivalent rewrite and three renames or moves cost a `recheck` although nothing changed. This is the intended safe side: the check compares digests, not behaviour.
- **The detector stops at line 17.** A contradiction placed on line 16 is caught; on line 17 it is not. A changed number without a negation word is missed, and three consistent sentences that contain a negation word are flagged. On the model path this detector now runs as an independent gate, so such sentences will hold an update for review.

## What this does not show

- Whether lessons help an assistant complete repairs. That needs the paired trial described in [What would count as evidence](../../../docs/lesson-revalidation.md#what-would-count-as-evidence) and is still open.
- Rates. One synthetic project, thirteen edits and four probes show direction, not frequency. Python, ESM imports and chains deeper than two calls are not covered.

## Next experiments

- Treat a constant read inside a bound function as a dependency on the exporting module, then re-run E7.
- Record the callee behind a registry lookup when the lookup key is a literal, then re-run E9.
- Scan the whole source in the detector and count false holds on a larger probe set.
