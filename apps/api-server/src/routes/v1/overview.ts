import { sql } from 'drizzle-orm';
import type { AppInstance } from '../../types.js';
import { agents, artifacts, clients, testResults, testRuns } from '@devproof/database';
import { requireAuth } from '../../plugins/auth.js';

/**
 * Every number here is a count from the database. Nothing is estimated, and a
 * table that is still empty in Phase 01/02 reports zero rather than a placeholder.
 */
export async function overviewRoutes(app: AppInstance): Promise<void> {
  app.get('/overview', { preHandler: requireAuth(), schema: { tags: ['overview'], summary: 'Dashboard overview' } }, async (request) => {
    const auth = request.auth!;
    const organizationId = auth.organizationId;
    const [projects, clientCount, agentCounts, jobCounts, testCounts, approvalCount, recent] = await Promise.all([
      app.services.projects.summary(organizationId),
      app.db.select({ total: sql<number>`count(*)::int` }).from(clients).where(sql`${clients.organizationId} = ${organizationId} and ${clients.deletedAt} is null`),
      app.db
        .select({
          total: sql<number>`count(*)::int`,
          online: sql<number>`count(*) filter (where ${agents.status} = 'ONLINE')::int`,
        })
        .from(agents)
        .where(sql`${agents.organizationId} = ${organizationId} and ${agents.revokedAt} is null`),
      app.services.jobs.summary(organizationId),
      app.db
        .select({
          runs: sql<number>`(select count(*)::int from ${testRuns} where ${testRuns.organizationId} = ${organizationId})`,
          failedResults: sql<number>`(
            select count(*)::int from ${testResults} tr
            join ${testRuns} r on r.id = tr.run_id
            where r.organization_id = ${organizationId} and tr.status = 'FAILED'
          )`,
          artifacts: sql<number>`(select count(*)::int from ${artifacts} where ${artifacts.organizationId} = ${organizationId})`,
        })
        .from(sql`(select 1) as one`),
      app.db.execute(sql`select count(*)::int as pending from approvals where organization_id = ${organizationId} and status = 'PENDING'`),
      app.services.activity.list(organizationId, { page: 1, pageSize: 8 }),
    ]);

    const pendingApprovals = (approvalCount as unknown as { rows?: Array<{ pending: number }> }).rows?.[0]?.pending ?? 0;

    return {
      projects,
      clients: { total: clientCount[0]?.total ?? 0 },
      agents: agentCounts[0] ?? { total: 0, online: 0 },
      jobs: jobCounts,
      tests: {
        runs: testCounts[0]?.runs ?? 0,
        failedResults: testCounts[0]?.failedResults ?? 0,
        artifacts: testCounts[0]?.artifacts ?? 0,
      },
      pendingApprovals,
      recentActivity: recent.items.map((item) => ({
        id: item.id,
        action: item.action,
        entityType: item.entityType,
        entityId: item.entityId,
        summary: item.summary,
        actorName: item.actorName,
        createdAt: item.createdAt,
      })),
    };
  });
}
