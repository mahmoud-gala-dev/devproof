/**
 * The real agent program, not a test double: it pairs itself with a code, runs as a
 * process, claims the job the API queued, and the row the publish gate reads is written
 * from its own report.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { openSync } from 'node:fs';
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
let site: Server | null = null;

// A page the agent can actually check: two visible targets, nothing over them.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>
<style>body{font-family:system-ui,sans-serif;padding:48px;margin:0}button{font-size:16px;padding:14px 22px;margin:8px}</style>
</head><body><h1>Shop</h1><p>Everything you need.</p><button id="cart">Cart</button><button id="checkout">Checkout</button></body></html>`;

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
    site = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    });
    await new Promise<void>((resolve) => site!.listen(0, '127.0.0.1', () => resolve()));
    const siteAddress = site.address();
    const siteOrigin = `http://127.0.0.1:${typeof siteAddress === 'object' && siteAddress ? siteAddress.port : 0}`;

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
        sources: [{ kind: 'PUBLIC_WEBSITE', locator: siteOrigin }],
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

    // The agent's own output is the only way to see why a claim did or did not happen.
    const log = openSync(path.join(home, 'agent.log'), 'a');
    console.log('AGENT_LOG=' + path.join(home, 'agent.log'));
    agent = spawn(process.execPath, [agentEntry, 'start'], { env, stdio: ['ignore', log, log] });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }, 120_000);

  afterAll(async () => {
    agent?.kill('SIGTERM');
    await new Promise<void>((resolve) => (site ? site.close(() => resolve()) : resolve()));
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
    // The page is really there, so a pass is possible: the agent's own checks decide.
    expect(row!.status, `${row!.reason} :: ${JSON.stringify((row!.checks as Array<Record<string, unknown>>).map((check) => `${check.id}=${check.status}:${check.detail}`))}`).toBe('PASSED');
    expect(row!.contentHash).toBeTruthy();
    expect(Array.isArray(row!.checks)).toBe(true);
    expect((row!.checks as unknown[]).length).toBeGreaterThan(0);
  }, 150_000);
});
