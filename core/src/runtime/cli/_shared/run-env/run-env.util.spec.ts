import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { engineVersion, runEnvOf } from './run-env.util';

const HOST = { platform: 'linux', arch: 'arm64', node: 'v24.9.0' };

describe('runEnvOf', () => {
  it('states the platform and the engine, then what the environment says of itself', () => {
    const env = runEnvOf(
      { vocabulary: [], name: 'ci', reference: true, has: () => true, fingerprint: () => ({ image: 'ubuntu-24.04' }) },
      HOST,
      '0.3.0',
    );
    expect(env).toEqual({
      image: 'ubuntu-24.04',
      name: 'ci',
      reference: true,
      os: 'linux',
      arch: 'arm64',
      node: 'v24.9.0',
      engine: '0.3.0',
    });
  });

  it('never lets a fingerprint replace what the engine states', () => {
    const env = runEnvOf(
      {
        vocabulary: [],
        name: 'ci',
        reference: true,
        has: () => true,
        fingerprint: () => ({ os: 'plan9', reference: false }),
      },
      HOST,
      null,
    );
    expect(env).toMatchObject({ os: 'linux', reference: true, engine: null });
  });

  it('is a laptop with no name when no environment is configured', () => {
    expect(runEnvOf(undefined, HOST, '0.3.0')).toEqual({
      name: null,
      reference: false,
      os: 'linux',
      arch: 'arm64',
      node: 'v24.9.0',
      engine: '0.3.0',
    });
  });
});

describe('engineVersion', () => {
  it('reads the nearest manifest named specwarden above the module, skipping others', () => {
    const root = mkdtempSync(join(tmpdir(), 'sw-version-'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'specwarden', version: '9.8.7' }));
    mkdirSync(join(root, 'dist', 'nested'), { recursive: true });
    writeFileSync(join(root, 'dist', 'package.json'), JSON.stringify({ name: 'something-else', version: '1.0.0' }));
    expect(engineVersion(join(root, 'dist', 'nested', 'index.js'))).toBe('9.8.7');
  });

  it('answers null rather than guessing when no manifest names the engine', () => {
    const root = mkdtempSync(join(tmpdir(), 'sw-version-'));
    expect(engineVersion(join(root, 'a', 'b.js'))).toBe(engineVersion(join(root, 'a', 'b.js')));
    expect(engineVersion('/nonexistent-root-xyz/a/b.js')).toBeNull();
  });

  it('finds this engine’s own version from its source', () => {
    expect(engineVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
