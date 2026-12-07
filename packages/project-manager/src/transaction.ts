import type { Database } from '@devproof/database';

/**
 * Both PostgreSQL drivers expose `transaction`, but their TypeScript signatures
 * differ, so the union type cannot call it directly. This keeps the call site
 * honest: either driver runs the callback atomically.
 */
export async function inTransaction<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  const runner = db as unknown as {
    transaction: (callback: (tx: Database) => Promise<T>) => Promise<T>;
  };
  return runner.transaction(fn);
}
