import { describe, expect, it } from 'vitest';

import type { ICheckResult, IEnvironment, IReporter } from '../../../domain';
import { InMemoryFileSource } from '../../../infrastructure';

import { CheckRunner } from './check-runner.service';
import { adapters, check, recordingReporter, rosterOf } from './check-runner.service.spec-helpers';

const VOCABULARY = ['postgres', 'browser', 'posix'];

/** An environment that offers exactly `offered`, and counts how often each term is asked. */
function environment(offered: readonly string[], reference = false): IEnvironment & { asked: string[] } {
  const asked: string[] = [];
  return {
    vocabulary: VOCABULARY,
    name: reference ? 'ci' : 'laptop',
    reference,
    asked,
    has: (term) => {
      asked.push(term);
      return offered.includes(term);
    },
    fingerprint: () => ({ image: 'ubuntu-24.04' }),
  };
}

function collecting(): { reporter: IReporter; finished: ICheckResult[]; ran: string[] } {
  const { reporter, ran } = recordingReporter();
  const finished: ICheckResult[] = [];
  return { reporter: { ...reporter, checkFinished: (r) => finished.push(r) }, finished, ran };
}

describe.each([1, 4])('CheckRunner requirements (jobs=%i)', (jobs) => {
  it('skips a check as incapable:<term> off the reference environment, and does not run it', async () => {
    const roster = rosterOf([check({ id: 'db', requires: ['postgres'] }), check({ id: 'plain' })], VOCABULARY);
    const { reporter, ran } = collecting();
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run(
      { tier: 'fast', jobs, environment: environment([]) },
      { ci: false },
    );
    expect(ran).toEqual(['plain']);
    expect(outcome.results.find((r) => r.meta.id === 'db')?.skipped).toBe('incapable:postgres');
    expect(outcome.exitCode).toBe(0);
  });

  it('FAILS the same check in the reference environment, naming the term — a missing service there is a broken workflow', async () => {
    const roster = rosterOf([check({ id: 'db', requires: ['postgres', 'browser'] })], VOCABULARY);
    const { reporter, ran } = collecting();
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run(
      { tier: 'fast', jobs, environment: environment(['browser'], true) },
      { ci: true },
    );
    expect(ran).toEqual([]);
    const db = outcome.results[0];
    expect(db.skipped).toBeUndefined();
    expect(db.verdict.ok).toBe(false);
    expect(db.verdict.findings[0].message).toMatch(/requires postgres, which this environment \(ci\) does not offer/);
    expect(outcome.exitCode).toBe(1);
  });

  it('runs a check whose every term is offered', async () => {
    const roster = rosterOf([check({ id: 'db', requires: ['postgres'] })], VOCABULARY);
    const { reporter, ran } = collecting();
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run(
      { tier: 'fast', jobs, environment: environment(['postgres'], true) },
      { ci: true },
    );
    expect(ran).toEqual(['db']);
    expect(outcome.exitCode).toBe(0);
  });

  it('asks each term at most once per run, and never for a check that would not have run', async () => {
    const env = environment(['postgres']);
    const roster = rosterOf(
      [
        check({ id: 'a', requires: ['postgres'] }),
        check({ id: 'b', requires: ['postgres'] }),
        check({ id: 'irrelevant', requires: ['browser'], when: () => false }),
        check({ id: 'skipped', requires: ['posix'] }),
      ],
      VOCABULARY,
    );
    await new CheckRunner(roster, adapters(['x.ts']), collecting().reporter).run(
      { tier: 'fast', jobs, environment: env },
      { ci: false, skip: 'skipped' },
    );
    expect(env.asked).toEqual(['postgres']);
  });

  it('reads a probe that throws as "not offered" — a check must not run as if it had what it needs', async () => {
    const env: IEnvironment = {
      vocabulary: VOCABULARY,
      name: 'laptop',
      reference: false,
      has: () => {
        throw new Error('docker: command not found');
      },
    };
    const roster = rosterOf([check({ id: 'db', requires: ['postgres'] })], VOCABULARY);
    const { reporter, ran } = collecting();
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run(
      { tier: 'fast', jobs, environment: env },
      { ci: false },
    );
    expect(ran).toEqual([]);
    expect(outcome.results[0].skipped).toBe('incapable:postgres');
  });

  it('awaits an asynchronous answer', async () => {
    const env: IEnvironment = {
      vocabulary: VOCABULARY,
      name: 'laptop',
      reference: false,
      has: async (term) => term === 'posix',
    };
    const roster = rosterOf(
      [check({ id: 'sh', requires: ['posix'] }), check({ id: 'web', requires: ['browser'] })],
      VOCABULARY,
    );
    const { reporter, ran } = collecting();
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run(
      { tier: 'fast', jobs, environment: env },
      { ci: false },
    );
    expect(ran).toEqual(['sh']);
    expect(outcome.results.map((r) => r.skipped ?? 'ran')).toEqual(['ran', 'incapable:browser']);
  });
});

describe('CheckRunner run environment', () => {
  it('hands the caller-assembled env to the reporter and returns it', async () => {
    const roster = rosterOf([check({ id: 'a' })]);
    let seen: unknown;
    const reporter: IReporter = {
      checkStarted: () => {},
      checkFinished: () => {},
      runFinished: (_r, _t, run) => (seen = run?.env),
    };
    const runEnv = { name: 'ci', reference: true, os: 'linux' };
    const outcome = await new CheckRunner(roster, adapters([]), reporter).run({ tier: 'fast', runEnv }, { ci: true });
    expect(seen).toEqual(runEnv);
    expect(outcome.env).toEqual(runEnv);
  });
});

describe('CheckRunner inputs', () => {
  const withTree = (files: Record<string, string>) => {
    const base = adapters([]);
    return {
      ...base,
      files: new InMemoryFileSource(files),
      vcs: {
        ...base.vcs,
        trackedFiles: (glob?: string) =>
          Object.keys(files).filter((p) => p.startsWith((glob ?? '').replace(/\*.*$/, ''))),
      },
    };
  };

  it('puts the hash of an executed check’s inputs on its result, and none on a check without inputs', async () => {
    const roster = rosterOf([check({ id: 'cov', inputs: ['coverage/**'] }), check({ id: 'plain' })]);
    const outcome = await new CheckRunner(roster, withTree({ 'coverage/a.json': '{}' }), collecting().reporter).run(
      { tier: 'fast' },
      { ci: true },
    );
    expect(outcome.results[0].inputsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(outcome.results[1].inputsHash).toBeUndefined();
  });

  it('fails a check whose inputs glob matches nothing — its verdict would be reused for every tree', async () => {
    const roster = rosterOf([check({ id: 'cov', inputs: ['coverage/**'] })]);
    const outcome = await new CheckRunner(roster, withTree({ 'src/a.ts': '' }), collecting().reporter).run(
      { tier: 'fast' },
      { ci: true },
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results[0].verdict.findings.at(-1)?.message).toMatch(
      /cov: inputs glob "coverage\/\*\*" matches no tracked file/,
    );
  });
});

describe('CheckRunner usage', () => {
  it('puts when each executed check started and what its subprocess used on its result; null when unmeasured', async () => {
    const roster = rosterOf([
      check({
        id: 'cmd',
        verdict: { ok: false, findings: [], usage: { peakRssMb: 512.5, cpuMs: 1200, signal: 'SIGKILL' } },
      }),
      check({ id: 'engine' }),
      check({ id: 'skipped', when: () => false }),
    ]);
    const outcome = await new CheckRunner(roster, adapters(['x.ts']), collecting().reporter).run(
      { tier: 'fast' },
      { ci: false },
    );
    const [cmd, engine, skipped] = outcome.results;
    expect(cmd).toMatchObject({ peakRssMb: 512.5, cpuMs: 1200, signal: 'SIGKILL', startMs: expect.any(Number) });
    expect(engine).toMatchObject({ peakRssMb: null, cpuMs: null, signal: null, startMs: expect.any(Number) });
    expect(skipped.startMs).toBeUndefined();
    expect(engine.startMs as number).toBeGreaterThanOrEqual(cmd.startMs as number);
  });
});
