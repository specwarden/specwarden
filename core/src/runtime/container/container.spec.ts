import { describe, expect, it } from 'vitest';

import { CHECK_CONTRACT_VERSION, type ICheck, type ICheckMeta, type IVcs, type TCapability } from '../../domain';
import { InMemoryFileSource, SystemClock } from '../../infrastructure';
import {
  CapabilityError,
  CheckContractVersionError,
  CheckRoster,
  DuplicateCheckError,
  type IEngineAdapters,
  ImportanceError,
  UnknownRequirementError,
  UnknownTierError,
  UnnamedCheckError,
  buildContext,
} from './index';

const NOOP_VCS: IVcs = {
  refExists: () => true,
  remoteBranches: () => [],
  branchNames: () => [],
  currentBranch: () => undefined,
  changedFiles: () => [],
  changedLineCount: () => 0,
  trackedFiles: () => [],
};

function adapters(): IEngineAdapters {
  return {
    files: new InMemoryFileSource({ 'a.txt': 'hi' }),
    vcs: NOOP_VCS,
    proc: { run: () => ({ status: 0, stdout: 'ok', stderr: '' }) },
    clock: new SystemClock(),
    writer: { write: () => {} },
    ratchets: {
      read: () => undefined,
      establish: (id, value) => ({ id, value }),
      tighten: (id, value) => ({ id, value }),
    },
  };
}

function meta(id: string, capabilities: readonly TCapability[]): ICheckMeta {
  return { id, title: id, tier: 'fast', zone: 'consumer', capabilities, contractVersion: CHECK_CONTRACT_VERSION };
}

function check(overrides: Partial<ICheck> = {}): ICheck {
  return {
    id: 'c',
    title: 'c',
    tier: 'fast',
    zone: 'consumer',
    capabilities: ['read'],
    contractVersion: CHECK_CONTRACT_VERSION,
    when: () => true,
    run: () => ({ ok: true, findings: [] }),
    ...overrides,
  };
}

describe('capability gating — the engine denies what a check did not declare', () => {
  it('a read-only check may read files but not spawn', () => {
    const ctx = buildContext(meta('reader', ['read']), adapters(), []);
    expect(ctx.files.read('a.txt')).toBe('hi');
    expect(ctx.vcs.refExists('HEAD')).toBe(true);
    expect(() => ctx.proc.run('git', ['status'])).toThrow(CapabilityError);
  });

  it('an exec-only check may spawn but not read the world', () => {
    const ctx = buildContext(meta('runner', ['exec']), adapters(), []);
    expect(ctx.proc.run('echo', ['x']).stdout).toBe('ok');
    expect(() => ctx.files.read('a.txt')).toThrow(CapabilityError);
    expect(() => ctx.vcs.refExists('HEAD')).toThrow(CapabilityError);
  });

  it('the error names the check, the missing capability and the member called', () => {
    const ctx = buildContext(meta('reader', ['read']), adapters(), []);
    try {
      ctx.proc.run('git', []);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CapabilityError);
      const e = err as CapabilityError;
      expect(e.checkId).toBe('reader');
      expect(e.needed).toBe('exec');
      expect(e.member).toBe('run');
    }
  });

  it('the clock is always available, ungated', () => {
    const ctx = buildContext(meta('reader', ['read']), adapters(), []);
    expect(ctx.clock.now()).toBeInstanceOf(Date);
  });

  it('gates the writer on write: a non-write check may not write, a write check may', () => {
    expect(() => buildContext(meta('reader', ['read']), adapters(), []).writer.write('x', 'y')).toThrow(
      CapabilityError,
    );
    expect(() => buildContext(meta('scribe', ['write']), adapters(), []).writer.write('x', 'y')).not.toThrow();
  });
});

describe('CheckRoster — validated at registration', () => {
  it('accepts a check on the current contract and lists it', () => {
    const reg = new CheckRoster();
    reg.register(check({ id: 'ok-check' }));
    expect(reg.all().map((c) => c.id)).toEqual(['ok-check']);
    expect(reg.byId('ok-check')?.id).toBe('ok-check');
  });

  it('refuses a check built against an incompatible contract major', () => {
    const reg = new CheckRoster();
    expect(() => reg.register(check({ id: 'future', contractVersion: CHECK_CONTRACT_VERSION + 1 }))).toThrow(
      CheckContractVersionError,
    );
  });

  it('refuses a duplicate id', () => {
    const reg = new CheckRoster();
    reg.register(check({ id: 'dup' }));
    expect(() => reg.register(check({ id: 'dup' }))).toThrow(DuplicateCheckError);
  });

  it('preserves registration order and filters by tier', () => {
    const reg = new CheckRoster();
    reg.register(check({ id: 'a', tier: 'fast' }));
    reg.register(check({ id: 'b', tier: 'heavy' }));
    reg.register(check({ id: 'c', tier: 'fast' }));
    expect(reg.all().map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(reg.forTier('fast').map((c) => c.id)).toEqual(['a', 'c']);
  });
});

describe('CheckRoster — importance, which advisory is derived from', () => {
  it('refuses an importance outside the vocabulary', () => {
    expect(() => new CheckRoster().register(check({ id: 'x', importance: 'vital' as never }))).toThrow(
      /declares importance "vital" — expected one of: critical, standard, advisory/,
    );
  });

  it('refuses an importance that disagrees with advisory, and accepts one that agrees', () => {
    const reg = new CheckRoster();
    expect(() => reg.register(check({ id: 'a', importance: 'critical', advisory: true }))).toThrow(ImportanceError);
    expect(() => reg.register(check({ id: 'b', importance: 'advisory', advisory: false }))).toThrow(/disagree/);
    reg.register(check({ id: 'c', importance: 'advisory', advisory: true }));
    reg.register(check({ id: 'd', importance: 'critical' }));
    expect(reg.all().map((c) => c.id)).toEqual(['c', 'd']);
  });
});

describe('CheckRoster — the environment’s vocabulary, which a requires is held to', () => {
  it('refuses a term outside the vocabulary, naming the check, its file and the valid terms', () => {
    const reg = new CheckRoster({
      vocabulary: ['postgres', 'redis'],
      originOf: () => '.specwarden/checks/db.check.mjs',
    });
    expect(() => reg.register(check({ id: 'db', requires: ['postgress', 'redis'] }))).toThrow(UnknownRequirementError);
    expect(() => reg.register(check({ id: 'db', requires: ['postgress', 'redis'] }))).toThrow(
      "check 'db' (.specwarden/checks/db.check.mjs) requires \"postgress\", which the environment's vocabulary does not hold — " +
        'expected terms from: postgres, redis.',
    );
    reg.register(check({ id: 'db', requires: ['postgres'] }));
    expect(reg.all().map((c) => c.id)).toEqual(['db']);
  });

  it('refuses any requires when no environment is configured — a requirement nothing answers is `needs` again', () => {
    const reg = new CheckRoster();
    expect(() => reg.register(check({ id: 'db', requires: ['postgres'] }))).toThrow(/declares no `environment`/);
    reg.register(check({ id: 'plain' }));
    reg.register(check({ id: 'empty', requires: [] }));
    expect(reg.all().map((c) => c.id)).toEqual(['plain', 'empty']);
  });
});

describe('CheckRoster — the repository’s tier vocabulary, and a check nothing named', () => {
  it('refuses a tier outside the vocabulary, naming the check, its file and the valid tiers', () => {
    // `tier: 'fastt'` loaded, ran under --all, and was in no schedule: every --tier skipped it.
    const reg = new CheckRoster({ tiers: ['fast', 'heavy'], originOf: () => '.specwarden/checks/x.check.mjs' });
    expect(() => reg.register(check({ id: 'x', tier: 'fastt' }))).toThrow(UnknownTierError);
    expect(() => reg.register(check({ id: 'x', tier: 'fastt' }))).toThrow(
      'check \'x\' (.specwarden/checks/x.check.mjs) declares tier "fastt" — expected one of: fast, heavy. ' +
        'A tier outside the vocabulary is no tier a run can select, so no `--tier` would ever run it.',
    );
    reg.register(check({ id: 'y', tier: 'heavy' }));
    expect(reg.all().map((c) => c.id)).toEqual(['y']);
  });

  it('names no file when it does not know one, and accepts any tier when no vocabulary is given', () => {
    expect(() => new CheckRoster({ tiers: ['pr'] }).register(check({ id: 'x', tier: 'fast' }))).toThrow(
      'check \'x\' declares tier "fast" — expected one of: pr.',
    );
    expect(() => new CheckRoster().register(check({ id: 'x', tier: 'anything' }))).not.toThrow();
  });

  it('refuses a check with no id — only its file could have named it', () => {
    const reg = new CheckRoster();
    expect(() => reg.register(check({ id: '<unnamed>', title: '<unnamed>' }))).toThrow(UnnamedCheckError);
    expect(() => reg.register(check({ id: '<unnamed>', title: 'no TODO' }))).toThrow(
      "a check with no `id` was registered ('no TODO'). Give it one — or export it alone from its own *.check.mjs file under checks/, where it takes the file’s name.",
    );
  });
});
