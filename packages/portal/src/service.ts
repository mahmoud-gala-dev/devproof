import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { approvals, artifacts, clientPortals, portalArtifacts, portalAccesses, portalVisits, projects } from '@devproof/database';
import { createOpaqueToken, hashPassword, hashToken, verifyPassword } from '@devproof/security';
import type { ArtifactStore } from '@devproof/storage';
import { decideAccess, isClientVisibleKind, portalState, sectionForKind, type AccessDecision, type PortalState } from './policy.js';

export interface BrandingInput {
  title?: string;
  companyName?: string | null;
  accentColor?: string;
  introduction?: string | null;
  features?: Array<{ title: string; description: string }>;
  deliveryNotes?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  locale?: 'en' | 'ar';
  theme?: 'dark' | 'light';
  logoArtifactId?: string | null;
  expiresAt?: Date | null;
}

export interface ClientPayload {
  portal: {
    id: string;
    title: string;
    companyName: string | null;
    accentColor: string;
    introduction: string | null;
    features: Array<{ title: string; description: string }>;
    deliveryNotes: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    locale: string;
    theme: string;
    logoUrl: string | null;
    publishedAt: string | null;
    expiresAt: string | null;
  };
  project: { name: string; summary: string | null; type: string; technologyTags: string[] };
  files: Array<{
    id: string;
    section: 'screenshots' | 'videos' | 'documentation' | 'reports';
    label: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    url: string;
  }>;
}

export class PortalService {
  constructor(
    private readonly db: Database,
    private readonly store: ArtifactStore,
  ) {}

  private static slug(title: string): string {
    const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'portal';
    return `${base}-${randomBytes(3).toString('hex')}`;
  }

  async create(input: { organizationId: string; projectId: string; title: string; requestedBy: string | null } & BrandingInput) {
    const [row] = await this.db
      .insert(clientPortals)
      .values({
        organizationId: input.organizationId,
        projectId: input.projectId,
        slug: PortalService.slug(input.title),
        title: input.title,
        companyName: input.companyName ?? null,
        accentColor: input.accentColor ?? '#0ea5e9',
        introduction: input.introduction ?? null,
        features: input.features ?? [],
        deliveryNotes: input.deliveryNotes ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
        locale: input.locale ?? 'en',
        theme: input.theme ?? 'dark',
        logoArtifactId: input.logoArtifactId ?? null,
        expiresAt: input.expiresAt ?? null,
      })
      .returning();
    return this.view(row!);
  }

  private view(row: typeof clientPortals.$inferSelect) {
    return {
      id: row.id,
      projectId: row.projectId,
      slug: row.slug,
      title: row.title,
      companyName: row.companyName,
      accentColor: row.accentColor,
      introduction: row.introduction,
      features: row.features,
      deliveryNotes: row.deliveryNotes,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      locale: row.locale,
      theme: row.theme,
      logoArtifactId: row.logoArtifactId,
      hasPassword: Boolean(row.passwordHash),
      state: portalState(row, new Date()),
      publishedAt: row.publishedAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  async list(organizationId: string, projectId?: string) {
    const filters = [eq(clientPortals.organizationId, organizationId)];
    if (projectId) filters.push(eq(clientPortals.projectId, projectId));
    const rows = await this.db.select().from(clientPortals).where(and(...filters)).orderBy(desc(clientPortals.createdAt));
    const result = [];
    for (const row of rows) {
      const files = await this.db.select().from(portalArtifacts).where(eq(portalArtifacts.portalId, row.id));
      result.push({ ...this.view(row), fileCount: files.length });
    }
    return result;
  }

  async get(organizationId: string, portalId: string) {
    const [row] = await this.db
      .select()
      .from(clientPortals)
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    return row ? this.view(row) : null;
  }

  async update(organizationId: string, portalId: string, input: BrandingInput & { password?: string | null }) {
    const [row] = await this.db
      .select()
      .from(clientPortals)
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const patch: Partial<typeof clientPortals.$inferInsert> = { updatedAt: new Date() };
    for (const key of ['title', 'companyName', 'accentColor', 'introduction', 'features', 'deliveryNotes', 'contactEmail', 'contactPhone', 'locale', 'theme', 'logoArtifactId', 'expiresAt'] as const) {
      if (input[key] !== undefined) (patch as Record<string, unknown>)[key] = input[key];
    }
    if (input.password !== undefined) {
      patch.passwordHash = input.password ? await hashPassword(input.password) : null;
    }
    const [updated] = await this.db.update(clientPortals).set(patch).where(eq(clientPortals.id, portalId)).returning();
    return this.view(updated!);
  }

  /**
   * Publish approved content. Each file must be covered by an APPROVED, unexpired
   * approval whose content hashes include the file's hash; the approved bytes are
   * copied into a portal snapshot, so a later edit to the original cannot change
   * what the client sees.
   */
  async publish(input: { organizationId: string; portalId: string; artifactIds: string[]; labels?: Record<string, string> }) {
    const [portal] = await this.db
      .select()
      .from(clientPortals)
      .where(and(eq(clientPortals.id, input.portalId), eq(clientPortals.organizationId, input.organizationId)))
      .limit(1);
    if (!portal) return null;

    const approvalRows = await this.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.organizationId, input.organizationId), eq(approvals.projectId, portal.projectId), eq(approvals.status, 'APPROVED')));
    const now = new Date();
    const valid = approvalRows.filter((row) => row.expiresAt.getTime() > now.getTime());

    const published: Array<{ artifactId: string; approvalId: string }> = [];
    const rejected: Array<{ artifactId: string; reason: string }> = [];

    for (const artifactId of input.artifactIds) {
      const [artifact] = await this.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.id, artifactId), eq(artifacts.organizationId, input.organizationId), eq(artifacts.projectId, portal.projectId)))
        .limit(1);
      if (!artifact) {
        rejected.push({ artifactId, reason: 'ARTIFACT_NOT_FOUND' });
        continue;
      }
      if (!isClientVisibleKind(artifact.kind)) {
        rejected.push({ artifactId, reason: 'KIND_NOT_CLIENT_VISIBLE' });
        continue;
      }
      const approval = valid.find((row) => row.contentHashes.includes(artifact.sha256));
      if (!approval) {
        rejected.push({ artifactId, reason: 'NOT_APPROVED' });
        continue;
      }
      const bytes = await this.store.get(artifact.storageKey);
      const snapshotSha256 = createHash('sha256').update(bytes).digest('hex');
      const snapshot = await this.store.put({
        data: bytes,
        originalName: artifact.originalName,
        mimeType: artifact.mimeType,
        projectId: portal.projectId,
        kind: artifact.kind as never,
      });
      await this.db
        .insert(portalArtifacts)
        .values({
          portalId: portal.id,
          artifactId: artifact.id,
          approvalId: approval.id,
          snapshotSha256,
          snapshotStorageKey: snapshot.storageKey,
          label: input.labels?.[artifact.id] ?? artifact.originalName,
        })
        .onConflictDoUpdate({
          target: [portalArtifacts.portalId, portalArtifacts.artifactId],
          set: { approvalId: approval.id, snapshotSha256, snapshotStorageKey: snapshot.storageKey, label: input.labels?.[artifact.id] ?? artifact.originalName },
        });
      published.push({ artifactId: artifact.id, approvalId: approval.id });
    }

    if (published.length > 0 && !portal.publishedAt) {
      await this.db.update(clientPortals).set({ publishedAt: now, updatedAt: now }).where(eq(clientPortals.id, portal.id));
    }
    return { published, rejected };
  }

  /** Issue a unique sharing link. The token is returned once and only its hash is stored. */
  async issueAccess(input: { organizationId: string; portalId: string; label?: string; expiresInHours?: number }) {
    const [portal] = await this.db
      .select()
      .from(clientPortals)
      .where(and(eq(clientPortals.id, input.portalId), eq(clientPortals.organizationId, input.organizationId)))
      .limit(1);
    if (!portal) return null;
    const token = createOpaqueToken(24);
    const expiresAt = input.expiresInHours ? new Date(Date.now() + input.expiresInHours * 3600_000) : portal.expiresAt;
    const [row] = await this.db
      .insert(portalAccesses)
      .values({ portalId: portal.id, tokenHash: hashToken(token), label: input.label ?? null, expiresAt })
      .returning({ id: portalAccesses.id, expiresAt: portalAccesses.expiresAt });
    return { accessId: row!.id, token, expiresAt: row!.expiresAt, url: `/p/${token}` };
  }

  async listAccess(organizationId: string, portalId: string) {
    const [portal] = await this.db
      .select({ id: clientPortals.id })
      .from(clientPortals)
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    if (!portal) return null;
    const rows = await this.db.select().from(portalAccesses).where(eq(portalAccesses.portalId, portalId)).orderBy(desc(portalAccesses.createdAt));
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    }));
  }

  async revokeAccess(organizationId: string, portalId: string, accessId: string) {
    const [portal] = await this.db
      .select({ id: clientPortals.id })
      .from(clientPortals)
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    if (!portal) return null;
    const [row] = await this.db
      .update(portalAccesses)
      .set({ revokedAt: new Date() })
      .where(and(eq(portalAccesses.id, accessId), eq(portalAccesses.portalId, portalId)))
      .returning({ id: portalAccesses.id });
    return row ?? null;
  }

  async revokePortal(organizationId: string, portalId: string) {
    const [row] = await this.db
      .update(clientPortals)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .returning({ id: clientPortals.id });
    return row ?? null;
  }

  async visits(organizationId: string, portalId: string) {
    const [portal] = await this.db
      .select({ id: clientPortals.id })
      .from(clientPortals)
      .where(and(eq(clientPortals.id, portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    if (!portal) return null;
    const rows = await this.db.select().from(portalVisits).where(eq(portalVisits.portalId, portalId)).orderBy(desc(portalVisits.createdAt)).limit(100);
    return rows.map((row) => ({ id: row.id, outcome: row.outcome, reason: row.reason, path: row.path, ip: row.ip, at: row.createdAt }));
  }

  async recordVisit(input: { portalId: string; accessId?: string | null; outcome: 'GRANTED' | 'DENIED'; reason?: string | null; path?: string | null; ip?: string | null; userAgent?: string | null }) {
    await this.db.insert(portalVisits).values({
      portalId: input.portalId,
      accessId: input.accessId ?? null,
      outcome: input.outcome,
      reason: input.reason ?? null,
      path: input.path ?? null,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
    if (input.accessId && input.outcome === 'GRANTED') {
      await this.db.update(portalAccesses).set({ lastUsedAt: new Date() }).where(eq(portalAccesses.id, input.accessId));
    }
  }

  /** Resolve a link token to its portal and access, without deciding anything yet. */
  async resolveToken(token: string) {
    const [access] = await this.db.select().from(portalAccesses).where(eq(portalAccesses.tokenHash, hashToken(token))).limit(1);
    if (!access) return null;
    const [portal] = await this.db.select().from(clientPortals).where(eq(clientPortals.id, access.portalId)).limit(1);
    if (!portal) return null;
    return { portal, access };
  }

  /** A password session is just another access row, with a short life. */
  async openPasswordSession(portalId: string, password: string, portalPasswordHash: string) {
    if (!(await verifyPassword(password, portalPasswordHash))) return null;
    const token = createOpaqueToken(24);
    const [row] = await this.db
      .insert(portalAccesses)
      .values({ portalId, tokenHash: hashToken(token), label: 'password session', expiresAt: new Date(Date.now() + 12 * 3600_000) })
      .returning({ id: portalAccesses.id });
    return { token, accessId: row!.id };
  }

  decide(portal: typeof clientPortals.$inferSelect, access: typeof portalAccesses.$inferSelect | null, now = new Date()): AccessDecision {
    return decideAccess({ portal, access, now, passwordSatisfied: true });
  }

  /**
   * The client-facing payload. It is assembled field by field from allow-listed
   * values: no storage keys, no local paths, no internal ids beyond the file ids
   * the client must call back with, and nothing that was not published.
   */
  async clientPayload(portal: typeof clientPortals.$inferSelect, token: string): Promise<ClientPayload> {
    const [project] = await this.db.select().from(projects).where(eq(projects.id, portal.projectId)).limit(1);
    const rows = await this.db.select().from(portalArtifacts).where(eq(portalArtifacts.portalId, portal.id));
    const files: ClientPayload['files'] = [];
    for (const row of rows) {
      const [artifact] = await this.db.select().from(artifacts).where(eq(artifacts.id, row.artifactId)).limit(1);
      if (!artifact || !row.snapshotStorageKey) continue;
      if (!isClientVisibleKind(artifact.kind)) continue;
      const section = sectionForKind(artifact.kind);
      if (!section) continue;
      files.push({
        id: row.id,
        section,
        label: row.label ?? artifact.originalName,
        mimeType: artifact.mimeType,
        byteSize: artifact.byteSize,
        sha256: row.snapshotSha256 ?? artifact.sha256,
        url: `/api/portal/${token}/file/${row.id}`,
      });
    }
    return {
      portal: {
        id: portal.id,
        title: portal.title,
        companyName: portal.companyName,
        accentColor: portal.accentColor,
        introduction: portal.introduction,
        features: portal.features,
        deliveryNotes: portal.deliveryNotes,
        contactEmail: portal.contactEmail,
        contactPhone: portal.contactPhone,
        locale: portal.locale,
        theme: portal.theme,
        logoUrl: portal.logoArtifactId ? `/api/portal/${token}/logo` : null,
        publishedAt: portal.publishedAt ? portal.publishedAt.toISOString() : null,
        expiresAt: portal.expiresAt ? portal.expiresAt.toISOString() : null,
      },
      project: {
        name: project?.name ?? portal.title,
        summary: project?.description ?? null,
        type: project?.type ?? 'WEB_APP',
        technologyTags: project?.technologyTags ?? [],
      },
      files,
    };
  }

  /** The bytes the client downloads come from the approved snapshot, never the live artifact. */
  async fileForClient(portalId: string, portalArtifactId: string) {
    const [row] = await this.db
      .select()
      .from(portalArtifacts)
      .where(and(eq(portalArtifacts.id, portalArtifactId), eq(portalArtifacts.portalId, portalId)))
      .limit(1);
    if (!row || !row.snapshotStorageKey) return null;
    const [artifact] = await this.db.select().from(artifacts).where(eq(artifacts.id, row.artifactId)).limit(1);
    if (!artifact || !isClientVisibleKind(artifact.kind)) return null;
    const bytes = await this.store.get(row.snapshotStorageKey);
    return { bytes, mimeType: artifact.mimeType, label: row.label ?? artifact.originalName, sha256: row.snapshotSha256 ?? artifact.sha256 };
  }

  async logoForClient(portal: typeof clientPortals.$inferSelect) {
    if (!portal.logoArtifactId) return null;
    const [artifact] = await this.db.select().from(artifacts).where(eq(artifacts.id, portal.logoArtifactId)).limit(1);
    if (!artifact) return null;
    const bytes = await this.store.get(artifact.storageKey);
    return { bytes, mimeType: artifact.mimeType };
  }

  state(portal: typeof clientPortals.$inferSelect): PortalState {
    return portalState(portal, new Date());
  }
}
