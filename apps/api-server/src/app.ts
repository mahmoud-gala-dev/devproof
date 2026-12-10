import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { DatabaseHandle } from '@devproof/database';
import { createLogger } from '@devproof/logging';
import { loadEnv, type Env } from './env.js';
import type { AppInstance } from './types.js';
import { registerErrorHandler } from './errors.js';
import { registerHardening } from './plugins/hardening.js';
import { registerAuth } from './plugins/auth.js';
import { registerAgentAuth } from './plugins/agent-auth.js';
import { connectDatabase } from './plugins/database.js';
import { healthRoutes } from './routes/health.js';
import { v1Routes } from './routes/v1/index.js';
import { agentApiRoutes } from './routes/agent-api.js';
import { portalApiRoutes } from './routes/portal-api.js';
import { tourApiRoutes } from './routes/tour-api.js';

export type App = AppInstance;

export interface BuildAppOptions {
  env?: Env;
  database?: DatabaseHandle;
  logger?: boolean;
}

export interface BuiltApp {
  app: App;
  database: DatabaseHandle;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const env = options.env ?? loadEnv();
  const logger = createLogger({
    level: env.LOG_LEVEL,
    service: 'devproof-api',
    pretty: env.NODE_ENV === 'development',
  });

  const app = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: 2 * 1024 * 1024,
    disableRequestLogging: false,
  }).withTypeProvider<ZodTypeProvider>() as unknown as AppInstance;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('env', env);

  await app.register(cookie);
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.auth?.userId ?? request.ip,
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'DevProof API',
        version: '0.1.0',
        description:
          'Phase 01/02 surface: authentication, users, clients, projects, versions, jobs, activity, notifications and settings.',
      },
      servers: [{ url: '/api/v1' }],
      components: {
        securitySchemes: {
          sessionCookie: { type: 'apiKey', in: 'cookie', name: env.SESSION_COOKIE_NAME },
          bearerAuth: { type: 'http', scheme: 'bearer' },
        },
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  const database = await connectDatabase(app, options.database);
  registerAuth(app);
  registerAgentAuth(app);
  registerErrorHandler(app);
  registerHardening(app);

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-request-id', request.id);
    return payload;
  });

  await app.register(healthRoutes);
  await app.register(v1Routes, { prefix: '/api/v1' });
  await app.register(agentApiRoutes, { prefix: '/api/agent' });
  await app.register(portalApiRoutes, { prefix: '/api/portal' });
  await app.register(tourApiRoutes, { prefix: '/api/tour' });

  app.addHook('onClose', async () => {
    if (!options.database) await database.close();
  });

  return { app, database };
}
