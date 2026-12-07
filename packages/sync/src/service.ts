import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { artifacts, syncConflicts, syncRecords } from '@devproof/database';
import type { ConflictResolution, SyncDirection, SyncState } from './types.js';

export interface SyncRecordInput {
  organizationId: string;
  projectId?: string | null;
  entityType: 'ARTIFACT' | 'JOB';
  entityId: string;
  direction: SyncDirection;
  state: SyncState;
  contentHash?: string | null;
  error?: string | null;
}

export interface SyncStatus {
  projectId: string;
  artifacts: number;
  synced: number;
  pending: number;
  failed: number;
  conflictsOpen: number;
  lastSyncAt: string | null;
  /** True only when at least one artifact has been synchronized for this project. */
  hasSynced: boolean;
}

export class SyncService {
  constructor(private readonly db: Database) {}

  /**
   * Append one sync event. History is append-only on purpose: the story of a
   * failed attempt survives the retry that fixed it.
   */
  async record(input: SyncRecordInput): Promise<{ id: string }> {
    const [row] = await this.db
      .insert(syncRecords)
      .values({
        organizationId: input.organizationId,
        projectId: input.projectId ?? null,
        entityType: input.entityType,
        entityId: input.entityId,
        direction: input.direction,
        state: input.state,
        contentHash: input.contentHash ?? null,
        error: input.error ?? null,
        attempts: 1,
        lastAttemptAt: new Date(),
      })
      .returning({ id: syncRecords.id });
    return row!;
  }

  async history(organizationId: string, projectId: string | undefined, limit: number) {
    const where = projectId
      ? and(eq(syncRecords.organizationId, organizationId), eq(syncRecords.projectId, projectId))
      : eq(syncRecords.organizationId, organizationId);
    const rows = await this.db.select().from(syncRecords).where(where).orderBy(desc(syncRecords.createdAt)).limit(limit);
    return rows.map((row) => ({
      id: row.id,
      entityType: row.entityType,
      entityId: row.entityId,
      direction: row.direction,
      state: row.state,
      contentHash: row.contentHash,
      attempts: row.attempts,
      error: row.error,
      at: row.createdAt,
    }));
  }

  async status(organizationId: string, projectId: string): Promise<SyncStatus> {
    const [artifactCount] = await this.db
      .select({ count: sql<number>`count(*)::int`, latest: sql<string | null>`max(${artifacts.createdAt})::text` })
      .from(artifacts)
      .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.projectId, projectId)));
    const stateRows = await this.db
      .select({ state: syncRecords.state, count: sql<number>`count(*)::int` })
      .from(syncRecords)
      .where(and(eq(syncRecords.organizationId, organizationId), eq(syncRecords.projectId, projectId)))
      .groupBy(syncRecords.state);
    const [conflictCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(syncConflicts)
      .where(and(eq(syncConflicts.organizationId, organizationId), eq(syncConflicts.projectId, projectId), eq(syncConflicts.state, 'OPEN')));
    const byState = new Map(stateRows.map((row) => [row.state, row.count]));
    const synced = byState.get('SYNCED') ?? 0;
    return {
      projectId,
      artifacts: artifactCount?.count ?? 0,
      synced,
      pending: byState.get('PENDING') ?? 0,
      failed: byState.get('FAILED') ?? 0,
      conflictsOpen: conflictCount?.count ?? 0,
      lastSyncAt: artifactCount?.latest ?? null,
      hasSynced: synced > 0,
    };
  }

  async openConflict(input: {
    organizationId: string;
    projectId: string;
    entityType: 'ARTIFACT' | 'JOB';
    entityId: string;
    externalKey: string;
    localHash: string;
    cloudHash: string;
    localVersion: number;
    cloudVersion: number;
    reason: string;
  }): Promise<{ id: string }> {
    // One open conflict per artifact: a retry of the same rejected push must not
    // create a second row for the same disagreement.
    const [existing] = await this.db
      .select({ id: syncConflicts.id })
      .from(syncConflicts)
      .where(and(eq(syncConflicts.organizationId, input.organizationId), eq(syncConflicts.entityId, input.entityId), eq(syncConflicts.state, 'OPEN')))
      .limit(1);
    if (existing) return existing;
    const [row] = await this.db
      .insert(syncConflicts)
      .values({
        organizationId: input.organizationId,
        projectId: input.projectId,
        entityType: input.entityType,
        entityId: input.entityId,
        externalKey: input.externalKey,
        localHash: input.localHash,
        cloudHash: input.cloudHash,
        localVersion: input.localVersion,
        cloudVersion: input.cloudVersion,
        reason: input.reason,
        state: 'OPEN',
      })
      .returning({ id: syncConflicts.id });
    return row!;
  }

  async listConflicts(organizationId: string, projectId: string | undefined, state: 'OPEN' | 'RESOLVED' | undefined) {
    const filters = [eq(syncConflicts.organizationId, organizationId)];
    if (projectId) filters.push(eq(syncConflicts.projectId, projectId));
    if (state) filters.push(eq(syncConflicts.state, state));
    const rows = await this.db.select().from(syncConflicts).where(and(...filters)).orderBy(desc(syncConflicts.createdAt)).limit(100);
    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      entityType: row.entityType,
      entityId: row.entityId,
      externalKey: row.externalKey,
      localHash: row.localHash,
      cloudHash: row.cloudHash,
      localVersion: row.localVersion,
      cloudVersion: row.cloudVersion,
      reason: row.reason,
      state: row.state,
      resolution: row.resolution,
      note: row.note,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
    }));
  }

  /**
   * Record a decision. KEEP_LOCAL does not overwrite anything by itself: the
   * artifact keeps its bytes and the caller must push again naming this conflict,
   * which is the only path that replaces stored content.
   */
  async resolveConflict(input: {
    organizationId: string;
    conflictId: string;
    resolution: ConflictResolution;
    resolvedBy: string | null;
    note?: string | null;
  }): Promise<{ id: string; resolution: ConflictResolution; nextAction: 'RE_PUSH_WITH_CONFLICT' | 'NONE' } | null> {
    const [row] = await this.db
      .select()
      .from(syncConflicts)
      .where(and(eq(syncConflicts.id, input.conflictId), eq(syncConflicts.organizationId, input.organizationId)))
      .limit(1);
    if (!row) return null;
    await this.db
      .update(syncConflicts)
      .set({ state: 'RESOLVED', resolution: input.resolution, resolvedBy: input.resolvedBy, resolvedAt: new Date(), note: input.note ?? null })
      .where(eq(syncConflicts.id, input.conflictId));
    return {
      id: input.conflictId,
      resolution: input.resolution,
      nextAction: input.resolution === 'KEEP_LOCAL' ? 'RE_PUSH_WITH_CONFLICT' : 'NONE',
    };
  }
}
