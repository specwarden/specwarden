---
'specwarden': minor
---

**Breaking: `needs` is refused at load.** A check declaring `needs: [...]` now fails to load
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
