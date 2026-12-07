import type { AppInstance } from '../types.js';

const CORRELATION_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Response hardening and request correlation. Every response carries the
 * protective headers, and every request carries a correlation id that is
 * echoed back so a client (or a log reader) can join the two.
 */
export function registerHardening(app: AppInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    const raw = request.headers['x-correlation-id'];
    const candidate = Array.isArray(raw) ? raw[0] : raw;
    const correlationId = typeof candidate === 'string' && CORRELATION_ID.test(candidate) ? candidate : request.id;
    (request as unknown as { correlationId: string }).correlationId = correlationId;
    reply.header('x-correlation-id', correlationId);
    request.log = request.log.child({ correlationId });
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('permissions-policy', 'geolocation=(), microphone=(), camera=()');
    reply.header('cross-origin-opener-policy', 'same-origin');
    if (request.url.startsWith('/api/portal')) {
      reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });

  app.addHook('onResponse', async (request, reply) => {
    const auth = (request as unknown as { auth?: { userId?: string; organizationId?: string } }).auth;
    const correlationId = (request as unknown as { correlationId?: string }).correlationId;
    request.log.info(
      {
        module: request.url.startsWith('/api/portal') ? 'portal' : request.url.startsWith('/api/agent') ? 'agent' : 'api',
        method: request.method,
        route: request.routeOptions?.url ?? request.url,
        statusCode: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
        userId: auth?.userId ?? null,
        organizationId: auth?.organizationId ?? null,
        correlationId: correlationId ?? request.id,
      },
      'request.completed',
    );
  });
}
