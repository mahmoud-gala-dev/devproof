import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { agentFolders, agentPairings, agents } from '@devproof/database';
import { createOpaqueToken, createPairingCode, hashToken, normalizePairingCode, safeEqualHex } from '@devproof/security';
import { SqlJobQueue, type JobQueue } from '@devproof/job-engine';
import type { AgentFolder, AgentView, ClaimedJob, Heartbeat, JobResult, PairRequest, PairResponse } from '@devproof/agent-protocol';
import type { AgentStatus } from '@devproof/shared-types';

/** An agent that has not sent a heartbeat within this window is shown as offline. */
export const AGENT_ONLINE_WINDOW_SECONDS = 90;
export const PAIRING_CODE_TTL_MINUTES = 15;
export const HEARTBEAT_INTERVAL_SECONDS = 20;

export class AgentPairingError extends Error {
  constructor(
    message: string,
    readonly code: 'INVALID_CODE' | 'CODE_EXPIRED' | 'CODE_USED',
  ) {
    super(message);
    this.name = 'AgentPairingError';
  }
}

export interface AgentIdentity {
  agentId: string;
  organizationId: string;
}

export class AgentService {
  private readonly queue: JobQueue;

  constructor(private readonly db: Database, queue?: JobQueue) {
    this.queue = queue ?? new SqlJobQueue(db);
  }

  async createPairingCode(input: {
    organizationId: string;
    createdBy: string;
    label?: string | null;
    ttlMinutes?: number;
  }): Promise<{ code: string; expiresAt: Date }> {
    const code = createPairingCode(8);
    const expiresAt = new Date(Date.now() + (input.ttlMinutes ?? PAIRING_CODE_TTL_MINUTES) * 60_000);
    await this.db.insert(agentPairings).values({
      organizationId: input.organizationId,
      codeHash: hashToken(normalizePairingCode(code)),
      createdBy: input.createdBy,
      expiresAt,
    });
    return { code, expiresAt };
  }

  /**
   * Exchange a short-lived pairing code for a long-lived agent credential.
   * The code is single use: it is marked used inside the same transaction that
   * creates the agent, so two agents cannot pair with one code.
   */
  async pair(request: PairRequest): Promise<PairResponse> {
    const codeHash = hashToken(normalizePairingCode(request.code));
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(agentPairings)
        .where(eq(agentPairings.codeHash, codeHash))
        .limit(1)
        .for('update');
      if (!row) throw new AgentPairingError('pairing code not found', 'INVALID_CODE');
      if (row.consumedAt) throw new AgentPairingError('pairing code already used', 'CODE_USED');
      if (row.expiresAt.getTime() < Date.now()) throw new AgentPairingError('pairing code expired', 'CODE_EXPIRED');

      const token = createOpaqueToken(32);
      const [agent] = await tx
        .insert(agents)
        .values({
          organizationId: row.organizationId,
          name: request.name,
          os: request.platform,
          status: 'ONLINE',
          tokenHash: hashToken(token),
          version: request.version,
          pairedAt: new Date(),
          lastSeenAt: new Date(),
        })
        .returning();
      if (!agent) throw new Error('failed to create agent');

      await tx
        .update(agentPairings)
        .set({ consumedAt: new Date(), agentId: agent.id })
        .where(eq(agentPairings.id, row.id));

      return {
        agentId: agent.id,
        organizationId: agent.organizationId,
        agentToken: token,
        heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
      };
    });
  }

  /** Resolve an agent credential. A revoked agent authenticates to nothing. */
  async authenticate(token: string): Promise<AgentIdentity | null> {
    if (!token) return null;
    const hash = hashToken(token);
    const [row] = await this.db.select().from(agents).where(eq(agents.tokenHash, hash)).limit(1);
    if (!row) return null;
    if (!safeEqualHex(row.tokenHash, hash)) return null;
    if (row.revokedAt) return null;
    return { agentId: row.id, organizationId: row.organizationId };
  }

  async heartbeat(
    identity: AgentIdentity,
    beat: Heartbeat,
  ): Promise<{ revoked: boolean; serverTime: string; nextHeartbeatSeconds: number }> {
    const [row] = await this.db.select().from(agents).where(eq(agents.id, identity.agentId)).limit(1);
    if (!row) return { revoked: true, serverTime: new Date().toISOString(), nextHeartbeatSeconds: HEARTBEAT_INTERVAL_SECONDS };
    const revoked = Boolean(row.revokedAt);
    if (!revoked) {
      await this.db
        .update(agents)
        .set({
          status: beat.status === 'ONLINE' ? 'ONLINE' : beat.status,
          lastSeenAt: new Date(),
          version: beat.version ?? row.version,
        })
        .where(eq(agents.id, identity.agentId));
    }
    return { revoked, serverTime: new Date().toISOString(), nextHeartbeatSeconds: HEARTBEAT_INTERVAL_SECONDS };
  }

  async list(organizationId: string): Promise<AgentView[]> {
    const rows = await this.db
      .select()
      .from(agents)
      .where(eq(agents.organizationId, organizationId))
      .orderBy(desc(agents.createdAt));
    const folderRows = await this.db.select().from(agentFolders).where(eq(agentFolders.organizationId, organizationId));
    return rows.map((row) => this.toView(row, folderRows.filter((folder) => folder.agentId === row.id)));
  }

  async get(organizationId: string, agentId: string): Promise<AgentView | null> {
    const [row] = await this.db
      .select()
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const folders = await this.db.select().from(agentFolders).where(eq(agentFolders.agentId, agentId));
    return this.toView(row, folders);
  }

  async revoke(organizationId: string, agentId: string): Promise<void> {
    await this.db
      .update(agents)
      .set({ status: 'REVOKED', revokedAt: new Date() })
      .where(and(eq(agents.id, agentId), eq(agents.organizationId, organizationId)));
  }

  async addFolder(input: {
    organizationId: string;
    agentId: string;
    path: string;
    label?: string | null;
    isPrimary?: boolean;
  }): Promise<AgentFolder> {
    const [row] = await this.db
      .insert(agentFolders)
      .values({
        organizationId: input.organizationId,
        agentId: input.agentId,
        path: input.path,
        label: input.label ?? null,
        isPrimary: input.isPrimary ?? false,
      })
      .returning();
    if (!row) throw new Error('failed to add folder');
    return { id: row.id, path: row.path, label: row.label, isPrimary: row.isPrimary };
  }

  async removeFolder(organizationId: string, agentId: string, folderId: string): Promise<void> {
    await this.db
      .delete(agentFolders)
      .where(
        and(eq(agentFolders.id, folderId), eq(agentFolders.agentId, agentId), eq(agentFolders.organizationId, organizationId)),
      );
  }

  async listFolders(agentId: string): Promise<AgentFolder[]> {
    const rows = await this.db.select().from(agentFolders).where(eq(agentFolders.agentId, agentId));
    return rows.map((row) => ({ id: row.id, path: row.path, label: row.label, isPrimary: row.isPrimary }));
  }

  /** Claim the next queued job for this agent's organization. */
  async claimJob(identity: AgentIdentity): Promise<ClaimedJob | null> {
    const job = await this.queue.claimNext(`agent:${identity.agentId}`);
    if (!job) return null;
    if (job.organizationId !== identity.organizationId) {
      await this.queue.fail(job.id, { code: 'ORG_MISMATCH', message: 'job belongs to another organization', retryable: true });
      return null;
    }
    return {
      id: job.id,
      type: job.type,
      projectId: job.projectId,
      versionId: job.versionId,
      payload: job.payload,
      timeoutSeconds: 900,
      attempt: job.attempts,
    };
  }

  /**
   * Record the agent's outcome. BLOCKED is stored as a failed job carrying the
   * BLOCKED code: a job that did not run is never completed and never looks green.
   */
  async reportResult(identity: AgentIdentity, jobId: string, result: JobResult): Promise<void> {
    const [row] = await this.db.select().from(agents).where(eq(agents.id, identity.agentId)).limit(1);
    if (!row) throw new Error('agent not found');
    if (result.outcome === 'COMPLETED') {
      await this.queue.complete(jobId);
      return;
    }
    await this.queue.fail(jobId, {
      code: result.outcome === 'BLOCKED' ? 'BLOCKED' : (result.errorCode ?? 'AGENT_ERROR'),
      message: result.errorMessage ?? result.summary ?? 'agent reported failure',
      retryable: false,
    });
  }

  private toView(row: typeof agents.$inferSelect, folders: Array<typeof agentFolders.$inferSelect>): AgentView {
    const lastSeen = row.lastSeenAt ? row.lastSeenAt.getTime() : 0;
    const online = !row.revokedAt && Date.now() - lastSeen < AGENT_ONLINE_WINDOW_SECONDS * 1000;
    const status: AgentStatus = row.revokedAt ? 'REVOKED' : online ? 'ONLINE' : 'OFFLINE';
    return {
      id: row.id,
      name: row.name,
      status,
      platform: row.os,
      version: row.version,
      lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
      pairedAt: row.pairedAt ? row.pairedAt.toISOString() : null,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      folders: folders.map((folder) => ({
        id: folder.id,
        path: folder.path,
        label: folder.label,
        isPrimary: folder.isPrimary,
      })),
      isOnline: online,
    };
  }
}
