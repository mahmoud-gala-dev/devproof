import { eq } from 'drizzle-orm';
import { hashPassword } from '@devproof/security';
import { loadEnvFile } from '../load-env.js';
import { createDatabase, defaultDatabaseUrl } from '../client.js';
import { runMigrations } from '../migrate.js';
import { memberships, organizations, users } from '../schema.js';

loadEnvFile();

const url = process.env.DATABASE_URL ?? defaultDatabaseUrl();
const email = (process.env.SEED_OWNER_EMAIL ?? 'owner@devproof.local').toLowerCase();
const password = process.env.SEED_OWNER_PASSWORD ?? 'ChangeMe-DevProof-2026';

const handle = await createDatabase({ url });
try {
  await runMigrations(handle);
  const { db } = handle;

  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    console.log(`seed skipped: ${email} already exists`);
  } else {
    const [org] = await db
      .insert(organizations)
      .values({ name: 'DevProof Workspace', slug: 'devproof-workspace' })
      .returning();
    if (!org) throw new Error('failed to create organization');
    const [user] = await db
      .insert(users)
      .values({ email, name: 'Workspace Owner', passwordHash: await hashPassword(password) })
      .returning();
    if (!user) throw new Error('failed to create user');
    await db.insert(memberships).values({ organizationId: org.id, userId: user.id, role: 'OWNER' });
    console.log(`seeded organization "${org.name}" and owner ${email}`);
  }
} finally {
  await handle.close();
}
