import { and, asc, desc, eq } from 'drizzle-orm';
import { artifacts, projectVersions, testRuns, workflowSteps, workflows, type Database } from '@devproof/database';
import { getDefinition, type StepDefinition } from './definition.js';
import { planWorkflow, type StepState, type StepStatus, type WorkflowStatus } from './engine.js';

export interface StepContext {
  organizationId: string;
  projectId: string;
  workflowId: string;
  step: StepDefinition;
}

export interface StepOutcome {
  status: 'COMPLETED' | 'FAILED' | 'WAITING';
  detail?: string;
  error?: string;
}

export type StepHandler = (context: StepContext) => Promise<StepOutcome>;

export interface WorkflowView {
  id: string;
  projectId: string;
  definitionKey: string;
  status: WorkflowStatus;
  error: string | null;
  steps: Array<{ key: string; title: string; kind: string; position: number; status: StepStatus; attempts: number; detail: string | null; error: string | null; startedAt: Date | null; endedAt: Date | null }>;
  deliveryComplete: boolean;
}

export class WorkflowNotFoundError extends Error {}

/**
 * Runs the delivery workflow against stored evidence. Every step reads real rows;
 * a step with missing evidence FAILS with the reason, downstream steps are marked
 * BLOCKED, and the workflow is never marked complete while a required step is open.
 */
export class WorkflowService {
  constructor(
    private readonly db: Database,
    private readonly handlers: Record<string, StepHandler>,
  ) {}

  async create(organizationId: string, projectId: string, definitionKey = 'PROJECT_DELIVERY'): Promise<WorkflowView> {
    const definition = getDefinition(definitionKey);
    const [workflow] = await this.db
      .insert(workflows)
      .values({ organizationId, projectId, definitionKey, status: 'PENDING', currentStep: 0 })
      .returning();
    if (!workflow) throw new Error('Failed to create workflow');
    await this.db.insert(workflowSteps).values(
      definition.map((step, index) => ({
        organizationId,
        workflowId: workflow.id,
        position: index + 1,
        key: step.key,
        title: step.title,
        kind: step.kind,
        status: 'PENDING' as const,
      })),
    );
    return this.view(organizationId, workflow.id);
  }

  async list(organizationId: string, projectId: string): Promise<WorkflowView[]> {
    const rows = await this.db
      .select()
      .from(workflows)
      .where(and(eq(workflows.organizationId, organizationId), eq(workflows.projectId, projectId)))
      .orderBy(asc(workflows.createdAt));
    return Promise.all(rows.map((row) => this.view(organizationId, row.id)));
  }

  async view(organizationId: string, workflowId: string): Promise<WorkflowView> {
    const [workflow] = await this.db
      .select()
      .from(workflows)
      .where(and(eq(workflows.organizationId, organizationId), eq(workflows.id, workflowId)));
    if (!workflow) throw new WorkflowNotFoundError('Workflow not found');
    const steps = await this.db
      .select()
      .from(workflowSteps)
      .where(eq(workflowSteps.workflowId, workflowId))
      .orderBy(asc(workflowSteps.position));
    return {
      id: workflow.id,
      projectId: workflow.projectId,
      definitionKey: workflow.definitionKey,
      status: workflow.status as WorkflowStatus,
      error: workflow.error ?? null,
      deliveryComplete: workflow.status === 'COMPLETED',
      steps: steps.map((step) => ({
        key: step.key,
        title: step.title,
        kind: step.kind,
        position: step.position,
        status: step.status as StepStatus,
        attempts: step.attempts,
        detail: step.detail ?? null,
        error: step.error ?? null,
        startedAt: step.startedAt ?? null,
        endedAt: step.endedAt ?? null,
      })),
    };
  }

  /** Advance the workflow until nothing is runnable, a step waits on a human, or a step fails. */
  async run(organizationId: string, workflowId: string): Promise<WorkflowView> {
    const definition = await this.definitionFor(organizationId, workflowId);
    // BLOCKED is derived state, not evidence: clear it so a resumed run recomputes
    // which steps can actually proceed.
    await this.db
      .update(workflowSteps)
      .set({ status: 'PENDING', error: null })
      .where(and(eq(workflowSteps.workflowId, workflowId), eq(workflowSteps.status, 'BLOCKED')));
    for (let guard = 0; guard < definition.length + 2; guard += 1) {
      const current = await this.view(organizationId, workflowId);
      const plan = planWorkflow(definition, current.steps.map((step) => ({ key: step.key, status: step.status })));
      if (plan.blocked.length > 0) await this.markBlocked(organizationId, workflowId, plan.blockedReasons);
      await this.setWorkflowStatus(organizationId, workflowId, plan.status);
      if (plan.status === 'WAITING_APPROVAL' || plan.runnable.length === 0) break;
      for (const key of plan.runnable) {
        const step = definition.find((entry) => entry.key === key)!;
        const outcome = await this.execute(organizationId, current.projectId, workflowId, step);
        if (outcome.status !== 'COMPLETED') break;
      }
    }
    return this.view(organizationId, workflowId);
  }

  /** Retry one failed step, then continue the run from there. */
  async retry(organizationId: string, workflowId: string, stepKey: string): Promise<WorkflowView> {
    const [step] = await this.db
      .select()
      .from(workflowSteps)
      .where(and(eq(workflowSteps.workflowId, workflowId), eq(workflowSteps.key, stepKey)));
    if (!step) throw new WorkflowNotFoundError('Workflow step not found');
    await this.db
      .update(workflowSteps)
      .set({ status: 'PENDING', error: null, endedAt: null })
      .where(eq(workflowSteps.id, step.id));
    return this.run(organizationId, workflowId);
  }

  /**
   * An approval decision is the event a waiting run is waiting for. Clear the
   * WAITING steps of every waiting run on the project and advance them, so an
   * approved run continues on its own instead of sitting until someone presses
   * Retry on the step that asked for the approval.
   */
  async resumeWaiting(organizationId: string, projectId: string): Promise<number> {
    const rows = await this.db
      .select()
      .from(workflows)
      .where(and(eq(workflows.organizationId, organizationId), eq(workflows.projectId, projectId), eq(workflows.status, 'WAITING_APPROVAL')));
    let resumed = 0;
    for (const row of rows) {
      const waitingSteps = await this.db
        .select()
        .from(workflowSteps)
        .where(and(eq(workflowSteps.workflowId, row.id), eq(workflowSteps.status, 'WAITING')));
      if (waitingSteps.length === 0) continue;
      for (const step of waitingSteps) {
        await this.db
          .update(workflowSteps)
          .set({ status: 'PENDING', error: null, detail: null, endedAt: null })
          .where(eq(workflowSteps.id, step.id));
      }
      await this.run(organizationId, row.id);
      resumed += 1;
    }
    return resumed;
  }

  private async definitionFor(organizationId: string, workflowId: string): Promise<StepDefinition[]> {
    const [workflow] = await this.db
      .select()
      .from(workflows)
      .where(and(eq(workflows.organizationId, organizationId), eq(workflows.id, workflowId)));
    if (!workflow) throw new WorkflowNotFoundError('Workflow not found');
    return getDefinition(workflow.definitionKey);
  }

  private async execute(organizationId: string, projectId: string, workflowId: string, step: StepDefinition): Promise<StepOutcome> {
    await this.db
      .update(workflowSteps)
      .set({ status: 'RUNNING', startedAt: new Date() })
      .where(and(eq(workflowSteps.workflowId, workflowId), eq(workflowSteps.key, step.key)));
    const handler = this.handlers[step.key];
    let outcome: StepOutcome;
    if (!handler) {
      outcome = { status: 'FAILED', error: `no handler registered for ${step.key}` };
    } else {
      try {
        outcome = await handler({ organizationId, projectId, workflowId, step });
      } catch (error) {
        outcome = { status: 'FAILED', error: error instanceof Error ? error.message : 'step threw' };
      }
    }
    const status: StepStatus = outcome.status === 'WAITING' ? 'WAITING' : outcome.status;
    await this.db
      .update(workflowSteps)
      .set({
        status,
        detail: outcome.detail ?? null,
        error: outcome.error ?? null,
        endedAt: outcome.status === 'WAITING' ? null : new Date(),
      })
      .where(and(eq(workflowSteps.workflowId, workflowId), eq(workflowSteps.key, step.key)));
    return outcome;
  }

  private async markBlocked(organizationId: string, workflowId: string, reasons: Record<string, string>): Promise<void> {
    for (const [key, reason] of Object.entries(reasons)) {
      await this.db
        .update(workflowSteps)
        .set({ status: 'BLOCKED', error: reason })
        .where(and(eq(workflowSteps.workflowId, workflowId), eq(workflowSteps.key, key)));
    }
  }

  private async setWorkflowStatus(organizationId: string, workflowId: string, status: WorkflowStatus): Promise<void> {
    await this.db
      .update(workflows)
      .set({ status, error: status === 'BLOCKED' || status === 'FAILED' ? 'a required step did not complete' : null })
      .where(and(eq(workflows.organizationId, organizationId), eq(workflows.id, workflowId)));
  }
}

/** Evidence readers used by the check steps. Each one answers from stored rows only. */
export async function hasProjectVersion(db: Database, organizationId: string, projectId: string): Promise<boolean> {
  const rows = await db
    .select({ id: projectVersions.id })
    .from(projectVersions)
    .where(eq(projectVersions.projectId, projectId))
    .limit(1);
  return rows.length > 0;
}

export async function latestTestRun(db: Database, organizationId: string, projectId: string) {
  const [run] = await db
    .select()
    .from(testRuns)
    .where(and(eq(testRuns.organizationId, organizationId), eq(testRuns.projectId, projectId)))
    .orderBy(desc(testRuns.createdAt))
    .limit(1);
  return run ?? null;
}

export async function countArtifacts(db: Database, organizationId: string, projectId: string, kind: string): Promise<number> {
  const rows = await db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.projectId, projectId), eq(artifacts.kind, kind)));
  return rows.length;
}
