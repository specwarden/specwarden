import { describe, expect, it } from 'vitest';

import { InMemoryFileSource } from '../../../infrastructure';

import { EmptyInputsError, inputsHashOf } from './inputs-hash.util';
import { vcsWith } from '../check-runner/check-runner.service.spec-helpers';

/** A tracked tree: the vcs lists by glob prefix, the file source holds the bytes. */
function tree(files: Record<string, string>) {
  const source = new InMemoryFileSource(files);
  const vcs = {
    ...vcsWith([]),
    trackedFiles: (glob?: string) => {
      const prefix = (glob ?? '').replace(/\*.*$/, '');
      return Object.keys(files).filter((path) => path.startsWith(prefix));
    },
  };
  return { source, vcs };
}

describe('inputsHashOf', () => {
  it('is the same for the same paths and bytes, whatever order the globs list them in', () => {
    const a = tree({ 'cov/a.json': '1', 'cov/b.json': '2', 'src/x.ts': 'x' });
    const b = tree({ 'cov/b.json': '2', 'cov/a.json': '1', 'src/x.ts': 'other' });
    expect(inputsHashOf(['cov/**'], a.vcs, a.source)).toBe(inputsHashOf(['cov/**'], b.vcs, b.source));
    expect(inputsHashOf(['cov/b*', 'cov/a*'], a.vcs, a.source)).toBe(inputsHashOf(['cov/**'], a.vcs, a.source));
  });

  it('moves when a byte of an input moves, and when an input is renamed with the same bytes', () => {
    const base = tree({ 'cov/a.json': '1' });
    const edited = tree({ 'cov/a.json': '2' });
    const renamed = tree({ 'cov/z.json': '1' });
    const h = inputsHashOf(['cov/**'], base.vcs, base.source);
    expect(inputsHashOf(['cov/**'], edited.vcs, edited.source)).not.toBe(h);
    expect(inputsHashOf(['cov/**'], renamed.vcs, renamed.source)).not.toBe(h);
  });

  it('refuses a glob that matches nothing — a hash over nothing would match every tree', () => {
    const t = tree({ 'cov/a.json': '1' });
    expect(() => inputsHashOf(['cov/**', 'reports/**'], t.vcs, t.source)).toThrow(EmptyInputsError);
    expect(() => inputsHashOf(['reports/**'], t.vcs, t.source)).toThrow(/"reports\/\*\*" matches no tracked file/);
  });
});
