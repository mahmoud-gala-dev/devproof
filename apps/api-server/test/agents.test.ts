import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, authHeaders, type TestContext } from './helpers.js';

let ctx: TestContext;
let agentToken = '';
let agentId = '';
let folderPath = '';

async function pairingCode(): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/agents/pairing-codes',
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'test agent' },
  });
  expect(response.statusCode).toBe(201);
  return response.json().code as string;
}

beforeAll(async () => {
  ctx = await createTestContext();
  folderPath = await mkdtemp(path.join(tmpdir(), 'devproof-agent-'));
  await mkdir(path.join(folderPath, 'src'), { recursive: true });
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('agent pairing', () => {
  it('requires a signed-in user with agents:manage to mint a pairing code', async () => {
    const response = await ctx.app.inject({ method: 'POST', url: '/api/v1/agents/pairing-codes', payload: {} });
    expect(response.statusCode).toBe(401);
  });

  it('issues a code with a copy-pasteable command and a short expiry', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/agents/pairing-codes',
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(body.command).toContain('devproof-agent pair');
    const ttlMinutes = (new Date(body.expiresAt).getTime() - Date.now()) / 60_000;
    expect(ttlMinutes).toBeGreaterThan(5);
    expect(ttlMinutes).toBeLessThanOrEqual(15);
  });

  it('exchanges a code for a credential once and refuses to reuse it', async () => {
    const code = await pairingCode();
    const pair = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/pair',
      payload: { code, name: 'workstation', platform: 'linux', version: '0.1.0' },
    });
    expect(pair.statusCode).toBe(200);
    const body = pair.json();
    expect(body.agentToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(body.heartbeatIntervalSeconds).toBeGreaterThan(0);
    agentToken = body.agentToken;
    agentId = body.agentId;

    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/pair',
      payload: { code, name: 'second', platform: 'linux', version: '0.1.0' },
    });
    expect(reuse.statusCode).toBe(409);
  });

  it('rejects an unknown pairing code', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/pair',
      payload: { code: 'ZZZZZZZZ', name: 'x', platform: 'linux', version: '0.1.0' },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('agent credential boundary', () => {
  it('rejects an agent credential on human routes', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${agentToken}` },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rejects a session cookie on agent routes', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/heartbeat',
      headers: { cookie: ctx.ownerCookie },
      payload: { status: 'ONLINE' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('accepts a heartbeat and marks the agent online for the dashboard', async () => {
    const beat = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/heartbeat',
      headers: { authorization: `Bearer ${agentToken}` },
      payload: { status: 'ONLINE', version: '0.1.0', uptimeSeconds: 42, folderCount: 1 },
    });
    expect(beat.statusCode).toBe(200);
    expect(beat.json().revoked).toBe(false);

    const list = await ctx.app.inject({ method: 'GET', url: '/api/v1/agents', headers: authHeaders(ctx.ownerCookie) });
    expect(list.statusCode).toBe(200);
    const agent = list.json().items.find((item: { id: string }) => item.id === agentId);
    expect(agent).toMatchObject({ status: 'ONLINE', isOnline: true, platform: 'linux' });
  });
});

describe('authorized folders', () => {
  it('stores an authorized folder and returns it to the agent', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/agents/${agentId}/folders`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { path: folderPath, label: 'demo project', isPrimary: true },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ path: folderPath, isPrimary: true });

    const listed = await ctx.app.inject({
      method: 'GET',
      url: '/api/agent/folders',
      headers: { authorization: `Bearer ${agentToken}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().items).toHaveLength(1);
    expect(listed.json().items[0].path).toBe(folderPath);
  });

  it('refuses a relative folder path', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/agents/${agentId}/folders`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { path: 'projects/app' },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('revocation', () => {
  it('stops a revoked agent from authenticating', async () => {
    const revoked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/agents/${agentId}/revoke`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(revoked.statusCode).toBe(204);

    const beat = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/heartbeat',
      headers: { authorization: `Bearer ${agentToken}` },
      payload: { status: 'ONLINE' },
    });
    expect(beat.statusCode).toBe(401);
  });
});
