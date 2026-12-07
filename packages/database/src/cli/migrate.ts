import { createDatabase, defaultDatabaseUrl } from '../client.js';
import { runMigrations } from '../migrate.js';

const url = process.env.DATABASE_URL ?? defaultDatabaseUrl();

const handle = await createDatabase({ url });
try {
  await runMigrations(handle);
  console.log(`migrations applied to ${url}`);
} finally {
  await handle.close();
}
