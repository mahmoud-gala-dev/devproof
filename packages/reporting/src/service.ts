import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { artifacts, reportVersions, reports, testResults, testRuns } from '@devproof/database';
import type { ReportMetrics } from './types.js';

export const hashReport = (content: string): string => createHash('sha256').update(content, 'utf8').digest('hex');

export class ReportService {
  constructor(private readonly db: Database) {}

  /** Everything here is read from records. Missing data stays null. */
  async collectMetrics(organizationId: string, projectId: string, analysisReport: {
    stats: { files: number; directories: number };
    technologies: Array<{ name: string }>;
    routes: Array<{ path: string }>;
    verifiedFindings: Array<{ code: string; title: string; severity: string }>;
  } | null): Promise<ReportMetrics> {
    const runs = await this.db
      .select()
      .from(testRuns)
      .where(and(eq(testRuns.organizationId, organizationId), eq(testRuns.projectId, projectId)))
      .orderBy(desc(testRuns.createdAt))
      .limit(20);

    const runIds = runs.map((run) => run.id);
    const cases = runIds.length > 0 ? await this.db.select().from(testResults).where(inArray(testResults.runId, runIds)) : [];
    const runKind = new Map(runs.map((run) => [run.id, run.kind]));

    // A failure only counts while its run is the newest of its kind. Runs are
    // ordered newest first, so the first run of each kind is the current one.
    const currentRunIds = new Set<string>();
    const seenKinds = new Set<string>();
    for (const run of runs) {
      if (seenKinds.has(run.kind)) continue;
      seenKinds.add(run.kind);
      currentRunIds.add(run.id);
    }
    const failing = cases.filter((item) => item.status === 'FAILED' && currentRunIds.has(item.runId));

    const files = await this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.projectId, projectId)))
      .orderBy(desc(artifacts.createdAt))
      .limit(200);

    const timed = cases.filter((item) => item.durationMs !== null).sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0));
    const totalRunMs = runs.reduce((sum, run) => sum + (run.durationMs ?? 0), 0);

    return {
      filesAnalysed: analysisReport ? analysisReport.stats.files : null,
      directories: analysisReport ? analysisReport.stats.directories : null,
      technologies: analysisReport ? analysisReport.technologies.map((tech) => tech.name) : [],
      routes: analysisReport ? analysisReport.routes.length : null,
      testRuns: runs.map((run) => ({
        kind: run.kind,
        status: run.status,
        counts: { PASSED: run.passed, FAILED: run.failed, SKIPPED: run.skipped, BLOCKED: run.blocked, NOT_RUN: run.notRun, INCONCLUSIVE: run.inconclusive },
        durationMs: run.durationMs,
        environment: run.environment,
        startedAt: run.startedAt ? run.startedAt.toISOString() : null,
      })),
      failingCases: failing.map((item) => ({
        run: runKind.get(item.runId) ?? 'unknown',
        name: item.name,
        error: item.errorMessage,
        durationMs: item.durationMs,
      })),
      screenshots: files.filter((file) => file.kind === 'SCREENSHOT').map((file) => ({ name: file.originalName, url: `/api/v1/artifacts/${file.id}/file` })),
      videos: files.filter((file) => file.kind === 'VIDEO').map((file) => ({ name: file.originalName, url: `/api/v1/artifacts/${file.id}/file`, bytes: file.byteSize })),
      findings: analysisReport ? analysisReport.verifiedFindings.map((finding) => ({ code: finding.code, title: finding.title, severity: finding.severity })) : [],
      performance: {
        slowestTestMs: timed.length > 0 ? timed[0]!.durationMs : null,
        slowestTestName: timed.length > 0 ? timed[0]!.name : null,
        totalRunMs: runs.length > 0 ? totalRunMs : null,
      },
    };
  }

  async save(input: { organizationId: string; projectId: string; title: string; kind: 'HTML' | 'PDF' | 'MARKDOWN'; artifactId: string; content: string }) {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(reports)
        .where(and(eq(reports.organizationId, input.organizationId), eq(reports.projectId, input.projectId), eq(reports.title, input.title)))
        .limit(1);
      const hash = hashReport(input.content);
      if (!existing) {
        const [created] = await tx
          .insert(reports)
          .values({ organizationId: input.organizationId, projectId: input.projectId, kind: input.kind, title: input.title, artifactId: input.artifactId })
          .returning();
        await tx.insert(reportVersions).values({ reportId: created!.id, version: 1, contentHash: hash, artifactId: input.artifactId });
        return { id: created!.id, version: 1, contentHash: hash, action: 'CREATED' as const };
      }
      const [latest] = await tx
        .select()
        .from(reportVersions)
        .where(eq(reportVersions.reportId, existing.id))
        .orderBy(desc(reportVersions.version))
        .limit(1);
      if (latest?.contentHash === hash) return { id: existing.id, version: latest.version, contentHash: hash, action: 'UNCHANGED' as const };
      const next = (latest?.version ?? 0) + 1;
      await tx.insert(reportVersions).values({ reportId: existing.id, version: next, contentHash: hash, artifactId: input.artifactId });
      await tx.update(reports).set({ artifactId: input.artifactId, updatedAt: new Date() }).where(eq(reports.id, existing.id));
      return { id: existing.id, version: next, contentHash: hash, action: 'UPDATED' as const };
    });
  }

  async list(organizationId: string, projectId: string) {
    const rows = await this.db
      .select()
      .from(reports)
      .where(and(eq(reports.organizationId, organizationId), eq(reports.projectId, projectId)))
      .orderBy(desc(reports.updatedAt));
    const out = [];
    for (const row of rows) {
      const [latest] = await this.db
        .select()
        .from(reportVersions)
        .where(eq(reportVersions.reportId, row.id))
        .orderBy(desc(reportVersions.version))
        .limit(1);
      out.push({
        id: row.id,
        title: row.title,
        kind: row.kind,
        version: latest?.version ?? 0,
        contentHash: latest?.contentHash ?? '',
        artifactId: row.artifactId,
        url: row.artifactId ? `/api/v1/artifacts/${row.artifactId}/file` : null,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
    return out;
  }
}
