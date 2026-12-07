import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppInstance } from '../types.js';
import type { Capability } from '@devproof/authentication';
import { can } from '@devproof/authentication';
import { forbidden, unauthenticated } from '../errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    sessionToken: string | null;
  }
}

export function readSessionToken(request: FastifyRequest, cookieName: string): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || null;
  const cookie = request.cookies?.[cookieName];
  return cookie ?? null;
}

/** Resolve the session once per request; routes decide whether it is required. */
export function registerAuth(app: AppInstance): void {
  app.decorateRequest('auth', null);
  app.decorateRequest('sessionToken', null);
  app.addHook('onRequest', async (request) => {
    const token = readSessionToken(request, app.env.SESSION_COOKIE_NAME);
    request.sessionToken = token;
    request.auth = token ? await app.services.sessions.resolve(token) : null;
  });
}

export function requireAuth(): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.auth) throw unauthenticated();
  };
}

export function requireCapability(capability: Capability): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.auth) throw unauthenticated();
    if (!can(request.auth.role, capability)) throw forbidden();
  };
}
