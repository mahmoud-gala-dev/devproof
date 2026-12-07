import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDatabase, runMigrations, type DatabaseHandle } from '@devproof/database';

let handle: DatabaseHandle;

beforeAll(async () => {
  handle = await createDatabase({ url: 'pglite://memory', memory: true });
  await runMigrations(handle);
});

afterAll(async () => {
  await handle.close();
});

describe('schema', () => {
  it('creates the full Phase 01/02 table set including Part 2 placeholders', async () => {
    const result = await handle.db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const rows = (result as unknown as { rows: Array<{ table_name: string }> }).rows;
    const names = rows.map((row) => row.table_name);
    expect(names.length).toBeGreaterThanOrEqual(34);
    for (const table of [
      'users',
      'organizations',
      'memberships',
      'clients',
      'projects',
      'project_sources',
      'project_versions',
      'agents',
      'agent_pairings',
      'jobs',
      'job_executions',
      'job_logs',
      'test_runs',
      'test_results',
      'artifacts',
      'audit_logs',
      'approvals',
      'client_portals',
      'portal_accesses',
      'documents',
      'workflows',
    ]) {
      expect(names).toContain(table);
    }
  });

  it('refuses a PASSED test result that never executed', async () => {
    await expect(
      handle.db.execute(sql`insert into test_results (run_id, name, status) values (gen_random_uuid(), 'fake', 'PASSED')`),
    ).rejects.toThrow(/test_results_passed_requires_execution/);
  });

  it('refuses an unknown job status', async () => {
    const org = await handle.db.execute(sql`insert into organizations (name, slug) values ('t', 't-schema') returning id`);
    const orgId = (org as unknown as { rows: Array<{ id: string }> }).rows[0]!.id;
    await expect(
      handle.db.execute(
        sql`insert into jobs (organization_id, project_id, type, status) values (${orgId}, gen_random_uuid(), 'PROJECT_ANALYSIS', 'NOPE')`,
      ),
    ).rejects.toThrow();
  });
});
