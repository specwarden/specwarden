/** What one check is expected to hold while it runs — measured by the consumer, not here. */
export interface IEstimate {
  readonly memoryMb: number;
  readonly cores: number;
}

/**
 * The machine's room, and what each check is expected to take of it. A budget left out is
 * not constrained; at least one is given whenever an admission exists at all.
 */
export interface IAdmissionBudget {
  readonly memoryMb?: number;
  readonly cores?: number;
  readonly estimates: Readonly<Record<string, IEstimate>>;
}

interface IAdmittable {
  readonly id: string;
  readonly exclusive?: boolean;
}

/**
 * Which checks may be in flight together.
 *
 * Without a budget it is today's rule: an `exclusive` check waits for the machine to empty
 * and holds it alone; everything else runs beside everything else, bounded only by the lanes.
 *
 * With a budget, a check starts only while what the running checks are expected to hold,
 * plus its own estimate, fits every budget given. A check that the estimates do not name,
 * or whose estimate alone exceeds a budget, runs with nothing beside it. That is the
 * conservative answer to "unknown": guessing a small default packs an unmeasured suite
 * beside three others and turns a missing measurement into an out-of-memory kill, which
 * reads as a flaky test. Running alone costs that one check's overlap and never deadlocks —
 * an empty machine admits anything.
 */
export class Admission {
  private live = 0;
  private aloneHeld = false;
  private memoryMb = 0;
  private cores = 0;

  constructor(private readonly budget?: IAdmissionBudget) {}

  /** Whether this check must run with nothing beside it: exclusive, unestimated, or too big. */
  runsAlone(check: IAdmittable): boolean {
    if (check.exclusive) return true;
    if (this.budget === undefined) return false;
    const estimate = this.budget.estimates[check.id];
    if (estimate === undefined) return true;
    return (
      (this.budget.memoryMb !== undefined && estimate.memoryMb > this.budget.memoryMb) ||
      (this.budget.cores !== undefined && estimate.cores > this.budget.cores)
    );
  }

  /**
   * Claim room for the check, or return false and claim nothing. Testing and claiming are
   * ONE synchronous step: two lanes that both saw room in the same tick would both start.
   */
  tryClaim(check: IAdmittable): boolean {
    if (this.aloneHeld) return false;
    if (this.runsAlone(check)) {
      if (this.live > 0) return false;
      this.aloneHeld = true;
      this.live++;
      return true;
    }
    const estimate = this.estimateOf(check);
    if (this.budget?.memoryMb !== undefined && this.memoryMb + estimate.memoryMb > this.budget.memoryMb) return false;
    if (this.budget?.cores !== undefined && this.cores + estimate.cores > this.budget.cores) return false;
    this.live++;
    this.memoryMb += estimate.memoryMb;
    this.cores += estimate.cores;
    return true;
  }

  /** Give back what `tryClaim` took for this check. */
  release(check: IAdmittable): void {
    this.live--;
    if (this.runsAlone(check)) {
      this.aloneHeld = false;
      return;
    }
    const estimate = this.estimateOf(check);
    this.memoryMb -= estimate.memoryMb;
    this.cores -= estimate.cores;
  }

  private estimateOf(check: IAdmittable): IEstimate {
    return this.budget?.estimates[check.id] ?? { memoryMb: 0, cores: 0 };
  }
}

/**
 * Why an estimates document cannot be used, or `undefined` when it can. Each value must be
 * `{ memoryMb, cores }` with finite, non-negative numbers. An id the roster does not have is
 * NOT a problem: an estimate outlives the check it measured by one run at most, and refusing
 * it would make deleting a check a two-step change.
 */
export function estimatesProblem(document: unknown): string | undefined {
  if (typeof document !== 'object' || document === null || Array.isArray(document))
    return 'the estimates must be a JSON object of { "<check id>": { "memoryMb": n, "cores": n } }';
  for (const [id, value] of Object.entries(document)) {
    if (typeof value !== 'object' || value === null) return `the estimate for "${id}" is not an object`;
    for (const field of ['memoryMb', 'cores'] as const) {
      const n = (value as Record<string, unknown>)[field];
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 0)
        return `the estimate for "${id}" needs "${field}" as a non-negative number; got ${JSON.stringify(n)}`;
    }
  }
  return undefined;
}
