import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { memberships, organizations, users } from '@devproof/database';
import { hashPassword, verifyPassword } from '@devproof/security';
import type { Role } from '@devproof/shared-types';

export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  organizationName: string;
  email: string;
  name: string;
  role: Role;
}

export class InvalidCredentialsError extends Error {
  readonly code = 'UNAUTHENTICATED';
  constructor() {
    super('Email or password is incorrect');
    this.name = 'InvalidCredentialsError';
  }
}

export class UserService {
  constructor(private readonly db: Database) {}

  /** Verify credentials and return the user's single organization membership. */
  async authenticate(email: string, password: string): Promise<AuthenticatedUser> {
    const rows = await this.db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        organizationId: organizations.id,
        organizationName: organizations.name,
        role: memberships.role,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(eq(users.email, email.toLowerCase()))
      .orderBy(memberships.createdAt)
      .limit(1);

    const row = rows[0];
    if (!row || !row.isActive || row.deletedAt) throw new InvalidCredentialsError();
    const valid = await verifyPassword(password, row.passwordHash);
    if (!valid) throw new InvalidCredentialsError();

    await this.db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, row.userId));

    return {
      userId: row.userId,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      email: row.email,
      name: row.name,
      role: row.role as Role,
    };
  }

  async create(input: {
    organizationId: string;
    name: string;
    email: string;
    password: string;
    role: Role;
  }): Promise<{ id: string }> {
    const email = input.email.toLowerCase();
    const existing = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      const err = new Error('A user with that email already exists');
      (err as Error & { code?: string }).code = 'CONFLICT';
      throw err;
    }
    const [user] = await this.db
      .insert(users)
      .values({ email, name: input.name, passwordHash: await hashPassword(input.password) })
      .returning({ id: users.id });
    if (!user) throw new Error('failed to create user');
    await this.db
      .insert(memberships)
      .values({ organizationId: input.organizationId, userId: user.id, role: input.role });
    return { id: user.id };
  }

  async list(organizationId: string): Promise<
    Array<{ id: string; email: string; name: string; role: Role; isActive: boolean; lastLoginAt: Date | null; createdAt: Date }>
  > {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: memberships.role,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(eq(memberships.organizationId, organizationId))
      .orderBy(users.createdAt);
    return rows.map((row) => ({ ...row, role: row.role as Role }));
  }

  async update(
    organizationId: string,
    userId: string,
    patch: { name?: string; role?: Role; isActive?: boolean },
  ): Promise<void> {
    if (patch.name !== undefined || patch.isActive !== undefined) {
      await this.db
        .update(users)
        .set({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    }
    if (patch.role !== undefined) {
      await this.db
        .update(memberships)
        .set({ role: patch.role })
        .where(and(eq(memberships.organizationId, organizationId), eq(memberships.userId, userId)));
    }
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const rows = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const row = rows[0];
    if (!row || !(await verifyPassword(currentPassword, row.passwordHash))) {
      throw new InvalidCredentialsError();
    }
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async countActive(organizationId: string): Promise<number> {
    const rows = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(memberships)
      .where(eq(memberships.organizationId, organizationId));
    return rows[0]?.value ?? 0;
  }
}
