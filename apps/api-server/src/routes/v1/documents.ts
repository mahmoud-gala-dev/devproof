import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { artifacts } from '@devproof/database';
import { DocumentConflictError, generateAll, htmlToPdf, renderHtmlDocument, type DocumentSource } from '@devproof/documentation';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound, badRequest } from '../../errors.js';

const generateBody = z.object({ force: z.boolean().default(false) });
const editBody = z.object({ content: z.string().min(1).max(400_000) });
const docParams = z.object({ id: z.string().uuid() });
const exportQuery = z.object({ format: z.enum(['md', 'html', 'pdf']).default('md') });

export async function documentRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/projects/:id/documents/generate',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['documents'], summary: 'Generate the four documents from the latest analysis', params: idParamSchema, body: generateBody },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { force } = request.body as z.infer<typeof generateBody>;
      const analysis = await app.services.analyses.latest(auth.organizationId, id);
      if (!analysis) throw badRequest('Run a project analysis first: documents are generated from it');
      const project = await app.services.projects.get(auth.organizationId, id);
      if (!project) throw notFound('Project not found');
      const report = analysis.report;
      const shots = await app.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.organizationId, auth.organizationId), eq(artifacts.projectId, id), eq(artifacts.kind, 'SCREENSHOT')))
        .orderBy(desc(artifacts.createdAt))
        .limit(20);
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
      const results: Array<Record<string, unknown>> = [];
      for (const document of generateAll(source)) {
        try {
          const saved = await app.services.documentation.saveGenerated({
            organizationId: auth.organizationId,
            projectId: id,
            category: document.category,
            title: document.title,
            content: document.markdown,
            force,
          });
          results.push({ category: document.category, action: saved.action, version: saved.document.version, contentHash: saved.document.contentHash });
        } catch (error) {
          if (error instanceof DocumentConflictError) {
            results.push({ category: document.category, action: 'CONFLICT', message: error.message });
            continue;
          }
          throw error;
        }
      }
      return { items: results };
    },
  );

  app.get(
    '/projects/:id/documents',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['documents'], summary: 'Documents for a project', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return { items: await app.services.documentation.list(auth.organizationId, id) };
    },
  );

  app.get(
    '/documents/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['documents'], summary: 'One document with its latest content', params: docParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof docParams>;
      const document = await app.services.documentation.get(auth.organizationId, id);
      if (!document) throw notFound('Document not found');
      return document;
    },
  );

  app.put(
    '/documents/:id',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['documents'], summary: 'Save a manual edit as a new version', params: docParams, body: editBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof docParams>;
      const { content } = request.body as z.infer<typeof editBody>;
      return app.services.documentation.saveManual({ organizationId: auth.organizationId, documentId: id, content });
    },
  );

  app.get(
    '/documents/:id/versions',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['documents'], summary: 'Version history', params: docParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof docParams>;
      const versions = await app.services.documentation.versions(auth.organizationId, id);
      if (!versions) throw notFound('Document not found');
      return { items: versions };
    },
  );

  app.get(
    '/documents/:id/export',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['documents'], summary: 'Export as markdown, HTML or PDF', params: docParams, querystring: exportQuery } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof docParams>;
      const { format } = request.query as z.infer<typeof exportQuery>;
      const document = await app.services.documentation.get(auth.organizationId, id);
      if (!document) throw notFound('Document not found');
      const base = document.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      if (format === 'md') return reply.header('content-type', 'text/markdown; charset=utf-8').send(document.content);
      const html = renderHtmlDocument(document.title, document.content);
      if (format === 'html') return reply.header('content-type', 'text/html; charset=utf-8').send(html);
      const pdf = await htmlToPdf(html, `/tmp/devproof-artifacts/pdfs/${base}-v${document.version}.pdf`);
      if (pdf.status !== 'RENDERED' || !pdf.path) throw badRequest(`PDF export blocked: ${pdf.reason ?? 'unknown reason'}`);
      const { readFile } = await import('node:fs/promises');
      const data = await readFile(pdf.path);
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `inline; filename="${base}-v${document.version}.pdf"`)
        .send(data);
    },
  );
}
