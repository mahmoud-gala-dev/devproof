import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { agentFolderSchema } from '@devproof/agent-protocol';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, notFound } from '../../errors.js';

const idParam = z.object({ id: z.string().uuid() });
const folderParams = z.object({ id: z.string().uuid(), folderId: z.string().uuid() });

const pairingCodeBody = z.object({
  label: z.string().max(120).optional(),
  ttlMinutes: z.number().int().min(1).max(120).default(15),
});

const folderBody = z.object({
  path: z.string().min(1).max(1024),
  label: z.string().max(120).optional(),
  isPrimary: z.boolean().default(false),
});

export async function agentRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/agents',
    { preHandler: requireCapability('agents:manage'), schema: { tags: ['agents'], summary: 'List paired agents' } },
    async (request) => {
      const auth = request.auth!;
      return { items: await app.services.agents.list(auth.organizationId) };
    },
  );

  app.get(
    '/agents/:id',
    { preHandler: requireCapability('agents:manage'), schema: { tags: ['agents'], summary: 'Agent detail', params: idParam } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParam>;
      const agent = await app.services.agents.get(auth.organizationId, id);
      if (!agent) throw notFound('Agent not found');
      return agent;
    },
  );

  app.post(
    '/agents/pairing-codes',
    {
      preHandler: requireCapability('agents:manage'),
      schema: { tags: ['agents'], summary: 'Create a short-lived pairing code', body: pairingCodeBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof pairingCodeBody>;
      const result = await app.services.agents.createPairingCode({
        organizationId: auth.organizationId,
        createdBy: auth.userId,
        label: body.label ?? null,
        ttlMinutes: body.ttlMinutes,
      });
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'AGENT_PAIRING_CREATED',
        entityType: 'agent',
        entityId: null,
        summary: 'Created a local agent pairing code',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send({
        code: result.code,
        expiresAt: result.expiresAt.toISOString(),
        command: `devproof-agent pair --server ${app.env.PUBLIC_API_URL ?? 'http://localhost:4000'} --code ${result.code}`,
      });
    },
  );

  app.post(
    '/agents/:id/revoke',
    { preHandler: requireCapability('agents:manage'), schema: { tags: ['agents'], summary: 'Revoke an agent', params: idParam } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParam>;
      const agent = await app.services.agents.get(auth.organizationId, id);
      if (!agent) throw notFound('Agent not found');
      await app.services.agents.revoke(auth.organizationId, id);
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'AGENT_REVOKED',
        entityType: 'agent',
        entityId: id,
        summary: `Revoked agent ${agent.name}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );

  app.post(
    '/agents/:id/folders',
    {
      preHandler: requireCapability('agents:manage'),
      schema: { tags: ['agents'], summary: 'Authorize a folder for an agent', params: idParam, body: folderBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParam>;
      const body = request.body as z.infer<typeof folderBody>;
      if (!body.path.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(body.path)) {
        throw badRequest('Use an absolute path, for example /home/you/projects/app or C:\\projects\\app');
      }
      const agent = await app.services.agents.get(auth.organizationId, id);
      if (!agent) throw notFound('Agent not found');
      const folder = await app.services.agents.addFolder({
        organizationId: auth.organizationId,
        agentId: id,
        path: body.path,
        label: body.label ?? null,
        isPrimary: body.isPrimary,
      });
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'AGENT_FOLDER_AUTHORIZED',
        entityType: 'agent',
        entityId: id,
        summary: `Authorized folder ${body.path} for agent ${agent.name}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send(agentFolderSchema.parse(folder));
    },
  );

  app.delete(
    '/agents/:id/folders/:folderId',
    {
      preHandler: requireCapability('agents:manage'),
      schema: { tags: ['agents'], summary: 'Remove an authorized folder', params: folderParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id, folderId } = request.params as z.infer<typeof folderParams>;
      await app.services.agents.removeFolder(auth.organizationId, id, folderId);
      return reply.status(204).send();
    },
  );
}
