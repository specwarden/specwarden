import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IProcessUsage } from '../../../domain';

export const UNMEASURED: IProcessUsage = Object.freeze({ peakRssMb: null, cpuMs: null });

/**
 * Linux's clock tick, which `/proc/<pid>/stat` counts CPU time in. It is 100 on every kernel a
 * CI runner ships; reading `getconf CLK_TCK` would cost a spawn per check for a value that
 * does not vary where `/proc` exists.
 */
const TICKS_PER_SECOND = 100;

interface ISample {
  readonly ppid: number;
  readonly ticks: number;
  readonly rssKb: number;
}

/** One process, as `/proc` shows it — or `undefined` when it exited between listing and reading. */
function read(proc: string, pid: number): ISample | undefined {
  try {
    const stat = readFileSync(join(proc, String(pid), 'stat'), 'utf8');
    // The command name is in parentheses and may hold spaces or parentheses itself: the fields
    // that follow are counted from the LAST closing one.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    // After the name: state(0) ppid(1) … utime(11) stime(12) cutime(13) cstime(14).
    const ppid = Number(fields[1]);
    const ticks = Number(fields[11]) + Number(fields[12]) + Number(fields[13]) + Number(fields[14]);
    const status = readFileSync(join(proc, String(pid), 'status'), 'utf8');
    const rss = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
    return { ppid, ticks: Number.isFinite(ticks) ? ticks : 0, rssKb: rss ? Number(rss[1]) : 0 };
  } catch {
    return undefined;
  }
}

/**
 * Measures one child's whole process tree while it runs, by polling `/proc`.
 *
 * WHY POLL THE TREE. A command check is a shell that starts a tool that starts workers, and
 * the memory that matters is what they hold AT THE SAME TIME. Summing each process's own
 * high-water mark counts memory that never coexisted — a test runner recycling its workers
 * would read as several times its real peak — and measuring the whole machine charges a check
 * for whatever ran beside it. So every interval the live descendants of the root are summed,
 * and the peak is the largest sum seen.
 *
 * CPU is utime+stime of every live descendant plus what each of them has REAPED (cutime,
 * cstime): a finished grandchild's time moves into its parent's reaped total the moment it is
 * collected, so the sum never counts a process twice and does not lose one that ended
 * between samples. The largest sum seen is the answer — a lower bound by at most one interval.
 *
 * Where there is no `/proc` (Windows, macOS) both measurements are `null`. Zero would be a
 * claim; `null` says the platform could not be asked.
 */
export class ProcessTreeSampler {
  private peakKb = 0;
  private peakTicks = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly available: boolean;

  constructor(
    private readonly rootPid: number,
    private readonly proc = '/proc',
    private readonly intervalMs = 250,
  ) {
    this.available = existsSync(join(proc, String(rootPid), 'stat'));
  }

  start(): this {
    if (!this.available) return this;
    this.sample();
    this.timer = setInterval(() => this.sample(), this.intervalMs);
    this.timer.unref?.();
    return this;
  }

  /** Take one sample now. Public so a test can drive it without a clock. */
  sample(): void {
    if (!this.available) return;
    let pids: number[];
    try {
      pids = readdirSync(this.proc)
        .filter((name) => /^\d+$/.test(name))
        .map(Number);
    } catch {
      return;
    }
    const all = new Map<number, ISample>();
    for (const pid of pids) {
      const s = read(this.proc, pid);
      if (s !== undefined) all.set(pid, s);
    }
    const children = new Map<number, number[]>();
    for (const [pid, s] of all) children.set(s.ppid, [...(children.get(s.ppid) ?? []), pid]);
    let kb = 0;
    let ticks = 0;
    const stack = all.has(this.rootPid) ? [this.rootPid] : [];
    while (stack.length > 0) {
      const pid = stack.pop() as number;
      const s = all.get(pid) as ISample;
      kb += s.rssKb;
      ticks += s.ticks;
      stack.push(...(children.get(pid) ?? []));
    }
    if (kb > this.peakKb) this.peakKb = kb;
    if (ticks > this.peakTicks) this.peakTicks = ticks;
  }

  /** Stop sampling and say what the tree used. */
  stop(): IProcessUsage {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    if (!this.available) return UNMEASURED;
    return {
      peakRssMb: Math.round((this.peakKb / 1024) * 10) / 10,
      cpuMs: Math.round((this.peakTicks * 1000) / TICKS_PER_SECOND),
    };
  }
}
