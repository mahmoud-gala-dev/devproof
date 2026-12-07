import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { DatabaseHandle } from './client.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Resolve the migrations folder for both `src/` (tsx) and `dist/` (compiled) runs. */
export function migrationsFolder(): string {
  return path.resolve(here, '..', 'migrations');
}

export async function runMigrations(handle: DatabaseHandle): Promise<void> {
  const folder = migrationsFolder();
  if (handle.dialect === 'pglite') {
    await migratePglite(handle.db as never, { migrationsFolder: folder });
  } else {
    await migratePg(handle.db as never, { migrationsFolder: folder });
  }
}
