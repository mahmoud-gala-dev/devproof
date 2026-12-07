import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, schema, type DatabaseHandle } from '@devproof/database';
import { hashPassword } from '@devproof/security';
import { buildApp, type App } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { authHeaders } from './helpers.js';

let app: App;
let handle: DatabaseHandle;
let cookie: string;
const email = 'sec@test.local';
const password = 'security-password-1234';

beforeAll(async () => {
  handle = await createDatabase({ url: 'pglite://memory', memory: true });
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    LOG_LEVEL: 'silent',
    LOGIN_RATE_LIMIT_MAX: '3',
    SESSION_TTL_HOURS: '1',
  } as NodeJS.ProcessEnv);
  const built = await buildApp({ env, database: handle });
  app = built.app;

  const [org] = await handle.db.insert(schema.organizations).values({ name: 'Sec', slug: 'sec-org' }).returning();
  const [user] = await handle.db
    .insert(schema.users)
    .values({ email, name: 'Sec', passwordHash: await hashPassword(password) })
    .returning();
  await handle.db.insert(schema.memberships).values({ organizationId: org!.id, userId: user!.id, role: 'OWNER' });

  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  cookie = String(login.headers['set-cookie']).split(';')[0]!;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe('input handling', () => {
  it('treats a SQL injection attempt as a literal search string', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/projects?q=${encodeURIComponent("'; drop table projects; --")}`,
      headers: authHeaders(cookie),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().total).toBe(0);

    const stillThere = await app.inject({ method: 'GET', url: '/api/v1/projects', headers: authHeaders(cookie) });
    expect(stillThere.statusCode).toBe(200);
  });

  it('rejects path traversal in a project source', async () => {
    for (const locator of ['../../etc/passwd', 'C:\\projects\\..\\..\\windows', '/etc/shadow']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: authHeaders(cookie),
        payload: { name: 'Traversal attempt', sources: [{ kind: 'LOCAL_DIRECTORY', locator }] },
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it('rejects non-http URLs for website and repository sources', async () => {
    for (const locator of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<script>1</script>']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: authHeaders(cookie),
        payload: { name: 'Bad URL', sources: [{ kind: 'PUBLIC_WEBSITE', locator }] },
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it('ignores unexpected fields instead of trusting them', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: authHeaders(cookie),
      payload: { name: 'Extra Fields Ltd', role: 'OWNER', organizationId: 'attacker-org' },
    });
    expect(response.statusCode).toBe(201);
    const detail = await app.inject({ method: 'GET', url: `/api/v1/clients/${response.json().id}`, headers: authHeaders(cookie) });
    expect(detail.json().name).toBe('Extra Fields Ltd');
    expect(detail.json().organizationId).toBeUndefined();
  });

  it('rejects a body over the size limit', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: { ...authHeaders(cookie), 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'x'.repeat(3 * 1024 * 1024) }),
    });
    expect(response.statusCode).toBe(413);
  });
});

describe('session handling', () => {
  it('rejects a forged session cookie', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: 'dp_session=forged-token-value-that-is-long-enough' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rate limits repeated login attempts', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'wrong-password-attempt' },
      });
      codes.push(response.statusCode);
    }
    expect(codes).toContain(429);
    expect(codes.filter((code) => code === 401).length).toBeLessThanOrEqual(3);
  });

  it('never returns a stack trace or a filesystem path in an error body', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/projects/not-a-uuid', headers: authHeaders(cookie) });
    const body = response.body;
    expect(body).not.toMatch(/at .*\.ts:\d+/);
    expect(body).not.toMatch(/\/downloads\/|\/home\//);
    expect(body).not.toMatch(/postgres|drizzle|pglite/i);
  });
});
