import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { clients, projects } from '@devproof/database';
import type { Paginated } from '@devproof/shared-types';
import type { CreateClientInput, UpdateClientInput } from '@devproof/shared-validation';
import { ActivityService } from './activity.js';

export class ConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(message = 'Not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface ClientListItem {
  id: string;
  name: string;
  company: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  projectCount: number;
}

export interface ClientDetail extends ClientListItem {
  notes: string | null;
  updatedAt: Date;
  projects: Array<{ id: string; name: string; key: string; status: string }>;
}

export class ClientService {
  private readonly activity: ActivityService;

  constructor(private readonly db: Database) {
    this.activity = new ActivityService(db);
  }

  async list(
    organizationId: string,
    options: { page: number; pageSize: number; q?: string; status: 'active' | 'archived' | 'all' },
  ): Promise<Paginated<ClientListItem>> {
    const filters = [eq(clients.organizationId, organizationId), isNull(clients.deletedAt)];
    if (options.status === 'active') filters.push(isNull(clients.archivedAt));
    if (options.status === 'archived') filters.push(sql`${clients.archivedAt} is not null`);
    if (options.q) {
      const term = `%${options.q.toLowerCase()}%`;
      filters.push(
        sql`(lower(${clients.name}) like ${term} or lower(coalesce(${clients.company}, '')) like ${term} or lower(coalesce(${clients.contactEmail}, '')) like ${term})`,
      );
    }
    const where = and(...filters);

    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(clients)
      .where(where);
    const total = countRow?.value ?? 0;

    const rows = await this.db
      .select({
        id: clients.id,
        name: clients.name,
        company: clients.company,
        contactName: clients.contactName,
        contactEmail: clients.contactEmail,
        contactPhone: clients.contactPhone,
        archivedAt: clients.archivedAt,
        createdAt: clients.createdAt,
        projectCount: sql<number>`(
          select count(*)::int from ${projects}
          where ${projects.clientId} = ${clients.id} and ${projects.deletedAt} is null
        )`,
      })
      .from(clients)
      .where(where)
      .orderBy(desc(clients.createdAt))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    return {
      items: rows,
      page: options.page,
      pageSize: options.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
    };
  }

  async get(organizationId: string, clientId: string): Promise<ClientDetail> {
    const [row] = await this.db
      .select()
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, organizationId), isNull(clients.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundError('Client not found');

    const linked = await this.db
      .select({ id: projects.id, name: projects.name, key: projects.key, status: projects.status })
      .from(projects)
      .where(and(eq(projects.clientId, clientId), isNull(projects.deletedAt)))
      .orderBy(desc(projects.createdAt));

    return {
      id: row.id,
      name: row.name,
      company: row.company,
      contactName: row.contactName,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      notes: row.notes,
      projectCount: linked.length,
      projects: linked,
    };
  }

  async create(
    organizationId: string,
    actorUserId: string,
    input: CreateClientInput,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<{ id: string }> {
    const [row] = await this.db
      .insert(clients)
      .values({
        organizationId,
        name: input.name,
        company: input.company ?? null,
        contactName: input.contactName ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
        notes: input.notes ?? null,
        createdBy: actorUserId,
      })
      .returning({ id: clients.id });
    if (!row) throw new Error('failed to create client');
    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'CLIENT_CREATED',
      entityType: 'client',
      entityId: row.id,
      summary: `Created client ${input.name}`,
      ...context,
    });
    return row;
  }

  async update(
    organizationId: string,
    actorUserId: string,
    clientId: string,
    input: UpdateClientInput,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<void> {
    const existing = await this.get(organizationId, clientId);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of ['name', 'company', 'contactName', 'contactEmail', 'contactPhone', 'notes'] as const) {
      if (input[field] !== undefined) patch[field] = input[field] ?? null;
    }
    if (input.archived !== undefined) patch.archivedAt = input.archived ? new Date() : null;

    await this.db
      .update(clients)
      .set(patch)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, organizationId)));

    await this.activity.record({
      organizationId,
      actorUserId,
      action: input.archived === true ? 'CLIENT_ARCHIVED' : 'CLIENT_UPDATED',
      entityType: 'client',
      entityId: clientId,
      summary:
        input.archived === true
          ? `Archived client ${existing.name}`
          : `Updated client ${input.name ?? existing.name}`,
      metadata: { fields: Object.keys(patch).filter((key) => key !== 'updatedAt') },
      ...context,
    });
  }

  /** Deleting a client requires that no live project still points at it. */
  async delete(
    organizationId: string,
    actorUserId: string,
    clientId: string,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<void> {
    const client = await this.get(organizationId, clientId);
    if (client.projectCount > 0) {
      throw new ConflictError(
        `This client still has ${client.projectCount} project(s). Move or delete them first.`,
      );
    }
    await this.db
      .update(clients)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, organizationId)));
    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'CLIENT_DELETED',
      entityType: 'client',
      entityId: clientId,
      summary: `Deleted client ${client.name}`,
      ...context,
    });
  }
}
