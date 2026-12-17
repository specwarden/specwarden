---
'specwarden': minor
---

`check` can admit checks by what they are expected to hold instead of by count:
`--memory-budget-mb N`, `--cpu-budget N` and `--estimates <path>`, where the file is
`{ "<id>": { "memoryMb": n, "cores": n } }`.

- A check starts only while the running checks' estimates plus its own fit every budget
  given.
- A check the file does not name, or whose estimate alone exceeds a budget, runs with
  nothing beside it. An unmeasured check is never packed on a guess, and an empty machine
  admits anything, so the run cannot deadlock.
- A later check that fits does not wait behind an earlier one that does not.
- Given without `--jobs`, the budget is the only bound; given with it, both hold. A writing
  run (`--fix`, `--tighten`) still runs one check at a time.
- A budget without estimates, or estimates without a budget, is refused with exit 2.
- No flags: the count bound is unchanged.
