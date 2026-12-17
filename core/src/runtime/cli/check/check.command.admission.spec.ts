import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { admissionFrom } from './check.command';
import { aCheck, setup } from './check.command.spec-helpers';

const ESTIMATES = JSON.stringify({ a: { memoryMb: 900, cores: 1 } });
const read = (text: string) => () => text;

describe('admissionFrom', () => {
  it('is nothing when no flag is given — the count bound stays the rule', () => {
    expect(admissionFrom({}, read(''))).toEqual({});
  });

  it('builds the budgets given, and only those', () => {
    expect(admissionFrom({ memoryBudgetMb: '6000', estimates: 'e.json' }, read(ESTIMATES))).toEqual({
      admission: { memoryMb: 6000, estimates: { a: { memoryMb: 900, cores: 1 } } },
    });
    expect(admissionFrom({ cpuBudget: '1.5', estimates: 'e.json' }, read(ESTIMATES)).admission?.cores).toBe(1.5);
  });

  it.each([
    [{ memoryBudgetMb: '0', estimates: 'e' }, '--memory-budget-mb must be a positive number; got "0"'],
    [{ cpuBudget: 'two', estimates: 'e' }, '--cpu-budget must be a positive number; got "two"'],
    [{ estimates: 'e' }, '--estimates admits nothing without a budget'],
    [{ memoryBudgetMb: '6000' }, 'a budget admits by estimates'],
  ])('refuses %j', (args, message) => {
    expect(admissionFrom(args, read(ESTIMATES)).problem).toContain(message);
  });

  it('names the file when it is not JSON, or not estimates', () => {
    expect(admissionFrom({ cpuBudget: '2', estimates: 'e.json' }, read('{')).problem).toContain(
      '--estimates "e.json" could not be read as JSON',
    );
    expect(admissionFrom({ cpuBudget: '2', estimates: 'e.json' }, read('{"a":{"cores":1}}')).problem).toBe(
      '--estimates "e.json": the estimate for "a" needs "memoryMb" as a non-negative number; got undefined',
    );
  });
});

describe('check with a budget', () => {
  it('refuses the line before anything runs, exit 2', async () => {
    const s = setup([aCheck('a')]);
    expect(await s.run({ memoryBudgetMb: '6000' })).toBe(2);
    expect(s.err()).toContain('a budget admits by estimates');
    expect(s.out()).not.toContain('▶ a');
  });

  it('runs every check under a budget read from the file', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sw-estimates-')), 'estimates.json');
    writeFileSync(path, ESTIMATES);
    const s = setup([aCheck('a'), aCheck('b')]);
    expect(await s.run({ memoryBudgetMb: '6000', estimates: path })).toBe(0);
    expect(s.out()).toContain('2 check(s) passed');
  });
});
