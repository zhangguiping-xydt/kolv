# Replaying changes and cross-session memory

Build from the repository root with Node 22.13+ and pnpm. The checks use temporary vaults, the local compiler and no network calls.

```bash
pnpm build
node scripts/ab/evolution.mjs --check > current.json
node scripts/ab/evolution.mjs --check --baseline /path/to/previous/packages/core/dist/index.js > paired.json
node scripts/ab/memory-history.mjs > history.json
```

The optional baseline is a trusted built checkout with the brief and full pack API. The final command also needs the Kolv Git objects from 2ad26de through a1608c9 and the parent of 2ad26de.

## Synthetic regression checks

One engineering vault and one personal vault each follow 15 consecutive changes. They cover approval, rejection, restart, conflicting observations, a planned migration, a missing dependency, retirement and reapproval. Both builds receive identical note text, manual decisions and tasks. Each build with a structured lesson API binds the same solution and verification to evidence in its own vault. Older builds without this API receive the candidate's lesson Markdown through the regular review API. The two 400 and 1500 token budgets exercise brief and full context separately.

- For the 18 positive checkpoints, check for all required literal strings and no forbidden strings. A missing answer fails this check.
- For the 12 withholding checkpoints, check the absence of specified values or obsolete solutions. Silence passes this check. A forbidden string counts even if the context warns about it.
- Each build with a recall API separately checks structured status, lessons or provenance fields against the expected subset for each checkpoint. Other builds report null. Both modes share this state check. Only the candidate determines whether `--check` passes.
- Report the number of source proposals flagged before the simulated review. Token counts are local estimates for the returned text alone. The previous brief mode focused on code locations and may decline all document requests.

These are deterministic, correlated fixtures with explicit phrasing. They cannot establish accuracy on free-form prose, time saved, actual billed tokens, assistant success rates or retention after a month of real usage. For a longitudinal study, record new questions and timestamped evidence before each change, freeze the expected answer independently, and replay matched sessions with each assistant and with memory disabled. Keep the unresolved cases and review effort in the results.

## Real history replay

The adapter independently counts literal MCP registrations in packages/mcp/src/index.ts and extracts the tool count in the Chinese README heading for nine commits. It converts each observation to a short labelled statement, records the original file lines in the output and simulates approval of the two observations separately. The initial lesson is synthetic. The assertions check disagreement, recovery and withdrawal of the obsolete checklist. This is one observed change with a purpose-built adapter. It measures reconciliation after extraction, with no evaluation of general code or Markdown understanding.

## Opt-in use, feedback and expiry

A local study starts with `kolv study start --vault DIR`. An explicit memory lookup returns an observationId only while recording. Each lookup accepts one rating while the study is active. Stopping or reaching the deadline closes both recording and feedback. Use the Web panel or `kolv study rate ID useful --vault DIR`, substituting wrong, stale or miss as appropriate. Report and stop use the same vault. A stopped study cannot silently restart. To erase its data after stopping, remove only that vault's .kolv/usage-study directory. Individual recordings and the random HMAC key are private files. Anyone with access to the key may test guesses about the queries. Existing pack telemetry and the original wiki have separate retention.

The window is 30 times 24 hours. Active dates use the time zone selected at enrollment. A return means the first repeat on a later calendar date of a whitespace-normalized, case-folded query in that vault. A change means the structured topics, lessons or warnings have a different fingerprint. Line numbers and evidence order can affect it. A change alone says nothing about correctness. Only explicit labels are feedback. The experiment does not collect assistant output, model usage, user identity or billing. Keep automated and interactive vaults separate. Replays sent to the interactive vault would count like any other request.

## Reproduce the document and history checks

Use a local OpenClaw clone containing the commits in memory/openclaw.tsv and the four document snapshots named in document-holdout.py. Scripts read Git objects without checking out releases. Run at the Kolv root with Python 3.11 and an already built candidate. BASE is a trusted previous core entry file.

~~~bash
export GIT_NO_LAZY_FETCH=1
python3 scripts/ab/document-holdout.py "$OPENCLAW" > first.json
python3 scripts/ab/document-holdout.py "$OPENCLAW" first.json > fresh.json
node scripts/ab/document-score.mjs first.json "$BASE"
node scripts/ab/document-score.mjs fresh.json "$BASE"
node scripts/ab/release-memory.mjs "$OPENCLAW" "$BASE"
~~~

The literal-default filter selects Markdown with a named key and a delimited value. Channels documentation was used during development and is excluded. The second batch excludes first-batch key names in both languages. The key, literal and source line are copied by a separate reference parser. A line may be incomplete or a fallback may depend on context. The previous version had no separate default field. Count an exact result only when that field matches, the citation is present, and the current value remains unset. Score quoted and conditional variants separately. These artificial negatives are not independent samples.

The historical benchmark feeds the entire README to both builds. The manifest adapter supplies one normalized minimum from engines.node. The reference separately reads the Node 22 requirement in Runtime headings. Each commit is applied to the same isolated vault in commit-time order. Source approvals are simulated. Count equal requirements, a coarser major, different explicit minima and a missing heading separately. A disagreement between a recommended support floor and the package installation floor does not prove either source wrong. Only the lowest stated runtime is tested. This is not a complete semantic version resolver.

## Fixed daily probes

Run `node scripts/ab/observe.mjs start DIRECTORY PARENT PREVIOUS_ENTRY CANDIDATE_ENTRY` once with a new output directory and a trusted parent containing kolv, loreloop, starry-diagram and repo-to-skill. The two entries point to compiled core index.js files. Keep the code and dependencies fixed. Run `node scripts/ab/observe.mjs run DIRECTORY` on each subsequent date. Read summary.json or run the report action. No scheduler is installed by these commands.

Each Shanghai date is written once during 30 calendar dates starting today. There is no backfill. The probe uses the checked-in HEAD README from each checkout, ignores working-tree edits and performs no fetch. It compares minimum versions with project manifests for three projects. The fourth label is the manually verified caller preview default and expires if the README changes. A held review is left pending. The summary reports distinct inputs, misses, errors and changed documents. Repeated identical documents are not new evidence about stale reuse. Live probe dates and organic use are independent.

## Code-bound lessons and business language

Use a built checkout. PARENT is a trusted local directory containing public clones of repo-to-skill, loreloop and starry-diagram with the commits listed in memory/reuse.json. BASE is the previous compiled core entry. The Python command executes the pinned projects' test code in disposable exports and needs Python 3.11, pytest, PyYAML and the corresponding project dependencies. Run it only on trusted snapshots in an isolated environment. The Node replay never executes the application code.

~~~bash
node scripts/ab/paraphrases.mjs --check
node scripts/ab/paraphrases.mjs "$BASE" --check
python3 scripts/ab/reuse-tests.py "$PARENT"
node scripts/ab/reuse.mjs "$PARENT" "$BASE"
~~~

The 36 bilingual prompts are hand-authored regression cases. The gate requires at least 12 of 20 positive responses with the exact topic, live value and source line, no wrong values or extra active topics on those responses, and all 16 negative controls without any live assertion. Omissions count as misses. These checks do not estimate field accuracy.

For each fix the Python probe runs the same test from the fixing commit against its parent, the complete fixed tree and the fixed tree with a trailing comment added to the bound file. The Node probe simulates approval of an observation about the old behavior. The previous build binds a source locations page. The new one binds a specific indexed file and a supplied nickname. Both see the same canonical query before and after the working tree changes, including the interval before recompilation. A separate query uses the nickname. After reviewing a replacement, the probe adds an unrelated file, adds the same comment to the bound file and restores the original bytes. These are repeated observations of three chosen changes. The tests do not measure assistant behavior or prove that every edit to those files changes behavior.

## Function freshness, imported vocabulary and verified runs

From a built workspace use a separate build of the preceding file-binding version for BASE. The default repair benchmark now checks function freshness. Its output directory supplies KOLV_BENCH for a paired replay. The glossary benchmark reads OpenClaw commit 3a54aa311e30c0b2b052c75d4bfdb3b1b9af5af7 locally. The final command runs real Python tests and requires the same trusted repositories and dependencies as reuse-tests.py.

~~~bash
node scripts/ab/function-memory.mjs "$BASE"
node scripts/ab/glossary.mjs "$OPENCLAW" "$BASE"
node scripts/ab/glossary.mjs "$OPENCLAW" "$BASE" --holdout
node scripts/ab/learning.mjs "$PARENT" "$BASE"
~~~

- Function freshness starts with the known target in each pinned package release, approves a fixture lesson, then independently tests a trailing comment, another task's mutation in the same file when available, the target mutation, and restoration. Different functions can interact. These checks measure binding scope, not behavioral independence or automatic localization.
- The glossary probe sorts the 1,044 non-identical Chinese translation pairs by SHA-256 of their JSON pair. The first 100 were used for development. The next 100 use an unquoted question. Both arms receive the full glossary and the same simulated English lessons with no hand-written aliases. A hit requires exactly the intended lesson and one meaning in the reference. Record ambiguous, missing and incorrect answers separately. The two samples use one public document and do not estimate accuracy on private vocabulary.
- The learning probe uses three explicit function names and simulated business definitions. Run the fixed test on the parent and fixed code, then repeat it. Human approval is simulated. The previous version receives the same expectation manually with a file binding. Reopen the vault, alter a comment, add another function, rename the target and restore the parent before recompilation. These tests measure the review workflow. No assistant or user sessions are measured.
