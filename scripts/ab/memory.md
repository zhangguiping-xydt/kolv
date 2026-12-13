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

One engineering vault and one personal vault each follow 15 consecutive changes. They cover approval, rejection, restart, conflicting observations, a planned migration, a missing dependency, retirement and reapproval. Both builds receive identical note text, manual decisions and tasks. For compatibility the baseline receives the same lesson Markdown through the regular review API. The two 400 and 1500 token budgets exercise brief and full context separately.

- For the 18 positive checkpoints, check for all required literal strings and no forbidden strings. A missing answer fails this check.
- For the 12 withholding checkpoints, check the absence of specified values or obsolete solutions. Silence passes this check. A forbidden string counts even if the context warns about it.
- The current build separately checks structured status, lessons or provenance fields against the expected subset for each checkpoint. Inspect the rows to see exactly which fields are checked. Both modes share this state check.
- Report the number of source proposals flagged before the simulated review. Token counts are local estimates for the returned text alone. The previous brief mode focused on code locations and may decline all document requests.

These are deterministic, correlated fixtures with explicit phrasing. They cannot establish accuracy on free-form prose, time saved, actual billed tokens, assistant success rates or retention after a month of real usage. For a longitudinal study, record new questions and timestamped evidence before each change, freeze the expected answer independently, and replay matched sessions with each assistant and with memory disabled. Keep the unresolved cases and review effort in the results.

## Real history replay

The adapter independently counts literal MCP registrations in packages/mcp/src/index.ts and extracts the tool count in the Chinese README heading for nine commits. It converts each observation to a short labelled statement, records the original file lines in the output and simulates approval of the two observations separately. The initial lesson is synthetic. The assertions check disagreement, recovery and withdrawal of the obsolete checklist. This is one observed change with a purpose-built adapter. It measures reconciliation after extraction, with no evaluation of general code or Markdown understanding.
