---
'specwarden': minor
---

Two ways a program can read a run without taking the terminal away from a person:

- **`check --json-out <path>`** writes the JSON run document to a file, and the selected
  reporter still prints. A CI job gets the log and the record from one run.
- **`check --list --json`** now says, for each check, everything a consumer needs to lay
  checks out without running any: `importance`, `requires`, `inputs` with their
  `inputsHash`, `shardable`, and `relevance: { run, reason }` for this change. The reason
  uses the same rule as the run itself: a full run, the change touching the check, a check
  that runs on every change, or no changed file being its subject. A full run states its
  `fullRunReason` once, at the top of the document. A check whose `inputs` match nothing
  lists `inputsHash: null` and `inputsError`, and the listing still succeeds.
