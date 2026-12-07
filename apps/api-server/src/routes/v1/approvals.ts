import { z } from 'zod';
import { inArray } from 'drizzle-orm';
import { projects } from '@devproof/database';
import { APPROVAL_OPERATIONS } from '@devproof/shared-types';
import { policyFor } from '@devproof/approvals';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound } from '../../errors.js';

const createBody = z.object({
  operation: z.enum(APPROVAL_OPERATIONS),
  description: z.string().min(3).max(2000),
  artifactIds: z.array(z.string().uuid()).max(50).default([]),
  contentHashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(50),
  requestingModule: z.string().min(2).max(80),
  ttlHours: z.number().int().min(1).max(720).default(72),
});
const decisionBody = z.object({ comment: z.string().max(2000).optional() });
const changesBody = z.object({ comment: z.string().min(3).max(2000) });
const verifyBody = z.object({ contentHashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(50) });
const approvalParams = z.object({ id: z.string().uuid() });
const listQuery = z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED']).optional() });

export async function approvalRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/approvals/policy',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['approvals'], summary: 'The permission level of every operation' } },
    async () => ({ items: APPROVAL_OPERATIONS.map((operation) => policyFor(operation)) }),
  );

  app.get(
    '/approvals',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['approvals'], summary: 'Approvals across every project, newest first', querystring: listQuery },
    },
    async (request) => {
      const auth = request.auth!;
      const { status } = request.query as z.infer<typeof listQuery>;
      const items = await app.services.approvals.list(auth.organizationId, undefined, status);
      const projectIds = [...new Set(items.map((item) => item.projectId))];
      const rows =
        projectIds.length > 0
          ? await app.db.select({ id: projects.id, name: projects.name, key: projects.key }).from(projects).where(inArray(projects.id, projectIds))
          : [];
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        items: items.map((item) => ({
          ...item,
          projectName: byId.get(item.projectId)?.name ?? 'unknown project',
          projectKey: byId.get(item.projectId)?.key ?? '',
        })),
      };
    },
  );

  app.post(
    '/projects/:id/approvals',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['approvals'], summary: 'Request approval for exact content', params: idParamSchema, body: createBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof createBody>;
      return app.services.approvals.create({
        organizationId: auth.organizationId,
        projectId: id,
        operation: body.operation,
        description: body.description,
        artifactIds: body.artifactIds,
        contentHashes: body.contentHashes,
        requestingModule: body.requestingModule,
        requestedBy: auth.userId,
        ttlHours: body.ttlHours,
      });
    },
  );

  app.get(
    '/projects/:id/approvals',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['approvals'], summary: 'Approvals for a project', params: idParamSchema, querystring: listQuery } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { status } = request.query as z.infer<typeof listQuery>;
      return { items: await app.services.approvals.list(auth.organizationId, id, status) };
    },
  );

  app.get(
    '/approvals/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['approvals'], summary: 'One approval with its history', params: approvalParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof approvalParams>;
      const approval = await app.services.approvals.get(auth.organizationId, id);
      if (!approval) throw notFound('Approval not found');
      return approval;
    },
  );

  app.post(
    '/approvals/:id/verify',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['approvals'], summary: 'Does this approval still cover this exact content?', params: approvalParams, body: verifyBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof approvalParams>;
      const { contentHashes } = request.body as z.infer<typeof verifyBody>;
      return app.services.approvals.verify(auth.organizationId, id, contentHashes);
    },
  );

  const decide = (action: 'approve' | 'reject' | 'cancel') => {
    app.post(
      `/approvals/:id/${action}`,
      { preHandler: requireCapability('projects:write'), schema: { tags: ['approvals'], summary: `${action} an approval`, params: approvalParams, body: decisionBody } },
      async (request) => {
        const auth = request.auth!;
        const { id } = request.params as z.infer<typeof approvalParams>;
        const { comment } = request.body as z.infer<typeof decisionBody>;
        try {
          const approval = await app.services.approvals[action](auth.organizationId, id, auth.userId, comment);
          // A decided approval is the event a waiting delivery run waits for.
          if (action !== 'cancel') {
            try {
              await app.services.workflows.resumeWaiting(auth.organizationId, approval.projectId);
            } catch {
              // The decision stands even when no run can be advanced from here.
            }
          }
          return approval;
        } catch (error) {
          throw notFound(error instanceof Error ? error.message : 'approval decision failed');
        }
      },
    );
  };
  decide('approve');
  decide('reject');
  decide('cancel');

  app.post(
    '/approvals/:id/request-changes',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['approvals'], summary: 'Ask for changes; the approval stays pending', params: approvalParams, body: changesBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof approvalParams>;
      const { comment } = request.body as z.infer<typeof changesBody>;
      return app.services.approvals.requestChanges(auth.organizationId, id, auth.userId, comment);
    },
  );

  app.post(
    '/approvals/expire',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['approvals'], summary: 'Mark due approvals expired (expiry never approves)' } },
    async () => ({ expired: await app.services.approvals.expireDue() }),
  );
}
