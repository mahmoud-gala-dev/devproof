import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { projectVersions, projects } from '@devproof/database';
import type { CreateVersionInput } from '@devproof/shared-validation';
import { ActivityService } from './activity.js';
import { ConflictError, NotFoundError } from './clients.js';

export interface VersionRow {
  id: string;
  projectId: string;
  label: string;
  notes: string | null;
  commitSha: string | null;
  isCurrent: boolean;
  createdAt: Date;
}

export class VersionService {
  private readonly activity: ActivityService;

  constructor(private readonly db: Database) {
    this.activity = new ActivityService(db);
  }

  private async assertProject(organizationId: string, projectId: string): Promise<{ name: string }> {
    const [row] = await this.db
      .select({ name: projects.name })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId), sql`${projects.deletedAt} is null`))
      .limit(1);
    if (!row) throw new NotFoundError('Project not found');
    return row;
  }

  async list(organizationId: string, projectId: string): Promise<VersionRow[]> {
    await this.assertProject(organizationId, projectId);
    return this.db
      .select({
        id: projectVersions.id,
        projectId: projectVersions.projectId,
        label: projectVersions.label,
        notes: projectVersions.notes,
        commitSha: projectVersions.commitSha,
        isCurrent: projectVersions.isCurrent,
        createdAt: projectVersions.createdAt,
      })
      .from(projectVersions)
      .where(eq(projectVersions.projectId, projectId))
      .orderBy(desc(projectVersions.createdAt));
  }

  async create(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    input: CreateVersionInput,
    context: { ip?: string | null; userAgent?: string | null },
  ): Promise<{ id: string }> {
    const project = await this.assertProject(organizationId, projectId);
    const existing = await this.db
      .select({ id: projectVersions.id })
      .from(projectVersions)
      .where(and(eq(projectVersions.projectId, projectId), eq(projectVersions.label, input.label)))
      .limit(1);
    if (existing.length > 0) throw new ConflictError(`Version "${input.label}" already exists`);

    const [row] = await this.db
      .insert(projectVersions)
      .values({
        projectId,
        label: input.label,
        notes: input.notes ?? null,
        commitSha: input.commitSha ?? null,
        isCurrent: true,
        createdBy: actorUserId,
      })
      .returning({ id: projectVersions.id });
    if (!row) throw new Error('failed to create version');

    // A new version becomes the current one; older versions stay for history.
    await this.db
      .update(projectVersions)
      .set({ isCurrent: false })
      .where(and(eq(projectVersions.projectId, projectId), sql`${projectVersions.id} <> ${row.id}`));

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'VERSION_CREATED',
      entityType: 'project_version',
      entityId: row.id,
      summary: `Created version ${input.label} for ${project.name}`,
      ...context,
    });
    return row;
  }

  async update(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    versionId: string,
    patch: { label?: string; notes?: string; isCurrent?: boolean },
  ): Promise<void> {
    await this.assertProject(organizationId, projectId);
    const [existing] = await this.db
      .select({ id: projectVersions.id })
      .from(projectVersions)
      .where(and(eq(projectVersions.id, versionId), eq(projectVersions.projectId, projectId)))
      .limit(1);
    if (!existing) throw new NotFoundError('Version not found');

    if (patch.label !== undefined) {
      const clash = await this.db
        .select({ id: projectVersions.id })
        .from(projectVersions)
        .where(
          and(
            eq(projectVersions.projectId, projectId),
            eq(projectVersions.label, patch.label),
            sql`${projectVersions.id} <> ${versionId}`,
          ),
        )
        .limit(1);
      if (clash.length > 0) throw new ConflictError(`Version "${patch.label}" already exists`);
    }

    await this.db
      .update(projectVersions)
      .set({
        ...(patch.label !== undefined ? { label: patch.label } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.isCurrent !== undefined ? { isCurrent: patch.isCurrent } : {}),
      })
      .where(eq(projectVersions.id, versionId));

    if (patch.isCurrent === true) {
      await this.db
        .update(projectVersions)
        .set({ isCurrent: false })
        .where(and(eq(projectVersions.projectId, projectId), sql`${projectVersions.id} <> ${versionId}`));
    }
  }

  async delete(organizationId: string, actorUserId: string, projectId: string, versionId: string): Promise<void> {
    await this.assertProject(organizationId, projectId);
    const deleted = await this.db
      .delete(projectVersions)
      .where(and(eq(projectVersions.id, versionId), eq(projectVersions.projectId, projectId)))
      .returning({ id: projectVersions.id, label: projectVersions.label });
    const row = deleted[0];
    if (!row) throw new NotFoundError('Version not found');
    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'VERSION_DELETED',
      entityType: 'project_version',
      entityId: versionId,
      summary: `Deleted version ${row.label}`,
    });
  }
}
