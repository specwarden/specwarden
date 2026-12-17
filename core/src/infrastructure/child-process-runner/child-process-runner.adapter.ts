import { spawn, spawnSync } from 'node:child_process';

import type { IProcessOptions, IProcessResult, IProcessRunner } from '../../domain';
import { ProcessTreeSampler } from './process-tree-sampler/process-tree-sampler.util';

/**
 * The real subprocess adapter. Synchronous (matching a plain script guard and the
 * runner's deterministic output order) and deliberately thin: it translates the
 * port's shape to `spawnSync` and back, and owns no policy — capability gating is
 * the container's job, timeouts and env are the caller's.
 */
export class ChildProcessRunner implements IProcessRunner {
  /**
   * @param cwd Where a command runs when its caller names no directory — the repository
   *   root, for the CLI. Absent, the process's own directory: a command check run from
   *   `src/` ran there, while its `paths` were verified against the root, so a command
   *   pointed at `tests/` checked the one path and ran against another.
   */
  constructor(
    private readonly cwd?: string,
    /** Where process information is read from — `/proc`, or a fixture under test. */
    private readonly proc = '/proc',
  ) {}

  run(command: string, args: readonly string[], options: IProcessOptions = {}): IProcessResult {
    const result = spawnSync(command, [...args], {
      cwd: options.cwd ?? this.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      input: options.input,
      timeout: options.timeoutSec ? options.timeoutSec * 1000 : undefined,
      encoding: 'utf8',
      // Unbounded, as the async twin is. Node's default is 1 MiB, past which it KILLS the
      // child — status null, no spawn error — and `git ls-files` in a repository of
      // ~13 000 paths writes more than that: the listing came back empty, and every
      // check that walked the tree examined nothing.
      maxBuffer: Infinity,
    });
    return {
      status: result.status,
      signal: result.signal ?? null,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      // `spawnSync` reports a failure to START here rather than through the status,
      // and the two must not be conflated — see the port. It ALSO reports a child it
      // killed on timeout here (ETIMEDOUT), which did start: a pid is what separates
      // the two, and without it a timeout read as "could not start the shell".
      spawnError: result.error && !result.pid ? result.error.message : undefined,
    };
  }

  /**
   * The non-blocking twin, so the runner can overlap two commands.
   *
   * Same contract as `run`, including the distinction between a process that failed
   * to START and one that ran and failed — here the 'error' event carries the first
   * and 'close' the second.
   *
   * It also MEASURES: the child is held here, so its whole process tree is sampled while it
   * runs (`ProcessTreeSampler`) and the result carries what it used and the signal that
   * ended it. The synchronous twin cannot — it blocks the thread a sampler would need.
   */
  runAsync(command: string, args: readonly string[], options: IProcessOptions = {}): Promise<IProcessResult> {
    return new Promise((resolve) => {
      const child = spawn(command, [...args], {
        cwd: options.cwd ?? this.cwd,
        env: options.env ? { ...process.env, ...options.env } : process.env,
      });

      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (result: IProcessResult): void => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      child.stdout?.on('data', (c: Buffer) => (stdout += c.toString('utf8')));
      child.stderr?.on('data', (c: Buffer) => (stderr += c.toString('utf8')));
      // A child that exits without reading its input breaks the pipe; that is its exit
      // status's to report, not an unhandled stream error that takes the host down.
      child.stdin?.on('error', () => {});
      // Closed even with nothing to send, as `spawnSync` does: left open, a child that
      // reads stdin until EOF waits for the timeout — or, without one, forever.
      child.stdin?.end(options.input);

      const timer = options.timeoutSec ? setTimeout(() => child.kill(), options.timeoutSec * 1000) : undefined;
      const sampler = child.pid === undefined ? undefined : new ProcessTreeSampler(child.pid, this.proc).start();

      child.on('error', (err) => {
        if (timer) clearTimeout(timer);
        sampler?.stop();
        finish({ status: null, stdout, stderr, spawnError: err.message });
      });
      child.on('close', (status, signal) => {
        if (timer) clearTimeout(timer);
        const usage = sampler?.stop();
        finish({ status, signal: signal ?? null, stdout, stderr, ...(usage === undefined ? {} : { usage }) });
      });
    });
  }
}
