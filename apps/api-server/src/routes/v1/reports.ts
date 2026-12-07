import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { artifacts, reports } from '@devproof/database';
import { htmlToPdf } from '@devproof/documentation';
import { assessReadiness, buildExecutiveSummary, buildRecommendations, buildReportHtml, buildReportMarkdown } from '@devproof/reporting';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound, badRequest } from '../../errors.js';

const generateBody = z.object({
  clientName: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  version: z.string().max(60).optional(),
  preparedBy: z.string().max(120).optional(),
  customSections: z.array(z.object({ title: z.string().max(120), body: z.string().max(20_000) })).max(10).default([]),
});
const reportParams = z.object({ id: z.string().uuid() });
const exportQuery = z.object({ format: z.enum(['md', 'html', 'pdf']).default('md') });

export async function reportRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/projects/:id/reports/generate',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['reports'], summary: 'Build a delivery report from recorded data', params: idParamSchema, body: generateBody },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof generateBody>;
      const project = await app.services.projects.get(auth.organizationId, id);
      if (!project) throw notFound('Project not found');
      const analysis = await app.services.analyses.latest(auth.organizationId, id);
      const metrics = await app.services.reports.collectMetrics(auth.organizationId, id, analysis?.report ?? null);
      const readiness = assessReadiness(metrics);
      const markdown = buildReportMarkdown(
        {
          projectName: project.name,
          clientName: body.clientName,
          company: body.company,
          version: body.version,
          preparedBy: body.preparedBy,
          reportDate: new Date().toISOString().slice(0, 10),
        },
        metrics,
        {
          executiveSummary: buildExecutiveSummary(metrics, readiness),
          recommendations: buildRecommendations(metrics),
          deliveryReadiness: readiness,
        },
        body.customSections,
      );
      const originalName = `${project.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-report.md`;
      const stored = await app.artifacts.put({
        data: Buffer.from(markdown, 'utf8'),
        originalName,
        mimeType: 'text/markdown',
        projectId: id,
        kind: 'REPORT',
      });
      const [artifactRow] = await app.db
        .insert(artifacts)
        .values({
          organizationId: auth.organizationId,
          projectId: id,
          kind: 'REPORT',
          mimeType: stored.mimeType,
          byteSize: stored.byteSize,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          originalName,
        })
        .onConflictDoUpdate({ target: [artifacts.projectId, artifacts.sha256], set: { byteSize: stored.byteSize } })
        .returning();
      const saved = await app.services.reports.save({
        organizationId: auth.organizationId,
        projectId: id,
        title: `${project.name} - Delivery Report`,
        kind: 'MARKDOWN',
        artifactId: artifactRow!.id,
        content: markdown,
      });
      return { ...saved, readiness: readiness.status, bytes: Buffer.byteLength(markdown, 'utf8'), markdown };
    },
  );

  app.get(
    '/projects/:id/reports',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['reports'], summary: 'Reports for a project', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return { items: await app.services.reports.list(auth.organizationId, id) };
    },
  );

  app.get(
    '/reports/:id/export',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['reports'], summary: 'Export a report as markdown, HTML or PDF', params: reportParams, querystring: exportQuery } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof reportParams>;
      const { format } = request.query as z.infer<typeof exportQuery>;
      const [row] = await app.db.select().from(reports).where(eq(reports.id, id)).limit(1);
      if (!row || row.organizationId !== auth.organizationId) throw notFound('Report not found');
      const list = await app.services.reports.list(auth.organizationId, row.projectId);
      const current = list.find((item) => item.id === id);
      if (!current?.artifactId) throw badRequest('Report has no stored artifact');
      const [artifact] = await app.db.select().from(artifacts).where(eq(artifacts.id, current.artifactId)).limit(1);
      if (!artifact) throw notFound('Report artifact missing');
      const markdown = (await app.artifacts.get(artifact.storageKey)).toString('utf8');
      if (format === 'md') return reply.header('content-type', 'text/markdown; charset=utf-8').send(markdown);
      const html = buildReportHtml(
        { projectName: row.title.replace(/ - Delivery Report$/, ''), reportDate: new Date().toISOString().slice(0, 10) },
        markdown,
      );
      if (format === 'html') return reply.header('content-type', 'text/html; charset=utf-8').send(html);
      const pdf = await htmlToPdf(html, `/tmp/devproof-artifacts/pdfs/report-${id}-v${current.version}.pdf`);
      if (pdf.status !== 'RENDERED' || !pdf.path) throw badRequest(`PDF export blocked: ${pdf.reason ?? 'unknown'}`);
      const { readFile } = await import('node:fs/promises');
      const data = await readFile(pdf.path);
      return reply.header('content-type', 'application/pdf').send(data);
    },
  );
}
