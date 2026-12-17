import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { aCheck, setup } from './check.command.spec-helpers';

describe('--json-out', () => {
  // A CI job wants both: the terminal for whoever reads the log, the document for the program
  // that records the run. `--reporter json` gave it only one of them.
  it('writes the run document to the file while the terminal reporter still prints', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sw-json-out-')), 'nested', 'run.json');
    const s = setup([aCheck('a'), aCheck('b', { run: () => ({ ok: false, findings: [] }) })]);
    expect(await s.run({ jsonOut: path })).toBe(1);
    expect(s.out()).toContain('▶ a — a title');
    const doc = JSON.parse(readFileSync(path, 'utf8'));
    expect(doc.version).toBe(1);
    expect(doc.results.map((r: { id: string; ok: boolean }) => [r.id, r.ok])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(doc.env).toMatchObject({ os: process.platform });
  });
});
