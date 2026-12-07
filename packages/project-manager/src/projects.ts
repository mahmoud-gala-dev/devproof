import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import {
  artifacts,
  clients,
  jobExecutions,
  jobs,
  projectSources,
  projectVersions,
  projects,
  testRuns,
} from '@devproof/database';
import type { Paginated, ProjectStatus, ProjectType } from '@devproof/shared-types';
import type { CreateProjectInput, UpdateProjectInput } from '@devproof/shared-validation';
import { ActivityService } from './activity.js';
import { ConflictError, NotFoundError } from './clients.js';
import { slugify, uniqueKey } from './slug.js';
import { inTransaction } from './transaction.js';

export interface ProjectListItem {
  id: string;
  key: string;
  name: string;
  description: string;
  type: ProjectType;
  status: ProjectStatus;
  technologyTags: string[];
  clientId: string | null;
  clientName: string | null;
  versionCount: number;
  currentVersion: string | null;
  sourceCount: number;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectDetail extends ProjectListItem {
  sources: Array<{ id: string; kind: string; locator: string; label: string | null; isPrimary: boolean }>;
  versions: Array<{ id: string; label: string; notes: string | null; commitSha: string | null; isCurrent: boolean; createdAt: Date }>;
  client: { id: string; name: string; company: string | null } | null;
  counts: { jobs: number; jobsRunning: number; testRuns: number; artifacts: number };
}

type SourceInput = { kind: string; locator: string; label?: string | null };

export class ProjectService {
  private readonly activity: ActivityService;

  constructor(private readonly db: Database) {
    this.activity = new ActivityService(db);
  }

  async list(
    organizationId: string,
    options: {
      page: number;
      pageSize: number;
      q?: string;
      status?: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'all';
      clientId?: string;
      type?: ProjectType;
    },
  ): Promise<Paginated<ProjectListItem>> {
    const filters = [eq(projects.organizationId, organizationId), isNull(projects.deletedAt)];
    if (options.status && options.status !== 'all') filters.push(eq(projects.status, options.status));
    if (options.clientId) filters.push(eq(projects.clientId, options.clientId));
    if (options.type) filters.push(eq(projects.type, options.type));
    if (options.q) {
      const term = `%${options.q.toLowerCase()}%`;
      filters.push(
        sql`(lower(${projects.name}) like ${term} or lower(${projects.key}) like ${term} or lower(${projects.description}) like ${term})`,
      );
    }
    const where = and(...filters);

    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(projects)
      .where(where);
    const total = countRow?.value ?? 0;

    const rows = await this.db
      .select({
        id: projects.id,
        key: projects.key,
        name: projects.name,
        description: projects.description,
        type: projects.type,
        status: projects.status,
        technologyTags: projects.technologyTags,
        clientId: projects.clientId,
        clientName: clients.name,
        archivedAt: projects.archivedAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
        versionCount: sql<number>`(select count(*)::int from ${projectVersions} where ${projectVersions.projectId} = ${projects.id})`,
        currentVersion: sql<string | null>`(select ${projectVersions.label} from ${projectVersions} where ${projectVersions.projectId} = ${projects.id} and ${projectVersions.isCurrent} = true limit 1)`,
        sourceCount: sql<number>`(select count(*)::int from ${projectSources} where ${projectSources.projectId} = ${projects.id})`,
      })
      .from(projects)
      .leftJoin(clients, eq(clients.id, projects.clientId))
      .where(where)
      .orderBy(desc(projects.updatedAt))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    return {
      items: rows.map((row) => ({
        ...row,
        type: row.type as ProjectType,
        status: row.status as ProjectStatus,
      })),
      page: options.page,
      pageSize: options.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
    };
  }

  async get(organizationId: string, projectId: string): Promise<ProjectDetail> {
    const [row] = await this.db
      .select({
        id: projects.id,
        key: projects.key,
        name: projects.name,
        description: projects.description,
        type: projects.type,
        status: projects.status,
        technologyTags: projects.technologyTags,
        clientId: projects.clientId,
        clientName: clients.name,
        clientCompany: clients.company,
        archivedAt: projects.archivedAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .leftJoin(clients, eq(clients.id, projects.clientId))
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId), isNull(projects.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundError('Project not found');

    const [sources, versions, jobCounts, runCounts, artifactCounts] = await Promise.all([
      this.db
        .select({
          id: projectSources.id,
          kind: projectSources.kind,
          locator: projectSources.locator,
          label: projectSources.label,
          isPrimary: projectSources.isPrimary,
        })
        .from(projectSources)
        .where(eq(projectSources.projectId, projectId)),
      this.db
        .select({
          id: projectVersions.id,
          label: projectVersions.label,
          notes: projectVersions.notes,
          commitSha: projectVersions.commitSha,
          isCurrent: projectVersions.isCurrent,
          createdAt: projectVersions.createdAt,
        })
        .from(projectVersions)
        .where(eq(projectVersions.projectId, projectId))
        .orderBy(desc(projectVersions.createdAt)),
      this.db
        .select({
          total: sql<number>`count(*)::int`,
          running: sql<number>`count(*) filter (where ${jobs.status} in ('RUNNING','QUEUED'))::int`,
        })
        .from(jobs)
        .where(eq(jobs.projectId, projectId)),
      this.db.select({ total: sql<number>`count(*)::int` }).from(testRuns).where(eq(testRuns.projectId, projectId)),
      this.db.select({ total: sql<number>`count(*)::int` }).from(artifacts).where(eq(artifacts.projectId, projectId)),
    ]);

    const versionCount = versions.length;
    const current = versions.find((version) => version.isCurrent) ?? versions[0] ?? null;

    return {
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      type: row.type as ProjectType,
      status: row.status as ProjectStatus,
      technologyTags: row.technologyTags,
      clientId: row.clientId,
      clientName: row.clientName,
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      versionCount,
      currentVersion: current?.label ?? null,
      sourceCount: sources.length,
      sources,
      versions,
      client: row.clientId ? { id: row.clientId, name: row.clientName ?? '', company: row.clientCompany ?? null } : null,
      counts: {
        jobs: jobCounts[0]?.total ?? 0,
        jobsRunning: jobCounts[0]?.running ?? 0,
        testRuns: runCounts[0]?.total ?? 0,
        artifacts: artifactCounts[0]?.total ?? 0,
      },
    };
  }

  async create(
    organizationId: string,
    actorUserId: string,
    input: CreateProjectInput,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<{ id: string; key: string }> {
    if (input.clientId) await this.assertClient(organizationId, input.clientId);

    const taken = new Set(
      (
        await this.db
          .select({ key: projects.key })
          .from(projects)
          .where(and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt)))
      ).map((row) => row.key),
    );
    const key = uniqueKey(input.key ?? slugify(input.name), taken);

    const created = await inTransaction(this.db, async (tx) => {
      const [project] = await tx
        .insert(projects)
        .values({
          organizationId,
          clientId: input.clientId ?? null,
          key,
          name: input.name,
          description: input.description ?? '',
          type: input.type,
          status: input.status,
          technologyTags: input.technologyTags,
          createdBy: actorUserId,
        })
        .returning({ id: projects.id, key: projects.key });
      if (!project) throw new Error('failed to create project');
      if (input.sources.length > 0) {
        await tx.insert(projectSources).values(
          input.sources.map((source, index) => ({
            projectId: project.id,
            kind: source.kind,
            locator: source.locator,
            label: source.label ?? null,
            isPrimary: index === 0,
          })),
        );
      }
      return project;
    });

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'PROJECT_CREATED',
      entityType: 'project',
      entityId: created.id,
      summary: `Created project ${input.name}`,
      metadata: { key, type: input.type, sources: input.sources.length },
      ...context,
    });
    return created;
  }

  async update(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    input: UpdateProjectInput,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<void> {
    const existing = await this.get(organizationId, projectId);
    if (input.clientId) await this.assertClient(organizationId, input.clientId);

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description ?? '';
    if (input.type !== undefined) patch.type = input.type;
    if (input.status !== undefined) {
      patch.status = input.status;
      patch.archivedAt = input.status === 'ARCHIVED' ? new Date() : null;
    }
    if (input.clientId !== undefined) patch.clientId = input.clientId ?? null;
    if (input.technologyTags !== undefined) patch.technologyTags = input.technologyTags;

    await inTransaction(this.db, async (tx) => {
      await tx
        .update(projects)
        .set(patch)
        .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)));
      if (input.sources !== undefined) {
        await tx.delete(projectSources).where(eq(projectSources.projectId, projectId));
        if (input.sources.length > 0) {
          await tx.insert(projectSources).values(
            input.sources.map((source, index) => ({
              projectId,
              kind: source.kind,
              locator: source.locator,
              label: source.label ?? null,
              isPrimary: index === 0,
            })),
          );
        }
      }
    });

    const action =
      input.status === 'ARCHIVED' && existing.status !== 'ARCHIVED'
        ? 'PROJECT_ARCHIVED'
        : input.status === 'ACTIVE' && existing.status === 'ARCHIVED'
          ? 'PROJECT_RESTORED'
          : 'PROJECT_UPDATED';

    await this.activity.record({
      organizationId,
      actorUserId,
      action,
      entityType: 'project',
      entityId: projectId,
      summary:
        action === 'PROJECT_ARCHIVED'
          ? `Archived project ${existing.name}`
          : action === 'PROJECT_RESTORED'
            ? `Restored project ${existing.name}`
            : `Updated project ${input.name ?? existing.name}`,
      metadata: { fields: Object.keys(patch).filter((field) => field !== 'updatedAt') },
      ...context,
    });
  }

  /** Soft delete. Artifacts and history stay until an explicit purge in Part 2. */
  async delete(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<void> {
    const project = await this.get(organizationId, projectId);
    await this.db
      .update(projects)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)));
    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'PROJECT_DELETED',
      entityType: 'project',
      entityId: projectId,
      summary: `Deleted project ${project.name}`,
      metadata: { key: project.key, softDelete: true },
      ...context,
    });
  }

  async summary(organizationId: string): Promise<{ total: number; active: number; archived: number }> {
    const [row] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${projects.status} = 'ACTIVE')::int`,
        archived: sql<number>`count(*) filter (where ${projects.status} = 'ARCHIVED')::int`,
      })
      .from(projects)
      .where(and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt)));
    return row ?? { total: 0, active: 0, archived: 0 };
  }

  private async assertClient(organizationId: string, clientId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, organizationId), isNull(clients.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('Selected client does not exist');
  }
}
