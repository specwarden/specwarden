---
'specwarden': minor
---

A check can now say how much it matters and which files are its whole subject.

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
