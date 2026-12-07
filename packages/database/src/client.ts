import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type Schema = typeof schema;
/**
 * The public database type. Both drivers expose the same drizzle query builder for
 * the operations DevProof uses, but their generic signatures differ, so the
 * embedded driver is adapted to this type once, here, instead of at every call
 * site.
 */
export type Database = NodePgDatabase<Schema>;
export type EmbeddedDatabase = PgliteDatabase<Schema>;

export interface DatabaseHandle {
  db: Database;
  dialect: 'pglite' | 'postgres';
  /** Run a statement without drizzle, for health checks and migrations bookkeeping. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repository root, resolved the same way from `src/` and from `dist/`. */
export function repositoryRoot(): string {
  return path.resolve(here, '..', '..', '..');
}

/** Default embedded database location when DATABASE_URL is not set. */
export function defaultDatabaseUrl(): string {
  return `pglite://${path.join(repositoryRoot(), 'data', 'pg')}`;
}

export interface DatabaseOptions {
  url: string;
  /** PGlite only: in-memory instances are used by tests. */
  memory?: boolean;
}

/**
 * One entry point for both PostgreSQL-compatible targets:
 *  - `pglite://<path>` embedded engine (local development, tests, offline demos)
 *  - `postgres://...` a real server (cloud deployment)
 * The schema and every query are identical for both.
 */
export async function createDatabase(options: DatabaseOptions): Promise<DatabaseHandle> {
  const { url } = options;
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new Pool({ connectionString: url, max: 10 });
    const db = drizzlePg(pool, { schema });
    return {
      db,
      dialect: 'postgres',
      async ping() {
        await pool.query('select 1');
      },
      async close() {
        await pool.end();
      },
    };
  }

  const rawDataDir = options.memory ? undefined : url.replace(/^pglite:\/\//, '');
  // A relative pglite path is resolved from the repository root, not from the
  // current working directory, so `pnpm db:migrate` and `pnpm dev:api` always
  // open the same database even though they run from different folders.
  const dataDir = rawDataDir ? path.resolve(repositoryRoot(), rawDataDir) : undefined;
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzlePglite(client, { schema }) as unknown as Database;
  return {
    db,
    dialect: 'pglite',
    async ping() {
      await client.query('select 1');
    },
    async close() {
      await client.close();
    },
  };
}
