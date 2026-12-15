# specwarden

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
