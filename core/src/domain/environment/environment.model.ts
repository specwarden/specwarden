/**
 * Where a run happens, and what that place offers a check.
 *
 * A check states what it needs from its environment — a database, a browser, a shell with
 * real POSIX semantics — as terms of a vocabulary the CONSUMER declares, because which
 * services exist is a fact about one repository's stack and never the engine's opinion.
 * The environment answers whether it offers each term, and says whether it is the
 * REFERENCE: the environment whose verdict is the one that counts (CI), as opposed to a
 * developer's machine.
 *
 * The distinction decides what an absent term means. On a laptop a check whose database is
 * not running is reported `incapable:<term>` and the push goes on — blocking a docs change
 * on Docker would teach people to skip the hook. In the reference environment the same
 * absence is a FAILURE: a CI job that lacks what its checks need is a broken workflow, and
 * reporting it as a skip is how `needs` — the field this replaces, carried and read by
 * nothing — let a check needing a database go green without one.
 */
export interface IEnvironment {
  /**
   * The closed list of terms a check's `requires` may name. A term outside it is refused
   * when the check registers, as an unknown tier is: a typo in a requirement would
   * otherwise be a requirement nothing could ever satisfy — or, read leniently, one
   * nothing ever checked.
   */
  readonly vocabulary: readonly string[];
  /** A short name for this environment, printed in the run document (`laptop`, `ci`). */
  readonly name: string;
  /** Whether this environment's verdict is the one that counts. See the interface. */
  readonly reference: boolean;
  /**
   * Whether this environment offers a term. Called LAZILY — at most once per term per run,
   * and only for a check that is about to run — because a probe can be the slowest thing a
   * run does (starting a virtual machine to ask whether a binary exists), and a run that
   * selects no check needing the answer must not pay for it.
   */
  has(term: string): boolean | Promise<boolean>;
  /**
   * What else identifies this environment — a runner image, a database version. Merged into
   * the run document's `env`, so a verdict can be compared only with verdicts reached in an
   * environment like it. Values are scalars; anything richer belongs in the consumer's own
   * record.
   */
  fingerprint?(): Readonly<Record<string, string | number | boolean | null>>;
}

/** The skip reason a run reports for a check whose environment lacks a term it requires. */
export type TIncapable = `incapable:${string}`;

export const incapable = (term: string): TIncapable => `incapable:${term}`;
