import { and, desc, eq } from 'drizzle-orm';
import { artifacts } from '@devproof/database';
import { generateAll, DocumentConflictError, type DocumentSource } from '@devproof/documentation';
import { assessReadiness, buildExecutiveSummary, buildRecommendations, buildReportHtml, buildReportMarkdown } from '@devproof/reporting';
import { CLIENT_VISIBLE_KINDS, isClientVisibleKind } from '@devproof/portal';
import type { StepHandler } from '@devproof/workflows';
import type { AppInstance } from '../types.js';

/**
 * The ten delivery steps, wired to real services. Each handler answers from
 * stored rows or from the module that owns the fact; none of them invent a
 * result. A missing prerequisite fails the step with the reason and the run
 * stops there.
 */
export function createDeliveryHandlers(app: AppInstance): Record<string, StepHandler> {
  const clientArtifacts = async (organizationId: string, projectId: string) => {
    const rows = await app.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.projectId, projectId)))
      .orderBy(desc(artifacts.createdAt));
    return rows.filter((row) => isClientVisibleKind(row.kind));
  };

  const ensurePortal = async (organizationId: string, projectId: string, requestedBy: string | null) => {
    const existing = await app.services.portals.list(organizationId, projectId);
    if (existing.length > 0) return existing[0]!;
    const project = await app.services.projects.get(organizationId, projectId);
    return app.services.portals.create({
      organizationId,
      projectId,
      title: `${project?.name ?? 'Project'} - delivery`,
      requestedBy,
    });
  };

  return {
    async verify_project_version({ organizationId, projectId }) {
      const versions = await app.services.versions.list(organizationId, projectId);
      if (versions.length === 0) return { status: 'FAILED', error: 'no project version recorded: tag a version before delivery' };
      const latest = versions[versions.length - 1]!;
      return { status: 'COMPLETED', detail: `version ${latest.label} recorded (${versions.length} total)` };
    },

    async verify_test_results({ organizationId, projectId }) {
      const runs = await app.services.tests.list(organizationId, projectId);
      if (runs.length === 0) return { status: 'FAILED', error: 'no test run recorded for this project' };
      const latest = runs[0]!;
      const counts = latest.counts as Record<string, number>;
      const failed = counts.FAILED ?? 0;
      const passed = counts.PASSED ?? 0;
      if (failed > 0) return { status: 'FAILED', error: `latest ${latest.kind} run has ${failed} failing test(s)` };
      if (passed === 0) return { status: 'FAILED', error: `latest ${latest.kind} run recorded no passing tests` };
      return { status: 'COMPLETED', detail: `latest ${latest.kind} run: ${passed} passed, 0 failed` };
    },

    async collect_screenshots({ organizationId, projectId }) {
      const rows = await clientArtifacts(organizationId, projectId);
      const shots = rows.filter((row) => row.kind === 'SCREENSHOT');
      if (shots.length === 0) return { status: 'FAILED', error: 'no screenshot artifact stored for this project' };
      return { status: 'COMPLETED', detail: `${shots.length} screenshot artifact(s) collected` };
    },

    async collect_video_recordings({ organizationId, projectId }) {
      const rows = await clientArtifacts(organizationId, projectId);
      const videos = rows.filter((row) => row.kind === 'VIDEO');
      if (videos.length === 0) return { status: 'FAILED', error: 'no video artifact stored for this project' };
      return { status: 'COMPLETED', detail: `${videos.length} video artifact(s) collected` };
    },

    async generate_documentation({ organizationId, projectId }) {
      const analysis = await app.services.analyses.latest(organizationId, projectId);
      const project = await app.services.projects.get(organizationId, projectId);
      if (!analysis) return { status: 'FAILED', error: 'run a project analysis first: documents are generated from it' };
      if (!project) return { status: 'FAILED', error: 'project not found' };
      const report = analysis.report;
      const shots = (await clientArtifacts(organizationId, projectId)).filter((row) => row.kind === 'SCREENSHOT').slice(0, 20);
      const source: DocumentSource = {
        projectName: project.name,
        projectType: project.type,
        analysis: {
          generatedAt: report.generatedAt,
          technologies: report.technologies,
          dependencies: report.dependencies,
          scripts: report.scripts,
          routes: report.routes,
          pages: report.pages,
          verifiedFindings: report.verifiedFindings,
          inferredFindings: report.inferredFindings,
          stats: report.stats,
          limits: report.limits,
          structureTop: (report.structure.children ?? []).map((node) => ({
            name: (node as { name: string }).name,
            type: (node as { type: string }).type,
            children: ((node as { children?: unknown[] }).children ?? []).length,
          })),
        },
        screenshots: shots.map((shot) => ({ name: shot.originalName, url: `/api/v1/artifacts/${shot.id}/file` })),
      };
      const conflicts: string[] = [];
      const actions: string[] = [];
      for (const document of generateAll(source)) {
        try {
          const saved = await app.services.documentation.saveGenerated({
            organizationId,
            projectId,
            category: document.category,
            title: document.title,
            content: document.markdown,
            force: false,
          });
          actions.push(`${document.category}:${saved.action}`);
        } catch (error) {
          if (error instanceof DocumentConflictError) {
            conflicts.push(document.category);
            continue;
          }
          throw error;
        }
      }
      if (conflicts.length > 0) {
        return { status: 'FAILED', error: `documentation content changed for ${conflicts.join(', ')}: review and regenerate with force, or keep the edited version`, detail: actions.join(' ') };
      }
      return { status: 'COMPLETED', detail: actions.join(' ') };
    },

    async generate_report({ organizationId, projectId }) {
      const project = await app.services.projects.get(organizationId, projectId);
      if (!project) return { status: 'FAILED', error: 'project not found' };
      const analysis = await app.services.analyses.latest(organizationId, projectId);
      const metrics = await app.services.reports.collectMetrics(organizationId, projectId, analysis?.report ?? null);
      const readiness = assessReadiness(metrics);
      const markdown = buildReportMarkdown(
        { projectName: project.name, reportDate: new Date().toISOString().slice(0, 10) },
        metrics,
        {
          executiveSummary: buildExecutiveSummary(metrics, readiness),
          recommendations: buildRecommendations(metrics),
          deliveryReadiness: readiness,
        },
        [],
      );
      const originalName = `${project.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-report.md`;
      const stored = await app.artifacts.put({ data: Buffer.from(markdown, 'utf8'), originalName, mimeType: 'text/markdown', projectId, kind: 'REPORT' });
      const [artifactRow] = await app.db
        .insert(artifacts)
        .values({
          organizationId,
          projectId,
          kind: 'REPORT',
          mimeType: stored.mimeType,
          byteSize: stored.byteSize,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          originalName,
        })
        .onConflictDoUpdate({ target: [artifacts.projectId, artifacts.sha256], set: { byteSize: stored.byteSize } })
        .returning();
      await app.services.reports.save({
        organizationId,
        projectId,
        title: `${project.name} - Delivery Report`,
        kind: 'MARKDOWN',
        artifactId: artifactRow!.id,
        content: markdown,
      });
      return { status: 'COMPLETED', detail: `report generated (${Buffer.byteLength(markdown, 'utf8')} bytes), readiness ${readiness.status}` };
    },

    async prepare_client_presentation({ organizationId, projectId }) {
      const rows = await clientArtifacts(organizationId, projectId);
      const byKind: Record<string, number> = {};
      for (const row of rows) byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
      const missing = CLIENT_VISIBLE_KINDS.filter((kind) => !byKind[kind]);
      if (!byKind.REPORT) return { status: 'FAILED', error: 'no report artifact to present' };
      if (!byKind.SCREENSHOT) return { status: 'FAILED', error: 'no screenshot artifact to present' };
      return {
        status: 'COMPLETED',
        detail: `${rows.length} client-visible artifact(s): ${Object.entries(byKind).map(([kind, count]) => `${kind} ${count}`).join(', ')}${missing.length > 0 ? `; not present: ${missing.join(', ')}` : ''}`,
      };
    },

    async request_human_approval({ organizationId, projectId, step }) {
      const rows = await clientArtifacts(organizationId, projectId);
      if (rows.length === 0) return { status: 'FAILED', error: 'nothing client-visible to approve' };
      const hashes = rows.map((row) => row.sha256);
      const existing = await app.services.approvals.list(organizationId, projectId);
      const open = existing.find((row) => row.status === 'PENDING' && row.contentHashes.slice().sort().join() === hashes.slice().sort().join());
      if (open) return { status: 'WAITING', detail: `approval ${open.id} pending since ${open.createdAt}` };
      const approved = existing.find(
        (row) => row.status === 'APPROVED' && new Date(row.expiresAt).getTime() > Date.now() && row.contentHashes.slice().sort().join() === hashes.slice().sort().join(),
      );
      if (approved) return { status: 'COMPLETED', detail: `approval ${approved.id} covers all ${hashes.length} artifact hash(es)` };
      const created = await app.services.approvals.create({
        organizationId,
        projectId,
        operation: 'PUBLISH_REPORT',
        description: `Delivery workflow ${step.key}: approve publishing ${rows.length} artifact(s) to the client portal`,
        artifactIds: rows.map((row) => row.id),
        contentHashes: hashes,
        requestingModule: 'workflows',
        requestedBy: null,
        ttlHours: 72,
      });
      return { status: 'WAITING', detail: `approval ${created.id} requested for ${hashes.length} artifact hash(es)` };
    },

    async publish_approved_content({ organizationId, projectId }) {
      const rows = await clientArtifacts(organizationId, projectId);
      if (rows.length === 0) return { status: 'FAILED', error: 'nothing client-visible to publish' };
      const portal = await ensurePortal(organizationId, projectId, null);
      if (!portal) return { status: 'FAILED', error: 'could not create or find a client portal' };
      const result = await app.services.portals.publish({ organizationId, portalId: portal.id, artifactIds: rows.map((row) => row.id) });
      if (!result) return { status: 'FAILED', error: 'portal not found' };
      if (result.rejected.length > 0) {
        return {
          status: 'FAILED',
          error: `portal refused ${result.rejected.length} artifact(s): ${result.rejected.map((entry) => `${entry.artifactId.slice(0, 8)} ${entry.reason}`).join(', ')}`,
          detail: `${result.published.length} published, ${result.rejected.length} rejected`,
        };
      }
      return { status: 'COMPLETED', detail: `${result.published.length} artifact(s) published to portal ${portal.id}` };
    },

    async generate_delivery_url({ organizationId, projectId }) {
      const portal = await ensurePortal(organizationId, projectId, null);
      if (!portal) return { status: 'FAILED', error: 'no portal to issue a link for' };
      const access = await app.services.portals.issueAccess({ organizationId, portalId: portal.id, label: 'Delivery link', expiresInHours: 720 });
      if (!access) return { status: 'FAILED', error: 'could not issue portal access' };
      return { status: 'COMPLETED', detail: `delivery url ${access.url} expires ${access.expiresAt ? access.expiresAt.toISOString() : 'with the portal'}` };
    },
  };
}
