/**
 * NOT part of the default suite: vitest only picks up `*.test.ts`, and this run needs
 * more wall-clock time than one command window here gives it (it starts the real agent
 * program, waits for it to claim a job, and the validator opens a browser). Run it by
 * hand with:
 *
 *   npx vitest run --include apps/api-server/test/agent-validation.manual.ts
 *
 * It is kept as the next step rather than deleted: it pairs the real agent, starts it,
 * queues a validation and asserts the row is written from the agent's own report.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { desc, eq } from 'drizzle-orm';
import { schema, tourValidations, tourVersions } from '@devproof/database';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

const agentEntry = path.resolve(process.cwd(), 'apps/local-agent/dist/index.js');

let ctx: TestContext;
let versionId = '';
let home = '';
let agent: ChildProcess | null = null;

function run(args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [agentEntry, ...args], { env });
    let out = '';
    child.stdout?.on('data', (chunk) => (out += String(chunk)));
    child.stderr?.on('data', (chunk) => (out += String(chunk)));
    child.on('exit', (code) => resolve({ code, out }));
  });
}

/**
 * The real agent program, not a test double: it pairs itself with a code, then runs as
 * a process and claims the validation job the API queued. The row the publish gate
 * reads is written from the agent's own report, so this is the path a user takes.
 */
describe('a paired agent process runs a validation job', () => {
  beforeAll(async () => {
    ctx = await createTestContext();
    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const address = ctx.app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const server = `http://127.0.0.1:${port}`;

    const client = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: authHeaders(ctx.ownerCookie),
      payload: { name: 'Nile Retail', company: 'Nile LLC' },
    });
    const project = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        name: 'Shopfront',
        type: 'WEB_APP',
        clientId: client.json().id,
        // Nothing listens here: the run is expected to report that it could not open
        // the page. What matters is that the report arrives and becomes a row.
        sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'http://127.0.0.1:1' }],
      },
    });
    const projectId = project.json().id;
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'v1', notes: 'first build' },
    });
    const tour = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tours`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        name: 'Checkout walkthrough',
        kind: 'CUSTOMER',
        defaultLocale: 'en',
        steps: [
          {
            position: 1,
            kind: 'EXPLAIN',
            route: '/',
            selector: { primary: '#cart', fallbacks: [] },
            title: { en: 'Open the cart', ar: 'افتح السلة' },
            description: { en: 'The cart holds the order.', ar: 'السلة فيها الطلب.' },
          },
        ],
      },
    });
    expect(tour.statusCode).toBe(201);
    const [row] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.tourId, tour.json().tour.id));
    versionId = row!.id;

    const code = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/agents/pairing-codes',
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'e2e agent' },
    });
    expect([200, 201]).toContain(code.statusCode);
    const pairingCode = code.json().code ?? code.json().pairingCode;
    expect(pairingCode).toBeTruthy();

    home = await mkdtemp(path.join(tmpdir(), 'devproof-agent-'));
    const env = { ...process.env, DEVPROOF_HOME: home };
    const paired = await run(['pair', '--server', server, '--code', String(pairingCode)], env);
    expect(paired.code, paired.out).toBe(0);

    agent = spawn(process.execPath, [agentEntry, 'start'], { env, stdio: 'ignore' });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }, 120_000);

  afterAll(async () => {
    agent?.kill('SIGTERM');
    if (home) await rm(home, { recursive: true, force: true });
    await ctx.app.close();
    await ctx.handle.close();
  });

  it('queues the run, lets the agent claim it, and writes the validation row from its report', async () => {
    const queued = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/validate`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(queued.statusCode, queued.body).toBe(201);
    const jobId = queued.json().job.id;

    let row: typeof tourValidations.$inferSelect | undefined;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      [row] = await ctx.handle.db.select().from(tourValidations).where(eq(tourValidations.tourVersionId, versionId)).orderBy(desc(tourValidations.createdAt)).limit(1);
      if (row) break;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }

    expect(row, 'no validation row was written by the agent run').toBeTruthy();
    expect(row!.jobId).toBe(jobId);
    expect(row!.agentId).toBeTruthy();
    // The page it was told to open is not there, so the run cannot be a pass.
    expect(['BLOCKED', 'FAILED']).toContain(row!.status);
    expect(row!.contentHash).toBeTruthy();
    expect(Array.isArray(row!.checks)).toBe(true);
    expect((row!.checks as unknown[]).length).toBeGreaterThan(0);
  }, 150_000);
});
