import { realpath } from 'node:fs/promises';
import path from 'node:path';

export class PathSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PathSecurityError';
  }
}

/**
 * Resolve a user-supplied relative path inside an authorized root.
 * Rejects absolute paths, traversal, NUL bytes and anything that escapes the root
 * after symlinks are resolved. The root must already be authorized by the caller.
 */
export async function resolveInsideRoot(root: string, candidate: string): Promise<string> {
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw new PathSecurityError('path is empty');
  }
  if (candidate.includes('\0')) throw new PathSecurityError('path contains a NUL byte');
  if (path.isAbsolute(candidate)) throw new PathSecurityError('absolute paths are not accepted');

  const realRoot = await realpath(root);
  const target = path.resolve(realRoot, candidate);
  const relative = path.relative(realRoot, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new PathSecurityError('path escapes the authorized root');
  }

  let realTarget: string;
  try {
    realTarget = await realpath(target);
  } catch {
    // Not existing yet: validate the resolved parent instead.
    realTarget = path.resolve(realRoot, relative);
  }
  const realRelative = path.relative(realRoot, realTarget);
  if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
    throw new PathSecurityError('path resolves outside the authorized root');
  }
  return realTarget;
}

/** Files that are never read, uploaded or displayed, regardless of the project. */
export const SECRET_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env(\..+)?$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.pem$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.keystore$/i,
  /^\.git-credentials$/i,
  /^credentials(\.json)?$/i,
  /^\.aws$/i,
  /^\.ssh$/i,
];

export function isSecretPath(relativePath: string): boolean {
  const segments = relativePath.split(/[\\/]+/).filter(Boolean);
  const base = segments.at(-1) ?? '';
  if (segments.some((segment) => segment === '.git' || segment === 'node_modules')) return true;
  return SECRET_FILE_PATTERNS.some((pattern) => pattern.test(base));
}
