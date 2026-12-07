import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { auditLogs, users } from '@devproof/database';
import type { ActivityAction, Paginated } from '@devproof/shared-types';

export interface ActivityInput {
  organizationId: string;
  actorUserId: string | null;
  action: ActivityAction;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

export interface ActivityRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  actorName: string | null;
  actorEmail: string | null;
  createdAt: Date;
}

export class ActivityService {
  constructor(private readonly db: Database) {}

  async record(input: ActivityInput): Promise<void> {
    await this.db.insert(auditLogs).values({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      metadata: input.metadata ?? {},
      ip: input.ip ?? null,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
    });
  }

  async list(
    organizationId: string,
    options: { page: number; pageSize: number; entityType?: string; entityId?: string },
  ): Promise<Paginated<ActivityRow>> {
    const filters = [eq(auditLogs.organizationId, organizationId)];
    if (options.entityType) filters.push(eq(auditLogs.entityType, options.entityType));
    if (options.entityId) filters.push(eq(auditLogs.entityId, options.entityId));
    const where = and(...filters);

    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(where);
    const total = countRow?.value ?? 0;

    const rows = await this.db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        summary: auditLogs.summary,
        metadata: auditLogs.metadata,
        actorName: users.name,
        actorEmail: users.email,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    return {
      items: rows.map((row) => ({ ...row, metadata: row.metadata ?? {} })),
      page: options.page,
      pageSize: options.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
    };
  }
}
