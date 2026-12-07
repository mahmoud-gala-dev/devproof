import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, authHeaders, type TestContext, OWNER_EMAIL, OWNER_PASSWORD } from './helpers.js';

let ctx: TestContext;
let clientId: string;
let projectId: string;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('health and auth', () => {
  it('reports database health', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('rejects unauthenticated access with a machine-readable error', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/v1/overview' });
    expect(response.statusCode).toBe(401);
    const body = response.json();
    expect(body.error.code).toBe('UNAUTHENTICATED');
    expect(body.error.requestId).toBeTruthy();
  });

  it('rejects a wrong password without revealing whether the email exists', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: OWNER_EMAIL, password: 'definitely-wrong-1234' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Email or password is incorrect');
  });

  it('signs in, sets an http-only cookie and never returns the token in the body', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const body = response.json();
    expect(body.user.role).toBe('OWNER');
    expect(JSON.stringify(body)).not.toMatch(/dp_session=|token/i);
  });

  it('returns the current session and signs out', async () => {
    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authHeaders(ctx.ownerCookie) });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(OWNER_EMAIL);

    // Sign out of a throwaway session so the shared fixture cookie stays valid.
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    const rawCookie = String(login.headers['set-cookie']);
    const throwaway = rawCookie.split(';')[0]!;

    const logout = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: authHeaders(throwaway) });
    expect(logout.statusCode).toBe(204);

    const after = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authHeaders(throwaway) });
    expect(after.statusCode).toBe(401);
  });
});

describe('clients and projects', () => {
  it('validates input and returns field-level details', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: authHeaders(ctx.ownerCookie),
      payload: { name: 'x', sources: [{ kind: 'LOCAL_DIRECTORY', locator: '../etc/passwd' }] },
    });
    expect(response.statusCode).toBe(400);
    const details = response.json().error.details as Array<{ path: string }>;
    expect(details.some((detail) => detail.path === 'name')).toBe(true);
    expect(details.some((detail) => detail.path === 'sources.0.locator')).toBe(true);
  });

  it('creates a client and lists it with a project count', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: authHeaders(ctx.ownerCookie),
      payload: { name: 'Nile Retail', company: 'Nile LLC', contactEmail: 'ops@nile.example' },
    });
    expect(created.statusCode).toBe(201);
    clientId = created.json().id;

    const list = await ctx.app.inject({ method: 'GET', url: '/api/v1/clients', headers: authHeaders(ctx.ownerCookie) });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().items[0]).toMatchObject({ name: 'Nile Retail', projectCount: 0 });
  });

  it('creates a project with sources and reads it back', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        name: 'Nile Storefront',
        description: 'Customer storefront',
        type: 'WEB_APP',
        clientId,
        technologyTags: ['react', 'vite'],
        sources: [
          { kind: 'LOCAL_DIRECTORY', locator: 'E:\\projects\\nile' },
          { kind: 'PUBLIC_WEBSITE', locator: 'https://nile.example' },
        ],
      },
    });
    expect(created.statusCode).toBe(201);
    projectId = created.json().id;

    const detail = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}`, headers: authHeaders(ctx.ownerCookie) });
    expect(detail.statusCode).toBe(200);
    const body = detail.json();
    expect(body.key).toBe('nile-storefront');
    expect(body.sources).toHaveLength(2);
    expect(body.sources[0].isPrimary).toBe(true);
    expect(body.client.name).toBe('Nile Retail');
  });

  it('updates a project and archives it', async () => {
    const patch = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projectId}`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { status: 'ARCHIVED', technologyTags: ['react', 'vite', 'fastify'] },
    });
    expect(patch.statusCode).toBe(204);

    const detail = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}`, headers: authHeaders(ctx.ownerCookie) });
    expect(detail.json().status).toBe('ARCHIVED');
    expect(detail.json().technologyTags).toContain('fastify');
  });

  it('creates versions and rejects duplicate labels', async () => {
    const first = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'v1.0.0', notes: 'delivery candidate' },
    });
    expect(first.statusCode).toBe(201);

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'v1.0.0' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('CONFLICT');

    const versions = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(versions.json().items).toHaveLength(1);
    expect(versions.json().items[0].isCurrent).toBe(true);
  });

  it('refuses to delete a client that still owns a project', async () => {
    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/clients/${clientId}?confirm=true`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toMatch(/still has 1 project/);
  });

  it('requires confirm=true to delete a project', async () => {
    const withoutConfirm = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(withoutConfirm.statusCode).toBe(400);
  });

  it('queues a job idempotently and reports it on the dashboard', async () => {
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/jobs',
      headers: authHeaders(ctx.ownerCookie),
      payload: { projectId, type: 'PROJECT_ANALYSIS', idempotencyKey: 'analysis-1' },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().created).toBe(true);

    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/jobs',
      headers: authHeaders(ctx.ownerCookie),
      payload: { projectId, type: 'PROJECT_ANALYSIS', idempotencyKey: 'analysis-1' },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().created).toBe(false);

    const overview = await ctx.app.inject({ method: 'GET', url: '/api/v1/overview', headers: authHeaders(ctx.ownerCookie) });
    expect(overview.statusCode).toBe(200);
    const body = overview.json();
    expect(body.projects.total).toBe(1);
    expect(body.clients.total).toBe(1);
    expect(body.jobs.queued).toBe(1);
    expect(body.tests.runs).toBe(0);
    expect(Array.isArray(body.recentActivity)).toBe(true);
    expect(body.recentActivity.map((item: { action: string }) => item.action)).toContain('PROJECT_CREATED');
  });

  it('returns activity for the organization and for one project', async () => {
    const all = await ctx.app.inject({ method: 'GET', url: '/api/v1/activity', headers: authHeaders(ctx.ownerCookie) });
    expect(all.statusCode).toBe(200);
    expect(all.json().total).toBeGreaterThan(0);

    const scoped = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/activity`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(scoped.statusCode).toBe(200);
    expect(scoped.json().items.every((item: { entityId: string }) => item.entityId === projectId)).toBe(true);
  });

  it('returns 404 for an unknown route and 400 for a malformed id', async () => {
    const missing = await ctx.app.inject({ method: 'GET', url: '/api/v1/nope', headers: authHeaders(ctx.ownerCookie) });
    expect(missing.statusCode).toBe(404);
    const badId = await ctx.app.inject({ method: 'GET', url: '/api/v1/projects/not-a-uuid', headers: authHeaders(ctx.ownerCookie) });
    expect(badId.statusCode).toBe(400);
  });

  it('documents the API in OpenAPI', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
    expect(response.statusCode).toBe(200);
    const spec = response.json();
    expect(Object.keys(spec.paths).length).toBeGreaterThanOrEqual(20);
    expect(spec.paths['/projects']).toBeTruthy();
  });
});

describe('role-based authorization', () => {
  it('lets a reviewer read but not write', async () => {
    const read = await ctx.app.inject({ method: 'GET', url: '/api/v1/projects', headers: authHeaders(ctx.reviewerCookie) });
    expect(read.statusCode).toBe(200);

    const write = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: authHeaders(ctx.reviewerCookie),
      payload: { name: 'Reviewer Project', type: 'API', sources: [] },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().error.code).toBe('FORBIDDEN');
  });

  it('keeps organizations isolated', async () => {
    const list = await ctx.app.inject({ method: 'GET', url: '/api/v1/projects', headers: authHeaders(ctx.outsiderCookie) });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(0);

    const direct = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}`,
      headers: authHeaders(ctx.outsiderCookie),
    });
    expect(direct.statusCode).toBe(404);
  });
});
