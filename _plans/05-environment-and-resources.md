# 05 — a check says what it needs, a run says what it used

**Status:** active
**Branch:** gate-platform-contract

A consumer that lays its checks out across CI machines by measurement (the first is a
repository that runs ~125 checks on GitHub-hosted runners and wants the fewest billed
minutes under a wall-clock ceiling) needs four things the engine does not give today:

1. **What a check needs from its environment, declared and executed.** `commandCheck`
   carries `needs`, which nothing reads: a check needing a database that is absent skipped
   itself and reported green. A declaration nothing executes is a promise nobody keeps.
2. **How much a check matters**, as one declared field, so "blocking" has one decider.
   Today `advisory` is a boolean beside the check and every consumer re-derives the rest.
3. **What a run used, per check**: when it started, its peak memory, its CPU time, and
   the signal that ended it. Without them a consumer packs checks onto a machine by
   guesswork, and an out-of-memory kill reads as an ordinary red.
4. **Admission by budget**, not only by count: `--jobs N` lets two memory-heavy suites
   overlap on a 7 GB machine and both die.

The engine supplies the mechanism and stays ignorant of policy: it knows nothing of
profiles, money, journals or what a tier is for. It measures each child and admits checks
against budgets it is handed.

## Invariants every phase keeps

- **No verdict gets greener.** A missing requirement in the reference environment is a
  red, never a skip; a check that declares `needs` is refused at load rather than carried.
- **Mechanism here, policy in the consumer.** No price, runner, profile or budget value
  is a default of the engine; every number reaches it as a flag or a file.
- **Without the new flags and declarations, a run behaves as today** — same selection,
  same order, same exit code — except the `needs` refusal, which is the point.
- **Output order stays the registry's**, whatever the scheduler admits first.
- **A measurement the platform cannot take is `null`, never `0`.** Zero memory is a claim.

---

## Phase 1 — requirements, the environment, and `incapable`

- `ICheckMeta.requires?: readonly string[]`, accepted by `commandCheck` and
  `defineCheck`'s options; `needs` refused at load with a message naming `requires`.
- `config.environment`: `{ vocabulary, name, reference, fingerprint(), has(term) }`.
  `vocabulary` is the closed list a `requires` term is validated against when the roster
  registers a check (as tiers are); a `requires` with no `environment` configured is
  refused — the term would be carried and never decided, which is `needs` again.
- `has(term)` is called lazily, once per term per run, only for a check that is selected,
  relevant and not skipped. A term the environment lacks: `skipped: 'incapable:<term>'`
  outside the reference environment; a failure naming the term inside it.
- The run document gains `env` — `{ name, reference, os, arch, node, engine, …fingerprint }`.

Watched red first: a fixture check requiring a term the fixture environment lacks runs
and passes today (the term is not even read).

```bash
pnpm --filter specwarden exec vitest run src/runtime src/domain
pnpm gate
```

## Phase 2 — importance and inputs

- `ICheckMeta.importance?: 'critical' | 'standard' | 'advisory'`, default `standard`;
  `advisory` is DERIVED from it. Declaring both is refused when they disagree, so blocking
  keeps one decider.
- `inputs?: readonly string[]` (path globs) and `inputsHash`: a content hash of the
  tracked files the globs match, path-sorted, computed only when asked for (`--list
--json`, the run document), so a run that does not ask pays nothing.

```bash
pnpm --filter specwarden exec vitest run src/runtime src/domain src/primitives
pnpm gate
```

## Phase 3 — the run document beside the human report; relevance with its reason

- `--json-out <path>` writes the run document while the selected reporter still prints.
- `--list --json` gains, per check, `importance`, `requires`, `inputs`, `inputsHash`,
  `shardable`, and `relevance: { run, reason }` against `--base`, plus the run's
  `fullRunReason`. The reason is the same derivation the run uses: one function, three
  callers.

```bash
pnpm --filter specwarden exec vitest run src/runtime
pnpm gate
```

## Phase 4 — every executed result says what it used

- The process adapter samples the child's process tree through `/proc` every 250 ms:
  RSS summed over live descendants, the maximum across samples; CPU as user+system of the
  tree plus what the root reaped. `null` where there is no `/proc`. The child's `signal`
  is returned, not dropped.
- A command check carries the usage on its verdict; the runner puts `startMs`,
  `peakRssMb`, `cpuMs` and `signal` on the result. An engine check that spawned nothing
  reports `null` for both measurements.

Watched red first: a fixture command allocating a known amount reports nothing today.

```bash
pnpm --filter specwarden exec vitest run src/infrastructure src/runtime
pnpm gate
```

## Phase 5 — admission by memory and CPU

- `--memory-budget-mb`, `--cpu-budget`, `--estimates <path>` (`{ <id>: { memoryMb,
cores } }`). A check starts only while the running estimates plus its own fit both
  budgets. A check whose estimate alone exceeds a budget, or whose id the file lacks, runs
  with nothing beside it — the scheduler never deadlocks and never guesses.
- No flags: today's count bound, unchanged.

Watched red first: two fixture checks whose estimates sum past the budget overlap today.

```bash
pnpm --filter specwarden exec vitest run src/runtime/runner
pnpm gate
```

## Phase 6 — the version, the documents, the release

- `OUTPUT_VERSION` 2; `core/GUIDE.md` and `core/SKILL.md`; the shipped skill that tells a
  consumer's agent how to declare a check; one changeset per consumer-visible phase.

```bash
pnpm check:drift
pnpm check:publishable
pnpm gate
```

## Decisions

### Decision: the vocabulary is the consumer's, closed, and declared in the config

- Rejected: a built-in list (`postgres`, `docker`, …) — which services exist is a fact
  about one repository's stack, the definition of an opinion (router: "the one rule").
- Rejected: free text — it is `needs`, which a typo defeated silently.

### Decision: `incapable` is a skip on a laptop and a failure in the reference environment

- Rejected: always a skip — CI would go green over a missing database, the defect `needs`
  already had.
- Rejected: always a failure — a developer without Docker could not push a docs change.

### Decision: `importance` replaces `advisory` as the declaration; `advisory` stays as derived

- Rejected: keeping both as independent fields — two deciders of "does this block".
- Rejected: removing `advisory` from the result — consumers read it; it stays as output.

### Decision: measure by polling the tree, not by each process's high-water mark

- Rejected: summing every descendant's peak — jest recycles workers, and the sum counts
  memory that never coexisted.
- Rejected: measuring the whole machine — on a shared machine it charges a check for its
  neighbours.

### Decision: an unestimated check runs alone

- Rejected: a default estimate — a number nobody measured is the guess this exists to
  remove, and a low one is an out-of-memory kill.

## Not in this plan

- Killing a check for exceeding its estimate: the engine measures and admits; enforcing a
  limit is a policy, and a wrong limit is a red that teaches re-running.
- Any knowledge of CI vendors, runner sizes or prices.

## Harvest

| Fact                                                              | Goes to                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `requires`, the vocabulary, the environment provider, `incapable` | `core/GUIDE.md`; docblocks of `ICheckMeta.requires`                    |
| why `needs` is refused rather than carried                        | the Phase 1 changeset; the `needs` refusal in `check-options.util.ts`  |
| `importance` and the derived `advisory`                           | `core/GUIDE.md`; `ICheckMeta.importance` docblock                      |
| how usage is measured, and why polling the tree                   | docblock of `ProcessTreeSampler`; `core/SKILL.md` invariant 14         |
| the admission rule, and why an unestimated check runs alone       | docblock of `Admission`; `core/GUIDE.md`; `core/SKILL.md` invariant 15 |
| each consumer-visible phase                                       | its changeset                                                          |
