import { loadEnvFile } from '@devproof/database';
import { buildApp } from './app.js';

// Read the repository's .env before any configuration is parsed. A variable that
// is already exported wins over the file, and a missing file is not an error.
loadEnvFile();

const { app } = await buildApp();
const { env } = app;

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(`DevProof API listening on http://${env.HOST}:${env.PORT} (docs at /docs)`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    app.log.info(`received ${signal}, shutting down`);
    await app.close();
    process.exit(0);
  });
}
