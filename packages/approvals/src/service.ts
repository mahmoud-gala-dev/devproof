import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { approvalEvents, approvals } from '@devproof/database';
import type { ApprovalOperation, RiskLevel } from '@devproof/shared-types';
import { policyFor } from './policy.js';
import { verifyApproval, type VerifyOutcome } from './verify.js';

export interface ApprovalView {
  id: string;
  projectId: string;
  operation: string;
  description: string;
  /** What the request is about, e.g. which tour version and whether it includes a recording. */
  requestedChanges: Record<string, unknown>;
  status: string;
  riskLevel: string;
  requestingModule: string;
  artifactIds: string[];
  contentHashes: string[];
  expiresAt: string;
  decidedAt: string | null;
  reviewComment: string | null;
  createdAt: string;
  events: Array<{ action: string; comment: string | null; at: string }>;
}

export type VerifyResult =
  | { valid: true; approvalId: string }
  | { valid: false; reason: 'NOT_FOUND' | 'NOT_APPROVED' | 'EXPIRED' | 'CONTENT_CHANGED' | 'NO_HASHES'; detail: string };

export class ApprovalService {
  constructor(private readonly db: Database) {}

  async create(input: {
    organizationId: string;
    projectId: string;
    operation: ApprovalOperation;
    description: string;
    requestedChanges?: Record<string, unknown>;
    artifactIds?: string[];
    contentHashes: string[];
    requestingModule: string;
    requestedBy?: string | null;
    ttlHours?: number;
    riskLevel?: RiskLevel;
  }): Promise<ApprovalView> {
    const policy = policyFor(input.operation);
    const expiresAt = new Date(Date.now() + (input.ttlHours ?? 72) * 3600_000);
    const [row] = await this.db
      .insert(approvals)
      .values({
        organizationId: input.organizationId,
        projectId: input.projectId,
        operation: input.operation,
        description: input.description,
        requestedChanges: input.requestedChanges ?? {},
        artifactIds: input.artifactIds ?? [],
        contentHashes: input.contentHashes,
        riskLevel: input.riskLevel ?? policy.risk,
        requestingModule: input.requestingModule,
        requestedBy: input.requestedBy ?? null,
        expiresAt,
        status: 'PENDING',
      })
      .returning();
    await this.db.insert(approvalEvents).values({ approvalId: row!.id, actorUserId: input.requestedBy ?? null, action: 'CREATED', comment: input.description });
    return (await this.get(input.organizationId, row!.id))!;
  }

  async get(organizationId: string, id: string): Promise<ApprovalView | null> {
    const [row] = await this.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.id, id), eq(approvals.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const events = await this.db
      .select()
      .from(approvalEvents)
      .where(eq(approvalEvents.approvalId, id))
      .orderBy(desc(approvalEvents.createdAt));
    return {
      id: row.id,
      projectId: row.projectId,
      operation: row.operation,
      description: row.description,
      requestedChanges: row.requestedChanges,
      status: row.status,
      riskLevel: row.riskLevel,
      requestingModule: row.requestingModule,
      artifactIds: row.artifactIds,
      contentHashes: row.contentHashes,
      expiresAt: row.expiresAt.toISOString(),
      decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
      reviewComment: row.reviewComment,
      createdAt: row.createdAt.toISOString(),
      events: events.map((event) => ({ action: event.action, comment: event.comment, at: event.createdAt.toISOString() })),
    };
  }

  async list(organizationId: string, projectId?: string, status?: string): Promise<ApprovalView[]> {
    const rows = await this.db
      .select()
      .from(approvals)
      .where(
        projectId
          ? and(eq(approvals.organizationId, organizationId), eq(approvals.projectId, projectId))
          : eq(approvals.organizationId, organizationId),
      )
      .orderBy(desc(approvals.createdAt))
      .limit(100);
    const filtered = status ? rows.filter((row) => row.status === status) : rows;
    const out: ApprovalView[] = [];
    for (const row of filtered) out.push((await this.get(organizationId, row.id))!);
    return out;
  }

  private async decide(input: {
    organizationId: string;
    id: string;
    actorUserId: string | null;
    action: 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'CHANGES_REQUESTED';
    comment?: string | null;
  }): Promise<ApprovalView> {
    const current = await this.get(input.organizationId, input.id);
    if (!current) throw new Error('approval not found');
    if (current.status !== 'PENDING') throw new Error(`approval is already ${current.status}`);
    const now = new Date();
    if (new Date(current.expiresAt).getTime() <= now.getTime()) {
      await this.db.update(approvals).set({ status: 'EXPIRED', updatedAt: now }).where(eq(approvals.id, input.id));
      await this.db.insert(approvalEvents).values({ approvalId: input.id, actorUserId: input.actorUserId, action: 'EXPIRED', comment: 'expired before a decision' });
      throw new Error('approval expired; a timeout is never an approval');
    }
    const status = input.action === 'CHANGES_REQUESTED' ? 'PENDING' : input.action;
    await this.db
      .update(approvals)
      .set({
        status,
        reviewedBy: input.actorUserId,
        reviewComment: input.comment ?? null,
        decidedAt: input.action === 'CHANGES_REQUESTED' ? null : now,
        updatedAt: now,
      })
      .where(eq(approvals.id, input.id));
    await this.db.insert(approvalEvents).values({ approvalId: input.id, actorUserId: input.actorUserId, action: input.action, comment: input.comment ?? null });
    return (await this.get(input.organizationId, input.id))!;
  }

  approve(organizationId: string, id: string, actorUserId: string | null, comment?: string) {
    return this.decide({ organizationId, id, actorUserId, action: 'APPROVED', comment });
  }
  reject(organizationId: string, id: string, actorUserId: string | null, comment?: string) {
    return this.decide({ organizationId, id, actorUserId, action: 'REJECTED', comment });
  }
  cancel(organizationId: string, id: string, actorUserId: string | null, comment?: string) {
    return this.decide({ organizationId, id, actorUserId, action: 'CANCELLED', comment });
  }
  requestChanges(organizationId: string, id: string, actorUserId: string | null, comment: string) {
    return this.decide({ organizationId, id, actorUserId, action: 'CHANGES_REQUESTED', comment });
  }

  /** Mark every pending approval past its expiry as EXPIRED. Expiry never approves. */
  async expireDue(): Promise<number> {
    const pending = await this.db.select().from(approvals).where(eq(approvals.status, 'PENDING'));
    const now = Date.now();
    const due = pending.filter((row) => row.expiresAt.getTime() <= now);
    if (due.length === 0) return 0;
    await this.db.update(approvals).set({ status: 'EXPIRED', updatedAt: new Date() }).where(inArray(approvals.id, due.map((row) => row.id)));
    for (const row of due) {
      await this.db.insert(approvalEvents).values({ approvalId: row.id, action: 'EXPIRED', comment: 'expired without a decision' });
    }
    return due.length;
  }

  /** An approval covers exact content: a changed hash voids it. */
  async verify(organizationId: string, id: string, currentHashes: string[]): Promise<VerifyOutcome> {
    const approval = await this.get(organizationId, id);
    return verifyApproval(
      approval ? { id: approval.id, status: approval.status, contentHashes: approval.contentHashes, expiresAt: approval.expiresAt } : null,
      currentHashes,
    );
  }
}
