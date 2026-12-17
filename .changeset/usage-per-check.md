---
'specwarden': minor
---

Every check that runs now reports what it used, so a consumer can pack checks onto machines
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
