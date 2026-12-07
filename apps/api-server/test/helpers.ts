import { createDatabase, schema, type DatabaseHandle } from '@devproof/database';
import { hashPassword } from '@devproof/security';
import { buildApp, type App } from '../src/app.js';
import { loadEnv } from '../src/env.js';

export const OWNER_EMAIL = 'owner@test.local';
export const OWNER_PASSWORD = 'owner-password-1234';
export const REVIEWER_EMAIL = 'reviewer@test.local';
export const REVIEWER_PASSWORD = 'reviewer-password-1234';
export const OUTSIDER_EMAIL = 'outsider@other.local';
export const OUTSIDER_PASSWORD = 'outsider-password-1234';

export interface TestContext {
  app: App;
  handle: DatabaseHandle;
  ownerCookie: string;
  reviewerCookie: string;
  outsiderCookie: string;
  orgId: string;
  otherOrgId: string;
}

async function login(app: App, email: string, password: string): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  if (response.statusCode !== 200) throw new Error(`login failed for ${email}: ${response.statusCode} ${response.body}`);
  const cookie = response.headers['set-cookie'];
  const raw = Array.isArray(cookie) ? cookie[0]! : String(cookie);
  return raw.split(';')[0]!;
}

export async function createTestContext(overrides: Record<string, string> = {}): Promise<TestContext> {
  const handle = await createDatabase({ url: 'pglite://memory', memory: true });
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    LOG_LEVEL: 'silent',
    LOGIN_RATE_LIMIT_MAX: '50',
    SESSION_TTL_HOURS: '1',
    ...overrides,
  } as NodeJS.ProcessEnv);
  const { app } = await buildApp({ env, database: handle });

  const [org] = await handle.db.insert(schema.organizations).values({ name: 'Test Workspace', slug: 'test-workspace' }).returning();
  const [otherOrg] = await handle.db.insert(schema.organizations).values({ name: 'Other Workspace', slug: 'other-workspace' }).returning();
  const orgId = org!.id;
  const otherOrgId = otherOrg!.id;

  const users = await handle.db
    .insert(schema.users)
    .values([
      { email: OWNER_EMAIL, name: 'Owner', passwordHash: await hashPassword(OWNER_PASSWORD) },
      { email: REVIEWER_EMAIL, name: 'Reviewer', passwordHash: await hashPassword(REVIEWER_PASSWORD) },
      { email: OUTSIDER_EMAIL, name: 'Outsider', passwordHash: await hashPassword(OUTSIDER_PASSWORD) },
    ])
    .returning();
  const owner = users.find((user) => user.email === OWNER_EMAIL)!;
  const reviewer = users.find((user) => user.email === REVIEWER_EMAIL)!;
  const outsider = users.find((user) => user.email === OUTSIDER_EMAIL)!;

  await handle.db.insert(schema.memberships).values([
    { organizationId: orgId, userId: owner.id, role: 'OWNER' },
    { organizationId: orgId, userId: reviewer.id, role: 'REVIEWER' },
    { organizationId: otherOrgId, userId: outsider.id, role: 'OWNER' },
  ]);

  const [ownerCookie, reviewerCookie, outsiderCookie] = await Promise.all([
    login(app, OWNER_EMAIL, OWNER_PASSWORD),
    login(app, REVIEWER_EMAIL, REVIEWER_PASSWORD),
    login(app, OUTSIDER_EMAIL, OUTSIDER_PASSWORD),
  ]);

  return { app, handle, ownerCookie, reviewerCookie, outsiderCookie, orgId, otherOrgId };
}

export function authHeaders(cookie: string): Record<string, string> {
  return { cookie };
}
