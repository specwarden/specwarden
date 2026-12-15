---
'specwarden': patch
---

A fix, and a check may now go red: in a repository whose `git ls-files` output passed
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
