# specwarden

## 0.3.1

### Patch Changes

- The shipped skill now says that a budget and the estimates travel together. Pass
  `--memory-budget-mb` or `--cpu-budget` without `--estimates`, or estimates without a budget,
  and the run is refused before any check starts. 0.3.0 already behaved this way; only the
  reference failed to say so. A caller that has nothing measured yet passes neither and runs
  with `--jobs 1`.

  Found by rehearsing a consumer's CI chain. Its fallback path and its coverage join passed a
  budget with no estimates, so they would have failed on every run.

## 0.3.0

### Minor Changes

- f1ae8ae: `check` can admit checks by what they are expected to hold instead of by count:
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

- c12c0e9: A check can now say how much it matters and which files are its whole subject.

  - **`importance: 'critical' | 'standard' | 'advisory'`** (default `standard`). `advisory`
    is derived from it, so a check declaring `importance: 'advisory'` no longer has to also
    say `advisory: true`. A check that declares both, and they disagree, is refused when it
    registers, because two fields deciding whether a red blocks can say opposite things.
    `importanceOf(meta)` reads either form. Each JSON result gains `importance`.
  - **`inputs: ['coverage/**']`**: globs over the tracked tree. An executed check that
    declares them reports `inputsHash`, a hash of those files' paths and contents. A
    consumer can reuse the verdict on any tree whose hash matches. A glob that matches no
    tracked file **fails the check**: an empty set hashes the same on every tree, so one
    verdict would be reused for all of them.

- 96c1dcc: Two ways a program can read a run without taking the terminal away from a person:

  - **`check --json-out <path>`** writes the JSON run document to a file, and the selected
    reporter still prints. A CI job gets the log and the record from one run.
  - **`check --list --json`** now says, for each check, everything a consumer needs to lay
    checks out without running any: `importance`, `requires`, `inputs` with their
    `inputsHash`, `shardable`, and `relevance: { run, reason }` for this change. The reason
    uses the same rule as the run itself: a full run, the change touching the check, a check
    that runs on every change, or no changed file being its subject. A full run states its
    `fullRunReason` once, at the top of the document. A check whose `inputs` match nothing
    lists `inputsHash: null` and `inputsError`, and the listing still succeeds.

- b2f9f37: Every JSON document the command line prints now carries `version: 2`.

  `skipped` may be `incapable:<terms>`: the machine lacks what the check requires. A script
  written for version 1 read every non-null `skipped` as "not relevant" or "by request", and
  would have counted a check this machine could not run as one the change did not touch.
  Read `skipped` by its value rather than by its presence.

  Run rows also gain keys, which alone would not have moved the version:

  - `env`
  - `requires`
  - `importance`
  - `inputsHash`
  - `startMs`
  - `peakRssMb`
  - `cpuMs`
  - `signal`

- 729719a: **Breaking: `needs` is refused at load.** A check declaring `needs: [...]` now fails to load
  with a message naming its replacement. `needs` was carried and never read, so a check that
  needed a database which was not running skipped itself and passed. Every check that
  declared it has to be looked at once, and the refusal makes sure that happens.

  Its replacement is executed. A check declares `requires: ['postgres']`, using terms from a
  vocabulary the config declares, and the config's new `environment` answers for each term:

  ```js
  export default defineConfig({
    environment: {
      vocabulary: ['postgres', 'redis', 'browser'],
      name: process.env.CI ? 'ci' : 'laptop',
      reference: Boolean(process.env.CI),
      has: (term) => probe(term), // may be async; asked at most once per term per run
      fingerprint: () => ({ image: process.env.ImageOS ?? null }),
    },
  });
  ```

  - The environment is asked about a term only when a selected, relevant, non-skipped check
    needs it, and only once per run.
  - If a term is missing outside the reference environment, the check is skipped as
    `incapable:<term>`. The terminal reporter always prints such a skip, even without
    `--show-skipped`.
  - If a term is missing in the reference environment, the check **fails** and the message
    names the term. A CI job that lacks what its checks need has a broken workflow; it is not
    a reason to skip the check.
  - A term outside the vocabulary is refused when the check registers, the same way an
    unknown tier is. So is a `requires` when no `environment` is configured.
  - The JSON run document gains `env`: the environment's name, whether it is the reference,
    `os`, `arch`, `node`, the engine version, and the environment's fingerprint. Each result
    gains `requires`.

- 13d1083: Every check that runs now reports what it used, so a consumer can pack checks onto machines
  by measurement instead of guessing.

  - Each JSON result of an executed check carries `startMs` (from the run's start),
    `peakRssMb`, `cpuMs` and `signal`.
  - The command check's process tree is sampled through `/proc` every 250 ms. Memory is
    summed over the live descendants at each sample, and `peakRssMb` is the largest such sum.
    The tree is measured rather than each process's own high-water mark, because a test
    runner that recycles workers would otherwise count memory that never coexisted.
  - CPU is the tree's user plus system time, including the time of children it has reaped.
  - Where there is no `/proc` (Windows, macOS), or for a check that ran no subprocess, both
    measurements are `null` rather than `0`.
  - A command killed by a signal now says which one. A `SIGKILL` is named as the likely
    out-of-memory kill instead of "exited by signal".
  - `IProcessResult` gains `signal` and `usage`.

## 0.2.1

### Patch Changes

- 310bb56: A fix, and a check may now go red: in a repository whose `git ls-files` output passed
  1 MiB (about 13 000 tracked paths), every check that lists the tracked files examined
  **nothing**. A check with a floor failed with "examined 0 file(s)". A check without one
  passed.

  Two things caused it, and both are fixed:

  - The process runner buffered at most 1 MiB of a command's output, which is Node's
    default, and killed the command past that. It now keeps the whole output, as its async
    twin always did.
  - `vcs.trackedFiles()` read a failed `git ls-files` as an empty listing. It now throws,
    naming the git command and its error, and the runner reports that as an error finding
    on the check that asked. "Git failed" and "nothing matches" no longer look the same.

  The same error now appears wherever git cannot list the tree. Each check that lists
  files reports it instead of passing over nothing. What to do in each case:

  - not a git checkout (a Docker build context that ignores `.git`, an unpacked tarball):
    run specwarden in a clone;
  - git not installed (`node:*-alpine` images): install git;
  - git refusing the checkout (`detected dubious ownership`, common in container jobs):
    `git config --global --add safe.directory <path>`;
  - a pathspec that leaves the git repository (git refuses it with exit 128; a `../` that
    stays inside the repository, from a `.specwarden/` in a sub-package, is fine): keep the
    pathspec inside the repository.

  Do not catch the error and return `[]`. That brings the silent pass back in your own code.
  If your history is not git, replace the `vcs` port (GUIDE §9); a replacement should throw
  rather than answer `[]` when it cannot list. Code that calls `GitVcs#trackedFiles` outside
  a check must now handle the throw. `specwarden sync-invariants` refuses with exit 2 when
  it cannot list the documents. Before, it proposed every requirement for deposit.
  `adopt`, `init` and `suggest` stop with the git error, where they used to report an empty
  repository.

  Two smaller effects of keeping the whole output:

  - A change touching more than ~13 000 files used to force a full run only because its diff
    could not be read. It is now filtered by relevance like any other change, unless
    `fullRunTriggers.files` is set.
  - A `regenerable` generator or a plan acceptance step that prints more than 1 MiB is no
    longer killed partway, so it reports its real result.

## 0.2.0

### Minor Changes

- 33bc7fb: The files a check reads through `ctx.files.glob` (and `readAll`, check discovery, and `adopt`/`suggest` outside git) are now listed by specwarden's own glob on every Node, with the semantics Node 24.21's `fs.globSync` has, instead of by whichever runtime runs it. A check may now report findings in files its pattern names and the old glob skipped — that is the check reading what it was pointed at, not your code changing. Where your Node's own glob answered differently from 24.21, the verdict moves:

  - **Node 22.0–22.22.0, 24.0–24.13.0, 25.0–25.3**: a dot directory named after `**` is read — `**/.github/workflows/*.yml` finds the workflows it skipped.
  - **Node 22.x, 24.0–24.20, 25.x, 26.0–26.7**: sibling entries a native early return skipped are read.
  - **Node 26.9 and newer**: a segment after `**` that names a directory LINK is followed one level into it again, as on 24.21 — `**/*` and `./**/*.md` reach `node_modules/<dep>/README.md` in a pnpm install. `**` itself still never enters a link, so `**/*.md` reads no dependency.
  - **Node 24.21 and 26.8**: nothing moves.

  Also in this release:

  - **Runs on Node 18.18.0 and newer**, down from 24. Every package declares `>=18.18.0`, is built for it, and is proved on 18.18, 20 and 22 in CI. Below the floor the CLI refuses with one sentence naming the version it needs, and exits 1.
  - **The testing kit globs as the disk does.** `runCheck`, `testContext` and `InMemoryFileSource` now expand braces (`src/**/*.{ts,tsx}`), classes and extglobs, read `a/../b` and `a/./b` as `a/b`, and match a trailing `/` against directories only. Before, they read those as text — so a test naming `app/[slug]/page.tsx` literally matched it in the kit, where the disk never did (write `app/[[]slug]/page.tsx`). The kit ignores case on no platform, and holds no links; the disk ignores case on Windows and macOS in a wildcard segment.
  - **An extglob inside an extglob** (`!(*(a|aa))b`) is refused with a message naming the segment, rather than read differently from Node or backtracking for seconds on a long name.
  - **Brace expansion stops where Node's does**: 100,000 patterns, or 4,000,000 characters across them.
  - **A count ratchet recorded on an affected Node** may read higher once, because its baseline counted files the old glob never listed. Raising it that one time is correct: the stored number was measured blind.
  - Install every `@specwarden/*` package at 0.2.x together with `specwarden` 0.2.x.
  - The engine guide's `commandCheck` example is now `node --test --test-reporter=tap` with `cwd: 'tests'`: its quoted glob was expanded by the runner only from Node 21.

## 0.1.0

### Minor Changes

- The first public release. A repository declares its rules; specwarden proves which hold.

  Ports, primitives, the runner and the CLI, plus the self-checks, which audit the declarations: zones, ratchets and the rule register.

  How to use it: [GUIDE.md](https://github.com/specwarden/specwarden/blob/main/core/GUIDE.md).
