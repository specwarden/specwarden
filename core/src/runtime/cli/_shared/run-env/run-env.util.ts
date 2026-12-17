import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IEnvironment } from '../../../../domain';

/**
 * This engine's own version, read from the `package.json` above the running module.
 *
 * Walked up rather than imported: the module runs from `src/` under test and from `dist/`
 * when published, at different depths, and a JSON import would bundle a copy of the
 * manifest that a re-publish without a rebuild would leave stale. `null` when no manifest
 * named `specwarden` is found — an unknown version is said, never guessed.
 */
export function engineVersion(from: string = fileURLToPath(import.meta.url)): string | null {
  let dir = dirname(from);
  for (;;) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        name?: string;
        version?: string;
      };
      if (manifest.name === 'specwarden' && typeof manifest.version === 'string') return manifest.version;
    } catch {
      // No manifest here, or not one we can read: keep walking.
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * The run document's `env`: where the verdicts were reached.
 *
 * The platform and the engine are always present; the configured environment adds its name,
 * whether it is the reference, and its own fingerprint. The fingerprint is spread LAST but
 * cannot replace the fields the engine states — a consumer's `os` must not overwrite the
 * platform the engine actually ran on.
 */
export function runEnvOf(
  environment: IEnvironment | undefined,
  host: { readonly platform: string; readonly arch: string; readonly node: string },
  engine: string | null,
): Readonly<Record<string, unknown>> {
  const stated = {
    name: environment?.name ?? null,
    reference: environment?.reference ?? false,
    os: host.platform,
    arch: host.arch,
    node: host.node,
    engine,
  };
  return { ...(environment?.fingerprint?.() ?? {}), ...stated };
}
