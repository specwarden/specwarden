import { createHash } from 'node:crypto';

import type { IFileSource, IVcs } from '../../../domain';

/** A glob in a check's `inputs` that matches no tracked file. */
export class EmptyInputsError extends Error {
  override readonly name = 'EmptyInputsError';
}

/**
 * The content hash of the tracked files a check's `inputs` globs match.
 *
 * WHAT IT PROMISES: two trees with the same hash hold byte-identical inputs, so a verdict
 * reached on one holds on the other. That is the whole use — a consumer reuses a
 * whole-subject verdict (a coverage floor) on any tree whose inputs did not move.
 *
 * So the hash covers the PATH as well as the content of every file, in path order: a file
 * renamed, added or removed changes it even when no byte of content did. Content is hashed as
 * the file source reads it, and the listing is the tracked tree's — an untracked file in a
 * working copy is not an input, because no other tree could hold it.
 *
 * A glob matching nothing THROWS rather than contributing nothing. A hash over an empty set
 * is the same constant on every tree, so a mistyped glob would let the verdict of one tree
 * stand for all of them — the silent-success shape every check here refuses.
 */
export function inputsHashOf(inputs: readonly string[], vcs: IVcs, files: IFileSource): string {
  const paths = new Set<string>();
  for (const glob of inputs) {
    const matched = vcs.trackedFiles(glob);
    if (matched.length === 0) {
      throw new EmptyInputsError(
        `inputs glob "${glob}" matches no tracked file — a hash over nothing is the same on every tree, so it would reuse one verdict for all of them`,
      );
    }
    for (const path of matched) paths.add(path);
  }
  const hash = createHash('sha256');
  for (const path of [...paths].sort()) {
    hash.update(path);
    hash.update('\0');
    hash.update(createHash('sha256').update(files.read(path)).digest('hex'));
    hash.update('\n');
  }
  return hash.digest('hex');
}
