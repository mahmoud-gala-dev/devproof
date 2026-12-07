import { z } from 'zod';
import { AI_OPERATIONS, AI_PROVIDERS, AiError, redactSecrets } from '@devproof/ai';
import type { AppInstance } from '../../types.js';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, notFound } from '../../errors.js';

const providerParams = z.object({ provider: z.enum(AI_PROVIDERS) });

const configBody = z.object({
  model: z.string().min(1).max(120),
  baseUrl: z.string().url().max(300).nullish(),
  /** Write-only: encrypted at rest, never returned by any endpoint. */
  apiKey: z.string().min(8).max(400).nullish(),
  enabled: z.boolean().optional(),
});

const generateBody = z.object({
  operation: z.enum(AI_OPERATIONS),
  projectId: z.string().uuid().optional(),
  data: z.string().min(1).max(200_000),
  instruction: z.string().max(2000).optional(),
  label: z.string().max(200).optional(),
  provider: z.enum(AI_PROVIDERS).optional(),
});

/** AI configuration and generation. Nothing here can approve, publish or execute. */
export async function aiRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/ai/providers',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['ai'], summary: 'Configured AI providers (never the key)' } },
    async (request) => {
      const auth = request.auth!;
      return {
        items: await app.services.ai.list(auth.organizationId),
        encryptionConfigured: Boolean(app.env.AI_ENCRYPTION_KEY),
        activeProvider: await app.services.ai.activeProvider(auth.organizationId),
      };
    },
  );

  app.put(
    '/ai/providers/:provider',
    { preHandler: requireCapability('settings:write'), schema: { tags: ['ai'], summary: 'Save a provider, its model and its key', params: providerParams, body: configBody } },
    async (request) => {
      const auth = request.auth!;
      const { provider } = request.params as z.infer<typeof providerParams>;
      const body = request.body as z.infer<typeof configBody>;
      if (!app.env.AI_ENCRYPTION_KEY && body.apiKey) {
        throw badRequest('AI_ENCRYPTION_KEY is not set on the server, so a provider key cannot be stored safely');
      }
      return app.services.ai.save(auth.organizationId, provider, body);
    },
  );

  app.post(
    '/ai/providers/:provider/test',
    { preHandler: requireCapability('settings:write'), schema: { tags: ['ai'], summary: 'Test the connection and report the exact outcome', params: providerParams } },
    async (request) => {
      const auth = request.auth!;
      const { provider } = request.params as z.infer<typeof providerParams>;
      return app.services.ai.testConnection(auth.organizationId, provider);
    },
  );

  app.get(
    '/ai/usage',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['ai'], summary: 'Token and cost usage' } },
    async (request) => {
      const auth = request.auth!;
      return app.services.ai.usage(auth.organizationId);
    },
  );

  app.get(
    '/ai/status',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['ai'], summary: 'Whether AI is on, and what that means' } },
    async (request) => {
      const auth = request.auth!;
      const active = await app.services.ai.activeProvider(auth.organizationId);
      return {
        enabled: Boolean(active),
        activeProvider: active,
        message: active
          ? 'AI is on. Generated text is always labelled and never used for approvals.'
          : 'AI is off. Analysis, testing, documentation, reports, approvals, portals and synchronization all work without it.',
      };
    },
  );

  app.post(
    '/ai/generate',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['ai'], summary: 'Run one assistant operation over provided data', body: generateBody } },
    async (request) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof generateBody>;
      try {
        const answer = await app.services.ai.run(auth.organizationId, {
          operation: body.operation,
          data: body.data,
          instruction: body.instruction,
          projectId: body.projectId ?? null,
          provider: body.provider,
          label: body.label,
        });
        return {
          ...answer,
          sections: { ...answer.sections, facts: answer.factCheck.verified },
          rejectedFacts: answer.factCheck.rejected,
          labelledAs: 'AI_GENERATED',
        };
      } catch (error) {
        if (error instanceof AiError) {
          if (error.outcome === 'NOT_CONFIGURED') throw notFound('AI is off or not configured. Everything else keeps working.');
          throw badRequest(redactSecrets(error.message));
        }
        throw error;
      }
    },
  );
}
