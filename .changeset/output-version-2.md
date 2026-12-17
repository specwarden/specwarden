---
'specwarden': minor
---

Every JSON document the command line prints now carries `version: 2`.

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
