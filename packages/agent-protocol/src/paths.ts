import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { isSecretPath, resolveInsideRoot } from '@devproof/security';

export class AuthorizationError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'PATH_NOT_ABSOLUTE'
      | 'PATH_OUTSIDE_AUTHORIZED_ROOTS'
      | 'PATH_TRAVERSAL'
      | 'SECRET_FILE'
      | 'NO_AUTHORIZED_ROOTS',
  ) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

async function realOrSelf(target: string): Promise<string> {
  try {
    return await realpath(target);
  } catch {
    return path.resolve(target);
  }
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * The agent may only touch paths inside folders the user authorized.
 * Absolute path in, resolved absolute path out; symlinks are resolved first so a
 * link inside an authorized folder cannot point outside it.
 */
export async function resolveAuthorizedPath(
  authorizedRoots: readonly string[],
  candidate: string,
): Promise<{ root: string; absolute: string; relative: string }> {
  if (authorizedRoots.length === 0) {
    throw new AuthorizationError('this agent has no authorized folders', 'NO_AUTHORIZED_ROOTS');
  }
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw new AuthorizationError('path is empty', 'PATH_NOT_ABSOLUTE');
  }
  if (candidate.includes('\0')) {
    throw new AuthorizationError('path contains a NUL byte', 'PATH_TRAVERSAL');
  }
  if (!path.isAbsolute(candidate)) {
    throw new AuthorizationError('the agent only accepts absolute paths', 'PATH_NOT_ABSOLUTE');
  }
  const segments = candidate.split(/[\\/]+/);
  if (segments.includes('..')) {
    throw new AuthorizationError('path traversal segments are rejected', 'PATH_TRAVERSAL');
  }

  const realCandidate = await realOrSelf(candidate);
  for (const root of authorizedRoots) {
    const realRoot = await realOrSelf(root);
    if (isInside(realRoot, realCandidate)) {
      const relative = path.relative(realRoot, realCandidate) || '.';
      return { root: realRoot, absolute: realCandidate, relative };
    }
  }
  throw new AuthorizationError('path is outside every authorized folder', 'PATH_OUTSIDE_AUTHORIZED_ROOTS');
}

/** Resolve a relative path inside an authorized root (used for reads within a known root). */
export async function resolveRelativeInRoot(root: string, relativePath: string): Promise<string> {
  const resolved = await resolveInsideRoot(root, relativePath);
  const rel = path.relative(await realOrSelf(root), resolved);
  if (isSecretPath(rel)) {
    throw new AuthorizationError(`refusing to read a secret file: ${rel}`, 'SECRET_FILE');
  }
  return resolved;
}

/** Assert a path is safe to read or upload; throws AuthorizationError otherwise. */
export function assertNotSecret(relativePath: string): void {
  if (isSecretPath(relativePath)) {
    throw new AuthorizationError(`refusing to read a secret file: ${relativePath}`, 'SECRET_FILE');
  }
}
