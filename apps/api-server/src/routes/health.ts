import type { AppInstance } from '../types.js';

export async function healthRoutes(app: AppInstance): Promise<void> {
  app.get('/health', async () => {
    let database: 'ok' | 'error' = 'ok';
    try {
      await app.db.execute('select 1' as never);
    } catch {
      database = 'error';
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      version: '0.1.0',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  });
}
