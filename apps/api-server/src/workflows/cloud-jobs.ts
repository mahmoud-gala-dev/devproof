import { and, eq } from 'drizzle-orm';
import { artifacts, jobs, notifications } from '@devproof/database';
import { isCloudJobType, type CloudJobType } from '@devproof/shared-types';
import type { AppInstance } from '../types.js';
import { createDeliveryHandlers } from './delivery-handlers.js';
import { runTourGeneration } from './tour-jobs.js';
import { runTourNarration } from './narration-jobs.js';

export interface CloudJob {
  id: string;
  organizationId: string;
  projectId: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface CloudJobOutcome {
  /** BLOCKED means the job could not do its work for a reason outside it: no AI key, no scan. */
  status: 'COMPLETED' | 'FAILED' | 'BLOCKED';
  summary: string;
  result: Record<string, unknown>;
}

/**
 * Executes the server-side job types in process. A cloud job never reaches a
 * local agent, and a job that could not do its work is recorded as FAILED with
 * the reason, never as completed.
 */
export function createCloudJobRunner(app: AppInstance) {
  const handlers = createDeliveryHandlers(app);
  const stepContext = (job: CloudJob) => ({
    organizationId: job.organizationId,
    projectId: job.projectId,
    workflowId: job.id,
    step: { key: job.type, title: job.type, kind: 'GENERATE' as const, required: true, dependsOn: [], description: job.type },
  });

  const executors: Record<
    CloudJobType,
    (job: CloudJob) => Promise<{ summary: string; result: Record<string, unknown>; status?: 'BLOCKED' }>
  > = {
    async TOUR_GENERATE(job) {
      const outcome = await runTourGeneration(app, job);
      return { summary: outcome.summary, result: outcome.result, ...(outcome.status === 'BLOCKED' ? { status: 'BLOCKED' as const } : {}) };
    },
    async TOUR_NARRATE(job) {
      const outcome = await runTourNarration(app, job);
      return { summary: outcome.summary, result: outcome.result, ...(outcome.status === 'BLOCKED' ? { status: 'BLOCKED' as const } : {}) };
    },
    async DOCUMENTATION_GENERATION(job) {
      const outcome = await handlers.generate_documentation!(stepContext(job));
      if (outcome.status !== 'COMPLETED') throw new Error(outcome.error ?? 'documentation generation failed');
      return { summary: outcome.detail ?? 'documentation generated', result: { detail: outcome.detail ?? null } };
    },
    async REPORT_GENERATION(job) {
      const outcome = await handlers.generate_report!(stepContext(job));
      if (outcome.status !== 'COMPLETED') throw new Error(outcome.error ?? 'report generation failed');
      return { summary: outcome.detail ?? 'report generated', result: { detail: outcome.detail ?? null } };
    },
    async PORTAL_PUBLICATION(job) {
      const outcome = await handlers.publish_approved_content!(stepContext(job));
      // A step that waits for an approval carries its reason in detail, not error.
      if (outcome.status !== 'COMPLETED') throw new Error(outcome.error ?? outcome.detail ?? 'publication failed');
      return { summary: outcome.detail ?? 'published', result: { detail: outcome.detail ?? null } };
    },
    async AI_ANALYSIS(job) {
      const payload = job.payload as { operation: 'ANALYZE_PROJECT'; data: string; label?: string };
      const answer = await app.services.ai.run(job.organizationId, {
        operation: payload.operation,
        data: payload.data,
        label: payload.label,
        projectId: job.projectId,
      });
      return {
        summary: `AI ${payload.operation} answered by ${answer.provider}`,
        result: { provider: answer.provider, model: answer.model, costUsd: answer.costUsd ?? null, usageId: answer.usageId },
      };
    },
    async ARTIFACT_SYNC(job) {
      const rows = await app.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.organizationId, job.organizationId), eq(artifacts.projectId, job.projectId)));
      for (const row of rows) {
        await app.services.sync.record({
          organizationId: job.organizationId,
          projectId: job.projectId,
          entityType: 'ARTIFACT',
          entityId: row.id,
          direction: 'UP',
          state: 'SYNCED',
          contentHash: row.sha256,
        });
      }
      return { summary: `${rows.length} artifact(s) recorded as synced`, result: { synced: rows.length } };
    },
    async NOTIFICATION_DELIVERY(job) {
      const payload = job.payload as { title: string; body?: string; kind?: string; userId?: string };
      const [row] = await app.db
        .insert(notifications)
        .values({
          organizationId: job.organizationId,
          userId: payload.userId ?? null,
          kind: payload.kind ?? 'info',
          title: payload.title,
          body: payload.body ?? null,
          entityType: 'job',
          entityId: job.id,
        })
        .returning({ id: notifications.id });
      return { summary: `notification ${row!.id} delivered`, result: { notificationId: row!.id } };
    },
  };

  return {
    isCloud: (type: string): boolean => isCloudJobType(type),
    async execute(job: CloudJob): Promise<CloudJobOutcome> {
      const executor = isCloudJobType(job.type) ? executors[job.type] : null;
      if (!executor) {
        const failed: CloudJobOutcome = { status: 'FAILED', summary: `no server executor for ${job.type}`, result: {} };
        await this.finish(job.id, failed, 'NO_EXECUTOR');
        return failed;
      }
      let outcome: CloudJobOutcome;
      try {
        const done = await executor(job);
        outcome = { status: done.status === 'BLOCKED' ? 'BLOCKED' : 'COMPLETED', summary: done.summary, result: done.result };
        if (outcome.status === 'BLOCKED') {
          const code = typeof done.result.code === 'string' ? done.result.code : 'BLOCKED';
          await this.finish(job.id, outcome, code);
          return outcome;
        }
      } catch (error) {
        const code = (error as Error & { code?: string }).code ?? 'CLOUD_JOB_FAILED';
        outcome = { status: 'FAILED', summary: error instanceof Error ? error.message : 'cloud job failed', result: { code } };
        await this.finish(job.id, outcome, code);
        return outcome;
      }
      await this.finish(job.id, outcome, null);
      return outcome;
    },
    async finish(jobId: string, outcome: CloudJobOutcome, errorCode: string | null): Promise<void> {
      await app.db
        .update(jobs)
        .set({
          status: outcome.status,
          progress: outcome.status === 'COMPLETED' ? 100 : 0,
          completedAt: new Date(),
          errorCode,
          errorMessage: outcome.status === 'COMPLETED' ? null : outcome.summary,
          updatedAt: new Date(),
        })
        .where(eq(jobs.id, jobId));
    },
  };
}

export type CloudJobRunner = ReturnType<typeof createCloudJobRunner>;
