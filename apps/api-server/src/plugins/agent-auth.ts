import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AgentIdentity } from '@devproof/agent-control';
import type { AppInstance } from '../types.js';
import { unauthenticated } from '../errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    agent: AgentIdentity | null;
  }
}

export function registerAgentAuth(app: AppInstance): void {
  app.decorateRequest('agent', null);
}

/**
 * Agent routes authenticate with a bearer credential issued at pairing time.
 * A human session cookie is never accepted here, and an agent credential is
 * never accepted on human routes.
 */
export function requireAgent(): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthenticated('Agent credential required');
    const identity = await request.server.services.agents.authenticate(header.slice(7).trim());
    if (!identity) throw unauthenticated('Invalid or revoked agent credential');
    request.agent = identity;
  };
}
