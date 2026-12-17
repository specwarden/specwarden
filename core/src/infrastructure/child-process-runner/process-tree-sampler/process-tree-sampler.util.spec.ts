import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ProcessTreeSampler } from './process-tree-sampler.util';

/** A fixture `/proc`: each process with its parent, CPU ticks (utime, stime, cutime, cstime) and RSS. */
function fakeProc() {
  const root = mkdtempSync(join(tmpdir(), 'sw-proc-'));
  const put = (pid: number, ppid: number, rssKb: number, [ut, st, cut, cst]: number[], name = 'node') => {
    mkdirSync(join(root, String(pid)), { recursive: true });
    // pid (comm) state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime …
    writeFileSync(
      join(root, String(pid), 'stat'),
      `${pid} (${name}) S ${ppid} 1 1 0 -1 0 0 0 0 0 ${ut} ${st} ${cut} ${cst} 20 0 1 0`,
    );
    writeFileSync(join(root, String(pid), 'status'), `Name:\t${name}\nVmRSS:\t   ${rssKb} kB\n`);
  };
  const gone = (pid: number) => rmSync(join(root, String(pid)), { recursive: true, force: true });
  return { root, put, gone };
}

describe('ProcessTreeSampler', () => {
  it('sums the live tree of the root only — not its parent, not a stranger', () => {
    const p = fakeProc();
    p.put(1, 0, 900_000, [0, 0, 0, 0]); // init, not ours
    p.put(10, 1, 1024, [10, 0, 0, 0]); // the shell we spawned
    p.put(11, 10, 2048, [50, 10, 0, 0]); // the tool
    p.put(12, 11, 4096, [100, 20, 0, 0]); // a worker
    p.put(99, 1, 500_000, [999, 0, 0, 0], 'stranger (with) parens');
    const s = new ProcessTreeSampler(10, p.root);
    s.sample();
    expect(s.stop()).toEqual({ peakRssMb: 7, cpuMs: 1900 });
  });

  it('keeps the largest COEXISTING sum: a recycled worker does not add its old peak to its successor', () => {
    const p = fakeProc();
    p.put(10, 1, 1024, [0, 0, 0, 0]);
    p.put(11, 10, 3072, [100, 0, 0, 0]);
    const s = new ProcessTreeSampler(10, p.root);
    s.sample(); // 4 MB
    p.gone(11);
    p.put(10, 1, 1024, [0, 0, 100, 0]); // the parent reaped worker 11: its 100 ticks move to cutime
    p.put(12, 10, 2048, [30, 0, 0, 0]);
    s.sample(); // 3 MB live, 130 ticks
    expect(s.stop()).toEqual({ peakRssMb: 4, cpuMs: 1300 });
  });

  it('reports null, not zero, where the root has no /proc entry to read', () => {
    const s = new ProcessTreeSampler(4242, fakeProc().root).start();
    expect(s.stop()).toEqual({ peakRssMb: null, cpuMs: null });
  });

  it('survives a process that exits between the listing and the read', () => {
    const p = fakeProc();
    p.put(10, 1, 1024, [0, 0, 0, 0]);
    mkdirSync(join(p.root, '11')); // listed, but its files are already gone
    const s = new ProcessTreeSampler(10, p.root);
    s.sample();
    expect(s.stop()).toEqual({ peakRssMb: 1, cpuMs: 0 });
  });
});
