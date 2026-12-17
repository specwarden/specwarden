import { describe, expect, it } from 'vitest';

import { Admission, estimatesProblem } from './admission.util';

const estimates = { a: { memoryMb: 2000, cores: 1 }, b: { memoryMb: 2000, cores: 1 } };

describe('Admission', () => {
  it('without a budget admits everything but an exclusive check, which waits for an empty machine', () => {
    const admission = new Admission();
    expect(admission.tryClaim({ id: 'x' })).toBe(true);
    expect(admission.tryClaim({ id: 'y' })).toBe(true);
    expect(admission.tryClaim({ id: 'lonely', exclusive: true })).toBe(false);
    admission.release({ id: 'x' });
    admission.release({ id: 'y' });
    expect(admission.tryClaim({ id: 'lonely', exclusive: true })).toBe(true);
    expect(admission.tryClaim({ id: 'x' })).toBe(false);
  });

  it('admits while the estimates fit, and gives the room back on release', () => {
    const admission = new Admission({ memoryMb: 4000, estimates });
    expect(admission.tryClaim({ id: 'a' })).toBe(true);
    expect(admission.tryClaim({ id: 'b' })).toBe(true);
    expect(admission.tryClaim({ id: 'a' })).toBe(false);
    admission.release({ id: 'b' });
    expect(admission.tryClaim({ id: 'a' })).toBe(true);
  });

  it('runs alone what it cannot estimate, or what exceeds a budget by itself', () => {
    const admission = new Admission({
      memoryMb: 3000,
      cores: 2,
      estimates: { ...estimates, wide: { memoryMb: 1, cores: 4 } },
    });
    expect(admission.runsAlone({ id: 'a' })).toBe(false);
    expect(admission.runsAlone({ id: 'unknown' })).toBe(true);
    expect(admission.runsAlone({ id: 'wide' })).toBe(true);
    expect(new Admission({ memoryMb: 1500, estimates }).runsAlone({ id: 'a' })).toBe(true);
  });

  it('never refuses an empty machine, so a waiting check cannot deadlock', () => {
    const admission = new Admission({ memoryMb: 10, cores: 1, estimates: {} });
    expect(admission.tryClaim({ id: 'unknown' })).toBe(true);
    admission.release({ id: 'unknown' });
    expect(admission.tryClaim({ id: 'unknown' })).toBe(true);
  });
});

describe('estimatesProblem', () => {
  it('accepts ids the roster may not have, and zero', () => {
    expect(estimatesProblem({ gone: { memoryMb: 0, cores: 0 } })).toBeUndefined();
  });

  it.each([
    [[], 'must be a JSON object'],
    [null, 'must be a JSON object'],
    [{ a: 3 }, '"a" is not an object'],
    [{ a: { memoryMb: 1 } }, '"a" needs "cores"'],
    [{ a: { memoryMb: -1, cores: 1 } }, '"a" needs "memoryMb"'],
    [{ a: { memoryMb: '1', cores: 1 } }, '"a" needs "memoryMb"'],
  ])('refuses %j', (document, message) => {
    expect(estimatesProblem(document)).toContain(message);
  });
});
