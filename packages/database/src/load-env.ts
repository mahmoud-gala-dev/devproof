import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repository root, resolved the same way from `src/` and from `dist/`. */
export function repositoryRootFromDatabasePackage(): string {
  return path.resolve(here, '..', '..', '..');
}

export interface EnvFileResult {
  loaded: boolean;
  path: string;
}

/**
 * Load the repository's `.env` file into `process.env`, if there is one.
 *
 * This uses Node's built-in loader, so there is no dotenv dependency. A variable
 * that is already exported wins over the file, which keeps `PORT=5000 pnpm
 * dev:api` behaving the way you would expect, and a missing file is not an
 * error: the defaults in `apps/api-server/src/env.ts` are enough to run.
 */
export function loadEnvFile(file?: string): EnvFileResult {
  const target = file ?? path.join(repositoryRootFromDatabasePackage(), '.env');
  if (!existsSync(target)) return { loaded: false, path: target };
  process.loadEnvFile(target);
  return { loaded: true, path: target };
}
