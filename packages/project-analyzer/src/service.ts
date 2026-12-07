import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { analysisFindings, analysisRuns } from '@devproof/database';
import type { AnalysisReport, Finding, Severity } from './types.js';

export interface AnalysisRunView {
  id: string;
  projectId: string;
  status: string;
  mode: string;
  rootPath: string;
  report: AnalysisReport;
  technologyCount: number;
  routeCount: number;
  issueCount: number;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
}

const SEVERITIES: readonly Severity[] = ['INFO', 'LOW', 'MEDIUM', 'HIGH'];

function findingKind(finding: Finding): string {
  return finding.code === 'ENV_FILE_PRESENT' || finding.code === 'NO_GITIGNORE' ? 'SECURITY' : 'ISSUE';
}

export class AnalysisService {
  constructor(private readonly db: Database) {}

  async save(input: {
    organizationId: string;
    projectId: string;
    versionId?: string | null;
    jobId?: string | null;
    agentId?: string | null;
    report: AnalysisReport;
  }): Promise<AnalysisRunView> {
    const report = input.report;
    return this.db.transaction(async (tx) => {
      const [run] = await tx
        .insert(analysisRuns)
        .values({
          organizationId: input.organizationId,
          projectId: input.projectId,
          versionId: input.versionId ?? null,
          jobId: input.jobId ?? null,
          agentId: input.agentId ?? null,
          status: 'COMPLETED',
          mode: report.mode,
          rootPath: report.rootPath,
          report: report as unknown as Record<string, unknown>,
          technologyCount: report.technologies.length,
          routeCount: report.routes.length,
          issueCount: report.verifiedFindings.length + report.inferredFindings.length,
          durationMs: report.durationMs,
          completedAt: new Date(),
        })
        .returning();
      if (!run) throw new Error('failed to persist analysis run');

      const findings = [...report.verifiedFindings, ...report.inferredFindings];
      if (findings.length > 0) {
        await tx.insert(analysisFindings).values(
          findings.map((finding) => ({
            organizationId: input.organizationId,
            analysisRunId: run.id,
            kind: findingKind(finding),
            severity: SEVERITIES.includes(finding.severity) ? finding.severity : 'INFO',
            source: finding.source,
            title: finding.title,
            detail: finding.detail,
            evidence: { code: finding.code, evidence: finding.evidence } as Record<string, unknown>,
          })),
        );
      }

      return this.toView(run);
    });
  }

  async latest(organizationId: string, projectId: string): Promise<AnalysisRunView | null> {
    const [row] = await this.db
      .select()
      .from(analysisRuns)
      .where(and(eq(analysisRuns.organizationId, organizationId), eq(analysisRuns.projectId, projectId)))
      .orderBy(desc(analysisRuns.startedAt))
      .limit(1);
    return row ? this.toView(row) : null;
  }

  async history(organizationId: string, projectId: string, limit = 10): Promise<AnalysisRunView[]> {
    const rows = await this.db
      .select()
      .from(analysisRuns)
      .where(and(eq(analysisRuns.organizationId, organizationId), eq(analysisRuns.projectId, projectId)))
      .orderBy(desc(analysisRuns.startedAt))
      .limit(limit);
    return rows.map((row) => this.toView(row));
  }

  private toView(row: typeof analysisRuns.$inferSelect): AnalysisRunView {
    return {
      id: row.id,
      projectId: row.projectId,
      status: row.status,
      mode: row.mode,
      rootPath: row.rootPath,
      report: row.report as unknown as AnalysisReport,
      technologyCount: row.technologyCount,
      routeCount: row.routeCount,
      issueCount: row.issueCount,
      durationMs: row.durationMs,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }
}
