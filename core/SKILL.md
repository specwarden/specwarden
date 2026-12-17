---
name: maintaining-the-engine
description: What may not change in the specwarden engine, and why — read before editing anything under core/src.
---

# Maintaining `specwarden` (the engine)

The MAINTAINER's document. Using the engine is [GUIDE.md](./GUIDE.md); reasoning about it
inside somebody else's repository is
[skills/specwarden/SKILL.md](./skills/specwarden/SKILL.md). The repository's own
conventions are [`skills/`](../skills/); this file is about the engine package
specifically.

## The line this package is drawn along

**The engine carries only what is true of ANY repository.** A documentation layout, a
plan lifecycle, a compose file, a vendor's credential format — each of those is one repository's
decision and ships as a module. The test: _could this check be WRONG about a repository
that has never heard of it?_ If yes, it is an opinion and it leaves.

Zones, ratchets, capabilities, relevance and the rule register are this engine's own
mechanics, and nothing else can own them.

The `zone-boundary` check enforces the half of this that is mechanizable: a product
source names no consumer literal and never imports the consumer zone.

## Invariants

1. **A check body returns findings; `defineCheck` builds the verdict.** Verdict assembly,
   rule attribution, the pass note and the corpus floor live in one place. Two verdict
   rules is how a ratchet starts meaning different things in different checks.

2. **A check reaches the world only through a gated port.** Adding an ungated way to the
   filesystem, a subprocess or the network defeats the property that makes installing
   someone else's check safe. The clock is ungated — time is harmless.

3. **Every route to "run everything" returns a STRING reason.** A full run that cannot
   say why it is one is indistinguishable from a tier nobody ever filtered.

4. **"Cannot tell" runs everything, never nothing.** An unreadable diff range, a checkout
   with no refs. The fail-safe direction is not a preference.

5. **`--tighten` records `verdict.ratchet.value` first, finding count second.** The
   fallback exists for ordinary checks; the field exists because three real checks
   summarised their violations into one line. Counting findings alone rewrote thresholds
   of 17 and 37 to 0.

6. **`SPECWARDEN_SKIP` is ignored under CI.** A skip that reaches CI is a hole.

7. **A duplicate check id throws at registration.** The alternative is a check silently
   unreachable by `--id`.

8. **A reporter never prints the value of an environment variable.** Pinned by the
   adapter tests. A finding names what is wrong, not the secret behind it.

9. **A plugin declares; it never supplies a port adapter.** The loader refuses one.

10. **The testing kit is part of the product.** Without it, a test for a check body builds
    a duck-typed context literal that breaks the moment the check reads a second port. An
    unconfigured port therefore throws BY NAME rather than answering emptily.

11. **A file listing comes from the engine's own glob, never the runtime's.** Both file
    sources walk trees with `infrastructure/_shared/glob-walk`, held to the glob golden set
    (`skills/testing/SKILL.md` §3a). `fs.globSync` does not exist on Node 18 and 20, which
    the engine declares, and answers differently across 22.x and 24.x minors — the verdict
    of a check reading `**/.github/**` depended on which one ran it. `eslint-plugin-n`
    refuses the import against the package's `engines`.

12. **The fake differs from the disk in two declared ways, and no others.** It ignores
    case on no platform (the disk does on win32 and darwin, in a wildcard segment), so a
    consumer's check test answers the same on a laptop as in CI. And a map holds no links,
    so what the disk reads through one — `**/*` one level into a pnpm dependency, as Node
    24.21 does — the map cannot hold.

13. **A missing requirement is never greener than a failure where the verdict counts.** In
    the reference environment an unmet `requires` fails the check; only elsewhere is it
    skipped, as `incapable:<terms>`. `needs` is refused at load: the engine carried it,
    and nothing ever read it.

14. **A measurement the platform cannot take is `null`, never `0`.** Usage comes from `/proc`
    by polling the process tree, not from each process's own high-water mark. The
    high-water marks would count memory that never coexisted, which a recycling test
    runner multiplies.

15. **Admission never guesses and never deadlocks.** An unestimated check, or one larger
    than a budget, runs alone; an empty machine admits anything. The engine takes every
    number (budgets, estimates) from the consumer, and holds no default for one.

## Changing the engine

- **The public surface is `core/src/index.ts`.** A consumer imports from the package
  root, never a subpath. Something worth using is worth exporting from the barrel.
- **The check contract has a version.** Changing `ICheck`'s shape means bumping
  `CHECK_CONTRACT_VERSION`, and every module must be rebuilt against it — the workspace
  playground asserts they agree, which is the one place a module built against an older
  engine is caught before a consumer's first run.
- **The scaffolded README is a product surface.** It is written into a consumer's
  repository and then checked by that repository's own checks. It must not, for instance,
  name a backticked path the template does not write — a starter tree that fails the
  first check it ships with teaches the wrong thing about the check.
- Run `pnpm --filter specwarden test`, then `pnpm gate --tier fast`, then
  `pnpm gate --tier heavy` — `verify-build` and `playgrounds` are where a change to the
  published shape actually surfaces.

## Where the rest lives

- [`_playground/`](./_playground/) — the engine assembled and run, the way a consumer
  assembles it. The unit suites all pass against an engine whose pieces no longer fit
  together; this is where the assembly is exercised.
- [`../_playgrounds/`](../_playgrounds/) — every package in one config, in-process and through the CLI.
- [`../skills/`](../skills/) — the repository's canon: checks, gates, testing, publishing,
  structure, commits, documentation, skills, typescript, playgrounds.
