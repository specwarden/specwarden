import { describe, expect, it } from 'vitest';

import { CheckRunner } from './check-runner.service';
import { adapters, check, recordingReporter, rosterOf } from './check-runner.service.spec-helpers';

/**
 * Concurrency, and the two things it must not cost.
 *
 * On this repository the fast tier spends about three quarters of its wall clock
 * inside external commands, one at a time. Overlapping them is the only change that
 * moves that number — the engine's own checks already run in fractions of a second.
 *
 * What it may not cost: a deterministic REPORT (a run whose output order changes
 * between runs cannot be diffed, and a reader loses the ability to compare two runs at
 * a glance), and correctness under `--fix`/`--tighten`, which write.
 */

/** A check that records when it starts and finishes, and takes a real tick to run. */
function timed(id: string, log: string[], ms = 20) {
  return check({
    id,
    run: async () => {
      log.push(`start:${id}`);
      await new Promise((r) => setTimeout(r, ms));
      log.push(`end:${id}`);
      return { ok: true, findings: [] };
    },
  });
}

const ENV = { ci: false, all: true };

describe('by default nothing overlaps', () => {
  it('finishes each check before starting the next', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const runner = new CheckRunner(rosterOf([timed('a', log), timed('b', log)]), adapters([]), reporter);
    await runner.run({ all: true }, ENV);
    expect(log).toEqual(['start:a', 'end:a', 'start:b', 'end:b']);
  });
});

describe('concurrency overlaps the work', () => {
  it('starts the second before the first has finished', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const runner = new CheckRunner(rosterOf([timed('a', log), timed('b', log)]), adapters([]), reporter);
    await runner.run({ all: true, jobs: 2 }, ENV);
    expect(log.slice(0, 2)).toEqual(['start:a', 'start:b']);
  });

  it('never runs more at once than it was allowed', async () => {
    const log: string[] = [];
    const checks = ['a', 'b', 'c', 'd'].map((id) => timed(id, log));
    const { reporter } = recordingReporter();
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run({ all: true, jobs: 2 }, ENV);

    let live = 0;
    let peak = 0;
    for (const entry of log) {
      live += entry.startsWith('start:') ? 1 : -1;
      peak = Math.max(peak, live);
    }
    expect(peak).toBe(2);
  });
});

describe('the report stays deterministic', () => {
  it('returns results in roster order however they finished', async () => {
    // The slow one is first, so a naive implementation reporting on completion would
    // put it last — and two runs of the same tree would print different orders.
    const log: string[] = [];
    const checks = [timed('slow', log, 40), timed('fast', log, 1)];
    const { reporter } = recordingReporter();
    const out = await new CheckRunner(rosterOf(checks), adapters([]), reporter).run({ all: true, jobs: 2 }, ENV);
    expect(out.results.map((r) => r.meta.id)).toEqual(['slow', 'fast']);
  });
});

describe('writing runs alone', () => {
  it('ignores jobs under --tighten, which mutates the ratchet store', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const runner = new CheckRunner(rosterOf([timed('a', log), timed('b', log)]), adapters([]), reporter);
    await runner.run({ all: true, jobs: 4, tighten: true }, ENV);
    expect(log).toEqual(['start:a', 'end:a', 'start:b', 'end:b']);
  });

  it('ignores jobs under --fix, which writes to the tree', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const runner = new CheckRunner(rosterOf([timed('a', log), timed('b', log)]), adapters([]), reporter);
    await runner.run({ all: true, jobs: 4, fix: true }, ENV);
    expect(log).toEqual(['start:a', 'end:a', 'start:b', 'end:b']);
  });
});

describe('an exclusive check runs alone', () => {
  it('does not overlap with its neighbours', async () => {
    const log: string[] = [];
    const checks = [timed('a', log), { ...timed('lonely', log), exclusive: true }, timed('b', log)];
    const { reporter } = recordingReporter();
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run({ all: true, jobs: 3 }, ENV);

    // Whatever else overlaps, nothing is in flight while the exclusive one runs.
    const open = new Set<string>();
    for (const entry of log) {
      const [event, id] = entry.split(':');
      if (event === 'start') {
        if (id === 'lonely') expect([...open]).toEqual([]);
        else expect(open.has('lonely')).toBe(false);
        open.add(id);
      } else {
        open.delete(id);
      }
    }
  });

  it('still reports in roster order', async () => {
    const log: string[] = [];
    const checks = [timed('a', log, 30), { ...timed('lonely', log, 1), exclusive: true }, timed('b', log, 1)];
    const { reporter } = recordingReporter();
    const out = await new CheckRunner(rosterOf(checks), adapters([]), reporter).run({ all: true, jobs: 3 }, ENV);
    expect(out.results.map((r) => r.meta.id)).toEqual(['a', 'lonely', 'b']);
  });
});

/** Which checks were in flight together, as sorted id pairs. */
function overlaps(log: readonly string[]): string[] {
  const open = new Set<string>();
  const pairs = new Set<string>();
  for (const entry of log) {
    const [event, id] = entry.split(':');
    if (event === 'start') {
      for (const other of open) pairs.add([other, id].sort().join('+'));
      open.add(id);
    } else open.delete(id);
  }
  return [...pairs].sort();
}

describe('admission by a memory and CPU budget', () => {
  const estimates = {
    big: { memoryMb: 3000, cores: 1 },
    small: { memoryMb: 1000, cores: 1 },
    tiny: { memoryMb: 500, cores: 1 },
  };

  it('does not overlap two checks whose estimates sum past the memory budget', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('big', log), timed('small', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, admission: { memoryMb: 3500, estimates } },
      ENV,
    );
    expect(overlaps(log)).toEqual([]);
  });

  it('overlaps checks that fit together, with no --jobs: the budget is the only bound', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('big', log), timed('small', log), timed('tiny', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, admission: { memoryMb: 4500, estimates } },
      ENV,
    );
    // big+small = 4000 fits; adding tiny makes 4500, which still fits; nothing is refused.
    expect(overlaps(log)).toEqual(['big+small', 'big+tiny', 'small+tiny']);
  });

  it('bounds by cores as well as memory', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('big', log), timed('small', log), timed('tiny', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, admission: { memoryMb: 100_000, cores: 2, estimates } },
      ENV,
    );
    // Any two fit two cores; the third waits for one to finish.
    let live = 0;
    let peak = 0;
    for (const entry of log) {
      live += entry.startsWith('start:') ? 1 : -1;
      peak = Math.max(peak, live);
    }
    expect(peak).toBe(2);
  });

  it('lets a later check that fits pass an earlier one that does not', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('small', log, 40), timed('big', log, 5), timed('tiny', log, 5)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, admission: { memoryMb: 3500, estimates } },
      ENV,
    );
    // big cannot join small (4000 > 3500); tiny can, and does not wait behind big.
    expect(log.indexOf('start:tiny')).toBeLessThan(log.indexOf('end:small'));
    expect(log.indexOf('start:big')).toBeGreaterThan(log.indexOf('end:small'));
  });

  it('runs a check with no estimate, or one over the budget on its own, alone', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('small', log), timed('unknown', log), timed('tiny', log), timed('huge', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, admission: { memoryMb: 4000, estimates: { ...estimates, huge: { memoryMb: 9000, cores: 1 } } } },
      ENV,
    );
    expect(overlaps(log).filter((pair) => pair.includes('unknown') || pair.includes('huge'))).toEqual([]);
    expect(log.filter((e) => e.startsWith('end:'))).toHaveLength(4);
  });

  it('still holds --jobs when both are given', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('small', log), timed('tiny', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, jobs: 1, admission: { memoryMb: 100_000, estimates } },
      ENV,
    );
    expect(overlaps(log)).toEqual([]);
  });

  it('is ignored by a writing run', async () => {
    const log: string[] = [];
    const { reporter } = recordingReporter();
    const checks = [timed('small', log), timed('tiny', log)];
    await new CheckRunner(rosterOf(checks), adapters([]), reporter).run(
      { all: true, fix: true, admission: { memoryMb: 100_000, estimates } },
      ENV,
    );
    expect(overlaps(log)).toEqual([]);
  });
});
