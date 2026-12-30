# Task Report - pre-push-hook

**Date:** 2026-12-30

## Outcome
Done. A source commit with no row in `docs/commit-log.md` now stops the push instead of shipping and
being noticed afterwards. The tracked `.githooks/pre-push` runs `tools/commit-log-check.mjs`, which
prints the missing sha and the exact row to paste and exits 1.

## Artifacts
- `.githooks/pre-push` - the tracked hook, one `exec` of the check.
- `tools/commit-log-check.mjs` - the rule over the commits a push is about to send, importing
  `parseLog`, `rowsMissing`, `refillOnly` and `SOURCE` from the suite so the two cannot drift.
- `test/hooks.test.js` - six cases in a throwaway repository.
- `test/commit-log.test.js` - `SOURCE` exported; no rule changed.
- `CHANGELOG.md` - one `[Unreleased]` line.
- `docs/commit-log.md` - the row for this commit.

## Verification
- `node --test test/hooks.test.js` - exit 0, 6 pass.
- `npm test` - exit 0, 1339 pass.
- `git push -u origin feat/commit-log-pre-push-hook` - exit 0, hook printed
  `commit-log: 1 source commit(s) checked, every one has a row`.
- End to end on a scratch remote: a push with a source commit and no row was refused, exit 1, the
  sha and the row printed, no ref created; the same push after the row was added succeeded.
- On this checkout before the row existed, the check exited 1 naming `0ad03a3`.

## Uncertainty
- The hook needs `git config core.hooksPath .githooks` once per clone; a fresh clone without it has
  the rule only in the suite. The test asserts the hook's shape and the check's behavior, not the
  clone's git config.
- Surface (b), the non-`.js` citations, is untouched and still open, as instructed.

## Rundown steps
- 186-commit-log-claims/03-pre-push-hook - open, recording below.

## Token cost
Not measured in this run.

## Retro triggers
Several: `git log <rev> ^<sha>` with a pathspec returned 0 commits; `git rev-list --format=%H`
prefixes each line with `commit `, so a 40-hex filter claimed the whole history; `claimable` with the
literal `HEAD` never exempts; and the first push probe ran a stale copied script. Each is in the
ledger.

## Learnings
- A gate that reads git history must prove it lists the commits it claims: print the count, because a
  range that lists nothing passes every rule.
- PowerShell 5.1 strips `--not`; git also rejects it after revisions. Neither spelling is reachable
  from a PS invocation, so subtraction from a plain list is the portable form.

## Pending / decision needed
- none.
